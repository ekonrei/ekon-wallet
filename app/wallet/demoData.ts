// Sample data for the demo preview (/wallet?demo=1). Deterministic, so screenshots stay the same.
import type { Overview, Pricing, Txn, TxnPage, UsagePage, UsageRow } from "./data";

const PRICE = 12000; // 1.2¢
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const LABEL: Record<string, string> = { texting: "Texting", numbers: "Phone numbers", registration: "A2P registration", screening: "List screening", topup: "Top-up", auto: "Auto-recharge", credit: "Credit", other_usage: "Other usage", fees_other: "Other fees" };

type Ev = Txn & { kind?: { out: number; outSeg: number; inn: number; mms: number } };
let cache: { events: Ev[]; msgs: UsageRow[] } | null = null;

function build() {
  if (cache) return cache;
  seed = 7;
  const now = new Date(); now.setMinutes(0, 0, 0);
  const start = new Date(now.getTime() - 74 * 86400000); start.setHours(0, 0, 0, 0);
  const events: Ev[] = [];
  const msgs: UsageRow[] = [];
  let bal = 0, id = 1;
  const push = (at: Date, description: string, product: string, amount: number, extra: Partial<Ev> = {}) => {
    bal += amount;
    events.push({ id: id++, at: at.toISOString(), description, product, productLabel: LABEL[product], type: amount >= 0 ? "credit" : "charge", amount, balanceAfter: bal, receipt: product === "topup" || product === "auto", ...extra });
  };
  push(new Date(start.getTime() + 9 * 3600000), "Added $250.00", "topup", 250_000_000);
  push(new Date(start.getTime() + 9 * 3600000 + 60000), "A2P brand vetting", "registration", -79_000_000);
  for (let d = 0; d < 75; d++) {
    const day = new Date(start.getTime() + d * 86400000);
    if (day.getDate() === 1 || d === 0) {
      push(new Date(day.getTime() + 8 * 3600000), "A2P brand registration · monthly", "registration", -5_000_000);
      push(new Date(day.getTime() + 8 * 3600000 + 1000), "A2P campaign registration · monthly", "registration", -20_000_000);
    }
    if (d === 0 || day.getDate() === start.getDate()) push(new Date(day.getTime() + 10 * 3600000), "Phone number (317) 555-0142 · monthly", "numbers", -3_000_000);
    if (d === 16 || (d > 16 && day.getDate() === new Date(start.getTime() + 16 * 86400000).getDate())) push(new Date(day.getTime() + 10 * 3600000 + 2000), "Phone number (765) 555-0198 · monthly", "numbers", -3_000_000);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    const hours = weekend ? [11, 15] : [9, 10, 11, 13, 14, 16, 18];
    for (const h of hours) {
      const at = new Date(day.getTime() + h * 3600000 + 5 * 60000);
      if (at > now) continue;
      const out = Math.floor(40 + rnd() * (weekend ? 60 : 160)), outSeg = out + Math.floor(out * 0.12);
      const inn = Math.floor(out * (0.06 + rnd() * 0.06)), mms = rnd() < 0.08 ? 1 + Math.floor(rnd() * 3) : 0;
      const amount = -((outSeg + inn) * PRICE + mms * 60000);
      push(at, `Texting · ${(outSeg + inn).toLocaleString()} text segments${mms ? ` + ${mms} picture message${mms > 1 ? "s" : ""}` : ""}`, "texting", amount, { kind: { out, outSeg, inn, mms } });
      // a sample of individual messages for the usage log
      for (let i = 0; i < Math.min(12, out); i++) {
        const t = new Date(at.getTime() - Math.floor(rnd() * 55) * 60000);
        const r = rnd();
        const kind: UsageRow["kind"] = r < 0.82 ? "sms_out" : r < 0.97 ? "sms_in" : "mms";
        const segs = kind === "mms" ? 1 : rnd() < 0.12 ? 2 : 1;
        msgs.push({ id: `m${msgs.length}`, at: t.toISOString(), kind, peer: `+1${["317", "765", "463", "901", "314", "205"][Math.floor(rnd() * 6)]}555${String(1000 + Math.floor(rnd() * 8999))}`, segments: segs, amount: kind === "mms" ? 60000 : segs * PRICE });
      }
      if (bal < 20_000_000) push(new Date(at.getTime() + 60000), "Auto-recharge $100.00", "auto", 100_000_000);
    }
    if (d > 3 && rnd() < 0.3) push(new Date(day.getTime() + 23 * 3600000 + 59 * 60000), `List screening · ${day.toISOString().slice(0, 10)}`, "screening", -Math.round((0.4 + rnd() * 1.6) * 1_000_000));
    if (bal < 90_000_000 && d % 6 === 2) push(new Date(day.getTime() + 17 * 3600000), "Added $250.00", "topup", 250_000_000);
  }
  events.sort((a, b) => (a.at < b.at ? 1 : -1));
  msgs.sort((a, b) => (a.at < b.at ? 1 : -1));
  cache = { events, msgs };
  return cache;
}

const inRange = (iso: string, from: string, to: string) => iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;
const monthKey = (iso: string) => iso.slice(0, 7);

export function demoBalance() { return build().events[0].balanceAfter; }

export function demoOverview(month: string): Overview {
  const { events } = build();
  const prevMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1).toISOString().slice(0, 7);
  const cur = events.filter((e) => monthKey(e.at) === month), prev = events.filter((e) => monthKey(e.at) === prevMonth);
  const spent = (l: Ev[]) => l.filter((e) => e.amount < 0).reduce((a, e) => a - e.amount, 0);
  const s = spent(cur), sp = spent(prev);
  const isCurrent = month === new Date().toISOString().slice(0, 7);
  const elapsed = Date.now() - new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).getTime();
  const cutoff = new Date(new Date(Number(prevMonth.slice(0, 4)), Number(prevMonth.slice(5, 7)) - 1, 1).getTime() + elapsed).toISOString();
  const spTo = isCurrent ? spent(prev.filter((e) => e.at < cutoff)) : sp;
  const by: Record<string, number> = {};
  let out = 0, outSeg = 0, inn = 0, mms = 0;
  for (const e of cur) {
    if (e.amount >= 0) continue;
    by[e.product] = (by[e.product] || 0) - e.amount;
    if (e.kind) { out += e.kind.out; outSeg += e.kind.outSeg; inn += e.kind.inn; mms += e.kind.mms; }
  }
  const products = [
    { key: "sms_out", label: "Texts sent", amount: outSeg * PRICE, detail: `${out.toLocaleString()} texts · ${outSeg.toLocaleString()} segments` },
    { key: "sms_in", label: "Replies received", amount: inn * PRICE, detail: `${inn.toLocaleString()} texts` },
    { key: "mms", label: "Picture messages", amount: mms * 60000, detail: `${mms} sent` },
    ...Object.entries(by).filter(([k]) => k !== "texting").map(([k, v]) => ({ key: k, label: LABEL[k], amount: v })),
  ].filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  const n = new Date(y, m, 0).getDate();
  const daily = Array.from({ length: n }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, "0")}`;
    const de = cur.filter((e) => e.at.slice(0, 10) === date && e.amount < 0);
    return { date, texting: de.filter((e) => e.product === "texting").reduce((a, e) => a - e.amount, 0), fees: de.filter((e) => ["numbers", "registration", "fees_other"].includes(e.product)).reduce((a, e) => a - e.amount, 0), usage: de.filter((e) => ["screening", "other_usage"].includes(e.product)).reduce((a, e) => a - e.amount, 0) };
  });
  const week = events.filter((e) => e.product === "texting" && Date.now() - new Date(e.at).getTime() < 7 * 86400000).reduce((a, e) => a - e.amount, 0) / 7;
  return {
    month, prevMonth, balance: demoBalance(), spent: s, spentPrev: sp, changePct: spTo > 0 ? Math.round(((s - spTo) / spTo) * 100) : null,
    compareLabel: isCurrent ? "vs same time last month" : "vs previous month",
    added: cur.filter((e) => e.amount > 0).reduce((a, e) => a + e.amount, 0), daysLeft: week > 0 ? Math.floor(demoBalance() / week) : null,
    counts: { sent: out, sentSegments: outSeg, received: inn, mms }, products, daily, recent: events.slice(0, 6),
  };
}

export function demoTransactions(f: any): TxnPage {
  const q = (f.q || "").toLowerCase();
  const rows = build().events.filter((e) => inRange(e.at, f.from, f.to) && (f.type === "all" || !f.type || e.type === f.type) && (f.product === "all" || !f.product || e.product === f.product) && (!q || e.description.toLowerCase().includes(q)));
  const totals = rows.reduce((a, t) => (t.amount >= 0 ? { ...a, credits: a.credits + t.amount } : { ...a, charges: a.charges - t.amount }), { charges: 0, credits: 0 });
  const limit = Number(f.limit) || 25, page = Number(f.page) || 1;
  return { total: rows.length, totals, page, limit, rows: rows.slice((page - 1) * limit, page * limit).map(({ kind, ...t }) => t) };
}

export function demoUsage(f: any): UsagePage {
  const q = (f.q || "").replace(/\D/g, "");
  const rows = build().msgs.filter((m) => inRange(m.at, f.from, f.to) && (f.kind === "all" || !f.kind || m.kind === f.kind) && (!q || (m.peer || "").includes(q)));
  const limit = Number(f.limit) || 50, page = Number(f.page) || 1;
  return { total: rows.length, page, limit, rows: rows.slice((page - 1) * limit, page * limit) };
}

export function demoPricing(): Pricing {
  const next = (day: number) => { const d = new Date(); const t = new Date(d.getFullYear(), d.getMonth() + (d.getDate() >= day ? 1 : 0), day); return t.toISOString().slice(0, 10); };
  return {
    rates: [
      { label: "Text sent", price: "1.2¢", unit: "per segment" }, { label: "Reply received", price: "1.2¢", unit: "per segment" },
      { label: "Picture message", price: "6¢", unit: "per message" }, { label: "Phone number", price: "$3.00", unit: "per month" },
      { label: "A2P brand registration", price: "$5.00", unit: "per month" }, { label: "A2P campaign registration", price: "$20.00", unit: "per month" },
      { label: "Brand vetting", price: "$79.00", unit: "one time" }, { label: "List screening", price: "Based on usage", unit: "billed daily" },
    ],
    recurring: [
      { id: 1, name: "A2P brand registration", amount: 5_000_000, monthly: true, nextDue: next(1) },
      { id: 2, name: "A2P campaign registration", amount: 20_000_000, monthly: true, nextDue: next(1) },
      { id: 3, name: "Phone number (317) 555-0142", amount: 3_000_000, monthly: true, nextDue: next(17) },
      { id: 4, name: "Phone number (765) 555-0198", amount: 3_000_000, monthly: true, nextDue: next(3) },
    ],
  };
}
