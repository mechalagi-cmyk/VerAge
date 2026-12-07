"use client";

import { useState } from "react";
import { createClient } from "../../lib/supabase/client";

export default function ForgotPasswordPage() {
  const supabase = createClient();

  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    setError("");

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      {
        redirectTo: `${window.location.origin}/reset-password`,
      }
    );

    if (resetError) {
      const msg = resetError.message.toLowerCase();
      setError(
        msg.includes("rate limit") || msg.includes("security purposes")
          ? "Too many requests. Please wait a minute and try again."
          : resetError.message
      );
    } else {
      // Same message whether or not the email exists, so accounts can't be probed.
      setMessage(
        "If this email is registered, a password reset link is on its way. Check your inbox and spam folder."
      );
      setEmail("");
    }

    setLoading(false);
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
            Reset Your Password
          </h2>

          <p className="mt-2 text-sm text-gray-500">
            Enter your account email and we&apos;ll send you a link to set a new
            password.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700">
              Email Address
            </label>

            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your email"
              className="w-full rounded-lg border border-gray-300 px-4 py-3 outline-none focus:border-[#641c2b]"
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          {message && <p className="text-sm text-green-700">{message}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#641c2b] py-3 font-medium text-white transition hover:bg-[#4d1420] disabled:opacity-60"
          >
            {loading ? "Sending Link..." : "Send Reset Link"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-gray-500">
          Remembered your password?{" "}
          <a
            href="/login"
            className="font-semibold text-[#641c2b] hover:underline"
          >
            Back to Sign In
          </a>
        </p>
      </div>
    </main>
  );
}