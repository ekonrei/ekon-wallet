import { json, requireLocation } from "@/lib/http";
import { listNumbers, removeNumber } from "@/lib/numbers";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const loc = await requireLocation(req, body);
  if (!loc) return json({ error: "Not allowed" }, 401);
  try {
    await removeNumber(loc, Number(body.id));
    return json({ ok: true, numbers: await listNumbers(loc.id) });
  } catch (e: any) {
    return json({ error: e.message }, 400);
  }
}
