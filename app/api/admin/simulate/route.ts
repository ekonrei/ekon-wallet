import { isAdmin } from "@/lib/auth";
import { getLocation } from "@/lib/db";
import { afterBalanceChange, chargeMessage } from "@/lib/wallet";
import { getProducts } from "@/lib/products";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** TEST ONLY: charge fake texts to a client so you can watch the live balance and the $0 pause. Turn off with ALLOW_SIMULATE=0. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  if (process.env.ALLOW_SIMULATE === "0") return Response.json({ error: "Simulation is turned off" }, { status: 403 });
  const { locationId, count = 100 } = await req.json();
  const n = Math.min(2000, Math.max(1, Number(count)));
  const products = await getProducts();
  const base = Date.now() * 1000;
  let charged = 0;
  for (let i = 0; i < n; i++) {
    const loc = await getLocation(locationId);
    if (!loc) return Response.json({ error: "Unknown client" }, { status: 404 });
    if (loc.paused) break; // stops like the real thing once they hit $0
    await chargeMessage(loc, { id: base + i, kind: "sms_out", segments: 1, readyCostMicros: 8000, at: new Date().toISOString() }, products);
    charged++;
    if (i % 25 === 24) { await afterBalanceChange(locationId); await new Promise((r) => setTimeout(r, 400)); }
  }
  await afterBalanceChange(locationId);
  return Response.json({ ok: true, charged });
}
