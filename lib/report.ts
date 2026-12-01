import { db, Location } from "./db";
import { getProducts, unitPrice } from "./products";
import { stripe } from "./stripe";

/** Client-facing product groups (like HighLevel's product filter). */
export const PRODUCT_LABELS: Record<string, string> = {
  texting: "Texting", numbers: "Phone numbers", registration: "A2P registration", imessage: "iMessage",
  screening: "List screening", other_usage: "Other usage", fees_other: "Other fees",
  topup: "Top-up", auto: "Auto-recharge", credit: "Credit", refund: "Refund",
};
const REG = new Set(["brand_registration", "campaign_registration", "standard_vetting", "enhanced_vetting", "priority_filing"]);

type LedgerRow = { id: number; created_at: string; kind: string; amount_micros: number; balance_after: number; description: string; ref: string | null; segments: number | null; mms: number | null };

async function feeProductMap(locationId: string) {
  const { data } = await db().from("fees").select("id,product_key").eq("location_id", locationId);
  return new Map((data ?? []).map((f) => [String(f.id), f.product_key as string | null]));
}

function classify(r: LedgerRow, fees: Map<string, string | null>) {
  if (r.kind === "topup") return "topup";
  if (r.kind === "auto_topup") return "auto";
  if (r.kind === "adjust") return Number(r.amount_micros) >= 0 ? "credit" : "fees_other";
  if (r.kind === "refund") return "refund";
  const ref = r.ref || "";
  if (r.kind === "usage") return ref.startsWith("screen:") ? "screening" : ref.startsWith("other:") ? "other_usage" : "texting";
  if (r.kind === "fee") {
    const pk = fees.get(ref.match(/^fee:(\d+):/)?.[1] || "") || null;
    return pk === "phone_number" ? "numbers" : pk && REG.has(pk) ? "registration" : pk === "imessage_line" ? "imessage" : "fees_other";
  }
  return "fees_other";
}

/** All ledger rows for a client in a date range, newest first (paged from the database). */
async function ledgerRange(locationId: string, fromIso: string, toIso: string, max = 20000): Promise<LedgerRow[]> {
  const out: LedgerRow[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await db().from("ledger").select("id,created_at,kind,amount_micros,balance_after,description,ref,segments,mms")
      .eq("location_id", locationId).gte("created_at", fromIso).lt("created_at", toIso)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as any));
    if (!data || data.length < 1000) break;
  }
  return out.map((r) => ({ ...r, amount_micros: Number(r.amount_micros), balance_after: Number(r.balance_after) }));
}

const monthRange = (month: string) => {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
};

async function usageByKind(locationId: string, from: Date, to: Date) {
  const { data, error } = await db().rpc("usage_summary", { p_location: locationId, p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) return null; // v3 SQL not run yet: overview still works, without the sent/received split
  const out: Record<string, { messages: number; segments: number; amount: number }> = {};
  for (const r of data ?? []) out[r.kind] = { messages: Number(r.messages), segments: Number(r.segments), amount: Number(r.amount) };
  return out;
}

/** Overview: this month vs last, daily spend by group, top products, counts, recent activity. */
export async function overview(loc: Location, month: string) {
  const cur = monthRange(month);
  const prevMonth = new Date(Date.UTC(cur.from.getUTCFullYear(), cur.from.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const prev = monthRange(prevMonth);
  const fees = await feeProductMap(loc.id);
  const [rowsCur, rowsPrev, byKind, recent] = await Promise.all([
    ledgerRange(loc.id, cur.from.toISOString(), cur.to.toISOString()),
    ledgerRange(loc.id, prev.from.toISOString(), prev.to.toISOString()),
    usageByKind(loc.id, cur.from, cur.to),
    db().from("ledger").select("id,created_at,kind,amount_micros,balance_after,description,ref,segments,mms").eq("location_id", loc.id).order("created_at", { ascending: false }).limit(6),
  ]);

  const spent = (rows: LedgerRow[]) => rows.filter((r) => r.amount_micros < 0).reduce((a, r) => a - r.amount_micros, 0);
  const spentCur = spent(rowsCur), spentPrev = spent(rowsPrev);
  // For the current month, compare against the same days of last month (not the whole month).
  const isCurrent = month === new Date().toISOString().slice(0, 7);
  const cutoff = new Date(prev.from.getTime() + (Date.now() - cur.from.getTime())).toISOString();
  const spentPrevToDate = isCurrent ? spent(rowsPrev.filter((r) => r.created_at < cutoff)) : spentPrev;
  const added = rowsCur.filter((r) => r.amount_micros > 0).reduce((a, r) => a + r.amount_micros, 0);

  const byProduct: Record<string, number> = {};
  const days: Record<string, { texting: number; fees: number; usage: number }> = {};
  const nDays = Math.round((cur.to.getTime() - cur.from.getTime()) / 86400000);
  for (let i = 0; i < nDays; i++) days[new Date(cur.from.getTime() + i * 86400000).toISOString().slice(0, 10)] = { texting: 0, fees: 0, usage: 0 };
  for (const r of rowsCur) {
    if (r.amount_micros >= 0) continue;
    const p = classify(r, fees), amt = -r.amount_micros;
    byProduct[p] = (byProduct[p] || 0) + amt;
    const d = days[r.created_at.slice(0, 10)];
    if (d) { if (p === "texting") d.texting += amt; else if (p === "screening" || p === "other_usage") d.usage += amt; else d.fees += amt; }
  }
  // Split texting into sent / received / picture messages when the summary function is available.
  const products: { key: string; label: string; amount: number; detail?: string }[] = [];
  if (byKind && byProduct.texting) {
    const k = (x: string) => byKind[x] || { messages: 0, segments: 0, amount: 0 };
    const out = k("sms_out"), inn = k("sms_in"), mms = k("mms");
    if (out.amount) products.push({ key: "sms_out", label: "Texts sent", amount: out.amount, detail: `${out.messages.toLocaleString()} texts · ${out.segments.toLocaleString()} segments` });
    if (inn.amount) products.push({ key: "sms_in", label: "Replies received", amount: inn.amount, detail: `${inn.messages.toLocaleString()} texts · ${inn.segments.toLocaleString()} segments` });
    if (mms.amount) products.push({ key: "mms", label: "Picture messages", amount: mms.amount, detail: `${mms.messages.toLocaleString()} sent` });
    const rest = byProduct.texting - out.amount - inn.amount - mms.amount;
    if (rest > 0) products.push({ key: "texting", label: "Texting", amount: rest });
  } else if (byProduct.texting) products.push({ key: "texting", label: "Texting", amount: byProduct.texting });
  for (const [p, amt] of Object.entries(byProduct)) if (p !== "texting") products.push({ key: p, label: PRODUCT_LABELS[p] || p, amount: amt });
  products.sort((a, b) => b.amount - a.amount);

  const k = (x: string) => byKind?.[x] || { messages: 0, segments: 0, amount: 0 };
  // pace: last 7 days of spending
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const last7 = (await ledgerRange(loc.id, weekAgo, new Date(Date.now() + 60000).toISOString())).filter((r) => r.amount_micros < 0 && classify(r, fees) === "texting").reduce((a, r) => a - r.amount_micros, 0);
  const perDay = last7 / 7;

  return {
    month, prevMonth, balance: Number(loc.balance_micros),
    spent: spentCur, spentPrev, changePct: spentPrevToDate > 0 ? Math.round(((spentCur - spentPrevToDate) / spentPrevToDate) * 100) : null,
    compareLabel: isCurrent ? "vs same time last month" : "vs previous month",
    added, daysLeft: perDay > 0 ? Math.floor(Number(loc.balance_micros) / perDay) : null,
    counts: { sent: k("sms_out").messages, sentSegments: k("sms_out").segments, received: k("sms_in").messages, mms: k("mms").messages },
    products,
    daily: Object.entries(days).map(([date, v]) => ({ date, ...v })),
    recent: ((recent.data ?? []) as any[]).map((r) => toTxn({ ...r, amount_micros: Number(r.amount_micros), balance_after: Number(r.balance_after) }, fees)),
  };
}

function toTxn(r: LedgerRow, fees: Map<string, string | null>) {
  const product = classify(r, fees);
  return {
    id: r.id, at: r.created_at, description: r.description, product, productLabel: PRODUCT_LABELS[product] || product,
    type: r.amount_micros >= 0 ? "credit" : "charge", amount: r.amount_micros, balanceAfter: r.balance_after,
    receipt: (r.kind === "topup" || r.kind === "auto_topup") && String(r.ref || "").startsWith("pi_"),
  };
}

export type TxnFilters = { from: string; to: string; type?: string; product?: string; q?: string; page?: number; limit?: number };

/** Transactions with HighLevel-style filters. Returns one page plus totals for everything that matches. */
export async function transactions(loc: Location, f: TxnFilters, all = false) {
  const fees = await feeProductMap(loc.id);
  const rows = (await ledgerRange(loc.id, f.from, f.to)).map((r) => toTxn(r, fees));
  const q = (f.q || "").trim().toLowerCase();
  const filtered = rows.filter((t) =>
    (!f.type || f.type === "all" || t.type === f.type) &&
    (!f.product || f.product === "all" || t.product === f.product) &&
    (!q || t.description.toLowerCase().includes(q) || t.productLabel.toLowerCase().includes(q)));
  const totals = filtered.reduce((a, t) => (t.amount >= 0 ? { ...a, credits: a.credits + t.amount } : { ...a, charges: a.charges - t.amount }), { charges: 0, credits: 0 });
  const limit = Math.min(200, Math.max(10, Number(f.limit) || 25)), page = Math.max(1, Number(f.page) || 1);
  return { total: filtered.length, totals, page, limit, rows: all ? filtered : filtered.slice((page - 1) * limit, page * limit) };
}

export type UsageFilters = { from: string; to: string; kind?: string; q?: string; page?: number; limit?: number };

/** Message-by-message log (like HighLevel's detailed transactions). */
export async function usageLog(loc: Location, f: UsageFilters, all = false) {
  const limit = all ? 10000 : Math.min(200, Math.max(10, Number(f.limit) || 50)), page = all ? 1 : Math.max(1, Number(f.page) || 1);
  const build = (cols: string, withPeer: boolean) => {
    let q = db().from("usage_events").select(cols, { count: "exact" }).eq("location_id", loc.id).gte("msg_at", f.from).lt("msg_at", f.to);
    if (f.kind && f.kind !== "all") q = q.eq("kind", f.kind);
    if (withPeer && f.q?.trim()) q = q.ilike("peer", `%${f.q.trim().replace(/[^\d+]/g, "")}%`);
    return q.order("msg_at", { ascending: false }).range((page - 1) * limit, page * limit - 1);
  };
  let res: any = await build("message_id,kind,segments,cost_micros,msg_at,peer", true);
  if (res.error) res = await build("message_id,kind,segments,cost_micros,msg_at", false); // before v3 SQL (no number column yet)
  if (res.error) throw res.error;
  const rows = (res.data ?? []).map((u: any) => ({
    id: u.message_id, at: u.msg_at, kind: u.kind || "sms_out", peer: u.peer || null, segments: Number(u.segments || 1), amount: Number(u.cost_micros),
  }));
  return { total: res.count ?? rows.length, page, limit, rows };
}

/** The client's rates and their recurring charges. */
export async function clientPricing(loc: Location) {
  const products = await getProducts();
  const rates: { label: string; price: string; unit: string }[] = [];
  const money = (m: number) => (m < 1_000_000 ? `${(m / 10_000).toFixed(m % 10_000 ? 2 : 1).replace(/\.0$/, "")}¢` : `$${(m / 1e6).toFixed(2)}`);
  const add = (key: string, label: string, unit: string, micros?: number) => {
    const p = products[key]; if (!p || !p.enabled) return;
    const m = micros ?? p.price_micros;
    rates.push({ label, unit, price: m === 0 ? "Free" : money(m) });
  };
  add("sms_out", "Text sent", "per segment", unitPrice(products, "sms_out", loc));
  add("sms_in", "Reply received", "per segment", unitPrice(products, "sms_in", loc));
  add("mms", "Picture message", "per message", unitPrice(products, "mms", loc));
  add("phone_number", "Phone number", "per month");
  add("brand_registration", "A2P brand registration", "per month");
  add("campaign_registration", "A2P campaign registration", "per month");
  add("standard_vetting", "Brand vetting", "one time");
  add("imessage_line", "iMessage line", "per month");
  for (const key of ["screening", "other_usage"]) if (products[key]?.enabled) rates.push({ label: products[key].name.replace(/ \(.*\)$/, ""), unit: "billed daily", price: "Based on usage" });

  const { data: fees } = await db().from("fees").select("id,name,amount_micros,every_months,next_due,active").eq("location_id", loc.id).eq("active", true).order("next_due");
  return {
    rates,
    recurring: (fees ?? []).map((f) => ({ id: f.id, name: f.name, amount: Number(f.amount_micros), monthly: !!f.every_months, nextDue: f.next_due })),
  };
}

/** Stripe receipt link for a top-up (only the client's own top-ups). */
export async function receiptUrl(loc: Location, ledgerId: number) {
  const { data } = await db().from("ledger").select("kind,ref").eq("id", ledgerId).eq("location_id", loc.id).maybeSingle();
  if (!data || !["topup", "auto_topup"].includes(data.kind) || !String(data.ref || "").startsWith("pi_")) return null;
  const pi = await stripe().paymentIntents.retrieve(String(data.ref), { expand: ["latest_charge"] });
  return (pi.latest_charge as any)?.receipt_url || null;
}

export function toCsv(header: string[], rows: (string | number | null)[][]) {
  const esc = (v: any) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}
