import { isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { addProductFee, chargeDueFees } from "@/lib/fees";
export const dynamic = "force-dynamic";

/** List a client's fees. */
export async function GET(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const loc = new URL(req.url).searchParams.get("locationId");
  const { data, error } = await db().from("fees").select("*").eq("location_id", loc).order("created_at");
  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json(data);
}

/** Add a fee (monthly or one-time). Charged now if due today. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const b = await req.json();
  if (b.productKey) {   // a fee straight from the price list
    try { await addProductFee(b.locationId, b.productKey); await chargeDueFees(b.locationId); return Response.json({ ok: true }); }
    catch (e: any) { return Response.json({ error: e.message }, { status: 400 }); }
  }
  const dollars = Number(b.dollars);
  if (!b.locationId || !b.name || !(dollars > 0)) return Response.json({ error: "Name and amount are required" }, { status: 400 });
  const { error } = await db().from("fees").insert({
    location_id: b.locationId, name: b.name, amount_micros: Math.round(dollars * 1_000_000),
    every_months: b.monthly ? 1 : null, next_due: b.startDate || new Date().toISOString().slice(0, 10),
  });
  if (error) return Response.json({ error: error.message }, { status: 400 });
  await chargeDueFees(b.locationId);
  return Response.json({ ok: true });
}

/** Stop a fee (no refund of past charges). */
export async function DELETE(req: Request) {
  if (!isAdmin(req)) return new Response("Not allowed", { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  const { error } = await db().from("fees").update({ active: false }).eq("id", id);
  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ ok: true });
}
