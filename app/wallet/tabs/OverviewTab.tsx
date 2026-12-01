"use client";
import { useEffect, useState } from "react";
import { Api, Overview, usd, fmtWhen } from "../data";

const monthLabel = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const shift = (m: string, n: number) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const COLORS: Record<string, string> = { sms_out: "#1A6BFF", sms_in: "#5B9BFF", mms: "#93C5FD", texting: "#1A6BFF", numbers: "#0EA5A4", registration: "#8B5CF6", screening: "#F59E0B", other_usage: "#F97316", fees_other: "#64748B", imessage: "#06B6D4" };

export default function OverviewTab({ api, onViewAll, onOverview }: { api: Api; onViewAll: () => void; onOverview?: (o: Overview) => void }) {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    setErr("");
    api.overview(month).then((d) => { if (live) { setO(d); if (month === thisMonth) onOverview?.(d); } }).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [month]); // eslint-disable-line

  if (err) return <div className="panel"><div className="empty">{err}</div></div>;
  if (!o) return <div className="panel"><div className="skeleton" style={{ height: 260 }} /></div>;

  const max = Math.max(1, ...o.daily.map((d) => d.texting + d.fees + d.usage));
  const total = o.products.reduce((a, p) => a + p.amount, 0);
  const today = new Date().toISOString().slice(0, 10);
  const h = hover != null && o.daily[hover]?.date <= today ? o.daily[hover] : null;

  return (<>
    <div className="panel rise">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Usage overview</h2>
        <div className="monthnav">
          <button className="btn" onClick={() => setMonth(shift(month, -1))} aria-label="Previous month">‹</button>
          <b>{monthLabel(month)}</b>
          <button className="btn" disabled={month >= thisMonth} onClick={() => setMonth(shift(month, 1))} aria-label="Next month">›</button>
        </div>
      </div>

      <div className="summary">
        <div><span>Spent</span><b>{usd(o.spent)}</b>
          {o.changePct != null && <em className={o.changePct > 0 ? "up" : "down"}>{o.changePct > 0 ? "▲" : "▼"} {Math.abs(o.changePct)}% {o.compareLabel || "vs last month"}</em>}</div>
        <div><span>Last month</span><b>{usd(o.spentPrev)}</b></div>
        <div><span>Added</span><b>{usd(o.added)}</b></div>
        <div><span>Texts sent</span><b>{o.counts.sent.toLocaleString()}</b><em>{o.counts.sentSegments.toLocaleString()} segments</em></div>
        <div><span>Replies</span><b>{o.counts.received.toLocaleString()}</b>{o.counts.sent > 0 && <em>{((o.counts.received / o.counts.sent) * 100).toFixed(1)}% reply rate</em>}</div>
      </div>

      <div className="chartwrap">
        <div className="charthead">
          <span className="legend"><i style={{ background: "#1A6BFF" }} />Texting</span>
          <span className="legend"><i style={{ background: "#8B5CF6" }} />Numbers & registration</span>
          <span className="legend"><i style={{ background: "#F59E0B" }} />Screening & other</span>
          <span className="chartmax">{usd(max)} max/day</span>
        </div>
        <div className="chart" onMouseLeave={() => setHover(null)}>
          {o.daily.map((d, i) => {
            const t = d.texting + d.fees + d.usage;
            return (
              <div key={d.date} className={`col ${d.date === today ? "today" : ""} ${d.date > today ? "future" : ""}`} onMouseEnter={() => setHover(i)}>
                <div className="stack" style={{ height: `${(t / max) * 100}%`, animationDelay: `${i * 0.012}s` }}>
                  {d.usage > 0 && <span style={{ flexGrow: d.usage, background: "#F59E0B" }} />}
                  {d.fees > 0 && <span style={{ flexGrow: d.fees, background: "#8B5CF6" }} />}
                  {d.texting > 0 && <span style={{ flexGrow: d.texting, background: "#1A6BFF" }} />}
                </div>
                {(i === 0 || (i + 1) % 5 === 0) && <small>{Number(d.date.slice(8))}</small>}
              </div>);
          })}
          {h && (
            <div className="tip" style={{ left: `${((hover! + 0.5) / o.daily.length) * 100}%` }}>
              <b>{new Date(h.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</b>
              <div>Texting <span>{usd(h.texting)}</span></div>
              {h.fees > 0 && <div>Numbers & registration <span>{usd(h.fees)}</span></div>}
              {h.usage > 0 && <div>Screening & other <span>{usd(h.usage)}</span></div>}
              <div className="tt">Total <span>{usd(h.texting + h.fees + h.usage)}</span></div>
            </div>)}
        </div>
      </div>
    </div>

    <div className="twocol">
      <div className="panel rise d1">
        <h2>Top products</h2>
        {o.products.length === 0 ? <div className="empty">No charges this month.</div> : (
          <div className="prodlist">
            {o.products.map((p, i) => (
              <div key={p.key} className="prod" style={{ animationDelay: `${0.05 * i}s` }}>
                <div className="prodtop"><span><i style={{ background: COLORS[p.key] || "#94A3B8" }} />{p.label}</span><b>{usd(p.amount)}</b></div>
                <div className="bar"><span style={{ width: `${total ? (p.amount / total) * 100 : 0}%`, background: COLORS[p.key] || "#94A3B8" }} /></div>
                <div className="when">{p.detail ? `${p.detail} · ` : ""}{total ? Math.round((p.amount / total) * 100) : 0}% of spend</div>
              </div>))}
          </div>)}
      </div>
      <div className="panel rise d2">
        <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Recent activity</h2><button className="linkbtn" onClick={onViewAll}>View all transactions →</button></div>
        <div className="recent">
          {o.recent.map((t) => (
            <div key={t.id} className="rrow">
              <span className={`tag p-${t.product}`}>{t.productLabel}</span>
              <div className="rdesc">{t.description}<div className="when">{fmtWhen(t.at)}</div></div>
              <b className={t.amount >= 0 ? "plus" : ""}>{t.amount >= 0 ? "+" : ""}{usd(t.amount)}</b>
            </div>))}
        </div>
      </div>
    </div>
  </>);
}
