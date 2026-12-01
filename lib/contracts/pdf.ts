import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import type { Built } from "./templates";

export type PdfSigner = {
  role: string; roleLabel: string; name: string; company?: string; title?: string;
  email?: string | null; phone?: string | null;
  signaturePng?: string | null; signatureText?: string | null; initials?: string | null;
  signedAt?: string | null; viewedAt?: string | null; ip?: string | null; userAgent?: string | null;
};
export type PdfEvent = { at: string; event: string; who?: string; ip?: string | null };

const TEAL = rgb(0.06, 0.46, 0.43);
const INK = rgb(0.06, 0.09, 0.16);
const SLATE = rgb(0.28, 0.33, 0.41);
const MUTED = rgb(0.58, 0.64, 0.72);
const LINE = rgb(0.85, 0.88, 0.92);
const W = 612, H = 792, M = 60, BOTTOM = 70;

/** Standard PDF fonts only speak WinAnsi; swap anything else for a safe equivalent. */
function clean(s: string) {
  return String(s ?? "")
    .replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-").replace(/…/g, "...").replace(/ /g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E¡-ÿ]/g, "?");
}

function wrap(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of clean(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(test, size) <= maxW) line = test;
      else { if (line) out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

const fmtUtc = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) + " UTC" : "";
const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "America/New_York" }) : "";

/** Footer initials group: Seller + Seller 2 share the "Seller" slot. */
const group = (role: string) => (role.startsWith("seller") ? "Seller" : role === "buyer" ? "Buyer" : role === "assignor" ? "Assignor" : role === "assignee" ? "Assignee" : role);

export async function renderContractPdf(opts: {
  built: Built; docId: string; contentHash: string; signers: PdfSigner[]; events: PdfEvent[];
  completedAt?: string | null; draft?: boolean;
}) {
  const { built, signers } = opts;
  const pdf = await PDFDocument.create();
  pdf.setTitle(built.title); pdf.setCreator("EKON CRM Contracts"); pdf.setProducer("EKON CRM");
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fi = await pdf.embedFont(StandardFonts.HelveticaOblique);

  const pages: PDFPage[] = [];
  let page!: PDFPage, y = 0;
  const newPage = () => { page = pdf.addPage([W, H]); pages.push(page); y = H - M; };
  const ensure = (h: number) => { if (y - h < BOTTOM) newPage(); };
  const text = (s: string, x: number, yy: number, font: PDFFont, size: number, color = INK) =>
    page.drawText(clean(s), { x, y: yy, font, size, color });
  const para = (s: string, size = 10, font = f, color = INK, indent = 0, lh = 14) => {
    for (const ln of wrap(s, font, size, W - 2 * M - indent)) { ensure(lh); text(ln, M + indent, y - size, font, size, color); y -= lh; }
  };

  // ---------- Title + intro ----------
  newPage();
  text(built.title, M, y - 22, fb, 22, TEAL); y -= 34;
  if (opts.draft) { text("DRAFT - NOT SIGNED", W - M - fb.widthOfTextAtSize("DRAFT - NOT SIGNED", 9), H - M - 10, fb, 9, rgb(0.8, 0.2, 0.2)); }
  page.drawRectangle({ x: M, y: y, width: 54, height: 3, color: TEAL }); y -= 16;
  para(built.intro, 10, f, SLATE); y -= 10;

  // ---------- 1. Basic Terms ----------
  ensure(24); text("1. Basic Terms", M, y - 12, fb, 12, INK); y -= 22;
  const labelW = 128;
  built.basicTerms.forEach(([label, value], i) => {
    const lines = wrap(value, f, 10, W - 2 * M - labelW - 8);
    const h = Math.max(1, lines.length) * 13 + 8;
    ensure(h);
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
    text(`1.${i + 1}  ${label}`, M + 2, y - 13, fb, 9.5, INK);
    lines.forEach((ln, j) => text(ln, M + labelW, y - 13 - j * 13, f, 10, INK));
    y -= h;
  });
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE }); y -= 16;

  // ---------- Sections ----------
  for (const s of built.sections) {
    ensure(34);
    text(`${s.n}. ${s.heading}`, M, y - 11, fb, 11, INK); y -= 18;
    for (const p of s.paras) { para(p); y -= 5; }
    y -= 6;
  }

  // ---------- Signatures ----------
  ensure(40); y -= 4;
  text("Signatures", M, y - 12, fb, 12, TEAL); y -= 18;
  para("By signing below, each party agrees to the terms above and agrees that an electronic signature is as valid as a handwritten one.", 9, f, SLATE);
  y -= 8;
  for (const s of signers) {
    ensure(108);
    const top = y;
    text(s.roleLabel.toUpperCase(), M, y - 10, fb, 8.5, MUTED); y -= 16;
    if (s.signaturePng) {
      try {
        const png = await pdf.embedPng(s.signaturePng);
        const scale = Math.min(170 / png.width, 46 / png.height);
        page.drawImage(png, { x: M, y: y - png.height * scale, width: png.width * scale, height: png.height * scale });
      } catch { text(s.name, M, y - 30, fi, 20, INK); }
    } else if (s.signatureText) {
      text(s.signatureText, M, y - 32, fi, 22, INK);
    } else {
      text("Awaiting signature", M, y - 30, fi, 11, MUTED);
    }
    y -= 50;
    page.drawLine({ start: { x: M, y }, end: { x: M + 240, y }, thickness: 0.8, color: INK }); y -= 13;
    if (s.company) { text(`${s.company}`, M, y - 9, fb, 9.5, INK); y -= 13; text(`By: ${s.name}${s.title ? `, Its: ${s.title}` : ""}`, M, y - 9, f, 9.5, INK); y -= 13; }
    else { text(s.name, M, y - 9, fb, 9.5, INK); y -= 13; }
    text(`Date: ${s.signedAt ? fmtDate(s.signedAt) : "______________"}`, M, y - 9, f, 9.5, SLATE); y -= 13;
    // right column: contact
    const cx = M + 290;
    let cy = top - 26;
    for (const [k, v] of [["Email", s.email], ["Phone", s.phone]] as const) {
      if (v) { text(`${k}: ${v}`, cx, cy, f, 9, SLATE); cy -= 13; }
    }
    y -= 14;
  }

  // ---------- Footer: initials + page numbers on contract pages ----------
  const groups = Array.from(new Set(signers.map((s) => group(s.role))));
  const initialsFor = (g: string) =>
    signers.filter((s) => group(s.role) === g).map((s) => s.initials || "").filter(Boolean).join(" / ");
  const contractPages = pages.length;
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 48 }, end: { x: W - M, y: 48 }, thickness: 0.5, color: LINE });
    let x = M;
    for (const g of groups) {
      const label = `${g} initials:`;
      p.drawText(label, { x, y: 34, font: f, size: 8.5, color: SLATE });
      x += f.widthOfTextAtSize(label, 8.5) + 4;
      const ini = clean(initialsFor(g));
      if (ini) p.drawText(ini, { x, y: 34, font: fb, size: 9, color: INK });
      p.drawLine({ start: { x, y: 32 }, end: { x: x + 48, y: 32 }, thickness: 0.5, color: SLATE });
      x += 62;
    }
    const pg = `Page ${i + 1} of ${contractPages}`;
    p.drawText(pg, { x: W - M - f.widthOfTextAtSize(pg, 8.5), y: 34, font: f, size: 8.5, color: SLATE });
    p.drawText(clean(`Document ID ${opts.docId}`), { x: M, y: 20, font: f, size: 7, color: MUTED });
  });

  // ---------- Signature certificate ----------
  newPage();
  text("Signature Certificate", M, y - 20, fb, 20, TEAL); y -= 32;
  const kv = (k: string, v: string) => { ensure(14); text(k, M, y - 10, fb, 9, SLATE); for (const [j, ln] of wrap(v, f, 9, W - 2 * M - 120).entries()) { if (j) { y -= 12; ensure(12); } text(ln, M + 120, y - 10, f, 9, INK); } y -= 15; };
  kv("Document", built.title);
  kv("Document ID", opts.docId);
  kv("Terms fingerprint", `SHA-256 ${opts.contentHash}`);
  kv("Status", opts.completedAt ? `Completed ${fmtUtc(opts.completedAt)}` : "Awaiting signatures");
  y -= 8;
  for (const s of signers) {
    ensure(110);
    page.drawRectangle({ x: M, y: y - 2, width: W - 2 * M, height: 1, color: LINE }); y -= 14;
    text(`${s.roleLabel}: ${s.name}`, M, y - 10, fb, 10.5, INK); y -= 18;
    if (s.email) kv("Email", s.email);
    if (s.phone) kv("Phone", s.phone);
    kv("Signature", s.signaturePng ? "Drawn by signer" : s.signatureText ? `Typed: "${s.signatureText}"` : "Not signed");
    if (s.initials) kv("Initials", s.initials);
    if (s.viewedAt) kv("First viewed", fmtUtc(s.viewedAt));
    kv("Signed", s.signedAt ? fmtUtc(s.signedAt) : "-");
    if (s.ip) kv("IP address", s.ip);
    if (s.userAgent) kv("Device", s.userAgent.slice(0, 160));
    y -= 6;
  }
  if (opts.events.length) {
    ensure(30); y -= 6; text("Activity", M, y - 11, fb, 11, INK); y -= 20;
    for (const e of opts.events) {
      ensure(13);
      text(fmtUtc(e.at), M, y - 9, f, 8.5, SLATE);
      text(`${e.event}${e.who ? ` - ${e.who}` : ""}${e.ip ? ` (IP ${e.ip})` : ""}`, M + 150, y - 9, f, 8.5, INK);
      y -= 13;
    }
  }
  y -= 10;
  para("Each signer agreed to use electronic records and signatures before signing. The terms fingerprint changes if any term of the agreement is altered.", 8.5, f, MUTED);

  return pdf.save();
}
