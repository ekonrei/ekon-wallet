import { randomBytes } from "crypto";
import { applyLedger, db } from "./db";
import { stripe } from "./stripe";
import { addDefaultFees, chargeDueFees } from "./fees";

/** Create a client's wallet: Stripe customer, secret link key, optional starting credit and standard fees. */
export async function createClientWallet(o: {
  locationId: string; name: string; email?: string | null; readySubAccountId?: string | null;
  priceSmsMicros?: number | null; startingCreditDollars?: number; standardFees?: boolean; pauseEnabled?: boolean;
}) {
  const customer = await stripe().customers.create({ name: o.name, email: o.email || undefined, metadata: { ghlLocationId: o.locationId } });
  const key = randomBytes(18).toString("base64url");
  const { error } = await db().from("locations").insert({
    id: o.locationId, name: o.name, access_key: key,
    ready_sub_account_id: o.readySubAccountId || null,
    stripe_customer_id: customer.id,
    price_sms_micros: o.priceSmsMicros ?? null,       // null = use the price list
    price_mms_micros: null,
    last_msg_id: null,                                  // first sync starts billing from "now"
    pause_enabled: o.pauseEnabled !== false,
  });
  if (error) throw new Error(error.message);
  if (Number(o.startingCreditDollars) > 0) {
    await applyLedger({ locationId: o.locationId, kind: "adjust", amountMicros: Math.round(Number(o.startingCreditDollars) * 1_000_000),
      description: `Welcome credit $${Number(o.startingCreditDollars).toFixed(2)}`, ref: `welcome:${o.locationId}` });
  }
  if (o.standardFees !== false) {
    await addDefaultFees(o.locationId);
    await chargeDueFees(o.locationId); // first month + one-time fees come out now
  }
  return key;
}
