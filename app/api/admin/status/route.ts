import { isAdmin } from "@/lib/auth";
import { readyConfigured } from "@/lib/ready";
export const dynamic = "force-dynamic";

/** Which pieces are set up (never returns the keys themselves). */
export async function GET(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  return Response.json({
    ready: readyConfigured(),
    readyTestKey: (process.env.READY_API_KEY || "").startsWith("rsms_test_"),
    readyWebhook: !!process.env.READY_WEBHOOK_SECRET,
    stripe: !!process.env.STRIPE_SECRET_KEY,
    stripeLive: (process.env.STRIPE_SECRET_KEY || "").startsWith("sk_live_"),
    stripeWebhook: !!process.env.STRIPE_WEBHOOK_SECRET,
    appUrl: process.env.APP_URL || null,
    simulate: process.env.ALLOW_SIMULATE === "1",
    autoImport: process.env.AUTO_IMPORT === "1",
  });
}
