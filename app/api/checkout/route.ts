import { currentUserId } from "@/lib/credits";
import { PACKS, VIDEO_SHOOTS } from "@/lib/packs";
import { stripe } from "@/lib/stripe";

/** POST { pack } → { url } of a Stripe Checkout page for that pack of shoots. */
export async function POST(request: Request) {
  const s = stripe();
  if (!s) return Response.json({ error: "Payments aren't switched on yet." }, { status: 503 });
  const uid = await currentUserId();
  if (!uid) return Response.json({ error: "Sign in first." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { pack?: string };
  const pack = PACKS.find((p) => p.id === body.pack) ?? PACKS[0];
  const origin = new URL(request.url).origin;
  const session = await s.checkout.sessions.create({
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: pack.priceCents,
          product_data: { name: `Never Post Boring: ${pack.name}`, description: `A photo shoot (up to 4 photos) is 1 shoot. A video is ${VIDEO_SHOOTS} shoots.` },
        },
      },
    ],
    client_reference_id: uid,
    metadata: { user_id: uid, credits: String(pack.credits), pack: pack.id },
    success_url: `${origin}/library?paid=1`,
    cancel_url: `${origin}/library`,
  });
  return Response.json({ url: session.url });
}
