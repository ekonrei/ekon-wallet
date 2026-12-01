import { isCron } from "@/lib/auth";
import { db, Location } from "@/lib/db";
import { syncUsage } from "@/lib/wallet";
import { chargeDueFees } from "@/lib/fees";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Scheduled (vercel.json): charges monthly/one-time fees that are due, and any message whose webhook was missed. Nothing is charged twice. */
export async function GET(req: Request) {
  if (!isCron(req)) return new Response("Not allowed", { status: 401 });
  const { data } = await db().from("locations").select("*").eq("active", true).not("ready_sub_account_id", "is", null);
  const results: any[] = [];
  for (const loc of (data ?? []) as Location[]) {
    try { results.push({ id: loc.id, ...(await syncUsage(loc)) }); }
    catch (e: any) { results.push({ id: loc.id, error: e.message }); }
  }
  const fees = await chargeDueFees().catch((e) => ({ error: e.message }));
  return Response.json({ ran: results.length, results, fees });
}
