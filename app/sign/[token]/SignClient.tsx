"use client";
import { useEffect, useRef, useState } from "react";
import type { Built } from "@/lib/contracts/templates";

type Party = { name: string; role: string; signed: boolean };
const initialsOf = (n: string) => n.trim().split(/\s+/).filter((w) => /[a-z]/i.test(w)).map((w) => w[0].toUpperCase()).join("").slice(0, 4);

export default function SignClient({ token, built, sender, contractId, me, parties, completed, demo }:
  { demo?: boolean; token: string; built: Built; sender: string; contractId: string; me: { name: string; role: string; signed: boolean }; parties: Party[]; completed: boolean }) {
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [typed, setTyped] = useState(me.name);
  const [initials, setInitials] = useState(initialsOf(me.name));
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(me.signed);
  const [hasInk, setHasInk] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const signRef = useRef<HTMLDivElement>(null);

  // Signature pad: crisp on phones (devicePixelRatio), works with finger, pen or mouse.
  useEffect(() => {
    const c = canvas.current; if (!c || mode !== "draw" || done) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    const rect = c.getBoundingClientRect();
    c.width = rect.width * ratio; c.height = rect.height * ratio;
    const ctx = c.getContext("2d")!; ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0F172A";
    const pos = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e: PointerEvent) => { drawing.current = true; c.setPointerCapture(e.pointerId); const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
    const move = (e: PointerEvent) => { if (!drawing.current) return; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); setHasInk(true); };
    const up = () => { drawing.current = false; };
    c.addEventListener("pointerdown", down); c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up); c.addEventListener("pointerleave", up);
    return () => { c.removeEventListener("pointerdown", down); c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", up); c.removeEventListener("pointerleave", up); };
  }, [mode, done]);

  const clear = () => { const c = canvas.current; if (!c) return; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); setHasInk(false); };

  async function submit() {
    setErr("");
    if (mode === "draw" && !hasInk) return setErr("Draw your signature in the box, or switch to Type.");
    if (mode === "type" && typed.trim().length < 2) return setErr("Type your full name as your signature.");
    if (!initials.trim()) return setErr("Add your initials.");
    if (!consent) return setErr("Check the box to agree to sign electronically.");
    setBusy(true);
    try {
      if (demo) { await new Promise((r) => setTimeout(r, 700)); setDone(true); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
      const r = await fetch(`/api/sign/${token}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent, initials, ...(mode === "draw" ? { signaturePng: canvas.current!.toDataURL("image/png") } : { signatureText: typed }) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Something went wrong");
      setDone(true); window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  const others = parties.filter((p) => !(p.name === me.name && p.role === me.role));
  const everyoneDone = completed || (done && others.every((p) => p.signed));

  if (done) {
    return (
      <div className="wrap" style={{ maxWidth: 620 }}>
        <div className="panel rise" style={{ textAlign: "center", padding: "40px 28px" }}>
          <div className="check"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-16" /></svg></div>
          <h1 style={{ fontSize: 24, marginTop: 14 }}>You signed it</h1>
          <p className="sub" style={{ margin: "6px 0 18px" }}>
            {everyoneDone ? "Everyone has signed. Your completed copy is ready." : `${sender} has your signature. You'll be able to download the completed copy here once everyone signs.`}
          </p>
          <a className="btn pri" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} href={`/api/sign/${token}/pdf`} target="_blank">
            {everyoneDone ? "Download signed contract" : "View contract"}
          </a>
          <div className="parties">
            {parties.map((p, i) => (
              <div key={i} className={`party ${p.signed || (p.name === me.name && p.role === me.role) ? "ok" : ""}`}>
                <i />{p.role}: {p.name} · {p.signed || (p.name === me.name && p.role === me.role) ? "Signed" : "Waiting"}
              </div>
            ))}
          </div>
          <p className="hint" style={{ marginTop: 16 }}>Keep this link to get your copy later.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap" style={{ maxWidth: 760, paddingBottom: 110 }}>
      <div className="rise" style={{ marginBottom: 16 }}>
        <p className="sub" style={{ margin: 0 }}><b>{sender}</b> sent you a contract to review and sign.</p>
        <h1 style={{ margin: "6px 0 2px" }}>{built.title}</h1>
        <p className="sub" style={{ margin: 0 }}>Signing as <b>{me.role}</b>: {me.name}</p>
      </div>

      <div className="panel doc rise d1">
        <p className="docintro">{built.intro}</p>
        <h3>1. Basic Terms</h3>
        <table className="terms"><tbody>
          {built.basicTerms.map(([k, v], i) => <tr key={i}><th>1.{i + 1} {k}</th><td>{v}</td></tr>)}
        </tbody></table>
        {built.sections.map((s) => (
          <section key={s.n}><h3>{s.n}. {s.heading}</h3>{s.paras.map((p, i) => <p key={i}>{p}</p>)}</section>
        ))}
        <p className="hint">Document ID {contractId}</p>
      </div>

      <div className="panel rise d2" ref={signRef}>
        <h2>Sign as {me.role}</h2>
        <div className="seg">
          <button className={mode === "draw" ? "on" : ""} onClick={() => setMode("draw")}>Draw</button>
          <button className={mode === "type" ? "on" : ""} onClick={() => setMode("type")}>Type</button>
        </div>
        {mode === "draw" ? (
          <div className="pad">
            <canvas ref={canvas} />
            {!hasInk && <span className="padhint">Sign here with your finger or mouse</span>}
            <button className="btn" onClick={clear}>Clear</button>
          </div>
        ) : (
          <div className="typed">
            <input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={80} />
            <div className="typedPreview">{typed || " "}</div>
          </div>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <label style={{ fontSize: 13, fontWeight: 600, color: "var(--slate)" }}>Initials</label>
          <input className="btn" style={{ width: 90, textAlign: "center", fontWeight: 800 }} value={initials} maxLength={6} onChange={(e) => setInitials(e.target.value.toUpperCase())} />
          <span className="hint" style={{ margin: 0 }}>Added to the bottom of every page.</span>
        </div>
        <label className="consent">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I agree to use electronic records and signatures, I have read this agreement, and I intend to sign it. My electronic signature is as valid as a handwritten one.</span>
        </label>
        {err && <p className="hint" style={{ color: "var(--red)" }}>{err}</p>}
        <button className="btn pri big" disabled={busy} onClick={submit}>{busy ? <><i className="spin" />Signing…</> : `Sign ${built.title}`}</button>
      </div>

      <div className="stickybar">
        <span>Review the agreement, then sign below.</span>
        <button className="btn pri" onClick={() => signRef.current?.scrollIntoView({ behavior: "smooth" })}>Go to signature</button>
      </div>
    </div>
  );
}
