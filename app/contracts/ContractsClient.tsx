"use client";
import { useEffect, useState } from "react";
import Tabs from "../components/Tabs";

type Company = { companyName: string; signerName: string; signerTitle?: string; email?: string; phone?: string; address?: string };
type Signer = { role: string; name: string; status: string; signedAt: string | null; viewedAt: string | null; email: string | null; phone: string | null; path: string | null };
type Contract = { id: string; kind: string; title: string; status: string; createdAt: string; completedAt: string | null; property: string; amount: number; signers: Signer[] };
type Link = { role: string; name: string; email: string | null; phone: string | null; path: string };

const STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"];
const usd = (n: number) => "$" + Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

const emptyPsa = { sellerName: "", sellerEmail: "", sellerPhone: "", seller2Name: "", seller2Email: "", seller2Phone: "", propertyAddress: "", propertyState: "", apn: "", price: "", emd: "", emdDays: "3", inspectionDays: "14", closingDate: "", titleCompany: "", closingCosts: "buyer", additionalTerms: "" };
const emptyAsg = { assigneeCompany: "", assigneeSignerName: "", assigneeEmail: "", assigneePhone: "", sellerNames: "", propertyAddress: "", propertyState: "", originalContractDate: "", originalPrice: "", assignmentFee: "", assigneeDeposit: "", depositDays: "2", closingDate: "", titleCompany: "", additionalTerms: "" };

export default function ContractsClient({ demo, auth, balanceMicros, initialCompany, initialContracts, base }:
  { demo: boolean; auth?: { loc: string; k: string }; balanceMicros: number; initialCompany: Company; initialContracts: Contract[]; base: string }) {
  const [tab, setTab] = useState<"psa" | "assignment" | "status" | "company">(initialCompany.signerName ? "psa" : "company");
  const [company, setCompany] = useState<Company>(initialCompany);
  const [contracts, setContracts] = useState<Contract[]>(initialContracts);
  const [psa, setPsa] = useState<any>(emptyPsa);
  const [asg, setAsg] = useState<any>(emptyAsg);
  const [showSeller2, setShowSeller2] = useState(false);
  const [signAs, setSignAs] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState<{ links: Link[]; kind: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2600); };
  const origin = base || (typeof window !== "undefined" ? window.location.origin : "");

  async function api(path: string, body?: any) {
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth, ...body }) } : { cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Something went wrong");
    return d;
  }
  const q = auth ? `loc=${encodeURIComponent(auth.loc)}&k=${encodeURIComponent(auth.k)}` : "";
  const refresh = async () => { if (demo || !auth) return; try { const d = await api(`/api/contracts/list?${q}`); setContracts(d.contracts); } catch {} };

  // Status tab updates itself while open (see when sellers view / sign).
  useEffect(() => {
    if (tab !== "status" || demo) return;
    refresh();
    const t = setInterval(() => document.visibilityState === "visible" && refresh(), 8000);
    return () => clearInterval(t);
  }, [tab]); // eslint-disable-line

  async function send(kind: "psa" | "assignment") {
    setErr("");
    if (!company.signerName) { setTab("company"); return setErr("Fill in Your Company first."); }
    if (signAs.trim().toLowerCase() !== company.signerName.trim().toLowerCase()) return setErr(`Type your name exactly as "${company.signerName}" to sign.`);
    if (!consent) return setErr("Check the box to sign electronically.");
    setBusy(true);
    try {
      const data = kind === "psa" ? psa : asg;
      let links: Link[];
      if (demo) {
        await new Promise((r) => setTimeout(r, 700));
        links = kind === "psa"
          ? [{ role: "Seller", name: psa.sellerName || "Seller", email: psa.sellerEmail, phone: psa.sellerPhone, path: "/sign/demo" }]
          : [{ role: "Assignee", name: asg.assigneeSignerName || "End buyer", email: asg.assigneeEmail, phone: asg.assigneePhone, path: "/sign/demo" }];
      } else {
        const d = await api("/api/contracts/create", { kind, data, signAs, consent });
        links = d.links;
        refresh();
      }
      setSent({ links, kind }); setSignAs(""); setConsent(false);
      if (kind === "psa") { setPsa(emptyPsa); setShowSeller2(false); } else setAsg(emptyAsg);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  async function saveCompany() {
    setErr("");
    try {
      if (!company.companyName || !company.signerName) throw new Error("Company name and signer name are required.");
      if (!demo) await api("/api/contracts/company", { company });
      flash("Company saved"); setTab("psa");
    } catch (e: any) { setErr(e.message); }
  }

  async function cancel(id: string) {
    try { if (!demo) await api("/api/contracts/void", { id }); setContracts(contracts.map((c) => (c.id === id ? { ...c, status: "void" } : c))); flash("Contract cancelled. The signing link no longer works."); }
    catch (e: any) { flash(e.message); }
  }

  const copy = (t: string) => { navigator.clipboard.writeText(t); flash("Link copied"); };
  const smsHref = (l: Link, url: string, kind: string) =>
    `sms:${(l.phone || "").replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(`Hi ${l.name.split(" ")[0]}, here's the ${kind === "psa" ? "purchase agreement" : "assignment"} from ${company.companyName} to review and sign on your phone: ${url}`)}`;
  const mailHref = (l: Link, url: string, kind: string) =>
    `mailto:${l.email || ""}?subject=${encodeURIComponent(`${kind === "psa" ? "Purchase agreement" : "Assignment of contract"} to sign - ${company.companyName}`)}&body=${encodeURIComponent(`Hi ${l.name.split(" ")[0]},\n\nHere's the ${kind === "psa" ? "purchase agreement" : "assignment of contract"} to review and sign. It takes about 2 minutes on your phone:\n\n${url}\n\nThanks,\n${company.signerName}\n${company.companyName}`)}`;

  const field = (obj: any, set: (v: any) => void, key: string, label: string, opts: { req?: boolean; type?: string; ph?: string; prefix?: string; wide?: boolean } = {}) => (
    <label className={`fld ${opts.wide ? "wide" : ""}`}>
      <span>{label}{opts.req && <b> *</b>}</span>
      <div className={opts.prefix ? "pre" : ""}>
        {opts.prefix && <em>{opts.prefix}</em>}
        <input type={opts.type || "text"} placeholder={opts.ph} value={obj[key]} onChange={(e) => set({ ...obj, [key]: e.target.value })} />
      </div>
    </label>
  );
  const stateSel = (obj: any, set: (v: any) => void) => (
    <label className="fld"><span>Property state<b> *</b></span>
      <select value={obj.propertyState} onChange={(e) => set({ ...obj, propertyState: e.target.value })}>
        <option value="">Choose…</option>{STATES.map((s) => <option key={s}>{s}</option>)}
      </select></label>
  );
  const signBox = (kind: "psa" | "assignment") => (
    <div className="signbox">
      <h3>Sign as {kind === "psa" ? "Buyer" : "Assignor"} and send</h3>
      <p className="sub" style={{ margin: "0 0 10px" }}>You sign first for <b>{company.companyName || "your company"}</b>. Then the {kind === "psa" ? "seller gets" : "end buyer gets"} a link to sign on their phone.</p>
      <div className="row">
        <input className="btn sigtype" placeholder={`Type "${company.signerName || "your name"}"`} value={signAs} onChange={(e) => setSignAs(e.target.value)} />
        <span className="sigpreview">{signAs}</span>
      </div>
      <label className="consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>I agree to use electronic records and signatures and intend to sign this agreement for {company.companyName || "my company"}.</span></label>
      {err && <p className="hint" style={{ color: "var(--red)" }}>{err}</p>}
      <button className="btn pri big" disabled={busy} onClick={() => send(kind)}>{busy ? <><i className="spin" />Creating contract…</> : kind === "psa" ? "Sign & send to seller" : "Sign & send to end buyer"}</button>
    </div>
  );

  const statusPill = (c: Contract) => {
    if (c.status === "completed") return <span className="pill on"><i />Completed</span>;
    if (c.status === "void") return <span className="pill" style={{ background: "#F1F5F9", color: "var(--slate)" }}><i />Cancelled</span>;
    const waiting = c.signers.filter((s) => s.status !== "signed");
    const viewed = waiting.some((s) => s.status === "viewed");
    return <span className="pill wait"><i />{viewed ? "Opened, waiting to sign" : `Waiting on ${waiting.map((w) => w.role.toLowerCase()).join(" & ")}`}</span>;
  };

  return (
    <div className="wrap" style={{ maxWidth: 940 }}>
      <Tabs active="contracts" auth={auth} demo={demo} balanceMicros={balanceMicros} />
      <div className="head rise d1"><div><h1>Contracts</h1><p className="sub">Create, sign and send contracts. Sellers sign on their phone in about 2 minutes.</p></div></div>

      <div className="subtabs rise d1">
        {([["psa", "Seller PSA"], ["assignment", "Assignment"], ["status", `Status${contracts.filter((c) => c.status !== "completed" && c.status !== "void").length ? ` · ${contracts.filter((c) => c.status !== "completed" && c.status !== "void").length}` : ""}`], ["company", "Your Company"]] as const).map(([k, label]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => { setTab(k as any); setErr(""); setSent(null); }}>{label}</button>
        ))}
      </div>

      {sent && (tab === "psa" || tab === "assignment") && (
        <div className="panel rise sentcard">
          <div className="check small"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-16" /></svg></div>
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: "0 0 4px" }}>Signed and ready to send</h2>
            <p className="sub" style={{ margin: "0 0 12px" }}>Send this link to the {sent.kind === "psa" ? "seller" : "end buyer"}. You'll see in <b>Status</b> when they open and sign it.</p>
            {sent.links.map((l, i) => { const url = origin + l.path; return (
              <div key={i} className="linkrow">
                <div><b>{l.role}: {l.name}</b><div className="mono">{url}</div></div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn soft" onClick={() => copy(url)}>Copy link</button>
                  {l.phone && <a className="btn" href={smsHref(l, url, sent.kind)}>Text</a>}
                  {l.email && <a className="btn" href={mailHref(l, url, sent.kind)}>Email</a>}
                </div>
              </div>); })}
            <button className="btn" style={{ marginTop: 10 }} onClick={() => setSent(null)}>Create another</button>
          </div>
        </div>
      )}

      {tab === "company" && (
        <div className="panel rise d2">
          <h2>Your Company</h2>
          <p className="sub" style={{ marginBottom: 14 }}>This is the buyer on your purchase agreements and the assignor on assignments.</p>
          <div className="grid2">
            {field(company, setCompany, "companyName", "Company (legal name)", { req: true, ph: "Smith Home Buyers LLC" })}
            {field(company, setCompany, "signerName", "Who signs", { req: true, ph: "John Smith" })}
            {field(company, setCompany, "signerTitle", "Title", { ph: "Owner" })}
            {field(company, setCompany, "email", "Email", { ph: "john@smithhomes.com" })}
            {field(company, setCompany, "phone", "Phone", { ph: "(317) 555-0100" })}
            {field(company, setCompany, "address", "Company address", { ph: "123 Main St, Indianapolis, IN" })}
          </div>
          {err && <p className="hint" style={{ color: "var(--red)" }}>{err}</p>}
          <button className="btn pri" style={{ marginTop: 14 }} onClick={saveCompany}>Save company</button>
        </div>
      )}

      {tab === "psa" && !sent && (
        <div className="panel rise d2">
          <h2>Seller purchase agreement (cash)</h2>
          <p className="sub" style={{ marginBottom: 14 }}>Fields with <b style={{ color: "var(--red)" }}>*</b> are required.</p>
          <h3 className="grp">Seller</h3>
          <div className="grid2">
            {field(psa, setPsa, "sellerName", "Seller full name", { req: true, ph: "Jane Smith", wide: true })}
            {field(psa, setPsa, "sellerEmail", "Seller email", { type: "email", ph: "jane@email.com" })}
            {field(psa, setPsa, "sellerPhone", "Seller phone", { type: "tel", ph: "(317) 555-0123" })}
          </div>
          {!showSeller2 ? <button className="linkbtn" onClick={() => setShowSeller2(true)}>+ Add a second seller</button> : (
            <div className="grid2" style={{ marginTop: 8 }}>
              {field(psa, setPsa, "seller2Name", "Second seller full name", { wide: true, ph: "John Smith" })}
              {field(psa, setPsa, "seller2Email", "Second seller email", { type: "email" })}
              {field(psa, setPsa, "seller2Phone", "Second seller phone", { type: "tel" })}
            </div>)}
          <h3 className="grp">Property</h3>
          <div className="grid2">
            {field(psa, setPsa, "propertyAddress", "Property address", { req: true, ph: "123 Main St, City, ST 12345", wide: true })}
            {stateSel(psa, setPsa)}
            {field(psa, setPsa, "apn", "Parcel / APN (optional)")}
          </div>
          <h3 className="grp">Terms</h3>
          <div className="grid3">
            {field(psa, setPsa, "price", "Purchase price", { req: true, type: "number", prefix: "$" })}
            {field(psa, setPsa, "emd", "Earnest money", { req: true, type: "number", prefix: "$", ph: "100" })}
            {field(psa, setPsa, "emdDays", "EMD due (business days)", { type: "number" })}
            {field(psa, setPsa, "inspectionDays", "Inspection period (days)", { type: "number" })}
            {field(psa, setPsa, "closingDate", "Closing date", { req: true, type: "date" })}
            <label className="fld"><span>Closing costs</span>
              <select value={psa.closingCosts} onChange={(e) => setPsa({ ...psa, closingCosts: e.target.value })}>
                <option value="buyer">Buyer pays</option><option value="split">Split as customary</option><option value="seller">Seller pays</option>
              </select></label>
            {field(psa, setPsa, "titleCompany", "Title company", { req: true, ph: "Title company name", wide: true })}
          </div>
          <label className="fld wide" style={{ marginTop: 8 }}><span>Additional terms (optional)</span>
            <textarea rows={3} placeholder="e.g. Seller may leave unwanted personal property. Seller to keep utilities on until closing." value={psa.additionalTerms} onChange={(e) => setPsa({ ...psa, additionalTerms: e.target.value })} /></label>
          {signBox("psa")}
        </div>
      )}

      {tab === "assignment" && !sent && (
        <div className="panel rise d2">
          <h2>Assignment of contract</h2>
          <p className="sub" style={{ marginBottom: 14 }}>Assign your purchase agreement to your end buyer. Includes a No Further Assignment clause.</p>
          <h3 className="grp">End buyer (assignee)</h3>
          <div className="grid2">
            {field(asg, setAsg, "assigneeCompany", "Buyer company or name", { req: true, ph: "Cash Buyer LLC" })}
            {field(asg, setAsg, "assigneeSignerName", "Who signs for them", { req: true, ph: "Chris Buyer" })}
            {field(asg, setAsg, "assigneeEmail", "Buyer email", { type: "email" })}
            {field(asg, setAsg, "assigneePhone", "Buyer phone", { type: "tel" })}
          </div>
          <h3 className="grp">Original deal</h3>
          <div className="grid2">
            {field(asg, setAsg, "propertyAddress", "Property address", { req: true, wide: true, ph: "123 Main St, City, ST 12345" })}
            {stateSel(asg, setAsg)}
            {field(asg, setAsg, "sellerNames", "Seller name(s)", { req: true, ph: "Jane Smith and John Smith" })}
            {field(asg, setAsg, "originalContractDate", "Purchase agreement date", { req: true, type: "date" })}
            {field(asg, setAsg, "originalPrice", "Purchase price with seller", { req: true, type: "number", prefix: "$" })}
          </div>
          <h3 className="grp">Assignment terms</h3>
          <div className="grid3">
            {field(asg, setAsg, "assignmentFee", "Assignment fee", { req: true, type: "number", prefix: "$" })}
            {field(asg, setAsg, "assigneeDeposit", "Non-refundable deposit", { req: true, type: "number", prefix: "$" })}
            {field(asg, setAsg, "depositDays", "Deposit due (business days)", { type: "number" })}
            {field(asg, setAsg, "closingDate", "Closing date", { req: true, type: "date" })}
            {field(asg, setAsg, "titleCompany", "Title company", { req: true, wide: true })}
          </div>
          <label className="fld wide" style={{ marginTop: 8 }}><span>Additional terms (optional)</span>
            <textarea rows={3} value={asg.additionalTerms} onChange={(e) => setAsg({ ...asg, additionalTerms: e.target.value })} /></label>
          {signBox("assignment")}
        </div>
      )}

      {tab === "status" && (
        <div className="panel rise d2">
          <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Status</h2><span className="live"><i />Live</span></div>
          {contracts.length === 0 ? <div className="empty">No contracts yet. Create one in Seller PSA or Assignment.</div> : (
            <div className="clist">
              {contracts.map((c, i) => (
                <div key={c.id} className="ccard" style={{ animationDelay: `${0.05 * i}s` }}>
                  <div className="ctop">
                    <div>
                      <div className="ckind">{c.kind === "psa" ? "Seller PSA" : "Assignment"} · {c.kind === "psa" ? "Price" : "Fee"} {usd(c.amount)}</div>
                      <div className="cprop">{c.property}</div>
                      <div className="when">Sent {when(c.createdAt)}{c.completedAt ? ` · Completed ${when(c.completedAt)}` : ""}</div>
                    </div>
                    {statusPill(c)}
                  </div>
                  <div className="csigners">
                    {c.signers.map((s, j) => (
                      <div key={j} className={`csig ${s.status}`}>
                        <i />{s.role}: <b>{s.name}</b>
                        <span>{s.status === "signed" ? `Signed ${when(s.signedAt)}` : s.status === "viewed" ? `Opened ${when(s.viewedAt)}` : "Not opened yet"}</span>
                        {s.path && c.status !== "void" && <button className="linkbtn" onClick={() => copy(origin + s.path)}>Copy signing link</button>}
                      </div>
                    ))}
                  </div>
                  <div className="row" style={{ gap: 6, marginTop: 10 }}>
                    {!demo && <a className="btn soft" target="_blank" href={`/api/contracts/pdf?${q}&id=${c.id}`}>{c.status === "completed" ? "Download signed PDF" : "View PDF"}</a>}
                    {c.status !== "completed" && c.status !== "void" && <button className="btn" onClick={() => cancel(c.id)}>Cancel</button>}
                  </div>
                </div>
              ))}
            </div>)}
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
