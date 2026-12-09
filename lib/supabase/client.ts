"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasSupabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config";

let client: SupabaseClient | null = null;

/** The browser's Supabase client, or null when accounts aren't set up. */
export function supabaseBrowser(): SupabaseClient | null {
  if (!hasSupabase) return null;
  // Implicit flow: the sign-in link carries the session itself, so it works even when the email is
  // opened in another browser or app than the one that asked for it (the default code flow doesn't).
  client ??= createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { flowType: "implicit" } });
  return client;
}
