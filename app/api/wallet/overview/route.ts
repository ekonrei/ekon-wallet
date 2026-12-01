import { json, requireLocation } from "@/lib/http";
import { overview } from "@/lib/report";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const loc = await requireLocation(req);
  if (!loc) return json({ error: "Not allowed" }, 401);
  const m = new URL(req.url).searchParams.get("month");
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : new Date().toISOString().slice(0, 7);
  return json(await overview(loc, month));
}
