import { json, requireLocation } from "@/lib/http";
import { getLocation } from "@/lib/db";
import { listNumbers, purchaseNumber, OutOfStock } from "@/lib/numbers";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const loc = await requireLocation(req, body);
  if (!loc) return json({ error: "Not allowed" }, 401);
  try {
    const r = await purchaseNumber(loc, String(body.areaCode || "").trim(), String(body.nonce || Date.now()));
    const fresh = await getLocation(loc.id);
    return json({ ok: true, phone: r.phone, pending: r.pending, numbers: await listNumbers(fresh || loc), balanceMicros: Number(fresh?.balance_micros ?? 0) });
  } catch (e: any) {
    if (e instanceof OutOfStock) return json({ error: e.message, alternatives: e.alternatives }, 409);
    return json({ error: e.message }, 400);
  }
}
