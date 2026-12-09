"use client";

import { useEffect } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Picks up a session from a sign-in link (#access_token=…) on any page, then cleans the address bar. */
export function AuthHashHandler() {
  useEffect(() => {
    const supabase = supabaseBrowser();
    if (!supabase || !window.location.hash.includes("access_token")) return;
    supabase.auth.getSession().then(() => {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    });
  }, []);
  return null;
}
