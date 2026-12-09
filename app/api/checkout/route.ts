import { currentUserId, PACK } from "@/lib/credits";
import { stripe } from "@/lib/stripe";

/** POST → { url } of a Stripe Checkout page for a pack of shoots. */
export async function POST(request: Request) {
  const s = stripe();
  if (!s) return Response.json({ error: "Payments aren't switched on yet." }, { status: 503 });
  const uid = await currentUserId();
  if (!uid) return Response.json({ error: "Sign in first." }, { status: 401 });

  const origin = new URL(request.url).origin;
  const session = await s.checkout.sessions.create({
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: PACK.priceCents,
          product_data: { name: `Jewelry Creator Studio: ${PACK.name}`, description: "Each shoot is 4 photos or 1 video." },
        },
      },
    ],
    client_reference_id: uid,
    metadata: { user_id: uid, credits: String(PACK.credits) },
    success_url: `${origin}/library?paid=1`,
    cancel_url: `${origin}/library`,
  });
  return Response.json({ url: session.url });
}
