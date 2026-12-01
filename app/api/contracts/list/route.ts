import { json, requireLocation } from "@/lib/http";
import { companyFor, listContracts } from "@/lib/contracts/service";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const loc = await requireLocation(req);
  if (!loc) return json({ error: "Not allowed" }, 401);
  return json({ contracts: await listContracts(loc.id), company: companyFor(loc), base: process.env.APP_URL || new URL(req.url).origin });
}
