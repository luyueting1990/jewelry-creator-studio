"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function Login() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    const creds = { email: email.trim(), password };
    const { data, error } =
      mode === "signin" ? await supabase.auth.signInWithPassword(creds) : await supabase.auth.signUp(creds);
    setBusy(false);
    if (error) {
      setMessage(
        error.message === "Invalid login credentials"
          ? "Wrong email or password. New here? Choose Create account."
          : error.message,
      );
      return;
    }
    if (data.session) router.push("/library");
    else setMessage("Account created. Check your email to confirm it, then sign in.");
  }

  return (
    <main className="mx-auto w-full max-w-md px-6 py-16">
      <h1 className="font-display text-3xl font-black">{mode === "signin" ? "Sign in" : "Create account"}</h1>
      <p className="mt-2 text-sm text-stone-600">Save every shoot and find it again later.</p>
      {!supabase ? (
        <p className="mt-6 rounded-lg border border-stone-300 bg-stone-100 px-4 py-3 text-sm">Accounts aren&apos;t switched on yet.</p>
      ) : (
        <>
          <div className="mt-6 inline-flex rounded-full border border-stone-300 p-1 text-sm" role="tablist">
            {(
              [
                ["signin", "Sign in"],
                ["signup", "Create account"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                onClick={() => {
                  setMode(value);
                  setMessage("");
                }}
                className={`rounded-full px-4 py-1.5 ${mode === value ? "bg-black text-white" : "text-stone-600"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="mt-4 space-y-3">
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@yourbrand.com"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 outline-none focus:border-black"
            />
            <input
              type="password"
              required
              minLength={8}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signin" ? "Password" : "Choose a password (8+ characters)"}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 outline-none focus:border-black"
            />
            <button type="submit" disabled={busy} className="w-full rounded-full bg-black px-6 py-3 text-sm font-medium text-white disabled:opacity-40">
              {busy ? "One moment…" : mode === "signin" ? "Sign in" : "Create account"}
            </button>
            {message && <p className="text-sm">{message}</p>}
          </form>
        </>
      )}
      <Link href="/" className="mt-8 inline-block text-sm underline">
        ← Back to the studio
      </Link>
    </main>
  );
}
