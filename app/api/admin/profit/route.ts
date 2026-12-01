import { isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
export const dynamic = "force-dynamic";

/** Per client, for a month: what you charged (texts, usage, fees) vs what Ready charged you. */
export async function GET(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const month = new URL(req.url).searchParams.get("month") || new Date().toISOString().slice(0, 7);
  const start = `${month}-01T00:00:00Z`;
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString();
  const { data: locs } = await db().from("locations").select("id,name,balance_micros");
  const rows = new Map((locs ?? []).map((l) => [l.id, { id: l.id, name: l.name, balance: Number(l.balance_micros), texts: 0, textsCost: 0, fees: 0, feesCost: 0, other: 0, otherCost: 0, topups: 0 }]));
  let from = 0;
  for (;;) {
    const { data, error } = await db().from("ledger").select("location_id,kind,amount_micros,ready_cost_micros,ref")
      .gte("created_at", start).lt("created_at", end).range(from, from + 999);
    if (error) return Response.json({ error: error.message }, { status: 400 });
    for (const r of data ?? []) {
      const row = rows.get(r.location_id); if (!row) continue;
      const amt = -Number(r.amount_micros), cost = Number(r.ready_cost_micros || 0);
      if (r.kind === "usage" && String(r.ref || "").startsWith("usage:")) { row.texts += amt; row.textsCost += cost; }
      else if (r.kind === "usage") { row.other += amt; row.otherCost += cost; }
      else if (r.kind === "fee") { row.fees += amt; row.feesCost += cost; }
      else if (r.kind === "topup" || r.kind === "auto_topup") row.topups += -amt;
    }
    if (!data || data.length < 1000) break;
    from += 1000;
  }
  const clients = [...rows.values()].map((r) => {
    const charged = r.texts + r.fees + r.other, cost = r.textsCost + r.feesCost + r.otherCost;
    return { ...r, charged, cost, profit: charged - cost };
  }).sort((a, b) => b.charged - a.charged);
  const total = clients.reduce((t, c) => ({ charged: t.charged + c.charged, cost: t.cost + c.cost, profit: t.profit + c.profit, topups: t.topups + c.topups }), { charged: 0, cost: 0, profit: 0, topups: 0 });
  return Response.json({ month, clients, total });
}
