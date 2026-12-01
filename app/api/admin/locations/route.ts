import { randomBytes } from "crypto";
import { isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { stripe } from "@/lib/stripe";
import { applyLedger } from "@/lib/db";
import { walletUrl } from "@/lib/http";
import { addDefaultFees, chargeDueFees } from "@/lib/fees";
export const dynamic = "force-dynamic";

/** List clients (admin only). */
export async function GET(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const { data } = await db().from("locations")
    .select("id,name,access_key,ready_sub_account_id,balance_micros,paused,auto_recharge,price_sms_micros,card_last4,active")
    .order("created_at", { ascending: false });
  return Response.json((data ?? []).map((l) => ({ ...l, link: walletUrl(l.id, l.access_key) })));
}

/** Add a client: creates their Stripe customer + secret link. Optional: starting credit. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const b = await req.json();
  if (!b.locationId || !b.name) return Response.json({ error: "locationId and name are required" }, { status: 400 });

  const customer = await stripe().customers.create({ name: b.name, email: b.email || undefined, metadata: { ghlLocationId: b.locationId } });
  const key = randomBytes(18).toString("base64url");
  const { error } = await db().from("locations").insert({
    id: b.locationId, name: b.name, access_key: key,
    ready_sub_account_id: b.readySubAccountId || null,
    stripe_customer_id: customer.id,
    price_sms_micros: b.priceSmsMicros ?? Number(process.env.DEFAULT_PRICE_SMS_MICROS || 12000),
    price_mms_micros: b.priceMmsMicros ?? Number(process.env.DEFAULT_PRICE_MMS_MICROS || 60000),
    usage_cursor: new Date().toISOString(), // only bill usage from today forward
  });
  if (error) return Response.json({ error: error.message }, { status: 400 });

  if (Number(b.startingCreditDollars) > 0) {
    await applyLedger({ locationId: b.locationId, kind: "adjust", amountMicros: Math.round(Number(b.startingCreditDollars) * 1_000_000),
      description: `Welcome credit $${Number(b.startingCreditDollars).toFixed(2)}`, ref: `welcome:${b.locationId}` });
  }
  if (b.standardFees !== false) {
    await addDefaultFees(b.locationId);
    await chargeDueFees(b.locationId); // first month + one-time fees come out now
  }
  return Response.json({ ok: true, link: walletUrl(b.locationId, key) });
}
