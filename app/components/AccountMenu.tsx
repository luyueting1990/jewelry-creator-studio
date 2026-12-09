"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Top-right: "Sign in", or the user's email with links to their shoots and sign out. */
export function AccountMenu() {
  const supabase = supabaseBrowser();
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [balance, setBalance] = useState<number | null>(null);
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setEmail(session?.user.email ?? null));
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!email) return;
    const load = () =>
      fetch("/api/credits")
        .then((r) => r.json())
        .then((j) => setBalance(j.balance))
        .catch(() => {});
    load();
    // Shoots and videos change the balance; refresh it when they finish.
    window.addEventListener("jcs-credits-changed", load);
    return () => window.removeEventListener("jcs-credits-changed", load);
  }, [email]);

  async function buy() {
    setBuying(true);
    try {
      const res = await fetch("/api/checkout", { method: "POST" });
      const json = await res.json();
      if (json.url) window.location.href = json.url;
      else alert(json.error ?? "Couldn't open checkout.");
    } finally {
      setBuying(false);
    }
  }

  if (!supabase || email === undefined) return null;
  if (!email) {
    return (
      <Link href="/login" className="rounded-full border border-black px-4 py-1.5 text-sm font-medium hover:bg-black hover:text-white">
        Sign in
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
      {balance !== null && (
        <span className="rounded-full border border-black px-3 py-1 text-xs font-semibold">
          {balance} {balance === 1 ? "shoot" : "shoots"} left
        </span>
      )}
      <button type="button" onClick={buy} disabled={buying} className="rounded-full bg-black px-3 py-1 text-xs font-medium text-white disabled:opacity-40">
        {buying ? "Opening…" : "Buy 5 for $5"}
      </button>
      <Link href="/library" className="font-medium underline">
        My shoots
      </Link>
      <span className="hidden text-stone-500 sm:inline">{email}</span>
      <button type="button" onClick={() => supabase.auth.signOut()} className="text-stone-500 underline hover:text-black">
        Sign out
      </button>
    </div>
  );
}
