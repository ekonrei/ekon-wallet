"use client";
import { preset } from "../data";

type R = { name: string; from: string; to: string };

/** Date preset dropdown with a custom from/to range, like HighLevel's billing filters. */
export function DateFilter({ value, onChange, presets }: { value: R; onChange: (r: R) => void; presets: [string, string][] }) {
  return (
    <div className="datef">
      <span className="cal">📅</span>
      <select className="fsel" value={value.name} onChange={(e) => {
        const n = e.target.value;
        onChange(n === "custom" ? { ...value, name: "custom" } : { name: n, ...preset(n) });
      }}>
        {presets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      {value.name === "custom" && (<>
        <input type="date" className="fsel" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
        <span className="when">to</span>
        <input type="date" className="fsel" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
      </>)}
    </div>
  );
}

export function Pager({ page, limit, total, onPage, onLimit }: { page: number; limit: number; total: number; onPage: (p: number) => void; onLimit: (l: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const from = (page - 1) * limit + 1, to = Math.min(total, page * limit);
  return (
    <div className="pager">
      <span className="when">Showing {from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}</span>
      <div className="row" style={{ gap: 6 }}>
        <select className="fsel" value={limit} onChange={(e) => onLimit(Number(e.target.value))}>
          {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} per page</option>)}
        </select>
        <button className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹ Prev</button>
        <span className="pg">Page {page} of {pages}</span>
        <button className="btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next ›</button>
      </div>
    </div>
  );
}
