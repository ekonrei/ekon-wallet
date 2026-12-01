import { json, requireLocation } from "@/lib/http";
import { usageLog, toCsv } from "@/lib/report";
import { rangeFromQuery } from "@/lib/range";
export const dynamic = "force-dynamic";

const KIND = { sms_out: "Sent", sms_in: "Received", mms: "Picture message" } as Record<string, string>;

export async function GET(req: Request) {
  const loc = await requireLocation(req);
  if (!loc) return json({ error: "Not allowed" }, 401);
  const sp = new URL(req.url).searchParams;
  const f = { ...rangeFromQuery(sp), kind: sp.get("kind") || "all", q: sp.get("q") || "", page: Number(sp.get("page")) || 1, limit: Number(sp.get("limit")) || 50 };
  if (sp.get("format") === "csv") {
    const r = await usageLog(loc, f, true);
    const csv = toCsv(["Date (UTC)", "Type", "Number", "Segments", "Charge"], r.rows.map((u: any) => [u.at, KIND[u.kind] || u.kind, u.peer || "", u.segments, (u.amount / 1e6).toFixed(4)]));
    return new Response(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="usage-${sp.get("from") || ""}-to-${sp.get("to") || ""}.csv"` } });
  }
  return json(await usageLog(loc, f));
}
