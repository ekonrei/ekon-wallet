"use client";
import { useEffect, useState } from "react";

type Row = { id: string; name: string; link: string; balance_micros: number; paused: boolean; auto_recharge: boolean; price_sms_micros: number; card_last4: string | null; ready_sub_account_id: string | null };
const usd = (m: number) => "$" + (Number(m) / 1e6).toFixed(2);

export default function Admin() {
  const [secret, setSecret] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [f, setF] = useState({ name: "", locationId: "", readySubAccountId: "", email: "", priceCents: "1.2", startingCreditDollars: "" });
  const [msg, setMsg] = useState("");
  const [feesFor, setFeesFor] = useState<Row | null>(null);
  const [fees, setFees] = useState<any[]>([]);
  const [nf, setNf] = useState({ name: "", dollars: "", monthly: true });
  const [stdFees, setStdFees] = useState(true);

  async function loadFees(r: Row) {
    setFeesFor(r);
    const res = await fetch(`/api/admin/fees?locationId=${encodeURIComponent(r.id)}`, { headers: headers(), cache: "no-store" });
    setFees(res.ok ? await res.json() : []);
  }
  async function addFee() {
    if (!feesFor) return;
    const res = await fetch("/api/admin/fees", { method: "POST", headers: headers(), body: JSON.stringify({ locationId: feesFor.id, ...nf }) });
    const d = await res.json(); if (!res.ok) return setMsg(d.error);
    setNf({ name: "", dollars: "", monthly: true }); loadFees(feesFor); load();
  }
  async function stopFee(id: number) {
    await fetch(`/api/admin/fees?id=${id}`, { method: "DELETE", headers: headers() });
    if (feesFor) loadFees(feesFor);
  }

  useEffect(() => { try { setSecret(sessionStorage.getItem("ekon_admin") || ""); } catch {} }, []);
  const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${secret}` });

  async function load() {
    try { sessionStorage.setItem("ekon_admin", secret); } catch {}
    const r = await fetch("/api/admin/locations", { headers: headers(), cache: "no-store" });
    if (!r.ok) return setMsg("Wrong admin secret");
    setRows(await r.json()); setMsg("");
  }
  async function add() {
    const r = await fetch("/api/admin/locations", {
      method: "POST", headers: headers(),
      body: JSON.stringify({ ...f, standardFees: stdFees, priceSmsMicros: Math.round(Number(f.priceCents) * 10_000) }),
    });
    const d = await r.json();
    if (!r.ok) return setMsg(d.error || "Failed");
    setMsg("Client added. Their wallet link is in the list below.");
    setF({ name: "", locationId: "", readySubAccountId: "", email: "", priceCents: "1.2", startingCreditDollars: "" });
    load();
  }
  const input = (k: keyof typeof f, label: string, ph = "") => (
    <label style={{ display: "grid", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--slate)" }}>{label}
      <input className="btn" style={{ textAlign: "left", fontWeight: 500 }} placeholder={ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );

  return (
    <div className="wrap">
      <h1 className="rise">Wallet admin</h1>
      <p className="sub rise d1" style={{ marginBottom: 18 }}>Add clients and copy the link for their HighLevel menu.</p>

      {!rows ? (
        <div className="panel rise d2 row">
          <input className="btn" type="password" placeholder="Admin secret" value={secret} onChange={(e) => setSecret(e.target.value)} style={{ flex: 1, textAlign: "left" }} />
          <button className="btn pri" onClick={load}>Open</button>
          {msg && <span style={{ color: "var(--red)" }}>{msg}</span>}
        </div>
      ) : (<>
        <div className="panel rise d2">
          <h2>Add a client</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            {input("name", "Client / company name", "Smith Home Buyers")}
            {input("email", "Billing email (optional)", "owner@smithhomes.com")}
            {input("locationId", "HighLevel location ID", "Settings → Business Profile")}
            {input("readySubAccountId", "Ready sub-account ID", "From Ready → Sub-accounts")}
            {input("priceCents", "Price per text (cents)", "1.2")}
            {input("startingCreditDollars", "Starting credit $ (optional)", "25")}
          </div>
          <label className="row" style={{ marginTop: 12, gap: 8, fontSize: 13, color: "var(--slate)", cursor: "pointer" }}>
            <input type="checkbox" checked={stdFees} onChange={(e) => setStdFees(e.target.checked)} />
            Add standard fees (brand $5/mo, campaign $20/mo, vetting $79 once). Charged right away. Phone numbers are charged when bought.
          </label>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn pri" onClick={add}>Add client</button>
            {msg && <span className="sub">{msg}</span>}
          </div>
        </div>

        <div className="panel rise d3">
          <h2>Real-time charging</h2>
          <p className="sub" style={{ marginBottom: 10 }}>One time: tell Ready to notify this app on every message. Copy the secret it shows into Vercel as READY_WEBHOOK_SECRET, then redeploy.</p>
          <button className="btn soft" onClick={async () => {
            const r = await fetch("/api/admin/ready-webhook", { method: "POST", headers: headers() });
            const d = await r.json();
            setMsg(d.secret ? `Webhook connected. Secret (shown once): ${d.secret}` : d.error ? `Ready said: ${d.error}` : "Connected. Ready didn't return a secret; check Ready's webhook settings.");
          }}>Connect Ready webhooks</button>
        </div>

        <div className="panel rise d4">
          <h2>Clients</h2>
          {rows.length === 0 ? <div className="empty">No clients yet.</div> : (
            <table>
              <thead><tr><th>Client</th><th className="r">Balance</th><th>Status</th><th>Wallet link</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.name}</b><div className="when">{r.id}{r.ready_sub_account_id ? "" : " · no Ready ID"}</div></td>
                  <td className="amt">{usd(r.balance_micros)}</td>
                  <td><span className={`pill ${r.paused ? "off" : "on"}`}><i />{r.paused ? "Paused" : "Active"}</span></td>
                  <td><button className="btn soft" onClick={() => { navigator.clipboard.writeText(r.link); setMsg(`Copied link for ${r.name}`); }}>Copy link</button>
                      <a className="btn" style={{ marginLeft: 6, textDecoration: "none" }} href={r.link} target="_blank">Open</a>
                      <button className="btn" style={{ marginLeft: 6 }} onClick={async () => {
                        setMsg(`Sending 500 fake texts for ${r.name}… open their wallet to watch`);
                        const res = await fetch("/api/admin/simulate", { method: "POST", headers: headers(), body: JSON.stringify({ locationId: r.id, count: 500 }) });
                        const d = await res.json(); setMsg(d.error || `Charged ${d.charged} fake texts to ${r.name}`); load();
                      }}>Simulate 500 texts</button>
                      <button className="btn" style={{ marginLeft: 6 }} onClick={() => loadFees(r)}>Fees</button></td>
                </tr>))}
              </tbody>
            </table>)}
        </div>
        {feesFor && (
          <div className="panel rise">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>Fees · {feesFor.name}</h2>
              <button className="btn" onClick={() => setFeesFor(null)}>Close</button>
            </div>
            <p className="sub" style={{ margin: "6px 0 12px" }}>Monthly fees come out of the wallet on the same day each month. One-time fees come out once.</p>
            {fees.length === 0 ? <div className="empty">No fees.</div> : (
              <table>
                <thead><tr><th>Fee</th><th className="r">Amount</th><th>Repeats</th><th>Next charge</th><th></th></tr></thead>
                <tbody>{fees.map((x) => (
                  <tr key={x.id} style={{ opacity: x.active ? 1 : 0.45 }}>
                    <td><b>{x.name}</b></td>
                    <td className="amt">{usd(x.amount_micros)}</td>
                    <td>{x.every_months ? "Monthly" : "One time"}</td>
                    <td className="when">{x.active ? x.next_due : x.every_months ? "Stopped" : "Charged"}</td>
                    <td>{x.active && <button className="btn" onClick={() => stopFee(x.id)}>Stop</button>}</td>
                  </tr>))}
                </tbody>
              </table>)}
            <div className="row" style={{ marginTop: 14 }}>
              <input className="btn" style={{ textAlign: "left", flex: 1 }} placeholder="Fee name (e.g. Extra phone number)" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} />
              <input className="btn" style={{ textAlign: "left", width: 110 }} placeholder="$ amount" value={nf.dollars} onChange={(e) => setNf({ ...nf, dollars: e.target.value.replace(/[^\d.]/g, "") })} />
              <label className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={nf.monthly} onChange={(e) => setNf({ ...nf, monthly: e.target.checked })} />Monthly</label>
              <button className="btn pri" onClick={addFee}>Add fee</button>
            </div>
          </div>
        )}
      </>)}
    </div>
  );
}
