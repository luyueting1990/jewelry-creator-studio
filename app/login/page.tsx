"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function Login() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const router = useRouter();
  const supabase = supabaseBrowser();
  const linkError = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("error");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setState("sending");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/library` },
    });
    if (error) {
      setState("error");
      setMessage(error.message);
    } else {
      setState("sent");
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setVerifying(true);
    setMessage("");
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    setVerifying(false);
    if (error) setMessage("That code didn't work. Check it, or send a new email.");
    else router.push("/library");
  }

  return (
    <main className="mx-auto w-full max-w-md px-6 py-16">
      <h1 className="font-display text-3xl font-black">Sign in</h1>
      <p className="mt-2 text-sm text-stone-600">Save every shoot and find it again later. No password: we email you a sign-in link.</p>
      {!supabase ? (
        <p className="mt-6 rounded-lg border border-stone-300 bg-stone-100 px-4 py-3 text-sm">Accounts aren&apos;t switched on yet.</p>
      ) : state === "sent" ? (
        <div className="mt-6 space-y-4">
          <p className="rounded-lg border border-stone-300 bg-stone-100 px-4 py-3 text-sm">
            Check <strong>{email}</strong>. Click the link in the email, or type the code from it here. It works once and
            expires in an hour.
          </p>
          <form onSubmit={verify} className="flex gap-2">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
              placeholder="Code from the email"
              className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 tracking-widest outline-none focus:border-black"
            />
            <button type="submit" disabled={code.length < 6 || verifying} className="rounded-full bg-black px-5 py-2 text-sm font-medium text-white disabled:opacity-40">
              {verifying ? "Checking…" : "Sign in"}
            </button>
          </form>
          {message && <p className="text-sm">{message}</p>}
          <button type="button" onClick={() => setState("idle")} className="text-sm underline">
            Use a different email or send again
          </button>
        </div>
      ) : (
        <form onSubmit={send} className="mt-6 space-y-3">
          {linkError && <p className="text-sm">That link expired or was already used. Send a new one.</p>}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@yourbrand.com"
            className="w-full rounded-lg border border-stone-300 px-3 py-2 outline-none focus:border-black"
          />
          <button type="submit" disabled={state === "sending"} className="w-full rounded-full bg-black px-6 py-3 text-sm font-medium text-white disabled:opacity-40">
            {state === "sending" ? "Sending…" : "Email me a sign-in link"}
          </button>
          {state === "error" && <p className="text-sm">{message}</p>}
        </form>
      )}
      <Link href="/" className="mt-8 inline-block text-sm underline">
        ← Back to the studio
      </Link>
    </main>
  );
}
