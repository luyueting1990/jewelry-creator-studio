"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { VIDEO_SHOOTS } from "@/lib/packs";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Top-right: "Sign in", or the user's email with links to their shoots and sign out. */
export function AccountMenu() {
  const supabase = supabaseBrowser();
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [balance, setBalance] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the menu on a click outside it or on Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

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

  if (!supabase || email === undefined) return null;
  if (!email) {
    return (
      <Link href="/login" className="rounded-full border border-black px-4 py-1.5 text-sm font-medium hover:bg-black hover:text-white">
        Sign in
      </Link>
    );
  }
  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-black px-3 py-1.5 text-sm font-medium hover:bg-stone-50"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black text-xs font-black uppercase text-white">
          {email.slice(0, 1)}
        </span>
        {balance !== null && (
          <span>
            {balance >= 999 ? "Unlimited" : `${balance} ${balance === 1 ? "shoot" : "shoots"}`}
          </span>
        )}
        <span aria-hidden="true" className="text-xs">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 rounded-2xl border border-black/10 bg-white p-2 text-sm shadow-lg">
          <p className="truncate px-3 py-2 text-xs text-stone-500">{email}</p>
          <p className="px-3 pb-2">
            {balance !== null && balance !== undefined && balance >= 999 ? (
              <strong>Unlimited shoots</strong>
            ) : (
              <>
                <strong>{balance ?? "–"}</strong> {balance === 1 ? "shoot" : "shoots"} left
              </>
            )}
            <span className="block text-xs text-stone-500">1 shoot = up to 4 photos. A Reel is {VIDEO_SHOOTS}.</span>
          </p>
          <Link
            href="/account#buy"
            onClick={() => setOpen(false)}
            className="mb-1 block w-full rounded-full bg-black px-3 py-2 font-medium text-white"
          >
            Buy more shoots
          </Link>
          <Link href="/trends" onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 hover:bg-stone-100">
            ✨ Trends
          </Link>
          <Link href="/library" onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 hover:bg-stone-100">
            My shoots
          </Link>
          <Link href="/account" onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 hover:bg-stone-100">
            My account
          </Link>
          <button type="button" onClick={() => supabase.auth.signOut()} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-stone-100">
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
