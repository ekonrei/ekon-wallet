import { isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { getProducts } from "@/lib/products";
export const dynamic = "force-dynamic";

/** The price list: everything Ready bills you for, with your price. */
export async function GET(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  return Response.json(Object.values(await getProducts()));
}

/** Save price list edits. New prices apply from now on; past charges never change. */
export async function PUT(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const { products } = await req.json();
  if (!Array.isArray(products)) return Response.json({ error: "products[] required" }, { status: 400 });
  for (const p of products) {
    const patch: any = {};
    for (const k of ["price_micros", "ready_cost_micros"]) if (k in p) {
      const v = Math.round(Number(p[k]));
      if (!Number.isFinite(v) || v < 0) return Response.json({ error: `Bad ${k} for ${p.key}` }, { status: 400 });
      patch[k] = v;
    }
    if ("markup_pct" in p) { const v = Number(p.markup_pct); if (!Number.isFinite(v) || v < 0 || v > 1000) return Response.json({ error: `Bad markup for ${p.key}` }, { status: 400 }); patch.markup_pct = v; }
    if ("enabled" in p) patch.enabled = !!p.enabled;
    if ("auto_add" in p) patch.auto_add = !!p.auto_add;
    const { error } = await db().from("products").update(patch).eq("key", p.key);
    if (error) return Response.json({ error: error.message }, { status: 400 });
  }
  return Response.json({ ok: true, products: Object.values(await getProducts()) });
}
