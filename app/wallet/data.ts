// Data for the wallet tabs: from the API when live, from generated sample data in demo mode.
export type Txn = { id: number | string; at: string; description: string; product: string; productLabel: string; type: "credit" | "charge"; amount: number; balanceAfter: number; receipt?: boolean };
export type Overview = {
  month: string; prevMonth: string; balance: number; spent: number; spentPrev: number; changePct: number | null; compareLabel?: string; added: number; daysLeft: number | null;
  counts: { sent: number; sentSegments: number; received: number; mms: number };
  products: { key: string; label: string; amount: number; detail?: string }[];
  daily: { date: string; texting: number; fees: number; usage: number }[];
  recent: Txn[];
};
export type TxnPage = { total: number; totals: { charges: number; credits: number }; page: number; limit: number; rows: Txn[] };
export type UsageRow = { id: string; at: string; kind: "sms_out" | "sms_in" | "mms"; peer: string | null; segments: number; amount: number };
export type UsagePage = { total: number; page: number; limit: number; rows: UsageRow[] };
export type Pricing = { rates: { label: string; price: string; unit: string }[]; recurring: { id: number; name: string; amount: number; monthly: boolean; nextDue: string }[] };

export const PRODUCTS: [string, string][] = [
  ["all", "All products"], ["texting", "Texting"], ["numbers", "Phone numbers"], ["registration", "A2P registration"],
  ["screening", "List screening"], ["other_usage", "Other usage"], ["fees_other", "Other fees"],
  ["topup", "Top-ups"], ["auto", "Auto-recharge"], ["credit", "Credits"],
];

export type Range = { from: string; to: string };
const tz = () => new Date().getTimezoneOffset();
const qsOf = (params: Record<string, any>) =>
  new URLSearchParams(Object.entries({ ...params, tz: tz() } as Record<string, any>).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)] as [string, string]));

export function makeApi(auth: { loc: string; k: string } | undefined, demo: boolean) {
  const base = auth ? `loc=${encodeURIComponent(auth.loc)}&k=${encodeURIComponent(auth.k)}` : "";
  const get = async (path: string, params: Record<string, any>) => {
    const qs = qsOf(params);
    const r = await fetch(`${path}?${base}&${qs}`, { cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Couldn't load this. Try again.");
    return d;
  };
  const csvUrl = (path: string, params: Record<string, any>) =>
    `${path}?${base}&${qsOf({ ...params, format: "csv" })}`;

  if (demo) {
    // lazy-load the sample data generator only in demo mode
    return {
      demo: true,
      overview: async (month: string): Promise<Overview> => (await import("./demoData")).demoOverview(month),
      transactions: async (f: any): Promise<TxnPage> => (await import("./demoData")).demoTransactions(f),
      usage: async (f: any): Promise<UsagePage> => (await import("./demoData")).demoUsage(f),
      pricing: async (): Promise<Pricing> => (await import("./demoData")).demoPricing(),
      txnCsv: (_f: any) => "#", usageCsv: (_f: any) => "#", receipt: (_id: any) => "#",
    };
  }
  return {
    demo: false,
    overview: (month: string): Promise<Overview> => get("/api/wallet/overview", { month }),
    transactions: (f: any): Promise<TxnPage> => get("/api/wallet/transactions", f),
    usage: (f: any): Promise<UsagePage> => get("/api/wallet/usage", f),
    pricing: (): Promise<Pricing> => get("/api/wallet/pricing", {}),
    txnCsv: (f: any) => csvUrl("/api/wallet/transactions", f),
    usageCsv: (f: any) => csvUrl("/api/wallet/usage", f),
    receipt: (id: any) => `/api/wallet/receipt?${base}&id=${id}`,
  };
}
export type Api = ReturnType<typeof makeApi>;

// ---------- formatting ----------
export const usd = (m: number, dp = 2) => (m < 0 ? "-$" : "$") + (Math.abs(m) / 1e6).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const fmtWhen = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const fmtPhone = (p: string | null) => {
  if (!p) return "-";
  const d = p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p;
};

/** Date presets like HighLevel's filters. */
export function preset(name: string): Range {
  const now = new Date(), t = ymd(now);
  const back = (n: number) => ymd(new Date(now.getTime() - n * 86400000));
  if (name === "today") return { from: t, to: t };
  if (name === "7d") return { from: back(6), to: t };
  if (name === "30d") return { from: back(29), to: t };
  if (name === "90d") return { from: back(89), to: t };
  if (name === "month") return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: t };
  if (name === "lastmonth") return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) };
  if (name === "year") return { from: ymd(new Date(now.getFullYear(), 0, 1)), to: t };
  return { from: back(29), to: t };
}
export const PRESETS: [string, string][] = [["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["month", "This month"], ["lastmonth", "Last month"], ["90d", "Last 90 days"], ["year", "This year"], ["custom", "Custom range"]];
