import { requireLocation } from "@/lib/http";
import { receiptUrl } from "@/lib/report";
export const dynamic = "force-dynamic";

/** Opens the Stripe receipt for one of the client's own top-ups. */
export async function GET(req: Request) {
  const loc = await requireLocation(req);
  if (!loc) return new Response("Not allowed", { status: 401 });
  const url = await receiptUrl(loc, Number(new URL(req.url).searchParams.get("id")));
  return url ? Response.redirect(url, 302) : new Response("No receipt for this transaction.", { status: 404 });
}
