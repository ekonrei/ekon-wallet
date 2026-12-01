import NumbersClient from "./NumbersClient";
import { authLocation } from "@/lib/auth";
import { listNumbers, numberPriceMicros } from "@/lib/numbers";

export const dynamic = "force-dynamic";

// Live: /numbers?loc=&k=   Preview: /numbers?demo=1
export default async function NumbersPage({ searchParams }: { searchParams: Record<string, string> }) {
  const { loc, k } = searchParams;
  const price = Number(process.env.NUMBER_PRICE_CENTS || 300) * 10_000;
  if (loc && k && process.env.SUPABASE_URL) {
    const l = await authLocation(loc, k);
    if (!l) return <Blocked />;
    return <NumbersClient initial={await listNumbers(l)} balanceMicros={Number(l.balance_micros)} priceMicros={await numberPriceMicros()} demo={false} auth={{ loc, k }} />;
  }
  if (searchParams.demo === "1" || process.env.DEMO_MODE === "1") {
    return <NumbersClient demo balanceMicros={320_864_000} priceMicros={price} initial={[
      { id: 1, phone: "(317) 555-0142", areaCode: "317", since: "2026-11-02T15:00:00Z" },
      { id: 2, phone: "(765) 555-0198", areaCode: "765", since: "2026-11-18T15:00:00Z" },
    ]} />;
  }
  return <Blocked />;
}

function Blocked() {
  return (
    <div className="wrap"><div className="panel rise" style={{ textAlign: "center", padding: 40 }}>
      <h1 style={{ fontSize: 22 }}>Open this from the CRM</h1>
      <p className="sub">Use the <b>Phone Numbers</b> item in your EKON CRM menu.</p>
    </div></div>
  );
}
