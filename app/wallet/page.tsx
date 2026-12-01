import WalletClient from "./WalletClient";
import { demoWallet, WalletView } from "./demo";
import { demoBalance } from "./demoData";
import { authLocation } from "@/lib/auth";
import { buildView } from "@/lib/view";

export const dynamic = "force-dynamic";

// Live:    /wallet?loc=<GHL location id>&k=<access key>   (the link in the client's HighLevel menu)
// Preview: /wallet?demo=1   /wallet?demo=1&state=paused   /wallet?demo=1&state=new
export default async function WalletPage({ searchParams }: { searchParams: Record<string, string> }) {
  const { loc, k } = searchParams;
  if (loc && k && process.env.SUPABASE_URL) {
    const l = await authLocation(loc, k);
    if (!l) return <Blocked />;
    return <WalletClient initial={await buildView(l)} demo={false} auth={{ loc, k }} />;
  }
  if (searchParams.demo === "1" || process.env.DEMO_MODE === "1") {
    let view: WalletView = { ...demoWallet, balanceMicros: demoBalance() };
    if (searchParams.state === "paused") view = { ...demoWallet, balanceMicros: 0, paused: true, autoRecharge: { ...demoWallet.autoRecharge, on: false } };
    if (searchParams.state === "new") view = { ...demoWallet, balanceMicros: 0, usedThisMonthMicros: 0, dailyUsageMicros: [0, 0, 0, 0, 0, 0, 0], card: null, history: [], autoRecharge: { ...demoWallet.autoRecharge, on: false } };
    return <WalletClient initial={view} demo />;
  }
  return <Blocked />;
}

function Blocked() {
  return (
    <div className="wrap"><div className="panel rise" style={{ textAlign: "center", padding: 40 }}>
      <h1 style={{ fontSize: 22 }}>Open your wallet from the CRM</h1>
      <p className="sub">Use the <b>Texting Wallet</b> item in your EKON CRM menu. If it still won&apos;t load, contact support.</p>
    </div></div>
  );
}
