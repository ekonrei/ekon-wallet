"use client";
import { useEffect, useState } from "react";
import { Api, PRESETS, PRODUCTS, TxnPage, fmtWhen, preset, usd } from "../data";
import { DateFilter, Pager } from "./Filters";

export default function TransactionsTab({ api, initialProduct }: { api: Api; initialProduct?: string }) {
  const [range, setRange] = useState({ name: "30d", ...preset("30d") });
  const [type, setType] = useState("all");
  const [product, setProduct] = useState(initialProduct || "all");
  const [q, setQ] = useState("");
  const [qLive, setQLive] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [data, setData] = useState<TxnPage | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => { const t = setTimeout(() => { setQ(qLive); setPage(1); }, 300); return () => clearTimeout(t); }, [qLive]);
  const filters = { from: range.from, to: range.to, type, product, q, page, limit };
  useEffect(() => {
    let live = true; setLoading(true); setErr("");
    api.transactions(filters).then((d) => live && setData(d)).catch((e) => live && setErr(e.message)).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [range.from, range.to, type, product, q, page, limit]); // eslint-disable-line

  const reset = () => { setRange({ name: "30d", ...preset("30d") }); setType("all"); setProduct("all"); setQLive(""); setPage(1); };
  const active = range.name !== "30d" || type !== "all" || product !== "all" || q;

  return (
    <div className="panel rise">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Transactions</h2>
        <a className={`btn ${api.demo ? "disabled" : ""}`} href={api.txnCsv({ ...filters, page: undefined, limit: undefined })} onClick={(e) => api.demo && e.preventDefault()} download>⇩ Export CSV</a>
      </div>

      <div className="filters">
        <DateFilter value={range} onChange={(r) => { setRange(r); setPage(1); }} presets={PRESETS} />
        <div className="seg sm">
          {[["all", "All"], ["charge", "Charges"], ["credit", "Credits"]].map(([k, l]) => <button key={k} className={type === k ? "on" : ""} onClick={() => { setType(k); setPage(1); }}>{l}</button>)}
        </div>
        <select className="fsel" value={product} onChange={(e) => { setProduct(e.target.value); setPage(1); }}>
          {PRODUCTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <div className="search"><span>⌕</span><input placeholder="Search descriptions" value={qLive} onChange={(e) => setQLive(e.target.value)} /></div>
        {active && <button className="linkbtn" onClick={reset}>Reset</button>}
      </div>

      {data && (
        <div className="totals">
          <span><b>{data.total.toLocaleString()}</b> transaction{data.total === 1 ? "" : "s"}</span>
          <span>Charges <b>{usd(data.totals.charges)}</b></span>
          <span>Credits <b className="plus">{usd(data.totals.credits)}</b></span>
          <span>Net <b>{usd(data.totals.credits - data.totals.charges)}</b></span>
        </div>)}

      {err ? <div className="empty">{err}</div> : !data ? <div className="skeleton" style={{ height: 300 }} /> : data.rows.length === 0 ? (
        <div className="empty">No transactions match these filters.</div>
      ) : (
        <div className={`tablewrap ${loading ? "loading" : ""}`}>
          <table className="hist txn">
            <thead><tr><th>Date</th><th>Description</th><th>Product</th><th className="r">Amount</th><th className="r">Balance</th><th></th></tr></thead>
            <tbody>{data.rows.map((t, i) => (
              <tr key={t.id} style={{ animationDelay: `${Math.min(i, 12) * 0.025}s` }}>
                <td className="when">{fmtWhen(t.at)}</td>
                <td>{t.description}</td>
                <td><span className={`tag p-${t.product}`}>{t.productLabel}</span></td>
                <td className={`amt ${t.amount >= 0 ? "plus" : "minus"}`}>{t.amount >= 0 ? "+" : ""}{usd(t.amount, Math.abs(t.amount) < 10_000 ? 4 : 2)}</td>
                <td className="bal">{usd(t.balanceAfter)}</td>
                <td className="r">{t.receipt && !api.demo && <a className="linkbtn" href={api.receipt(t.id)} target="_blank">Receipt</a>}{t.receipt && api.demo && <span className="linkbtn">Receipt</span>}</td>
              </tr>))}
            </tbody>
          </table>
        </div>)}
      {data && data.total > 0 && <Pager page={page} limit={limit} total={data.total} onPage={setPage} onLimit={(l) => { setLimit(l); setPage(1); }} />}
    </div>
  );
}
