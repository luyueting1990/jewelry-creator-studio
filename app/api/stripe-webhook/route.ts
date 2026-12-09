import { supabaseAdmin } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";

/** Stripe calls this after a payment; we add the credits once per checkout session. */
export async function POST(request: Request) {
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const admin = supabaseAdmin();
  if (!s || !secret || !admin) return new Response("Not configured", { status: 503 });

  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  let event;
  try {
    event = await s.webhooks.constructEventAsync(await request.text(), signature, secret);
  } catch {
    return new Response("Bad signature", { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const uid = session.metadata?.user_id ?? session.client_reference_id;
    const n = Number(session.metadata?.credits ?? 0);
    if (uid && n > 0 && session.payment_status === "paid") {
      const { error } = await admin.rpc("add_credits", { uid, n, why: "purchase", session: session.id });
      if (error) return new Response(`Couldn't add credits: ${error.message}`, { status: 500 });
    }
  }
  return new Response("ok");
}
