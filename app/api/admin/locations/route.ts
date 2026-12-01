import { isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { walletUrl } from "@/lib/http";
import { createClientWallet } from "@/lib/clients";
import { afterBalanceChange } from "@/lib/wallet";
export const dynamic = "force-dynamic";

/** List clients (admin only). */
export async function GET(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const { data } = await db().from("locations")
    .select("id,name,access_key,ready_sub_account_id,balance_micros,paused,pause_enabled,auto_recharge,price_sms_micros,card_last4,card_brand,active,last_msg_id")
    .order("created_at", { ascending: false });
  return Response.json((data ?? []).map((l) => ({ ...l, link: walletUrl(l.id, l.access_key) })));
}

/** Add a client by hand. (Clients already on Ready can be imported in one click instead.) */
export async function POST(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const b = await req.json();
  if (!b.locationId || !b.name) return Response.json({ error: "HighLevel location ID and name are required" }, { status: 400 });
  try {
    const key = await createClientWallet({
      locationId: String(b.locationId).trim(), name: String(b.name).trim(), email: b.email, readySubAccountId: b.readySubAccountId ? String(b.readySubAccountId).trim() : null,
      priceSmsMicros: b.priceSmsMicros ?? null, startingCreditDollars: Number(b.startingCreditDollars) || 0, standardFees: b.standardFees !== false,
    });
    return Response.json({ ok: true, link: walletUrl(b.locationId, key) });
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: 400 });
  }
}

/** Edit a client: Ready sub-account, custom text price (null = price list), prepaid pausing, active. */
export async function PATCH(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const b = await req.json();
  if (!b.id) return Response.json({ error: "id required" }, { status: 400 });
  const patch: any = {};
  if ("readySubAccountId" in b) { patch.ready_sub_account_id = b.readySubAccountId ? String(b.readySubAccountId).trim() : null; patch.last_msg_id = null; }
  if ("priceSmsMicros" in b) patch.price_sms_micros = b.priceSmsMicros == null || b.priceSmsMicros === "" ? null : Math.round(Number(b.priceSmsMicros));
  if ("pauseEnabled" in b) patch.pause_enabled = !!b.pauseEnabled;
  if ("active" in b) patch.active = !!b.active;
  if ("name" in b && b.name) patch.name = String(b.name).trim();
  const { error } = await db().from("locations").update(patch).eq("id", b.id);
  if (error) return Response.json({ error: error.message }, { status: 400 });
  if ("pauseEnabled" in b) await afterBalanceChange(b.id);
  return Response.json({ ok: true });
}
