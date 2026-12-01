import { headers } from "next/headers";
import { build, getBySigningToken, markViewed } from "@/lib/contracts/service";
import { reqMeta } from "@/lib/reqmeta";
import SignClient from "./SignClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review and sign" };

export default async function SignPage({ params }: { params: { token: string } }) {
  if (params.token === "demo") {
    const company = { companyName: "Smith Home Buyers LLC", signerName: "John Smith", signerTitle: "Owner" };
    const built = build("psa", { sellerName: "Jane Doe", propertyAddress: "412 Oak St, Indianapolis, IN 46201", propertyState: "IN", price: 62000, emd: 100, emdDays: 3, closingDate: "2026-12-30", titleCompany: "Hoosier Title Co.", inspectionDays: 14, closingCosts: "buyer" }, company);
    return <SignClient demo token="demo" built={built} sender={company.companyName} contractId="demo-0000" me={{ name: "Jane Doe", role: "Seller", signed: false }}
      parties={[{ name: "Jane Doe", role: "Seller", signed: false }, { name: "John Smith", role: "Buyer", signed: true }]} completed={false} />;
  }
  const r = await getBySigningToken(params.token);
  if (!r) return <Msg title="This link isn't valid" body="Ask the sender for a new signing link." />;
  if (r.contract.status === "void") return <Msg title="This contract was cancelled" body="The sender cancelled it. Reach out to them if you have questions." />;

  const { ip, ua } = reqMeta(headers());
  await markViewed(params.token, ip, ua);
  const built = build(r.contract.kind, r.contract.data, r.contract.company);

  return (
    <SignClient
      token={params.token}
      built={built}
      sender={r.contract.company.companyName}
      contractId={r.contract.id}
      me={{ name: r.signer.name, role: r.signer.role_label, signed: r.signer.status === "signed" }}
      parties={r.signers.map((s: any) => ({ name: s.name, role: s.role_label, signed: s.status === "signed" }))}
      completed={r.contract.status === "completed"}
    />
  );
}

function Msg({ title, body }: { title: string; body: string }) {
  return <div className="wrap"><div className="panel rise" style={{ textAlign: "center", padding: 44 }}><h1 style={{ fontSize: 22 }}>{title}</h1><p className="sub">{body}</p></div></div>;
}
