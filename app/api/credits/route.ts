import { STARTING_CREDITS } from "@/lib/credits";
import { supabaseServer } from "@/lib/supabase/server";

/** GET → { balance } for the signed-in user (new accounts show the starting amount). */
export async function GET() {
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return Response.json({ balance: null });
  const { data } = await supabase.from("credits").select("balance").eq("user_id", auth.user.id).maybeSingle();
  return Response.json({ balance: data?.balance ?? STARTING_CREDITS });
}
