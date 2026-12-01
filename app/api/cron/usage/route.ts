import { isCron } from "@/lib/auth";
import { db, Location } from "@/lib/db";
import { reconcileDay, syncClient } from "@/lib/wallet";
import { chargeDueFees } from "@/lib/fees";
import { getProducts } from "@/lib/products";
import { importFromReady } from "@/lib/importer";
import { readyConfigured } from "@/lib/ready";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Daily job (vercel.json). In order:
 * 1) add any new Ready clients (if AUTO_IMPORT=1), 2) catch any texts a webhook missed,
 * 3) charge yesterday's list screening + other Ready usage at cost + markup, 4) charge fees that are due.
 * Nothing is ever charged twice.
 */
export async function GET(req: Request) {
  if (!isCron(req)) return new Response("Not allowed", { status: 401 });
  const out: any = {};
  if (readyConfigured() && process.env.AUTO_IMPORT === "1") out.import = await importFromReady().catch((e) => ({ error: e.message }));

  const { data } = await db().from("locations").select("*").eq("active", true).not("ready_sub_account_id", "is", null);
  const products = await getProducts();
  const yesterday = ymd(new Date(Date.now() - 86400_000));
  out.clients = [];
  for (const loc of (data ?? []) as Location[]) {
    const r: any = { id: loc.id };
    try {
      r.sync = await syncClient(loc.id);
      // reconcile each finished day since the last one (up to a week back)
      let day = loc.last_reconciled ? ymd(new Date(new Date(loc.last_reconciled + "T00:00:00Z").getTime() + 86400_000)) : yesterday;
      const oldest = ymd(new Date(Date.now() - 7 * 86400_000));
      if (day < oldest) day = oldest;
      r.reconciled = [];
      while (day <= yesterday) {
        const fresh = (await db().from("locations").select("*").eq("id", loc.id).single()).data as Location;
        const res = await reconcileDay(fresh, day, products);
        if ((res as any).notReady) break;
        r.reconciled.push({ day, ...res });
        day = ymd(new Date(new Date(day + "T00:00:00Z").getTime() + 86400_000));
      }
    } catch (e: any) { r.error = e.message; }
    out.clients.push(r);
  }
  out.fees = await chargeDueFees().catch((e) => ({ error: e.message }));
  return Response.json(out);
}
