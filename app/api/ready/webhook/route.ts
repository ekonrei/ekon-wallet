import { db, Location } from "@/lib/db";
import { toBillable, verifyReadyWebhook } from "@/lib/ready";
import { chargeMessage } from "@/lib/wallet";
export const dynamic = "force-dynamic";

/**
 * Ready calls this the instant a message is delivered, fails, or a reply comes in.
 * Delivered + inbound are charged right away; failed messages are never charged.
 * CONFIRM WITH READY: event field names ("type"/"event") and where the message + sub-account live in the payload.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyReadyWebhook(raw, req.headers)) return new Response("Bad signature", { status: 401 });

  let evt: any;
  try { evt = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400 }); }
  const events: any[] = Array.isArray(evt) ? evt : Array.isArray(evt.events) ? evt.events : [evt];

  for (const e of events) {
    const type = String(e.type ?? e.event ?? e.event_type ?? "");
    if (type !== "message_delivered" && type !== "inbound_reply") continue;

    const msg = e.data?.message ?? e.data ?? e.message ?? e;
    const subId = e.sub_account_id ?? e.subAccountId ?? e.data?.sub_account_id ?? msg?.sub_account_id ?? null;
    const billable = toBillable({ ...msg, direction: type === "inbound_reply" ? "inbound" : msg?.direction ?? "outbound" }, subId);
    if (!billable?.subAccountId) continue;

    const { data } = await db().from("locations").select("*").eq("ready_sub_account_id", billable.subAccountId).eq("active", true).maybeSingle();
    if (!data) continue; // not a wallet client (e.g. you, or a client still on LeadConnector)
    await chargeMessage(data as Location, billable);
  }
  return new Response("ok"); // always 200 fast so Ready doesn't retry-storm
}
