import Stripe from "stripe";
import { applyLedger, db, getLocation, updateLocation, Location } from "./db";
import { stripe } from "./stripe";
import { centsToMicros, fmtUSD } from "./money";
import { ReadyMessage, listMessagesAfter, newestMessageId, pauseSubAccount, resumeSubAccount, dailyReport, readyConfigured } from "./ready";
import { costPlus, getProducts, unitPrice, Product } from "./products";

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
  await db().from("locations").update({ pause_enabled: true }).eq("id", locationId).eq("pause_enabled", false); // first top-up turns on prepaid pausing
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

  // 2) Pause / resume texting in Ready. Imported clients (pause_enabled=false) keep texting until their first top-up.
  if ((loc as any).pause_enabled === false && !loc.paused) return;
  // (Without a Ready ID yet, only the wallet's paused flag flips — handy for testing.)
  if (!loc.ready_sub_account_id) {
    if (!loc.paused && loc.balance_micros <= 0) await claim(loc.id, "paused", false, true);
    else if (loc.paused && loc.balance_micros > 0) await claim(loc.id, "paused", true, false);
    return;
  }
  // claim() flips the flag only if nobody else already did, so 50 webhooks at once pause/resume exactly once.
  if (!loc.paused && loc.balance_micros <= 0 && (await claim(loc.id, "paused", false, true))) {
    try {
      const state = await pauseSubAccount(loc.ready_sub_account_id);
      await updateLocation(loc.id, { pause_state: state } as any);
    } catch (e: any) {
      console.error("pause failed", loc.id, e);
      await updateLocation(loc.id, { ar_last_error: `Couldn't pause texting in Ready: ${e.message}`.slice(0, 200) });
    }
  } else if (loc.paused && loc.balance_micros > 0 && (await claim(loc.id, "paused", true, false))) {
    try {
      await resumeSubAccount(loc.ready_sub_account_id, loc.pause_state || null);
      await updateLocation(loc.id, { pause_state: null } as any);
    } catch (e: any) {
      console.error("resume failed", loc.id, e);
      await updateLocation(loc.id, { paused: true });   // try again on the next balance change
    }
  }
}

/** Flip a boolean column from `from` to `to` only if it is still `from`. True if this call won. */
async function claim(id: string, col: "paused" | "ar_in_flight", from: boolean, to: boolean) {
  const { data, error } = await db().from("locations").update({ [col]: to }).eq("id", id).eq(col, from).select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Charge ONE Ready message at this client's price. Safe to call twice (keyed by Ready's message id). */
export async function chargeMessage(loc: Location, m: ReadyMessage, products?: Record<string, Product>) {
  const list = products || (await getProducts());
  const unit = unitPrice(list, m.kind, loc);
  const price = m.kind === "mms" ? unit : unit * m.segments;
  const { data, error } = await db().rpc("charge_message", {
    p_location: loc.id, p_message: `ready:${m.id}`, p_segments: m.segments, p_is_mms: m.kind === "mms", p_cost: price,
    p_ready_cost: m.readyCostMicros, p_kind: m.kind, p_msg_at: m.at,
  });
  if (error) throw error;
  if (data === null) return { duplicate: true as const };
  if (m.peer) await db().from("usage_events").update({ peer: m.peer }).eq("message_id", `ready:${m.id}`); // for the client's usage log
  return { charged: price, balance: Number(data) };
}

/** Pull every new message for one client from Ready and charge it. Only one sync per client runs at a time. */
export async function syncClient(locationId: string) {
  const { data: claimed, error } = await db().rpc("claim_sync", { p_location: locationId });
  if (error) throw error;
  if (!claimed) return { queued: true };   // a sync is running; it will run once more when it finishes
  let charged = 0, released = false;
  const once = async () => {
    const loc = await getLocation(locationId);
    if (!loc?.ready_sub_account_id || !readyConfigured()) return;
    if (loc.last_msg_id == null) {            // first sync: start billing from now, never old history
      await updateLocation(loc.id, { last_msg_id: await newestMessageId(loc.ready_sub_account_id) } as any);
      return;
    }
    const products = await getProducts();
    const { messages, maxId } = await listMessagesAfter(loc.ready_sub_account_id, Number(loc.last_msg_id));
    for (const m of messages) { const r = await chargeMessage(loc, m, products); if (!("duplicate" in r)) charged++; }
    if (maxId > Number(loc.last_msg_id)) await updateLocation(loc.id, { last_msg_id: maxId } as any);
    if (messages.length) await afterBalanceChange(loc.id);
  };
  try {
    for (let round = 0; round < 5; round++) {
      await once();
      const { data: again } = await db().rpc("finish_sync", { p_location: locationId });
      if (!again) { released = true; break; }
    }
  } finally {
    if (!released) await db().from("locations").update({ sync_running: false, sync_again: false }).eq("id", locationId);
  }
  return { charged };
}

/**
 * Daily: charge what Ready billed for this client besides texts — list screening, and anything else
 * (local presence, iMessage, international, campaigns) — at Ready's cost plus your markup.
 */
export async function reconcileDay(loc: Location, day: string, products?: Record<string, Product>) {
  if (!loc.ready_sub_account_id || !readyConfigured()) return { skipped: true };
  const list = products || (await getProducts());
  const r = await dailyReport(loc.ready_sub_account_id, day);
  if (!r || !r.complete) return { notReady: true };
  const results: any = {};
  const screening = r.screeningCost || 0;
  if (screening > 0 && list.screening?.enabled) {
    const amt = costPlus(list.screening, screening);
    await applyLedger({ locationId: loc.id, kind: "usage", amountMicros: -amt, description: `List screening · ${day}`, ref: `screen:${loc.id}:${day}`, readyCostMicros: screening });
    results.screening = amt;
  }
  // Other = total usage − outbound SMS − screening − inbound/MMS we already charged per message that day.
  const { data: ev } = await db().from("usage_events").select("ready_cost_micros,kind")
    .eq("location_id", loc.id).gte("msg_at", `${day}T00:00:00Z`).lt("msg_at", `${day}T23:59:59.999Z`).in("kind", ["sms_in", "mms"]);
  const perMsg = (ev ?? []).reduce((a, e) => a + Number(e.ready_cost_micros || 0), 0);
  const other = Math.max(0, (r.totalCost || 0) - (r.smsCost || 0) - screening - perMsg);
  if (other >= 10_000 && list.other_usage?.enabled) {   // ignore rounding dust under 1¢
    const amt = costPlus(list.other_usage, other);
    await applyLedger({ locationId: loc.id, kind: "usage", amountMicros: -amt, description: `Other Ready usage · ${day}`, ref: `other:${loc.id}:${day}`, readyCostMicros: other });
    results.other = amt;
  }
  await updateLocation(loc.id, { last_reconciled: day } as any);
  if (results.screening || results.other) await afterBalanceChange(loc.id);
  return results;
}
