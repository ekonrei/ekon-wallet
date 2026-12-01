import Stripe from "stripe";
import { applyLedger, db, getLocation, updateLocation, Location } from "./db";
import { stripe } from "./stripe";
import { centsToMicros, fmtUSD } from "./money";
import { BillableMessage, listMessagesSince, getDailyLimit, setDailyLimit } from "./ready";

/** Credit a successful Stripe payment. Safe to call twice for the same PaymentIntent. */
export async function creditPayment(pi: Stripe.PaymentIntent) {
  const locationId = pi.metadata?.locationId;
  if (!locationId || pi.status !== "succeeded") return;
  const auto = pi.metadata?.kind === "auto_topup";
  const cents = pi.amount_received || pi.amount;
  await applyLedger({
    locationId,
    kind: auto ? "auto_topup" : "topup",
    amountMicros: centsToMicros(cents),
    description: auto ? `Auto-recharge ${fmtUSD(centsToMicros(cents))}` : `Added ${fmtUSD(centsToMicros(cents))}`,
    ref: pi.id,
  });
  if (auto) await updateLocation(locationId, { ar_in_flight: false, ar_last_error: null });
  // Save the card used, so the next top-up is one click.
  const pmId = typeof pi.payment_method === "string" ? pi.payment_method : (pi.payment_method as any)?.id;
  if (pmId) await savePaymentMethod(locationId, pmId);
  else console.warn("payment had no payment_method to save", pi.id);
  await afterBalanceChange(locationId);
}

/** Store a card as this client's default and show brand/last4 in the wallet. */
export async function savePaymentMethod(locationId: string, pmId: string) {
  const loc = await getLocation(locationId);
  if (!loc?.stripe_customer_id) return;
  const pm = await stripe().paymentMethods.retrieve(pmId);
  const owner = typeof pm.customer === "string" ? pm.customer : (pm.customer as any)?.id ?? null;
  if (owner !== loc.stripe_customer_id) {
    await stripe().paymentMethods.attach(pmId, { customer: loc.stripe_customer_id }); // throws with a clear reason if Stripe refuses
  }
  await stripe().customers.update(loc.stripe_customer_id, { invoice_settings: { default_payment_method: pmId } });
  // Cards show "Visa •••• 4242"; Stripe Link shows the email it's tied to.
  const brand = pm.type === "card" ? pm.card?.brand ?? "card" : pm.type;
  const last4 = pm.type === "card" ? pm.card?.last4 ?? null : (pm as any).link?.email ?? (pm as any).billing_details?.email ?? null;
  await updateLocation(locationId, { default_pm: pmId, card_brand: brand, card_last4: last4 });
}

/** Charge the saved card right now. Returns the PaymentIntent (succeeded, or needs action). */
export async function chargeSavedCard(loc: Location, cents: number, kind: "topup" | "auto_topup", idemKey: string) {
  return stripe().paymentIntents.create(
    {
      amount: cents,
      currency: "usd",
      customer: loc.stripe_customer_id!,
      payment_method: loc.default_pm!,
      off_session: true,
      confirm: true,
      description: kind === "auto_topup" ? "EKON CRM texting auto-recharge" : "EKON CRM texting credit",
      metadata: { locationId: loc.id, kind },
    },
    { idempotencyKey: idemKey }
  );
}

/** Runs after every balance change: pause at $0, resume when funded, auto-recharge when low. */
export async function afterBalanceChange(locationId: string) {
  let loc = await getLocation(locationId);
  if (!loc) return;

  // 1) Auto-recharge first, so a client with it on never pauses.
  if (loc.auto_recharge && loc.default_pm && !loc.ar_in_flight && loc.balance_micros < loc.ar_threshold_micros && (await claim(loc.id, "ar_in_flight", false, true))) {
    try {
      const pi = await chargeSavedCard(loc, loc.ar_amount_cents, "auto_topup", `ar:${loc.id}:${Math.floor(Date.now() / 60000)}`);
      if (pi.status === "succeeded") {
        await creditPayment(pi); // also clears ar_in_flight and re-runs this function
        return;
      }
      await updateLocation(loc.id, { ar_in_flight: false, ar_last_error: `Card needs action (${pi.status})` });
    } catch (e: any) {
      await updateLocation(loc.id, { ar_in_flight: false, ar_last_error: e?.message?.slice(0, 200) || "Auto-recharge failed" });
    }
    loc = (await getLocation(locationId))!;
  }

  // 2) Pause / resume texting in Ready. (Without a Ready ID yet, only the wallet's paused flag flips — handy for testing.)
  if (!loc.ready_sub_account_id) {
    if (!loc.paused && loc.balance_micros <= 0) await claim(loc.id, "paused", false, true);
    else if (loc.paused && loc.balance_micros > 0) await claim(loc.id, "paused", true, false);
    return;
  }
  // claim() flips the flag only if nobody else already did, so 50 webhooks at once pause/resume exactly once.
  if (!loc.paused && loc.balance_micros <= 0 && (await claim(loc.id, "paused", false, true))) {
    const current = await getDailyLimit(loc.ready_sub_account_id).catch(() => null);
    await setDailyLimit(loc.ready_sub_account_id, 0);
    await updateLocation(loc.id, { saved_daily_limit: current });
  } else if (loc.paused && loc.balance_micros > 0 && (await claim(loc.id, "paused", true, false))) {
    await setDailyLimit(loc.ready_sub_account_id, loc.saved_daily_limit ?? null);
  }
}

/** Flip a boolean column from `from` to `to` only if it is still `from`. True if this call won. */
async function claim(id: string, col: "paused" | "ar_in_flight", from: boolean, to: boolean) {
  const { data, error } = await db().from("locations").update({ [col]: to }).eq("id", id).eq(col, from).select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Charge ONE message right now (from a Ready webhook or the backup check). Safe to call twice. */
export async function chargeMessage(loc: Location, m: BillableMessage) {
  const cost = m.isMms ? loc.price_mms_micros : m.segments * loc.price_sms_micros;
  const { data, error } = await db().rpc("charge_message", {
    p_location: loc.id, p_message: m.id, p_segments: m.segments, p_is_mms: m.isMms, p_cost: cost,
  });
  if (error) throw error;
  if (data === null) return { duplicate: true };
  const bal = Number(data);
  // Only do the slower checks when something might need to happen.
  if (bal <= 0 || (loc.auto_recharge && bal < loc.ar_threshold_micros)) await afterBalanceChange(loc.id);
  return { charged: cost, balance: bal };
}

/** Backup check (cron): charge any message the webhook missed. Already-charged messages are skipped. */
export async function syncUsage(loc: Location) {
  if (!loc.ready_sub_account_id) return { skipped: true };
  const { messages, newCursor } = await listMessagesSince(loc.ready_sub_account_id, loc.usage_cursor);
  let caught = 0;
  for (const m of messages) {
    const r = await chargeMessage(loc, m);
    if (!("duplicate" in r)) caught++;
  }
  await updateLocation(loc.id, { usage_cursor: newCursor });
  return { checked: messages.length, caughtMissed: caught };
}
