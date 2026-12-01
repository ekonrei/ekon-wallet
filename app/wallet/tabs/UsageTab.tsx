"use client";
import { useEffect, useState } from "react";
import { Api, PRESETS, UsagePage, fmtPhone, preset, usd } from "../data";
import { DateFilter, Pager } from "./Filters";

const KIND: Record<string, [string, string]> = { sms_out: ["Sent", "p-texting"], sms_in: ["Received", "p-received"], mms: ["Picture", "p-mms"] };

/** Every text, one row each (like HighLevel's detailed message-by-message log). */
export default function UsageTab({ api }: { api: Api }) {
  const [range, setRange] = useState({ name: "7d", ...preset("7d") });
  const [kind, setKind] = useState("all");
  const [q, setQ] = useState("");
  const [qLive, setQLive] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [data, setData] = useState<UsagePage | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => { const t = setTimeout(() => { setQ(qLive); setPage(1); }, 300); return () => clearTimeout(t); }, [qLive]);
  const filters = { from: range.from, to: range.to, kind, q, page, limit };
  useEffect(() => {
    let live = true; setLoading(true); setErr("");
    api.usage(filters).then((d) => live && setData(d)).catch((e) => live && setErr(e.message)).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [range.from, range.to, kind, q, page, limit]); // eslint-disable-line

  return (
    <div className="panel rise">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div><h2 style={{ margin: 0 }}>Usage log</h2><p className="sub" style={{ margin: "2px 0 0", fontSize: 13 }}>Every text you sent or received, and what it cost.</p></div>
        <a className={`btn ${api.demo ? "disabled" : ""}`} href={api.usageCsv({ ...filters, page: undefined, limit: undefined })} onClick={(e) => api.demo && e.preventDefault()} download>⇩ Export CSV</a>
      </div>
      <div className="filters">
        <DateFilter value={range} onChange={(r) => { setRange(r); setPage(1); }} presets={PRESETS.filter(([k]) => k !== "year")} />
        <div className="seg sm">
          {[["all", "All"], ["sms_out", "Sent"], ["sms_in", "Received"], ["mms", "Pictures"]].map(([k, l]) => <button key={k} className={kind === k ? "on" : ""} onClick={() => { setKind(k); setPage(1); }}>{l}</button>)}
        </div>
        <div className="search"><span>⌕</span><input inputMode="tel" placeholder="Search a phone number" value={qLive} onChange={(e) => setQLive(e.target.value)} /></div>
      </div>
      {err ? <div className="empty">{err}</div> : !data ? <div className="skeleton" style={{ height: 300 }} /> : data.rows.length === 0 ? (
        <div className="empty">No texts in this range.</div>
      ) : (
        <div className={`tablewrap ${loading ? "loading" : ""}`}>
          <table className="hist usage">
            <thead><tr><th>Date</th><th>Type</th><th>Number</th><th className="r">Segments</th><th className="r">Charge</th></tr></thead>
            <tbody>{data.rows.map((u, i) => (
              <tr key={u.id} style={{ animationDelay: `${Math.min(i, 12) * 0.02}s` }}>
                <td className="when">{new Date(u.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" })}</td>
                <td><span className={`tag ${KIND[u.kind]?.[1] || ""}`}>{KIND[u.kind]?.[0] || u.kind}</span></td>
                <td className="mono">{fmtPhone(u.peer)}</td>
                <td className="r">{u.segments}</td>
                <td className="amt minus">{usd(u.amount, 3)}</td>
              </tr>))}
            </tbody>
          </table>
        </div>)}
      {data && data.total > 0 && <Pager page={page} limit={limit} total={data.total} onPage={setPage} onLimit={(l) => { setLimit(l); setPage(1); }} />}
    </div>
  );
}
