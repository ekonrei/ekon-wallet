import { requireLocation } from "@/lib/http";
import { db } from "@/lib/db";
import { contractPdf } from "@/lib/contracts/service";
export const dynamic = "force-dynamic";

/** Download: signed PDF when complete, live draft before that. */
export async function GET(req: Request) {
  const loc = await requireLocation(req);
  if (!loc) return new Response("Not allowed", { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  const { data } = await db().from("contracts").select("id").eq("id", id).eq("location_id", loc.id).maybeSingle();
  if (!data) return new Response("Not found", { status: 404 });
  const r = await contractPdf(id);
  if (r.url) return Response.redirect(r.url, 302);
  return new Response(r.bytes as any, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${r.filename.replace(/"/g, "")}"` } });
}
