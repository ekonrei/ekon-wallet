"use client";
import { useEffect, useState } from "react";
import { Api, Pricing, usd } from "../data";

export default function PricingTab({ api }: { api: Api }) {
  const [p, setP] = useState<Pricing | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.pricing().then(setP).catch((e) => setErr(e.message)); }, []); // eslint-disable-line
  if (err) return <div className="panel"><div className="empty">{err}</div></div>;
  if (!p) return <div className="panel"><div className="skeleton" style={{ height: 240 }} /></div>;
  const monthly = p.recurring.filter((r) => r.monthly).reduce((a, r) => a + r.amount, 0);
  return (
    <div className="twocol">
      <div className="panel rise">
        <h2>Your rates</h2>
        <div className="rates">
          {p.rates.map((r) => (
            <div key={r.label} className="rate">
              <div><b>{r.label}</b><div className="when">{r.unit}</div></div>
              <span>{r.price}</span>
            </div>))}
        </div>
        <p className="hint">A text segment is up to 160 characters (70 if it has emojis or special characters). Longer texts use more segments.</p>
      </div>
      <div className="panel rise d1">
        <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Recurring charges</h2>{monthly > 0 && <span className="pill on" style={{ background: "var(--blue-50)", color: "var(--blue-d)" }}>{usd(monthly)}/month</span>}</div>
        {p.recurring.length === 0 ? <div className="empty">No recurring charges.</div> : (
          <div className="rates" style={{ marginTop: 10 }}>
            {p.recurring.map((r) => (
              <div key={r.id} className="rate">
                <div><b>{r.name}</b><div className="when">{r.monthly ? `Next charge ${new Date(r.nextDue + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : `One time · ${new Date(r.nextDue + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}</div></div>
                <span>{usd(r.amount)}{r.monthly ? <small>/mo</small> : ""}</span>
              </div>))}
          </div>)}
        <p className="hint">Recurring charges come out of your wallet balance automatically on their due date.</p>
      </div>
    </div>
  );
}
