"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "../../lib/supabase/client";

type ProfileMenuProps = {
  role: "merchant" | "government";
};

export default function ProfileMenu({ role }: ProfileMenuProps) {
  const supabase = createClient();
  const wrapperRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [draftName, setDraftName] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const roleLabel = role === "merchant" ? "Merchant" : "Government";
  const roleLetter = role === "merchant" ? "M" : "G";

  useEffect(() => {
    let active = true;

    supabase.auth.getUser().then(({ data }) => {
      if (!active || !data.user) return;
      const fullName = (data.user.user_metadata?.full_name as string) || "";
      setEmail(data.user.email || "");
      setName(fullName);
      setDraftName(fullName);
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // close when clicking outside
  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  async function handleSave() {
    setSaving(true);
    setMessage("");
    setError("");

    const { error: updateError } = await supabase.auth.updateUser({
      data: { full_name: draftName.trim() },
    });

    if (updateError) {
      setError(updateError.message);
    } else {
      setName(draftName.trim());
      setMessage("Profile updated.");
    }

    setSaving(false);
  }

  const displayName = name || email.split("@")[0] || roleLabel;

  return (
    <div ref={wrapperRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Open profile"
        title={displayName}
        className="grid h-11 w-11 place-items-center rounded-xl bg-[#541D2E] text-base font-bold text-white shadow-sm ring-offset-2 transition hover:bg-[#713247] focus:outline-none focus:ring-2 focus:ring-[#B68A45]"
      >
        {roleLetter}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-[#E9DED5] bg-white p-5 shadow-xl">
          <div className="mb-4 flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-[#541D2E] text-lg font-bold text-white">
              {roleLetter}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#541D2E]">
                {displayName}
              </p>
              <p className="truncate text-xs text-[#8A7778]">{email}</p>
              <p className="mt-1 text-[10px] font-bold tracking-[1.5px] text-[#B68A45]">
                {roleLabel.toUpperCase()} ACCOUNT
              </p>
            </div>
          </div>

          <label className="mb-1 block text-xs font-medium text-[#38272B]">
            Display name
          </label>
          <input
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Your name"
            className="w-full rounded-lg border border-[#E9DED5] px-3 py-2 text-sm text-[#541D2E] outline-none focus:border-[#B68A45]"
          />

          <label className="mb-1 mt-3 block text-xs font-medium text-[#38272B]">
            Email
          </label>
          <input
            type="text"
            value={email}
            readOnly
            className="w-full cursor-not-allowed rounded-lg border border-[#E9DED5] bg-[#FAF8F4] px-3 py-2 text-sm text-[#8A7778]"
          />

          {error && <p className="mt-3 text-xs text-red-600">{error}</p>}
          {message && <p className="mt-3 text-xs text-green-700">{message}</p>}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving || draftName.trim() === name}
            className="mt-4 w-full rounded-lg bg-[#541D2E] py-2.5 text-sm font-medium text-white transition hover:bg-[#713247] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </div>
      )}
    </div>
  );
}
