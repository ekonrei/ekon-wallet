import { contractPdf, getBySigningToken } from "@/lib/contracts/service";
export const dynamic = "force-dynamic";

/** Public: a signer can download their copy (final once everyone signs). */
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  const r = await getBySigningToken(params.token);
  if (!r || r.contract.status === "void") return new Response("Not found", { status: 404 });
  const pdf = await contractPdf(r.contract.id);
  if (pdf.url) return Response.redirect(pdf.url, 302);
  return new Response(pdf.bytes as any, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${pdf.filename.replace(/"/g, "")}"` } });
}
