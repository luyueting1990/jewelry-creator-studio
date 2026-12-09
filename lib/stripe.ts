import Stripe from "stripe";

/** Server-only Stripe client, or null until STRIPE_SECRET_KEY is set. */
export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  return key ? new Stripe(key) : null;
}
