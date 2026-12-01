import { json, requireLocation } from "@/lib/http";
import { createContract } from "@/lib/contracts/service";
import { reqMeta } from "@/lib/reqmeta";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const loc = await requireLocation(req, body);
  if (!loc) return json({ error: "Not allowed" }, 401);
  if (body.kind !== "psa" && body.kind !== "assignment") return json({ error: "Pick a contract type." }, 400);
  if (!body.consent) return json({ error: "Check the box to sign electronically." }, 400);
  try {
    const r = await createContract(loc, body.kind, body.data || {}, String(body.signAs || ""), reqMeta(req.headers));
    return json({ ok: true, ...r, base: process.env.APP_URL || new URL(req.url).origin });
  } catch (e: any) {
    return json({ error: e.message || "Couldn't create the contract." }, 400);
  }
}
