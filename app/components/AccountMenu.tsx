"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Top-right: "Sign in", or the user's email with links to their shoots and sign out. */
export function AccountMenu() {
  const supabase = supabaseBrowser();
  const [email, setEmail] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setEmail(session?.user.email ?? null));
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  if (!supabase || email === undefined) return null;
  if (!email) {
    return (
      <Link href="/login" className="rounded-full border border-black px-4 py-1.5 text-sm font-medium hover:bg-black hover:text-white">
        Sign in
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-4 text-sm">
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
