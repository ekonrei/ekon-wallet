import { isAdmin } from "@/lib/auth";
import { importFromReady } from "@/lib/importer";
import { readyConfigured } from "@/lib/ready";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** One click: create a wallet for every HighLevel location already sending through a Ready sub-account. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  if (!readyConfigured()) return Response.json({ error: "Add READY_API_KEY in Vercel first." }, { status: 400 });
  const b = await req.json().catch(() => ({}));
  try { return Response.json({ ok: true, ...(await importFromReady({ standardFees: b.standardFees !== false })) }); }
  catch (e: any) { return Response.json({ error: e.message }, { status: 400 }); }
}
