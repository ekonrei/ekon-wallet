import { json, requireLocation } from "@/lib/http";
import { getLocation, updateLocation } from "@/lib/db";
import { afterBalanceChange } from "@/lib/wallet";
import { buildView } from "@/lib/view";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const loc = await requireLocation(req, body);
  if (!loc) return json({ error: "Not allowed" }, 401);

  const below = Number(body.belowDollars), add = Number(body.addDollars);
  if (body.on) {
    if (!loc.default_pm) return json({ error: "Add a card first. Auto-recharge uses your card on file." }, 400);
    if (!(below >= 5) || !(add >= 25)) return json({ error: "Use at least $5 for the trigger and $25 for the amount." }, 400);
  }
  await updateLocation(loc.id, {
    auto_recharge: !!body.on,
    ar_threshold_micros: Math.round((below || 20) * 1_000_000),
    ar_amount_cents: Math.round((add || 100) * 100),
    ar_last_error: null,
  });
  await afterBalanceChange(loc.id); // recharge right away if already below the trigger
  return json({ ok: true, view: await buildView((await getLocation(loc.id))!) });
}
