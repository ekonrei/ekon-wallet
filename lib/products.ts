import { db, Location } from "./db";

export type Product = {
  key: string; name: string; category: string; unit: string;
  billing: "per_unit" | "monthly" | "one_time" | "cost_plus";
  ready_cost_micros: number; price_micros: number; markup_pct: number;
  enabled: boolean; auto_add: boolean; sort: number; note: string | null;
};

/** The admin price list (always read fresh: prices can change any minute). */
export async function getProducts(): Promise<Record<string, Product>> {
  const { data, error } = await db().from("products").select("*").order("sort");
  if (error) throw error;
  const out: Record<string, Product> = {};
  for (const p of data ?? []) out[p.key] = { ...p, ready_cost_micros: Number(p.ready_cost_micros), price_micros: Number(p.price_micros), markup_pct: Number(p.markup_pct) };
  return out;
}

/** What this client pays per unit: their own override if set, else the price list. 0 if the product is off. */
export function unitPrice(products: Record<string, Product>, key: "sms_out" | "sms_in" | "mms", loc?: Pick<Location, "price_sms_micros" | "price_mms_micros"> | null) {
  const p = products[key];
  if (!p || !p.enabled) return 0;
  if (key === "mms" && loc?.price_mms_micros != null) return Number(loc.price_mms_micros);
  if (key !== "mms" && loc?.price_sms_micros != null) {
    // A per-client text price applies to sent texts; received texts follow it only if the list charges for replies.
    return key === "sms_in" && p.price_micros === 0 ? 0 : Number(loc.price_sms_micros);
  }
  return p.price_micros;
}

export const costPlus = (p: Product | undefined, readyCostMicros: number) =>
  !p || !p.enabled ? 0 : Math.round(readyCostMicros * (1 + Number(p.markup_pct) / 100));
