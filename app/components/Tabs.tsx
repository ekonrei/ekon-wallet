"use client";
const usd = (m: number) => "$" + (Math.max(0, m) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Wallet ⇄ Numbers tabs. Keeps the client's secret link params. */
export default function Tabs({ active, auth, demo, balanceMicros }: { active: "wallet" | "numbers" | "contracts"; auth?: { loc: string; k: string }; demo?: boolean; balanceMicros: number }) {
  const q = demo ? "?demo=1" : auth ? `?loc=${encodeURIComponent(auth.loc)}&k=${encodeURIComponent(auth.k)}` : "";
  return (
    <div className="tabs rise">
      <nav>
        <a className={active === "wallet" ? "on" : ""} href={`/wallet${q}`}>Texting Wallet</a>
        <a className={active === "numbers" ? "on" : ""} href={`/numbers${q}`}>Phone Numbers</a>
        <a className={active === "contracts" ? "on" : ""} href={`/contracts${q}`}>Contracts</a>
      </nav>
      <a className="chip" href={`/wallet${q}`} title="Your texting balance">
        <span className="dot" />{usd(balanceMicros)}
      </a>
    </div>
  );
}
