import Stripe from "stripe";
let _s: Stripe | null = null;
export function stripe(): Stripe {
  if (!_s) _s = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: "2024-06-20" as any });
  return _s;
}
