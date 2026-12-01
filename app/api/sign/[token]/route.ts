import { signByToken } from "@/lib/contracts/service";
import { reqMeta } from "@/lib/reqmeta";
export const dynamic = "force-dynamic";

/** Public: the signer submits consent + signature. The token in the link is the only key. */
export async function POST(req: Request, { params }: { params: { token: string } }) {
  const body = await req.json().catch(() => ({}));
  const { ip, ua } = reqMeta(req.headers);
  try {
    await signByToken(params.token, { consent: !!body.consent, signaturePng: body.signaturePng, signatureText: body.signatureText, initials: body.initials }, ip, ua);
    return Response.json({ ok: true });
  } catch (e: any) {
    return Response.json({ error: e.message || "Couldn't save your signature." }, { status: 400 });
  }
}
