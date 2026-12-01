import { json, requireLocation } from "@/lib/http";
import { listNumbers } from "@/lib/numbers";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const loc = await requireLocation(req);
  if (!loc) return json({ error: "Not allowed" }, 401);
  return json({ numbers: await listNumbers(loc.id), balanceMicros: Number(loc.balance_micros) });
}
