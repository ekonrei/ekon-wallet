import { isAdmin } from "@/lib/auth";
import { registerWebhook } from "@/lib/ready";
export const dynamic = "force-dynamic";

/** One-time: point Ready's webhooks at this app. Copy the returned secret into READY_WEBHOOK_SECRET and redeploy. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  try {
    const r: any = await registerWebhook(`${process.env.APP_URL}/api/ready/webhook`);
    return Response.json({ ok: true, secret: r.secret ?? r.signing_secret ?? r.signingSecret ?? null, raw: r });
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: 400 });
  }
}
