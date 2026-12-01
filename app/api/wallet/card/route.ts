import { json, requireLocation, walletUrl } from "@/lib/http";
import { stripe } from "@/lib/stripe";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const loc = await requireLocation(req, body);
  if (!loc) return json({ error: "Not allowed" }, 401);
  const session = await stripe().checkout.sessions.create({
    mode: "setup",
    customer: loc.stripe_customer_id!,
    currency: "usd",
    payment_method_types: ["card"],
    metadata: { locationId: loc.id, kind: "card" },
    setup_intent_data: { metadata: { locationId: loc.id } },
    success_url: walletUrl(loc.id, body.k, "&card=1"),
    cancel_url: walletUrl(loc.id, body.k),
  });
  return json({ redirect: session.url });
}
