import { json, requireLocation } from "@/lib/http";
import { transactions, toCsv } from "@/lib/report";
import { rangeFromQuery } from "@/lib/range";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const loc = await requireLocation(req);
  if (!loc) return json({ error: "Not allowed" }, 401);
  const sp = new URL(req.url).searchParams;
  const f = { ...rangeFromQuery(sp), type: sp.get("type") || "all", product: sp.get("product") || "all", q: sp.get("q") || "", page: Number(sp.get("page")) || 1, limit: Number(sp.get("limit")) || 25 };
  if (sp.get("format") === "csv") {
    const r = await transactions(loc, f, true);
    const csv = toCsv(["Date (UTC)", "Description", "Product", "Type", "Amount", "Balance after"],
      r.rows.map((t) => [t.at, t.description, t.productLabel, t.type === "credit" ? "Credit" : "Charge", (t.amount / 1e6).toFixed(4), (t.balanceAfter / 1e6).toFixed(2)]));
    return new Response(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="transactions-${sp.get("from") || ""}-to-${sp.get("to") || ""}.csv"` } });
  }
  return json(await transactions(loc, f));
}
