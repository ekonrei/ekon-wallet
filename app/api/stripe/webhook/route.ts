import Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { creditPayment, savePaymentMethod } from "@/lib/wallet";
import { updateLocation } from "@/lib/db";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(raw, req.headers.get("stripe-signature")!, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (e: any) {
    return new Response(`Bad signature: ${e.message}`, { status: 400 });
  }

  try {
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object as Stripe.Checkout.Session;
      if (s.mode === "payment" && s.payment_intent) {
        await creditPayment(await stripe().paymentIntents.retrieve(String(s.payment_intent)));
      } else if (s.mode === "setup" && s.setup_intent && s.metadata?.locationId) {
        const si = await stripe().setupIntents.retrieve(String(s.setup_intent));
        if (si.payment_method) await savePaymentMethod(s.metadata.locationId, String(si.payment_method));
      }
      break;
    }
    case "payment_intent.succeeded":
      await creditPayment(event.data.object as Stripe.PaymentIntent); // idempotent
      break;
    case "payment_intent.payment_failed": {
      const pi = event.data.object as Stripe.PaymentIntent;
      if (pi.metadata?.kind === "auto_topup" && pi.metadata.locationId) {
        await updateLocation(pi.metadata.locationId, {
          ar_in_flight: false,
          ar_last_error: pi.last_payment_error?.message?.slice(0, 200) || "Card declined",
        });
      }
      break;
    }
  }
  } catch (e: any) {
    console.error("stripe webhook error", event.type, e);
    // Shown in Stripe → Webhooks → Event deliveries, so problems are easy to read.
    return new Response(`Error handling ${event.type}: ${e?.message || e}`, { status: 500 });
  }
  return new Response("ok");
}
