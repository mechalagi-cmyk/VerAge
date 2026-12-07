"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import PasswordInput from "../components/PasswordInput";

type Status = "checking" | "ready" | "invalid";

export default function ResetPasswordPage() {
  const supabase = createClient();

  const [status, setStatus] = useState<Status>("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // The reset link in the email brings the user here with a recovery session.
  // Supabase exchanges it automatically; we just wait for it to appear.
  useEffect(() => {
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active) return;
        if (event === "PASSWORD_RECOVERY" || session) {
          setStatus("ready");
        }
      }
    );

    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) setStatus("ready");
    });

    const timeout = setTimeout(() => {
      if (active) {
        setStatus((current) => (current === "checking" ? "invalid" : current));
      }
    }, 4000);

    return () => {
      active = false;
      clearTimeout(timeout);
      listener.subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setMessage("");

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    const { error: updateError } = await supabase.auth.updateUser({
      password,
    });

    if (updateError) {
      const msg = updateError.message.toLowerCase();
      setError(
        msg.includes("different from the old password")
          ? "New password must be different from your old password."
          : updateError.message
      );
      setLoading(false);
      return;
    }

    setMessage("Password updated! Redirecting to sign in...");
    await supabase.auth.signOut();
    setTimeout(() => {
      window.location.href = "/login";
    }, 1500);
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#f8f4ed] px-6 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-lg">
        <div className="mb-8 text-center">
          <h1 className="font-serif text-4xl font-semibold text-[#641c2b]">
            VerAge
          </h1>

          <p className="mt-2 text-sm text-gray-500">
            Integrated Alcohol Control System
          </p>

          <h2 className="mt-8 text-2xl font-semibold text-[#641c2b]">
            Set a New Password
          </h2>

          <p className="mt-2 text-sm text-gray-500">
            Choose a new password for your VerAge account.
          </p>
        </div>

        {status === "checking" && (
          <p className="text-center text-sm text-gray-500">
            Verifying your reset link...
          </p>
        )}

        {status === "invalid" && (
          <div className="space-y-5 text-center">
            <p className="text-sm text-red-600">
              This reset link is invalid or has expired. Request a new one and
              open it in the same browser you used to request it.
            </p>

            <a
              href="/forgot-password"
              className="inline-block w-full rounded-lg bg-[#641c2b] py-3 font-medium text-white transition hover:bg-[#4d1420]"
            >
              Request New Link
            </a>
          </div>
        )}

        {status === "ready" && (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">
                New Password
              </label>

              <PasswordInput
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                minLength={6}
                autoComplete="new-password"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Confirm New Password
              </label>

              <PasswordInput
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                minLength={6}
                autoComplete="new-password"
              />
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            {message && <p className="text-sm text-green-700">{message}</p>}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#641c2b] py-3 font-medium text-white transition hover:bg-[#4d1420] disabled:opacity-60"
            >
              {loading ? "Updating Password..." : "Update Password"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}