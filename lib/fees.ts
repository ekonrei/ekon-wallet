import { applyLedger, db } from "./db";
import { afterBalanceChange } from "./wallet";
import { getProducts } from "./products";

/** Add every price-list fee marked "every new client" (A2P brand, campaign, vetting by default). */
export async function addDefaultFees(locationId: string) {
  const products = await getProducts();
  const rows = Object.values(products)
    .filter((p) => p.enabled && p.auto_add && (p.billing === "monthly" || p.billing === "one_time"))
    .map((p) => ({
      location_id: locationId, name: p.name, product_key: p.key,
      amount_micros: p.price_micros, ready_cost_micros: p.ready_cost_micros,
      every_months: p.billing === "monthly" ? 1 : null,
    }));
  if (!rows.length) return;
  const { error } = await db().from("fees").insert(rows);
  if (error) throw error;
}

/** Add one fee from the price list (e.g. Enhanced vetting, iMessage line) to a client. */
export async function addProductFee(locationId: string, productKey: string, label?: string) {
  const p = (await getProducts())[productKey];
  if (!p || (p.billing !== "monthly" && p.billing !== "one_time")) throw new Error("That item isn't a monthly or one-time fee.");
  const { data, error } = await db().from("fees").insert({
    location_id: locationId, name: label || p.name, product_key: p.key,
    amount_micros: p.price_micros, ready_cost_micros: p.ready_cost_micros, every_months: p.billing === "monthly" ? 1 : null,
  }).select("id").single();
  if (error) throw error;
  return data.id as number;
}

const addMonths = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z");
  const day = x.getUTCDate();
  x.setUTCMonth(x.getUTCMonth() + n);
  if (x.getUTCDate() < day) x.setUTCDate(0); // Jan 31 + 1 month → Feb 28/29
  return x.toISOString().slice(0, 10);
};

/** Charge every fee that's due (daily). Each fee+date is charged once, even if this runs twice. */
export async function chargeDueFees(onlyLocation?: string) {
  const today = new Date().toISOString().slice(0, 10);
  let q = db().from("fees").select("*").eq("active", true).lte("next_due", today);
  if (onlyLocation) q = q.eq("location_id", onlyLocation);
  const { data, error } = await q;
  if (error) throw error;

  const touched = new Set<string>();
  let charged = 0;
  for (const f of data ?? []) {
    const label = f.every_months ? `${f.name} · monthly` : f.name;
    const r = await applyLedger({
      locationId: f.location_id, kind: "fee", amountMicros: -Number(f.amount_micros),
      description: label, ref: `fee:${f.id}:${f.next_due}`, readyCostMicros: Number(f.ready_cost_micros || 0),
    });
    if (r !== null) { charged++; touched.add(f.location_id); }
    const patch = f.every_months ? { next_due: addMonths(f.next_due, f.every_months) } : { active: false };
    await db().from("fees").update(patch).eq("id", f.id);
  }
  for (const id of touched) await afterBalanceChange(id); // pause at $0 / auto-recharge
  return { charged };
}
