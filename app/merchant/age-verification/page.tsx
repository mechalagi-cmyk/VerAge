"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../../../lib/supabase/client";
import { createWorker } from "tesseract.js";

type Business = {
  id: string;
  business_name: string;
  verification_status: string;
};

type CameraMode = "ktp" | "face" | null;

/* -------------------------------------------------------------------------- */
/*  OCR helpers                                                               */
/* -------------------------------------------------------------------------- */

// KTP card ratio (85.6 mm x 53.98 mm)
const KTP_RATIO = 1.586;

// Tried in order; stops at the first pass that finds a valid birth date.
// psm "11" = sparse text, "6" = single uniform block.
const OCR_PASSES: { variant: "gray" | "binary"; psm: string }[] = [
  { variant: "gray", psm: "11" },
  { variant: "gray", psm: "6" },
  { variant: "binary", psm: "11" },
];

// Area of the video frame that the on-screen KTP guide covers.
function getKtpCrop(videoWidth: number, videoHeight: number) {
  let w = videoWidth * 0.9;
  let h = w / KTP_RATIO;

  if (h > videoHeight * 0.9) {
    h = videoHeight * 0.9;
    w = h * KTP_RATIO;
  }

  return {
    x: (videoWidth - w) / 2,
    y: (videoHeight - h) / 2,
    w,
    h,
  };
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gagal memuat gambar KTP."));
    };

    img.src = url;
  });
}

function otsuThreshold(hist: number[], total: number) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxBetween = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;

    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];

    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);

    if (between > maxBetween) {
      maxBetween = between;
      threshold = t;
    }
  }

  return threshold;
}

// Upscale, convert to grayscale and stretch contrast so text stands out
// from the blue KTP background. "binary" additionally turns it black/white.
async function preprocessForOcr(
  file: Blob,
  variant: "gray" | "binary"
): Promise<HTMLCanvasElement> {
  const img = await loadImage(file);

  const scale = Math.min(3, Math.max(1, 1800 / img.width));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas tidak tersedia di browser ini.");

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = imageData.data;
  const total = px.length / 4;

  const gray = new Uint8ClampedArray(total);
  const hist = new Array<number>(256).fill(0);

  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const g = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    gray[j] = g;
    hist[g]++;
  }

  const percentile = (p: number) => {
    const target = total * p;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 255;
  };

  const lo = percentile(0.02);
  const hi = percentile(0.98);
  const range = Math.max(1, hi - lo);

  const stretched = new Uint8ClampedArray(total);
  const stretchedHist = new Array<number>(256).fill(0);

  for (let j = 0; j < total; j++) {
    const v = Math.max(0, Math.min(255, ((gray[j] - lo) * 255) / range));
    stretched[j] = v;
    stretchedHist[Math.round(v)]++;
  }

  const threshold =
    variant === "binary" ? otsuThreshold(stretchedHist, total) : -1;

  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const v =
      variant === "binary" ? (stretched[j] > threshold ? 255 : 0) : stretched[j];

    px[i] = v;
    px[i + 1] = v;
    px[i + 2] = v;
    px[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);

  return canvas;
}

// OCR often confuses these letters with digits.
const OCR_DIGIT_MAP: Record<string, string> = {
  O: "0",
  o: "0",
  D: "0",
  Q: "0",
  l: "1",
  I: "1",
  "|": "1",
  "!": "1",
};

function normalizeDigits(value: string) {
  return value.replace(/[OoDQlI|!]/g, (c) => OCR_DIGIT_MAP[c] ?? c);
}

function toBirthDate(day: string, month: string, year: string) {
  const d = Number(normalizeDigits(day));
  const m = Number(normalizeDigits(month));
  const y = Number(normalizeDigits(year));

  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y)) {
    return null;
  }

  const now = new Date();

  // Plausible birth years only (blocks random 4-digit numbers).
  if (y < now.getFullYear() - 110 || y > now.getFullYear()) return null;

  const date = new Date(y, m - 1, d);

  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d ||
    date > now
  ) {
    return null;
  }

  return {
    iso: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    time: date.getTime(),
  };
}

// Finds dd-mm-yyyy style dates, tolerating OCR letter/digit mix-ups and
// different separators. A separator is required, so the 16-digit NIK never matches.
function findDates(text: string) {
  const pattern =
    /([0-3OoDlI|][0-9OoDlI|])[\s\-/.,:_—–]+([01OoDlI|][0-9OoDlI|])[\s\-/.,:_—–]+([12][0-9OoDlI|]{3})/g;

  const found: { iso: string; time: number }[] = [];
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const parsed = toBirthDate(match[1], match[2], match[3]);
    if (parsed) found.push(parsed);
  }

  return found;
}

function extractBirthDate(text: string) {
  const lines = text.split(/\r?\n/);

  // 1. Prefer the line labelled "Tempat/Tgl Lahir" (tolerating OCR typos).
  for (let i = 0; i < lines.length; i++) {
    if (/l[a4]h[il1!|]r|tgl|tempat/i.test(lines[i])) {
      const dates = findDates(`${lines[i]} ${lines[i + 1] ?? ""}`);
      if (dates.length > 0) return dates[0].iso;
    }
  }

  // 2. Otherwise take the earliest valid date in the text
  //    (birth date is always earlier than issue/expiry dates).
  const all = findDates(text);
  if (all.length > 0) {
    all.sort((a, b) => a.time - b.time);
    return all[0].iso;
  }

  return "";
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                      */
/* -------------------------------------------------------------------------- */

export default function AgeVerificationPage() {
  const supabase = createClient();
  const router = useRouter();

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [userId, setUserId] = useState("");
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [businessId, setBusinessId] = useState("");

  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [videoSize, setVideoSize] = useState({ w: 0, h: 0 });

  const [ktpFile, setKtpFile] = useState<File | null>(null);
  const [faceFile, setFaceFile] = useState<File | null>(null);

  const [ktpPreview, setKtpPreview] = useState("");
  const [facePreview, setFacePreview] = useState("");

  const [birthDate, setBirthDate] = useState("");
  const [ocrStatus, setOcrStatus] = useState("Pending");
  const [ocrLoading, setOcrLoading] = useState(false);

  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<{
    age: number;
    verification_result: string;
  } | null>(null);

  const ktpGuide =
    cameraMode === "ktp" && videoSize.w > 0
      ? getKtpCrop(videoSize.w, videoSize.h)
      : null;

  useEffect(() => {
    async function loadBusinesses() {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        router.replace("/login");
        return;
      }

      setUserId(authData.user.id);

      const { data, error } = await supabase
        .from("businesses")
        .select("id, business_name, verification_status")
        .eq("user_id", authData.user.id)
        .eq("verification_status", "Verified")
        .order("created_at", { ascending: false });

      if (error) {
        setMessage(error.message);
        return;
      }

      setBusinesses(data || []);

      if (data && data.length > 0) {
        setBusinessId(data[0].id);
      }
    }

    loadBusinesses();
  }, [router]);

  useEffect(() => {
    if (cameraMode && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {
        setMessage("Camera tidak dapat dijalankan.");
      });
    }
  }, [cameraMode]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function startCamera(mode: "ktp" | "face") {
    setMessage("");

    try {
      streamRef.current?.getTracks().forEach((track) => track.stop());

      // Ask for a high resolution: the default (often 640x480) is too small
      // for OCR to read the small text on a KTP.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: mode === "ktp" ? "environment" : "user",
          width: { ideal: mode === "ktp" ? 1920 : 1280 },
          height: { ideal: mode === "ktp" ? 1080 : 720 },
        },
        audio: false,
      });

      // Keep the card sharp: continuous autofocus where the device supports it.
      try {
        const [track] = stream.getVideoTracks();
        await track.applyConstraints({
          advanced: [{ focusMode: "continuous" }],
        } as unknown as MediaTrackConstraints);
      } catch {
        // Not supported on this device, safe to ignore.
      }

      streamRef.current = stream;
      setVideoSize({ w: 0, h: 0 });
      setCameraMode(mode);
    } catch {
      setMessage(
        "Tidak dapat mengakses kamera. Periksa izin kamera browser."
      );
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setVideoSize({ w: 0, h: 0 });
    setCameraMode(null);
  }

  function capturePhoto() {
    const video = videoRef.current;

    if (!video || !video.videoWidth) {
      setMessage("Kamera belum siap. Coba lagi.");
      return;
    }

    const mode = cameraMode;

    // KTP: crop to the on-screen guide so the card fills the image.
    // Face: keep the full frame.
    const crop =
      mode === "ktp"
        ? getKtpCrop(video.videoWidth, video.videoHeight)
        : { x: 0, y: 0, w: video.videoWidth, h: video.videoHeight };

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(crop.w);
    canvas.height = Math.round(crop.h);

    const context = canvas.getContext("2d");

    if (!context) {
      setMessage("Gagal mengambil foto.");
      return;
    }

    context.drawImage(
      video,
      crop.x,
      crop.y,
      crop.w,
      crop.h,
      0,
      0,
      canvas.width,
      canvas.height
    );

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setMessage("Gagal memproses foto.");
          return;
        }

        const file = new File(
          [blob],
          mode === "ktp" ? "ktp.jpg" : "face.jpg",
          { type: "image/jpeg" }
        );

        const preview = URL.createObjectURL(file);

        if (mode === "ktp") {
          setKtpFile(file);
          setKtpPreview(preview);
          setBirthDate("");
          setOcrStatus("Pending");
        }

        if (mode === "face") {
          setFaceFile(file);
          setFacePreview(preview);
        }

        stopCamera();
      },
      "image/jpeg",
      mode === "ktp" ? 0.95 : 0.85
    );
  }

  async function readKtp() {
    if (!ktpFile) {
      setMessage("Ambil foto KTP terlebih dahulu.");
      return;
    }

    setOcrLoading(true);
    setMessage("Menyiapkan OCR... (pertama kali bisa agak lama)");

    try {
      const worker = await createWorker("ind+eng");

      try {
        let extractedDate = "";

        for (let i = 0; i < OCR_PASSES.length; i++) {
          const pass = OCR_PASSES[i];

          setMessage(
            `Membaca KTP... (percobaan ${i + 1}/${OCR_PASSES.length})`
          );

          // Cast: the PSM enum type in tesseract.js is awkward under isolatedModules.
          await worker.setParameters({
            tessedit_pageseg_mode: pass.psm,
            preserve_interword_spaces: "1",
          } as never);

          const processed = await preprocessForOcr(ktpFile, pass.variant);

          const {
            data: { text },
          } = await worker.recognize(processed);

          if (process.env.NODE_ENV === "development") {
            console.log(`[OCR pass ${i + 1}]`, text);
          }

          extractedDate = extractBirthDate(text);

          if (extractedDate) break;
        }

        if (extractedDate) {
          setBirthDate(extractedDate);
          setOcrStatus("Completed");
          setMessage(
            "Tanggal lahir berhasil dibaca. Mohon periksa kembali dengan KTP asli."
          );
        } else {
          setOcrStatus("Failed");
          setMessage(
            "Tanggal lahir belum terbaca. Foto ulang dengan KTP memenuhi bingkai dan tanpa pantulan cahaya, atau masukkan manual sesuai KTP."
          );
        }
      } finally {
        await worker.terminate();
      }
    } catch (err) {
      console.error("OCR error:", err);
      setOcrStatus("Failed");
      setMessage(
        "OCR gagal dijalankan. Periksa koneksi internet lalu coba lagi."
      );
    } finally {
      setOcrLoading(false);
    }
  }

  async function submitVerification() {
    if (!userId || !businessId || !birthDate || !ktpFile || !faceFile) {
      setMessage(
        "Lengkapi outlet, tanggal lahir, foto KTP, dan foto wajah."
      );
      return;
    }

    if (!consent) {
      setMessage("Persetujuan customer wajib diberikan.");
      return;
    }

    if (birthDate > new Date().toLocaleDateString("en-CA")) {
      setMessage("Tanggal lahir tidak boleh di masa depan.");
      return;
    }

    setLoading(true);
    setMessage("");
    setResult(null);

    const verificationId = crypto.randomUUID();

    const basePath =
      `${userId}/${businessId}/${verificationId}`;

    const ktpPath = `${basePath}/ktp.jpg`;
    const facePath = `${basePath}/face.jpg`;

    try {
      const ktpUpload = await supabase.storage
        .from("age-verification")
        .upload(ktpPath, ktpFile, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (ktpUpload.error) {
        throw new Error(ktpUpload.error.message);
      }

      const faceUpload = await supabase.storage
        .from("age-verification")
        .upload(facePath, faceFile, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (faceUpload.error) {
        await supabase.storage
          .from("age-verification")
          .remove([ktpPath]);

        throw new Error(faceUpload.error.message);
      }

      const retentionDate = new Date();
      retentionDate.setDate(retentionDate.getDate() + 30);

      const { data, error } = await supabase
        .from("age_verifications")
        .insert({
          id: verificationId,
          business_id: businessId,
          birth_date: birthDate,
          ktp_image_path: ktpPath,
          face_image_path: facePath,
          ocr_status: ocrStatus,
          face_match_status: "Not Run",
          liveness_status: "Not Run",
          dukcapil_status: "Not Checked",
          consent_at: new Date().toISOString(),
          retention_delete_after: retentionDate.toISOString(),
        })
        .select(
          "id, age, verification_result, verification_date"
        )
        .single();

      if (error) {
        await supabase.storage
          .from("age-verification")
          .remove([ktpPath, facePath]);

        throw new Error(error.message);
      }

      setResult({
        age: data.age,
        verification_result: data.verification_result,
      });

      setKtpFile(null);
      setFaceFile(null);
      setKtpPreview("");
      setFacePreview("");
      setBirthDate("");
      setConsent(false);
      setOcrStatus("Pending");

      setMessage("Pemeriksaan usia berhasil disimpan.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Terjadi kesalahan saat menyimpan verifikasi."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#FAF8F4] p-5 md:p-10">
      <div className="mx-auto max-w-4xl">
        <button
          onClick={() => router.push("/merchant")}
          className="mb-6 text-sm font-semibold text-[#713247]"
        >
          ← Back to Merchant Dashboard
        </button>

        <div className="mb-8">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#B68A45]">
            VERAGE / MERCHANT
          </p>

          <h1 className="mt-2 text-3xl font-bold text-[#541D2E]">
            Customer Age Verification
          </h1>

          <p className="mt-2 text-sm text-[#8A7778]">
            Verify customer age before completing a transaction.
          </p>
        </div>

        <div className="space-y-6 rounded-2xl border border-[#E9DED5] bg-white p-6 shadow-sm">
          <div>
            <label className="mb-2 block text-sm font-semibold text-[#38272B]">
              Select Verified Outlet
            </label>

            <select
              value={businessId}
              onChange={(e) => setBusinessId(e.target.value)}
              className="w-full rounded-xl border border-[#E9DED5] p-3"
            >
              <option value="">Select outlet</option>

              {businesses.map((business) => (
                <option key={business.id} value={business.id}>
                  {business.business_name}
                </option>
              ))}
            </select>

            {businesses.length === 0 && (
              <p className="mt-2 text-sm text-red-600">
                No verified outlet found. Verify your business first.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[#E9DED5] p-4">
            <h2 className="font-bold text-[#541D2E]">
              1. Customer KTP Scanner
            </h2>

            <p className="my-2 text-sm text-[#8A7778]">
              Use the rear camera to photograph the customer&apos;s KTP.
            </p>

            {ktpPreview && (
              <img
                src={ktpPreview}
                alt="KTP preview"
                className="mb-3 max-h-64 rounded-lg border object-contain"
              />
            )}

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => startCamera("ktp")}
                className="rounded-lg bg-[#541D2E] px-4 py-2 text-sm text-white"
              >
                Open KTP Camera
              </button>

              <button
                onClick={readKtp}
                disabled={!ktpFile || ocrLoading}
                className="rounded-lg bg-[#B68A45] px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                {ocrLoading ? "Reading KTP..." : "Read KTP with OCR"}
              </button>
            </div>

            <p className="mt-2 text-xs text-[#8A7778]">
              OCR status: {ocrStatus}
            </p>
          </div>

          <div className="rounded-xl border border-[#E9DED5] p-4">
            <h2 className="font-bold text-[#541D2E]">
              2. Customer Face Capture
            </h2>

            <p className="my-2 text-sm text-[#8A7778]">
              Ask the customer for consent before taking a face photograph.
            </p>

            {facePreview && (
              <img
                src={facePreview}
                alt="Face preview"
                className="mb-3 max-h-64 rounded-lg border object-contain"
              />
            )}

            <button
              onClick={() => startCamera("face")}
              className="rounded-lg bg-[#541D2E] px-4 py-2 text-sm text-white"
            >
              Open Selfie Camera
            </button>

            <p className="mt-2 text-xs text-[#8A7778]">
              Face matching and liveness detection are not active yet.
            </p>
          </div>

          {cameraMode && (
            <div className="rounded-xl border border-[#E9DED5] p-4">
              <div className="relative overflow-hidden rounded-lg bg-black">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={(e) =>
                    setVideoSize({
                      w: e.currentTarget.videoWidth,
                      h: e.currentTarget.videoHeight,
                    })
                  }
                  className="block w-full"
                />

                {ktpGuide && (
                  <div
                    className="pointer-events-none absolute rounded-md border-2 border-[#B68A45]"
                    style={{
                      left: `${(ktpGuide.x / videoSize.w) * 100}%`,
                      top: `${(ktpGuide.y / videoSize.h) * 100}%`,
                      width: `${(ktpGuide.w / videoSize.w) * 100}%`,
                      height: `${(ktpGuide.h / videoSize.h) * 100}%`,
                      boxShadow: "0 0 0 9999px rgba(0,0,0,0.45)",
                    }}
                  />
                )}
              </div>

              {cameraMode === "ktp" && (
                <p className="mt-3 text-xs text-[#8A7778]">
                  Posisikan KTP memenuhi bingkai, hindari pantulan cahaya pada
                  hologram, lalu tahan sebentar sampai teks tajam sebelum
                  menekan Capture.
                </p>
              )}

              <div className="mt-3 flex gap-2">
                <button
                  onClick={capturePhoto}
                  className="rounded-lg bg-[#541D2E] px-4 py-2 text-white"
                >
                  Capture Photo
                </button>

                <button
                  onClick={stopCamera}
                  className="rounded-lg border border-[#E9DED5] px-4 py-2"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="mb-2 block text-sm font-semibold text-[#38272B]">
              Customer Date of Birth
            </label>

            <input
              type="date"
              value={birthDate}
              max={new Date().toLocaleDateString("en-CA")}
              onChange={(e) => setBirthDate(e.target.value)}
              className="w-full rounded-xl border border-[#E9DED5] p-3"
            />

            <p className="mt-2 text-xs text-[#8A7778]">
              Check the extracted date against the original KTP.
            </p>
          </div>

          <label className="flex items-start gap-3 text-sm text-[#38272B]">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-1"
            />

            <span>
              Customer has been informed and has consented to the
              collection and private storage of their KTP and face
              photographs for age verification.
            </span>
          </label>

          {message && (
            <p className="rounded-lg bg-[#F5EBDD] p-3 text-sm text-[#541D2E]">
              {message}
            </p>
          )}

          {result && (
            <div className="rounded-xl border border-[#E9DED5] bg-[#FAF8F4] p-5">
              <h2 className="font-bold text-[#541D2E]">
                Verification Result
              </h2>

              <p className="mt-3 text-2xl font-bold">
                {result.verification_result}
              </p>

              <p className="mt-1 text-sm text-[#8A7778]">
                Calculated age: {result.age} years
              </p>

              <p className="mt-2 text-xs text-[#8A7778]">
                Age threshold: 21 years.
              </p>
            </div>
          )}

          <button
            onClick={submitVerification}
            disabled={loading || businesses.length === 0}
            className="w-full rounded-xl bg-[#541D2E] px-5 py-3 font-semibold text-white disabled:opacity-50"
          >
            {loading ? "Saving Verification..." : "Submit Age Verification"}
          </button>
        </div>
      </div>
    </main>
  );
}