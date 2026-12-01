import { json, requireLocation } from "@/lib/http";
import { buildView } from "@/lib/view";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const loc = await requireLocation(req);
  if (!loc) return json({ error: "Not allowed" }, 401);
  return json(await buildView(loc));
}
