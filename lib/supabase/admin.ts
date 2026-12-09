import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./config";

/** Server-only client with full access, for credits. Never import this into client code. */
export function supabaseAdmin() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!SUPABASE_URL || !key) return null;
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
