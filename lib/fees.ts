import { applyLedger, db } from "./db";
import { afterBalanceChange } from "./wallet";

/**
 * Standard fees every new client gets. Edit amounts here, or per client on /admin.
 * Ready's cost today: brand $5/mo, campaign $20/mo, standard vetting $79 once.
 * Phone numbers are charged per number when bought on the Numbers page (NUMBER_PRICE_CENTS, default $3/mo).
 */
export const DEFAULT_FEES: { name: string; dollars: number; everyMonths: number | null }[] = [
  { name: "A2P brand registration", dollars: 5.0, everyMonths: 1 },
  { name: "A2P campaign registration", dollars: 20.0, everyMonths: 1 },
  { name: "A2P brand vetting", dollars: 79.0, everyMonths: null },
];

export async function addDefaultFees(locationId: string) {
  const rows = DEFAULT_FEES.map((f) => ({
    location_id: locationId, name: f.name, amount_micros: Math.round(f.dollars * 1_000_000), every_months: f.everyMonths,
  }));
  const { error } = await db().from("fees").insert(rows);
  if (error) throw error;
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
      description: label, ref: `fee:${f.id}:${f.next_due}`,
    });
    if (r !== null) { charged++; touched.add(f.location_id); }
    const patch = f.every_months ? { next_due: addMonths(f.next_due, f.every_months) } : { active: false };
    await db().from("fees").update(patch).eq("id", f.id);
  }
  for (const id of touched) await afterBalanceChange(id); // pause at $0 / auto-recharge
  return { charged };
}
