import { isAdmin } from "@/lib/auth";
import { getLocation } from "@/lib/db";
import { chargeMessage } from "@/lib/wallet";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** TEST ONLY: charge fake texts to a client so you can watch the live balance and the $0 pause. Turn off with ALLOW_SIMULATE=0. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  if (process.env.ALLOW_SIMULATE === "0") return Response.json({ error: "Simulation is turned off" }, { status: 403 });
  const { locationId, count = 100 } = await req.json();
  const n = Math.min(2000, Math.max(1, Number(count)));
  let charged = 0;
  for (let i = 0; i < n; i++) {
    const loc = await getLocation(locationId);
    if (!loc) return Response.json({ error: "Unknown client" }, { status: 404 });
    if (loc.paused) break; // stops like the real thing once they hit $0
    await chargeMessage(loc, { id: `sim-${Date.now()}-${i}`, subAccountId: loc.ready_sub_account_id, isMms: false, segments: 1, createdAt: new Date().toISOString() });
    charged++;
    if (i % 25 === 24) await new Promise((r) => setTimeout(r, 400)); // spread out so you can watch it tick
  }
  return Response.json({ ok: true, charged });
}
