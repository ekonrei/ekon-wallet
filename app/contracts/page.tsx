import ContractsClient from "./ContractsClient";
import { authLocation } from "@/lib/auth";
import { companyFor, listContracts } from "@/lib/contracts/service";

export const dynamic = "force-dynamic";

// Live: /contracts?loc=&k=   Preview: /contracts?demo=1
export default async function ContractsPage({ searchParams }: { searchParams: Record<string, string> }) {
  const { loc, k } = searchParams;
  if (loc && k && process.env.SUPABASE_URL) {
    const l = await authLocation(loc, k);
    if (!l) return <Blocked />;
    return <ContractsClient demo={false} auth={{ loc, k }} balanceMicros={Number(l.balance_micros)}
      initialCompany={companyFor(l)} initialContracts={await listContracts(l.id)} base={process.env.APP_URL || ""} />;
  }
  if (searchParams.demo === "1" || process.env.DEMO_MODE === "1") {
    return <ContractsClient demo balanceMicros={320_864_000} base="https://ekon-wallet.vercel.app"
      initialCompany={{ companyName: "Smith Home Buyers LLC", signerName: "John Smith", signerTitle: "Owner", email: "john@smithhomes.com", phone: "(317) 555-0100", address: "" }}
      initialContracts={[
        { id: "demo-1", kind: "psa", title: "Purchase and Sale Agreement - 412 Oak St, Indianapolis, IN 46201", status: "partially_signed", createdAt: "2026-12-01T14:10:00Z", completedAt: null, property: "412 Oak St, Indianapolis, IN 46201", amount: 62000,
          signers: [{ role: "Seller", name: "Jane Doe", status: "viewed", signedAt: null, viewedAt: "2026-12-01T14:22:00Z", email: "jane@example.com", phone: null, path: "/sign/demo" }, { role: "Buyer", name: "John Smith", status: "signed", signedAt: "2026-12-01T14:10:00Z", viewedAt: null, email: null, phone: null, path: null }] },
        { id: "demo-2", kind: "assignment", title: "Assignment of Contract - 88 Pine Ave, Memphis, TN 38106", status: "completed", createdAt: "2026-11-28T16:00:00Z", completedAt: "2026-11-28T19:41:00Z", property: "88 Pine Ave, Memphis, TN 38106", amount: 12500,
          signers: [{ role: "Assignor", name: "John Smith", status: "signed", signedAt: "2026-11-28T16:00:00Z", viewedAt: null, email: null, phone: null, path: null }, { role: "Assignee", name: "Chris Buyer", status: "signed", signedAt: "2026-11-28T19:41:00Z", viewedAt: "2026-11-28T19:30:00Z", email: null, phone: null, path: null }] },
      ]} />;
  }
  return <Blocked />;
}

function Blocked() {
  return <div className="wrap"><div className="panel rise" style={{ textAlign: "center", padding: 40 }}><h1 style={{ fontSize: 22 }}>Open this from the CRM</h1><p className="sub">Use the <b>Contracts</b> item in your EKON CRM menu.</p></div></div>;
}
