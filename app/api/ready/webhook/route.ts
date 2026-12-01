import { waitUntil } from "@vercel/functions";
import { db } from "@/lib/db";
import { verifyReadyWebhook } from "@/lib/ready";
import { syncClient } from "@/lib/wallet";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MESSAGE_EVENTS = new Set(["message_delivered", "message_failed", "inbound_reply"]);

/**
 * Ready calls this for every client's texts (one webhook for the whole account, include_sub_accounts on).
 * We answer right away (Ready waits 5 seconds), then pull that client's new messages from Ready and charge
 * them with exact segment counts. Charging is keyed by Ready's message id, so retries never double-charge.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyReadyWebhook(raw, req.headers)) return new Response("Bad signature", { status: 401 });
  let evt: any;
  try { evt = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400 }); }
  if (evt.test) return new Response("ok");

  const subId = evt.sub_account?.id != null ? String(evt.sub_account.id) : evt.data?.sub_account_id != null ? String(evt.data.sub_account_id) : null;
  // Number events need nothing here: pending numbers refresh from Ready when the client opens Phone Numbers.
  if (subId && MESSAGE_EVENTS.has(evt.event)) {
    const { data: loc } = await db().from("locations").select("id").eq("ready_sub_account_id", subId).eq("active", true).maybeSingle();
    if (loc) waitUntil(syncClient(loc.id).catch((e) => console.error("sync failed", loc.id, e)));
  }
  return new Response("ok");
}
