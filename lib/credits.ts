import { supabaseAdmin } from "./supabase/admin";
import { hasSupabase } from "./supabase/config";
import { supabaseServer } from "./supabase/server";

export { PACKS, type PackId } from "./packs";
export const STARTING_CREDITS = 3;

/** Emails in OWNER_EMAILS (comma-separated) use the app without spending credits. */
export function isOwnerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const owners = (process.env.OWNER_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return owners.includes(email.toLowerCase());
}

async function currentUser(): Promise<{ id: string; email?: string } | null> {
  if (!hasSupabase) return null;
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  return data.user ? { id: data.user.id, email: data.user.email } : null;
}

/** True when the signed-in user is an owner (unlimited use). */
export async function currentUserIsOwner(): Promise<boolean> {
  return isOwnerEmail((await currentUser())?.email);
}

/** The signed-in user's id from the request cookies, or null. */
export async function currentUserId(): Promise<string | null> {
  if (!hasSupabase) return null;
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/**
 * Charges credits before a paid AI call. Returns null when the call may go ahead,
 * or a Response to send back (sign in first, or buy more).
 */
export async function chargeCredits(n: number, why: string): Promise<Response | null> {
  const user = await currentUser();
  const uid = user?.id;
  if (!uid) {
    return Response.json(
      { error: `Sign in to make real photos and videos. New accounts get ${STARTING_CREDITS} free shoots.`, needs: "signin" },
      { status: 401 },
    );
  }
  if (isOwnerEmail(user.email)) return null; // owners test for free
  const admin = supabaseAdmin();
  if (!admin) return Response.json({ error: "Credits aren't set up on the server yet." }, { status: 503 });
  const { error } = await admin.rpc("spend_credits", { uid, n, why });
  if (error) {
    if (error.message.includes("not_enough_credits")) {
      return Response.json({ error: "You're out of shoots. Buy more to keep going.", needs: "credits" }, { status: 402 });
    }
    return Response.json({ error: `Couldn't check your credits: ${error.message}` }, { status: 500 });
  }
  return null;
}

/** Gives credits back when the paid call failed, so users don't pay for nothing. */
export async function refundCredits(n: number, why: string) {
  const user = await currentUser();
  if (!user || isOwnerEmail(user.email)) return;
  const uid = user.id;
  const admin = supabaseAdmin();
  if (!admin) return;
  await admin.rpc("add_credits", { uid, n, why, session: null });
}
