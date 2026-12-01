"use client";
import { useEffect, useMemo, useState } from "react";

type Row = {
  id: string; name: string; link: string; balance_micros: number; paused: boolean; pause_enabled: boolean; auto_recharge: boolean;
  price_sms_micros: number | null; card_last4: string | null; card_brand: string | null; ready_sub_account_id: string | null; active: boolean;
};
type Product = { key: string; name: string; category: string; unit: string; billing: "per_unit" | "monthly" | "one_time" | "cost_plus"; ready_cost_micros: number; price_micros: number; markup_pct: number; enabled: boolean; auto_add: boolean; note: string | null };
type Tab = "clients" | "pricing" | "profit" | "setup";

const usd = (m: number, dp = 2) => (m < 0 ? "-$" : "$") + (Math.abs(Number(m)) / 1e6).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const perUnitDp = (m: number) => (Math.abs(m) < 1_000_000 ? 4 : 2);
const toMicros = (dollars: string) => Math.round(Number(dollars) * 1_000_000);

export default function Admin() {
  const [secret, setSecret] = useState("");
  const [authed, setAuthed] = useState(false);
  const [tab, setTab] = useState<Tab>("clients");
  const [rows, setRows] = useState<Row[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [draft, setDraft] = useState<Record<string, any>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<any>(null);
  const [f, setF] = useState({ name: "", locationId: "", readySubAccountId: "", email: "", priceCents: "", startingCreditDollars: "" });
  const [stdFees, setStdFees] = useState(true);
  const [importFees, setImportFees] = useState(true);
  const [importResult, setImportResult] = useState<any>(null);
  const [edit, setEdit] = useState<Row | null>(null);
  const [editVals, setEditVals] = useState({ readySubAccountId: "", priceCents: "", pauseEnabled: true });
  const [feesFor, setFeesFor] = useState<Row | null>(null);
  const [fees, setFees] = useState<any[]>([]);
  const [nf, setNf] = useState({ name: "", dollars: "", monthly: true });
  const [pick, setPick] = useState("");
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [profit, setProfit] = useState<any>(null);
  const [webhookSecret, setWebhookSecret] = useState("");

  useEffect(() => { try { setSecret(sessionStorage.getItem("ekon_admin") || ""); } catch {} }, []);
  const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${secret}` });
  const say = (t: string) => { setMsg(t); setTimeout(() => setMsg((m) => (m === t ? "" : m)), 6000); };
  async function call(path: string, method = "GET", body?: any) {
    const r = await fetch(path, { method, headers: headers(), cache: "no-store", body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || (r.status === 401 ? "Wrong admin password" : "Something went wrong"));
    return d;
  }
  const loadClients = async () => setRows(await call("/api/admin/locations"));
  const loadProducts = async () => { const p = await call("/api/admin/products"); setProducts(p); setDraft({}); };
  const loadProfit = async (m = month) => setProfit(await call(`/api/admin/profit?month=${m}`));

  async function login() {
    try {
      await loadClients(); setAuthed(true); setMsg("");
      try { sessionStorage.setItem("ekon_admin", secret); } catch {}
      loadProducts().catch(() => say("Run supabase/add-wallet-v2.sql to turn on the price list."));
      call("/api/admin/status").then(setStatus).catch(() => {});
    } catch (e: any) { setMsg(e.message); }
  }
  useEffect(() => { if (authed && tab === "profit") loadProfit().catch((e) => say(e.message)); }, [authed, tab]); // eslint-disable-line

  // ---------- clients ----------
  async function addClient() {
    setBusy(true);
    try {
      await call("/api/admin/locations", "POST", { ...f, standardFees: stdFees, priceSmsMicros: f.priceCents ? Math.round(Number(f.priceCents) * 10_000) : null });
      setF({ name: "", locationId: "", readySubAccountId: "", email: "", priceCents: "", startingCreditDollars: "" });
      say("Client added. Copy their wallet link from the list."); await loadClients();
    } catch (e: any) { say(e.message); } finally { setBusy(false); }
  }
  async function runImport() {
    setBusy(true); setImportResult(null);
    try { const r = await call("/api/admin/import", "POST", { standardFees: importFees }); setImportResult(r); await loadClients(); }
    catch (e: any) { say(e.message); } finally { setBusy(false); }
  }
  function openEdit(r: Row) {
    setEdit(r); setFeesFor(null);
    setEditVals({ readySubAccountId: r.ready_sub_account_id || "", priceCents: r.price_sms_micros != null ? String(r.price_sms_micros / 10_000) : "", pauseEnabled: r.pause_enabled !== false });
  }
  async function saveEdit() {
    if (!edit) return;
    try {
      await call("/api/admin/locations", "PATCH", { id: edit.id, readySubAccountId: editVals.readySubAccountId, priceSmsMicros: editVals.priceCents === "" ? null : Math.round(Number(editVals.priceCents) * 10_000), pauseEnabled: editVals.pauseEnabled });
      setEdit(null); say("Saved"); loadClients();
    } catch (e: any) { say(e.message); }
  }
  async function loadFees(r: Row) { setFeesFor(r); setEdit(null); setFees(await call(`/api/admin/fees?locationId=${encodeURIComponent(r.id)}`)); }
  async function addFee() {
    if (!feesFor) return;
    try {
      await call("/api/admin/fees", "POST", pick ? { locationId: feesFor.id, productKey: pick } : { locationId: feesFor.id, ...nf });
      setNf({ name: "", dollars: "", monthly: true }); setPick(""); loadFees(feesFor); loadClients();
    } catch (e: any) { say(e.message); }
  }
  async function stopFee(id: number) { await call(`/api/admin/fees?id=${id}`, "DELETE"); if (feesFor) loadFees(feesFor); }
  async function simulate(r: Row) {
    say(`Sending 500 test texts for ${r.name}… open their wallet to watch`);
    try { const d = await call("/api/admin/simulate", "POST", { locationId: r.id, count: 500 }); say(`Charged ${d.charged} test texts to ${r.name}`); loadClients(); }
    catch (e: any) { say(e.message); }
  }

  // ---------- pricing ----------
  const val = (p: Product, k: keyof Product) => (draft[p.key] && k in draft[p.key] ? draft[p.key][k] : p[k]);
  const setVal = (p: Product, k: keyof Product, v: any) => setDraft({ ...draft, [p.key]: { ...(draft[p.key] || {}), [k]: v } });
  const dirty = Object.keys(draft).length > 0;
  async function savePrices() {
    setBusy(true);
    try {
      const list = Object.entries(draft).map(([key, v]) => ({ key, ...v }));
      const r = await call("/api/admin/products", "PUT", { products: list });
      setProducts(r.products); setDraft({}); say("Prices saved. They apply from now on.");
    } catch (e: any) { say(e.message); } finally { setBusy(false); }
  }
  const grouped = useMemo(() => {
    const g: Record<string, Product[]> = {};
    for (const p of products) (g[p.category] ||= []).push(p);
    return g;
  }, [products]);

  // ---------- setup ----------
  async function connectWebhook() {
    try { const d = await call("/api/admin/ready-webhook", "POST"); setWebhookSecret(d.secret || ""); say(d.secret ? "Ready webhook connected." : "Connected, but Ready didn't return a new secret (it only shows once)."); }
    catch (e: any) { say(e.message); }
  }

  const input = (obj: any, set: (v: any) => void, k: string, label: string, ph = "") => (
    <label className="fld"><span>{label}</span><input placeholder={ph} value={obj[k]} onChange={(e) => set({ ...obj, [k]: e.target.value })} /></label>
  );
  const statusCell = (r: Row) => {
    if (!r.active) return <span className="pill" style={{ background: "#F1F5F9", color: "var(--slate)" }}><i />Off</span>;
    if (r.paused) return <span className="pill off"><i />Paused</span>;
    if (r.balance_micros < 0) return <span className="pill wait"><i />Owes</span>;
    return <span className="pill on"><i />Active</span>;
  };

  if (!authed) {
    return (
      <div className="wrap" style={{ maxWidth: 520 }}>
        <h1 className="rise">Wallet admin</h1>
        <div className="panel rise d1 row" style={{ marginTop: 14 }}>
          <input className="btn" type="password" placeholder="Admin password" value={secret} onChange={(e) => setSecret(e.target.value)} onKeyDown={(e) => e.key === "Enter" && login()} style={{ flex: 1, textAlign: "left" }} />
          <button className="btn pri" onClick={login}>Open</button>
        </div>
        {msg && <p className="hint" style={{ color: "var(--red)" }}>{msg}</p>}
      </div>
    );
  }

  return (
    <div className="wrap" style={{ maxWidth: 1060 }}>
      <div className="head rise"><div><h1>Wallet admin</h1><p className="sub">Clients, prices for everything Ready bills you, and profit.</p></div></div>
      <div className="subtabs rise d1">
        {([["clients", `Clients · ${rows.length}`], ["pricing", "Pricing"], ["profit", "Profit"], ["setup", "Setup"]] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {msg && <div className="note rise">{msg}</div>}

      {tab === "clients" && (<>
        <div className="panel rise d2">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>Clients</h2>
            <div className="row" style={{ gap: 8 }}>
              <label className="row" style={{ gap: 6, fontSize: 12, color: "var(--slate)" }}><input type="checkbox" checked={importFees} onChange={(e) => setImportFees(e.target.checked)} />standard fees</label>
              <button className="btn soft" disabled={busy || !status?.ready} title={status?.ready ? "" : "Add READY_API_KEY in Vercel first"} onClick={runImport}>{busy ? "Working…" : "Import from Ready"}</button>
            </div>
          </div>
          {importResult && (
            <div className="note" style={{ marginTop: 10 }}>
              Imported: <b>{importResult.created.length}</b> new{importResult.created.length ? ` (${importResult.created.join(", ")})` : ""} · linked {importResult.linked.length}
              {importResult.skipped.length > 0 && <ul style={{ margin: "6px 0 0 16px" }}>{importResult.skipped.map((s: any, i: number) => <li key={i}>{s.location}: {s.why}</li>)}</ul>}
              <div className="hint">Imported clients keep texting at $0 (their balance goes negative) until their first top-up, so nobody gets cut off.</div>
            </div>)}
          {rows.length === 0 ? <div className="empty">No clients yet.</div> : (
            <table style={{ marginTop: 10 }}>
              <thead><tr><th>Client</th><th className="r">Balance</th><th>Status</th><th>Text price</th><th></th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.name}</b><div className="when">{r.id}{r.ready_sub_account_id ? ` · Ready #${r.ready_sub_account_id}` : " · not linked to Ready"}{r.card_last4 ? ` · ${r.card_brand === "link" ? "Link" : `•••• ${r.card_last4}`}` : ""}</div></td>
                  <td className="amt">{usd(r.balance_micros)}</td>
                  <td>{statusCell(r)}{r.pause_enabled === false && <div className="when">pausing off</div>}</td>
                  <td className="when">{r.price_sms_micros != null ? `${(r.price_sms_micros / 10_000).toFixed(2)}¢ custom` : "price list"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn soft" onClick={() => { navigator.clipboard.writeText(r.link); say(`Copied wallet link for ${r.name}`); }}>Copy link</button>
                    <a className="btn" style={{ marginLeft: 6, textDecoration: "none" }} href={r.link} target="_blank">Open</a>
                    <button className="btn" style={{ marginLeft: 6 }} onClick={() => openEdit(r)}>Edit</button>
                    <button className="btn" style={{ marginLeft: 6 }} onClick={() => loadFees(r)}>Fees</button>
                    {status?.simulate && <button className="btn" style={{ marginLeft: 6 }} onClick={() => simulate(r)}>Test 500</button>}
                  </td>
                </tr>))}
              </tbody>
            </table>)}
        </div>

        {edit && (
          <div className="panel rise">
            <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Edit · {edit.name}</h2><button className="btn" onClick={() => setEdit(null)}>Close</button></div>
            <div className="grid3" style={{ marginTop: 12 }}>
              {input(editVals, setEditVals, "readySubAccountId", "Ready sub-account ID", "From Ready → Sub-accounts")}
              {input(editVals, setEditVals, "priceCents", "Custom text price (cents)", "Blank = price list")}
              <label className="fld"><span>Pause texting at $0</span>
                <select value={editVals.pauseEnabled ? "on" : "off"} onChange={(e) => setEditVals({ ...editVals, pauseEnabled: e.target.value === "on" })}>
                  <option value="on">On (prepaid)</option><option value="off">Off (balance can go negative)</option>
                </select></label>
            </div>
            <p className="hint">Changing the Ready sub-account restarts billing from that sub-account's newest message.</p>
            <button className="btn pri" onClick={saveEdit}>Save</button>
          </div>)}

        {feesFor && (
          <div className="panel rise">
            <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Fees · {feesFor.name}</h2><button className="btn" onClick={() => setFeesFor(null)}>Close</button></div>
            <p className="sub" style={{ margin: "6px 0 12px" }}>Monthly fees come out on the same day each month. One-time fees come out once. Phone numbers are added automatically when bought.</p>
            {fees.length === 0 ? <div className="empty">No fees.</div> : (
              <table>
                <thead><tr><th>Fee</th><th className="r">Amount</th><th>Repeats</th><th>Next charge</th><th></th></tr></thead>
                <tbody>{fees.map((x) => (
                  <tr key={x.id} style={{ opacity: x.active ? 1 : 0.45 }}>
                    <td><b>{x.name}</b></td><td className="amt">{usd(x.amount_micros)}</td>
                    <td>{x.every_months ? "Monthly" : "One time"}</td>
                    <td className="when">{x.active ? x.next_due : x.every_months ? "Stopped" : "Charged"}</td>
                    <td>{x.active && <button className="btn" onClick={() => stopFee(x.id)}>Stop</button>}</td>
                  </tr>))}
                </tbody>
              </table>)}
            <div className="row" style={{ marginTop: 14 }}>
              <select className="btn" value={pick} onChange={(e) => setPick(e.target.value)} style={{ textAlign: "left" }}>
                <option value="">Custom fee…</option>
                {products.filter((p) => p.enabled && (p.billing === "monthly" || p.billing === "one_time") && p.key !== "phone_number").map((p) => (
                  <option key={p.key} value={p.key}>{p.name} · {usd(p.price_micros)}{p.billing === "monthly" ? "/mo" : " once"}</option>))}
              </select>
              {!pick && (<>
                <input className="btn" style={{ textAlign: "left", flex: 1 }} placeholder="Fee name" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} />
                <input className="btn" style={{ textAlign: "left", width: 100 }} placeholder="$ amount" value={nf.dollars} onChange={(e) => setNf({ ...nf, dollars: e.target.value.replace(/[^\d.]/g, "") })} />
                <label className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={nf.monthly} onChange={(e) => setNf({ ...nf, monthly: e.target.checked })} />Monthly</label>
              </>)}
              <button className="btn pri" onClick={addFee}>Add fee</button>
            </div>
          </div>)}

        <div className="panel rise d3">
          <h2>Add a client by hand</h2>
          <p className="sub" style={{ marginBottom: 12 }}>Clients already sending through Ready can be imported in one click above instead.</p>
          <div className="grid3">
            {input(f, setF, "name", "Client / company name", "Smith Home Buyers")}
            {input(f, setF, "locationId", "HighLevel location ID", "Settings → Business Profile")}
            {input(f, setF, "readySubAccountId", "Ready sub-account ID (optional)", "From Ready → Sub-accounts")}
            {input(f, setF, "email", "Billing email (optional)", "owner@smithhomes.com")}
            {input(f, setF, "priceCents", "Custom text price ¢ (optional)", "Blank = price list")}
            {input(f, setF, "startingCreditDollars", "Starting credit $ (optional)", "25")}
          </div>
          <label className="row" style={{ marginTop: 12, gap: 8, fontSize: 13, color: "var(--slate)" }}>
            <input type="checkbox" checked={stdFees} onChange={(e) => setStdFees(e.target.checked)} />
            Add the standard fees from Pricing ({products.filter((p) => p.enabled && p.auto_add).map((p) => p.name).join(", ") || "none set"}). Charged right away.
          </label>
          <button className="btn pri" style={{ marginTop: 12 }} disabled={busy} onClick={addClient}>Add client</button>
        </div>
      </>)}

      {tab === "pricing" && (
        <div className="panel rise d2">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div><h2 style={{ margin: 0 }}>Pricing</h2><p className="sub" style={{ margin: "4px 0 0" }}>Everything Ready bills you for, and what you charge clients. Changes apply from now on.</p></div>
            <button className="btn pri" disabled={!dirty || busy} onClick={savePrices}>{dirty ? "Save prices" : "Saved"}</button>
          </div>
          {products.length === 0 && <div className="empty">No price list yet. Run supabase/add-wallet-v2.sql in Supabase.</div>}
          {Object.entries(grouped).map(([cat, list]) => (
            <div key={cat} style={{ marginTop: 16 }}>
              <h3 className="grp">{cat}</h3>
              <table className="pricetable">
                <thead><tr><th>Item</th><th className="r">Ready charges you</th><th className="r">You charge</th><th className="r">Margin</th><th>On</th><th>New clients</th></tr></thead>
                <tbody>{list.map((p) => {
                  const cost = Number(val(p, "ready_cost_micros")), price = Number(val(p, "price_micros")), mk = Number(val(p, "markup_pct"));
                  const margin = price - cost, pct = cost > 0 ? Math.round((margin / cost) * 100) : null;
                  return (
                    <tr key={p.key} style={{ opacity: val(p, "enabled") ? 1 : 0.5 }}>
                      <td><b>{p.name}</b><div className="when">{p.unit}{p.note ? ` · ${p.note}` : ""}</div></td>
                      {p.billing === "cost_plus" ? (<>
                        <td className="r when">their actual cost</td>
                        <td className="r"><div className="moneyin"><input value={val(p, "markup_pct")} onChange={(e) => setVal(p, "markup_pct", e.target.value.replace(/[^\d.]/g, ""))} /><em>% markup</em></div></td>
                        <td className="r"><b className="plus">+{mk}%</b></td>
                        <td><input type="checkbox" checked={!!val(p, "enabled")} onChange={(e) => setVal(p, "enabled", e.target.checked)} /></td>
                        <td className="when">-</td>
                      </>) : (<>
                        <td className="r"><div className="moneyin"><em>$</em><input value={draft[p.key]?._cost ?? (cost / 1e6).toFixed(perUnitDp(cost))} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setDraft({ ...draft, [p.key]: { ...(draft[p.key] || {}), _cost: v, ready_cost_micros: toMicros(v) } }); }} /></div></td>
                        <td className="r"><div className="moneyin strong"><em>$</em><input value={draft[p.key]?._price ?? (price / 1e6).toFixed(perUnitDp(price))} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setDraft({ ...draft, [p.key]: { ...(draft[p.key] || {}), _price: v, price_micros: toMicros(v) } }); }} /></div></td>
                        <td className="r"><b className={margin >= 0 ? "plus" : ""} style={margin < 0 ? { color: "var(--red)" } : {}}>{usd(margin, perUnitDp(Math.max(price, cost)))}</b>{pct != null && <div className="when">{pct}%</div>}</td>
                        <td><input type="checkbox" checked={!!val(p, "enabled")} onChange={(e) => setVal(p, "enabled", e.target.checked)} /></td>
                        <td>{p.billing === "monthly" || p.billing === "one_time" ? (p.key === "phone_number" ? <span className="when">when bought</span> : <input type="checkbox" checked={!!val(p, "auto_add")} onChange={(e) => setVal(p, "auto_add", e.target.checked)} />) : <span className="when">-</span>}</td>
                      </>)}
                    </tr>);
                })}</tbody>
              </table>
            </div>))}
          <p className="hint" style={{ marginTop: 14 }}>
            Texts are charged the moment Ready reports them, using Ready's exact segment count. "Ready charges you" for texts is Ready's list price; the Profit tab uses the exact cost Ready reports for each text, carrier fees included.
            Usage items marked "cost + markup" are charged daily from Ready's report for each client. A client with a custom text price uses it instead of the list price for texts.
          </p>
        </div>)}

      {tab === "profit" && (
        <div className="panel rise d2">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>Profit</h2>
            <input type="month" className="btn" value={month} onChange={(e) => { setMonth(e.target.value); loadProfit(e.target.value).catch((er) => say(er.message)); }} />
          </div>
          {profit && (<>
            <div className="stats" style={{ marginTop: 14 }}>
              <div className="stat"><div className="v">{usd(profit.total.charged)}</div><div className="l">Charged to clients</div></div>
              <div className="stat"><div className="v">{usd(profit.total.cost)}</div><div className="l">Ready charged you</div></div>
              <div className={`stat ${profit.total.profit >= 0 ? "main" : "low"}`}><div className="v">{usd(profit.total.profit)}</div><div className="l">Profit</div></div>
            </div>
            <p className="hint" style={{ marginTop: -6 }}>Top-ups collected this month: {usd(profit.total.topups)} (cash in; it becomes revenue as clients use it).</p>
            <table style={{ marginTop: 8 }}>
              <thead><tr><th>Client</th><th className="r">Texts</th><th className="r">Fees</th><th className="r">Other usage</th><th className="r">Ready cost</th><th className="r">Profit</th><th className="r">Balance</th></tr></thead>
              <tbody>{profit.clients.map((c: any) => (
                <tr key={c.id}>
                  <td><b>{c.name}</b></td><td className="bal">{usd(c.texts)}</td><td className="bal">{usd(c.fees)}</td><td className="bal">{usd(c.other)}</td>
                  <td className="bal">{usd(c.cost)}</td><td className={`amt ${c.profit >= 0 ? "plus" : ""}`}>{usd(c.profit)}</td><td className="bal">{usd(c.balance)}</td>
                </tr>))}
              </tbody>
            </table>
          </>)}
        </div>)}

      {tab === "setup" && (
        <div className="panel rise d2">
          <h2>Setup</h2>
          {status ? (
            <div className="checks">
              {[
                [status.stripe, `Stripe key${status.stripe ? (status.stripeLive ? " (live)" : " (test mode)") : ""}`],
                [status.stripeWebhook, "Stripe webhook secret"],
                [!!status.appUrl, `App URL${status.appUrl ? `: ${status.appUrl}` : ""}`],
                [status.ready, `Ready API key${status.ready ? (status.readyTestKey ? " (test key: can't change data)" : " (live)") : ""}`],
                [status.readyWebhook, "Ready webhook secret (real-time charging)"],
                [!status.simulate, status.simulate ? "Test mode is on (ALLOW_SIMULATE=1): turn off before real clients" : "Test mode off"],
              ].map(([ok, label], i) => <div key={i} className={`chk ${ok ? "ok" : ""}`}><i />{label as string}</div>)}
            </div>) : <div className="empty">Loading…</div>}
          <h3 className="grp" style={{ marginTop: 18 }}>Real-time charging</h3>
          <p className="sub">One click tells Ready to notify this app about every client's texts. Copy the secret it shows into Vercel as <b>READY_WEBHOOK_SECRET</b>, then redeploy.</p>
          <button className="btn soft" disabled={!status?.ready} onClick={connectWebhook}>Connect Ready webhooks</button>
          {webhookSecret && <div className="note" style={{ marginTop: 10 }}>Secret (shown once): <code>{webhookSecret}</code> <button className="btn" onClick={() => navigator.clipboard.writeText(webhookSecret)}>Copy</button></div>}
          <h3 className="grp" style={{ marginTop: 18 }}>Ready settings to check</h3>
          <ul className="sub" style={{ paddingLeft: 18, lineHeight: 1.8 }}>
            <li><b>Bill my sub-accounts: OFF</b> before any client switches. Ready can't change a sub-account's billing later.</li>
            <li><b>Let Ready Bot set up new accounts: OFF</b> while you move clients one at a time.</li>
            <li>Keep your own <b>Ready balance on auto top-up</b>. If it runs out, texts stop for everyone.</li>
          </ul>
        </div>)}
    </div>
  );
}
