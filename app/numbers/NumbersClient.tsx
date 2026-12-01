"use client";
import { useState } from "react";
import Tabs from "../components/Tabs";

type Num = { id: number; phone: string; areaCode: string | null; since: string; pending?: boolean };
const usd = (m: number) => "$" + (m / 1e6).toFixed(2);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function NumbersClient({ initial, balanceMicros, priceMicros, demo, auth }:
  { initial: Num[]; balanceMicros: number; priceMicros: number; demo: boolean; auth?: { loc: string; k: string } }) {
  const [nums, setNums] = useState(initial);
  const [bal, setBal] = useState(balanceMicros);
  const [areaInput, setArea] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [fresh, setFresh] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [alts, setAlts] = useState<{ areaCode: string; state: string | null }[]>([]);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2800); };
  const valid = /^[2-9]\d{2}$/.test(areaInput);

  async function post(path: string, body: any) {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth, ...body }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e: any = new Error(d.error || "Something went wrong"); e.alternatives = d.alternatives; throw e; }
    return d;
  }

  async function buy(code?: string) {
    const area = code || areaInput;
    setErr(""); setAlts([]);
    if (!/^[2-9]\d{2}$/.test(area)) return setErr("Enter a 3-digit area code, like 317.");
    if (bal < priceMicros) return setErr(`Add funds first. A number is ${usd(priceMicros)}/month, taken from your balance.`);
    setBusy(true);
    try {
      if (demo) {
        await new Promise((r) => setTimeout(r, 900));
        const n: Num = { id: Date.now(), phone: `(${area}) 555-${String(Math.floor(1000 + Math.random() * 8999))}`, areaCode: area, since: new Date().toISOString() };
        setNums([n, ...nums]); setBal(bal - priceMicros); setFresh(n.id); flash(`${n.phone} is yours (demo)`);
      } else {
        const d = await post("/api/numbers/buy", { areaCode: area, nonce: Date.now() });
        setNums(d.numbers); setBal(d.balanceMicros); setFresh(d.numbers[0]?.id ?? null);
        flash(d.pending ? `${d.phone} is being set up by the carrier. It shows here in a few minutes.` : `${d.phone} is yours`);
      }
      setArea("");
    } catch (e: any) { setErr(e.message); if (e.alternatives?.length) setAlts(e.alternatives); } finally { setBusy(false); }
  }

  async function release(id: number) {
    setConfirmId(null);
    try {
      if (demo) setNums(nums.filter((n) => n.id !== id));
      else setNums((await post("/api/numbers/release", { id })).numbers);
      flash("Number released. Its monthly charge has stopped.");
    } catch (e: any) { flash(e.message); }
  }

  return (
    <div className="wrap">
      <Tabs active="numbers" auth={auth} demo={demo} balanceMicros={bal} />
      <div className="head rise d1">
        <div>
          <h1>Buy a Number</h1>
          <p className="sub">Get a local number for the area you text. Sellers answer local numbers more often.</p>
        </div>
      </div>

      <div className="panel rise d2">
        <h2>Area code</h2>
        <div className="row">
          <div className={`areacode ${err ? "bad" : ""}`}>
            <span>(</span>
            <input inputMode="numeric" maxLength={3} placeholder="317" value={areaInput} disabled={busy}
              onChange={(e) => { setArea(e.target.value.replace(/\D/g, "").slice(0, 3)); setErr(""); }}
              onKeyDown={(e) => e.key === "Enter" && buy()} />
            <span>)</span>
          </div>
          <button className={`btn pri ${busy ? "loading" : ""}`} disabled={busy || !valid} onClick={() => buy()}>
            {busy ? <><i className="spin" />Finding a number…</> : "Buy number"}
          </button>
          <span className="price">{usd(priceMicros)}<small>/month from your balance</small></span>
        </div>
        {err ? <p className="hint" style={{ color: "var(--red)" }}>{err}</p> : <p className="hint">Type the 3-digit area code you want. The first month comes out of your balance right away.</p>}
        {alts.length > 0 && (
          <div className="row" style={{ marginTop: 8 }}>
            <span className="hint" style={{ margin: 0 }}>Nearby area codes with numbers:</span>
            {alts.map((a) => <button key={a.areaCode} className="btn soft" disabled={busy} onClick={() => { setArea(a.areaCode); buy(a.areaCode); }}>({a.areaCode}){a.state ? ` ${a.state}` : ""}</button>)}
          </div>)}
      </div>

      <div className="panel rise d3">
        <h2>Your numbers <span className="count">{nums.length}</span></h2>
        {nums.length === 0 ? <div className="empty">No numbers yet. Buy your first one above.</div> : (
          <div className="numlist">
            {nums.map((n, i) => (
              <div key={n.id} className={`num ${n.id === fresh ? "fresh" : ""}`} style={{ animationDelay: `${0.3 + i * 0.05}s` }}>
                <div className="ph"><i className="pdot" />{n.phone}</div>
                <div className="meta">{n.pending ? "Carrier is setting it up (a few minutes)" : `Since ${fmtDate(n.since)}`} · {usd(priceMicros)}/mo</div>
                {confirmId === n.id ? (
                  <div className="row" style={{ gap: 6 }}>
                    <span className="meta" style={{ color: "var(--red)" }}>Release this number?</span>
                    <button className="btn danger" onClick={() => release(n.id)}>Yes, release</button>
                    <button className="btn" onClick={() => setConfirmId(null)}>Keep</button>
                  </div>
                ) : <button className="btn" onClick={() => setConfirmId(n.id)}>Release</button>}
              </div>
            ))}
          </div>
        )}
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
