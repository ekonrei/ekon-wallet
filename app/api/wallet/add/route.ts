import { json, requireLocation, walletUrl } from "@/lib/http";
import { stripe } from "@/lib/stripe";
import { chargeSavedCard, creditPayment } from "@/lib/wallet";
import { getLocation } from "@/lib/db";
import { buildView } from "@/lib/view";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const loc = await requireLocation(req, body);
  if (!loc) return json({ error: "Not allowed" }, 401);

  const cents = Math.round(Number(body.dollars) * 100);
  const min = Number(process.env.MIN_TOPUP_CENTS || 2500);
  if (!Number.isFinite(cents) || cents < min) return json({ error: `Minimum top-up is $${min / 100}` }, 400);
  if (cents > 1_000_000) return json({ error: "Maximum top-up is $10,000" }, 400);

  // Saved card → charge it now.
  if (loc.default_pm) {
    try {
      const pi = await chargeSavedCard(loc, cents, "topup", `topup:${loc.id}:${body.nonce || Date.now()}`);
      if (pi.status === "succeeded") {
        await creditPayment(pi);
        return json({ ok: true, view: await buildView((await getLocation(loc.id))!) });
      }
    } catch (e: any) {
      // Declined or needs 3-D Secure → fall through to Checkout so they can fix it.
      if (e?.code && e.code !== "authentication_required" && e.code !== "card_declined") {
        return json({ error: e.message }, 400);
      }
    }
  }

  // No card yet (or it needs attention) → Stripe Checkout, saving the card for next time.
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    customer: loc.stripe_customer_id!,
    payment_method_types: ["card"], // cards only: reusable for auto-recharge, settle instantly
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: cents, product_data: { name: "EKON CRM texting credit" } } }],
    payment_intent_data: { setup_future_usage: "off_session", metadata: { locationId: loc.id, kind: "topup" } },
    metadata: { locationId: loc.id, kind: "topup" },
    success_url: walletUrl(loc.id, body.k, "&paid=1"),
    cancel_url: walletUrl(loc.id, body.k),
  });
  return json({ redirect: session.url });
}
