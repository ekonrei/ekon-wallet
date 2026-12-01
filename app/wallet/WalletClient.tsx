"use client";
import { useEffect, useRef, useState } from "react";
import type { WalletView } from "./demo";
import Tabs from "../components/Tabs";
import { makeApi, Overview } from "./data";
import OverviewTab from "./tabs/OverviewTab";
import TransactionsTab from "./tabs/TransactionsTab";
import UsageTab from "./tabs/UsageTab";
import PricingTab from "./tabs/PricingTab";

type SubTab = "overview" | "recharge" | "transactions" | "usage" | "pricing";
const SUBTABS: [SubTab, string][] = [["overview", "Overview"], ["recharge", "Wallet & Recharge"], ["transactions", "Transactions"], ["usage", "Usage Log"], ["pricing", "Pricing"]];

const MICROS = 1_000_000;
const usd = (m: number) =>
  (m < 0 ? "-$" : "$") + Math.abs(m / MICROS).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rate = (m: number) => (m / 10_000).toFixed(1).replace(/\.0$/, "") + "¢";
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const brandName = (b: string) => ({ visa: "Visa", mastercard: "Mastercard", amex: "Amex", discover: "Discover", link: "Link", card: "Card" } as any)[b] || b;
const cardLabel = (c: { brand: string; last4: string }) =>
  c.brand === "link" ? `Link${c.last4 ? ` · ${c.last4}` : ""}` : `${brandName(c.brand)}${c.last4 ? ` •••• ${c.last4}` : ""}`;

/** Animates a number from its previous value to the new one. */
function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now(), a = from.current, b = target;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - k, 3);
      setV(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = b; };
  }, [target, ms]);
  return v;
}

export default function WalletClient({ initial, demo, auth }: { initial: WalletView; demo: boolean; auth?: { loc: string; k: string } }) {
  const [w, setW] = useState(initial);
  const [other, setOther] = useState("");
  const [arOn, setArOn] = useState(initial.autoRecharge.on);
  const [arBelow, setArBelow] = useState(String(initial.autoRecharge.thresholdMicros / MICROS));
  const [arAdd, setArAdd] = useState(String(initial.autoRecharge.amountCents / 100));
  const [toast, setToast] = useState<string | null>(null);
  const reportApi = useRef(makeApi(auth, demo)).current;
  const [sub, setSub] = useState<SubTab>(!initial.card || initial.balanceMicros <= 0 ? "recharge" : "overview");
  const [ov, setOv] = useState<Overview | null>(null);
  const [txnKey, setTxnKey] = useState(0);

  const [gain, setGain] = useState<{ id: number; text: string } | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const balAnim = useCountUp(w.balanceMicros);
  const textsAnim = useCountUp(w.priceSmsMicros > 0 ? Math.max(0, Math.floor(w.balanceMicros / w.priceSmsMicros)) : 0);
  const usedAnim = useCountUp(ov ? ov.spent : w.usedThisMonthMicros);
  const pace = w.dailyUsageMicros.reduce((a, b) => a + b, 0) / Math.max(1, w.dailyUsageMicros.length);
  const runwayDays = ov?.daysLeft ?? (pace > 0 ? Math.floor(w.balanceMicros / pace) : null);
  const meterPct = Math.min(100, (w.balanceMicros / Math.max(500 * MICROS, w.balanceMicros)) * 100);
  const maxDay = Math.max(1, ...w.dailyUsageMicros);

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2600); };
  useEffect(() => { if (!gain) return; const t = setTimeout(() => setGain(null), 1700); return () => clearTimeout(t); }, [gain]);
  const [busy, setBusy] = useState(false);

  async function api(path: string, body: any = {}) {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth, ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong");
    return data;
  }
  // Stripe Checkout can't open inside HighLevel's frame, so it opens in a new tab.
  const openStripe = (url: string) => { const win = window.open(url, "_blank"); if (!win) window.top!.location.href = url; };

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as SubTab | null;
    if (t && SUBTABS.some(([k]) => k === t)) setSub(t);
    reportApi.overview(new Date().toISOString().slice(0, 7)).then(setOv).catch(() => {});
    if (demo || !auth) return;
    const iv = setInterval(() => { if (document.visibilityState === "visible") reportApi.overview(new Date().toISOString().slice(0, 7)).then(setOv).catch(() => {}); }, 30_000);
    return () => clearInterval(iv);
  }, []); // eslint-disable-line

  // Live mode: refresh every 3s while the tab is open (balance ticks down during a blast).
  useEffect(() => {
    if (demo || !auth) return;
    const pull = async () => {
      const r = await fetch(`/api/wallet/state?loc=${encodeURIComponent(auth.loc)}&k=${encodeURIComponent(auth.k)}`, { cache: "no-store" });
      if (r.ok) setW(await r.json());
    };
    const params = new URLSearchParams(window.location.search);
    if (params.get("paid")) flash("Payment received. Updating your balance…");
    if (params.get("card")) flash("Card saved");
    const t = setInterval(() => { if (document.visibilityState === "visible") pull(); }, 3_000);
    const onFocus = () => pull();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [demo, auth]);
  const low = w.balanceMicros < w.autoRecharge.thresholdMicros;

  async function add(dollars: number) {
    if (!dollars || dollars < 25) return flash("Minimum top-up is $25");
    if (!demo) {
      if (busy) return;
      setBusy(true);
      try {
        const before = w.balanceMicros;
        const r = await api("/api/wallet/add", { dollars, nonce: Date.now() });
        if (r.redirect) { openStripe(r.redirect); flash("Finish in the Stripe tab. Your balance updates when you're back."); }
        else if (r.view) {
          setW(r.view); setFreshId(r.view.history[0]?.id ?? null);
          setGain({ id: Date.now(), text: `+${usd(r.view.balanceMicros - before)}` });
          setOther(""); flash(`$${dollars.toFixed(2)} added`);
          reportApi.overview(new Date().toISOString().slice(0, 7)).then(setOv).catch(() => {});
        }
      } catch (e: any) { flash(e.message); } finally { setBusy(false); }
      return;
    }
    if (!w.card) return flash(demo ? "Demo: this would open Stripe checkout to save a card" : "Opening checkout…");
    const amt = dollars * MICROS;
    const bal = w.balanceMicros + amt;
    setW({
      ...w, balanceMicros: bal, paused: false,
      history: [{ id: String(Date.now()), at: new Date().toISOString(), kind: "topup", description: `Added ${usd(amt)}`, amountMicros: amt, balanceAfterMicros: bal }, ...w.history],
    });
    const id = String(Date.now());
    setW((cur) => ({ ...cur, history: cur.history.map((h, i) => (i === 0 ? { ...h, id } : h)) }));
    setFreshId(id);
    setGain({ id: Date.now(), text: `+${usd(amt)}` });
    setOther("");
    flash(`${usd(amt)} added${demo ? " (demo)" : ""}`);
  }

  return (
    <div className="wrap">
      <Tabs active="wallet" auth={auth} demo={demo} balanceMicros={w.balanceMicros} />
      <div className="head">
        <div className="rise">
          <h1>Texting Wallet</h1>
          <p className="sub">{w.name} · {rate(w.priceSmsMicros)} per text segment ({w.chargesReplies === false ? "sent" : "sent or received"})</p>
        </div>
        <div className="rise d1 statusbox">
          <span className={`pill ${w.paused || w.balanceMicros <= 0 ? "off" : "on"}`}><i />{w.paused ? "Texting paused" : w.balanceMicros <= 0 ? (w.history.length === 0 ? "Add funds to start" : "Texting paused") : "Texting active"}</span>
          <span className="live"><i />Live</span>
        </div>
      </div>

      {w.paused && (
        <div className="alert">⚠ Your balance hit $0, so texting is paused. Add funds and it resumes within a few minutes.</div>
      )}

      <div className="stats4 rise d2">
        <div key={gain?.id ?? 0} className={`stat hero ${w.paused || w.balanceMicros <= 0 ? "red" : ""} ${gain ? "pop" : ""}`}>
          {gain && <span className="gain">{gain.text}</span>}
          <div className="v" style={{ position: "relative", zIndex: 1 }}>{usd(Math.round(balAnim))}</div>
          <div className="l" style={{ position: "relative", zIndex: 1 }}>Wallet balance</div>
          <div className="meter"><b style={{ width: `${meterPct}%` }} /></div>
          <div className="mlabel">{w.balanceMicros <= 0 ? (w.history.length === 0 ? "Add funds to start texting" : "Add funds to resume texting") : runwayDays !== null ? `≈ ${runwayDays} day${runwayDays === 1 ? "" : "s"} of texting at your current pace` : "Ready to text"}</div>
          <button className="herobtn" onClick={() => setSub("recharge")}>+ Add funds</button>
        </div>
        <div className="stat">
          <div className="l">Spent this month</div>
          <div className="v">{usd(Math.round(usedAnim))}</div>
          {ov?.changePct != null ? <div className={`delta ${ov.changePct > 0 ? "up" : "down"}`}>{ov.changePct > 0 ? "▲" : "▼"} {Math.abs(ov.changePct)}% {ov.compareLabel || "vs last month"}</div> : <div className="delta">&nbsp;</div>}
        </div>
        <div className="stat">
          <div className="l">Texts this month</div>
          <div className="v">{(ov?.counts.sent ?? 0).toLocaleString()}</div>
          <div className="delta">{(ov?.counts.received ?? 0).toLocaleString()} replies{ov && ov.counts.mms ? ` · ${ov.counts.mms} pictures` : ""}</div>
        </div>
        <div className={`stat ${low && w.balanceMicros > 0 ? "low" : ""}`}>
          <div className="l">Texts left</div>
          <div className="v">{Math.round(textsAnim).toLocaleString()}</div>
          <div className="delta">at {rate(w.priceSmsMicros)} per segment</div>
        </div>
      </div>

      <div className="subtabs rise d2" role="tablist">
        {SUBTABS.map(([k, l]) => <button key={k} role="tab" aria-selected={sub === k} className={sub === k ? "on" : ""} onClick={() => setSub(k)}>{l}</button>)}
      </div>

      {sub === "overview" && <OverviewTab api={reportApi} onViewAll={() => { setTxnKey((x) => x + 1); setSub("transactions"); }} onOverview={setOv} />}
      {sub === "transactions" && <TransactionsTab key={txnKey} api={reportApi} />}
      {sub === "usage" && <UsageTab api={reportApi} />}
      {sub === "pricing" && <PricingTab api={reportApi} />}

      {sub === "recharge" && (
      <div className="panel rise">
        <h2>Add funds</h2>
        <div className="row">
          {[100, 250, 500].map((d) => <button key={d} className="btn pri amt" disabled={busy} onClick={() => add(d)}>Add ${d}{w.priceSmsMicros > 0 && <span className="x">≈{Math.floor((d * MICROS) / w.priceSmsMicros).toLocaleString()} texts</span>}</button>)}
          <div className="money"><span>$</span><input inputMode="decimal" placeholder="Other" value={other} onChange={(e) => setOther(e.target.value.replace(/[^\d.]/g, ""))} /></div>
          <button className="btn" onClick={() => add(Number(other))}>Add</button>
        </div>
        <p className="hint">Charges your card on file instantly. Minimum $25.</p>

        <div className="divider" />

        <h2>Payment method</h2>
        <div className="cardrow">
          <div className="cc">
            <div className="chip">{w.card ? brandName(w.card.brand).toUpperCase().slice(0, 4) : "—"}</div>
            <div>{w.card ? cardLabel(w.card) : "No card on file"}
              <small>Used for your monthly plan, top-ups and auto-recharge</small></div>
          </div>
          <button className="btn soft" onClick={async () => {
            if (demo) return flash("Demo: this would open Stripe to update the card");
            try { const r = await api("/api/wallet/card"); openStripe(r.redirect); flash("Update your card in the Stripe tab"); } catch (e: any) { flash(e.message); }
          }}>{w.card ? "Change card" : "Add card"}</button>
        </div>

        <div className="divider" />

        <h2>Auto-recharge</h2>
        <div className="ar">
          <label className="toggle"><input type="checkbox" checked={arOn} onChange={(e) => setArOn(e.target.checked)} /><span /></label>
          <b>{arOn ? "On" : "Off"}</b>
          <div className={`fields ${arOn ? "" : "off"}`}>
            when my balance drops below
            <div className="money"><span>$</span><input value={arBelow} onChange={(e) => setArBelow(e.target.value.replace(/[^\d.]/g, ""))} /></div>
            add
            <div className="money"><span>$</span><input value={arAdd} onChange={(e) => setArAdd(e.target.value.replace(/[^\d.]/g, ""))} /></div>
          </div>
          <button className="btn" disabled={busy} onClick={async () => {
            if (demo) return flash(arOn ? `Auto-recharge on: add $${arAdd} below $${arBelow}` : "Auto-recharge off");
            setBusy(true);
            try { const r = await api("/api/wallet/auto-recharge", { on: arOn, belowDollars: Number(arBelow), addDollars: Number(arAdd) }); setW(r.view); flash(arOn ? "Auto-recharge saved" : "Auto-recharge off"); }
            catch (e: any) { flash(e.message); } finally { setBusy(false); }
          }}>Save</button>
        </div>
        {w.autoRecharge.lastError && <p className="hint" style={{ color: "var(--red)" }}>Last auto-recharge failed: {w.autoRecharge.lastError}</p>}
        <div className="infobox">
          <b>How your wallet works</b>
          <ul>
            <li>Texts are charged the moment they're sent or received, by segment.</li>
            <li>Phone numbers and A2P registration are charged monthly from this balance (see Pricing).</li>
            <li>Texting pauses automatically at $0 and resumes the moment you add funds.</li>
            <li>Credit is prepaid and non-refundable. Receipts for every top-up are in Transactions.</li>
          </ul>
        </div>
      </div>)}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
