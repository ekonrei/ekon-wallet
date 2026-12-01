import { json, requireLocation } from "@/lib/http";
import { voidContract } from "@/lib/contracts/service";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const loc = await requireLocation(req, body);
  if (!loc) return json({ error: "Not allowed" }, 401);
  try { await voidContract(loc.id, String(body.id)); return json({ ok: true }); }
  catch (e: any) { return json({ error: e.message }, 400); }
}
