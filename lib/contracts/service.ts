import { createHash, randomBytes } from "crypto";
import { db, Location } from "../db";
import { buildAssignment, buildPsa, AssignmentData, Built, Company, PsaData } from "./templates";
import { renderContractPdf, PdfSigner } from "./pdf";

export type Kind = "psa" | "assignment";
const ROLE_LABEL: Record<string, string> = { buyer: "Buyer", seller: "Seller", seller2: "Seller", assignor: "Assignor", assignee: "Assignee" };

export const initialsOf = (name: string) =>
  name.trim().split(/\s+/).filter((w) => /[a-z]/i.test(w)).map((w) => w[0].toUpperCase()).join("").slice(0, 4);

export function companyFor(loc: Location): Company {
  const c = (loc as any).company || {};
  return { companyName: c.companyName || loc.name, signerName: c.signerName || "", signerTitle: c.signerTitle || "Owner", email: c.email || "", phone: c.phone || "", address: c.address || "" };
}

export function build(kind: Kind, data: any, company: Company): Built {
  return kind === "psa" ? buildPsa(data as PsaData, company) : buildAssignment(data as AssignmentData, company);
}

const req = (v: any, label: string) => { if (v === undefined || v === null || String(v).trim() === "") throw new Error(`${label} is required.`); };
const num = (v: any, label: string, min = 0) => { const n = Number(v); if (!Number.isFinite(n) || n < min) throw new Error(`${label} must be a number${min > 0 ? ` of at least ${min}` : ""}.`); return n; };
const emailOk = (e?: string) => !e || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

/** Clean + validate the form, so bad input never reaches a contract. */
export function normalize(kind: Kind, raw: any): PsaData | AssignmentData {
  const s = (v: any) => (v == null ? "" : String(v).trim());
  if (kind === "psa") {
    const d: PsaData = {
      sellerName: s(raw.sellerName), sellerEmail: s(raw.sellerEmail), sellerPhone: s(raw.sellerPhone),
      seller2Name: s(raw.seller2Name), seller2Email: s(raw.seller2Email), seller2Phone: s(raw.seller2Phone),
      propertyAddress: s(raw.propertyAddress), propertyState: s(raw.propertyState), apn: s(raw.apn),
      price: num(raw.price, "Purchase price", 1), emd: num(raw.emd, "Earnest money"), emdDays: num(raw.emdDays ?? 3, "Earnest money days", 1),
      closingDate: s(raw.closingDate), titleCompany: s(raw.titleCompany), inspectionDays: num(raw.inspectionDays ?? 14, "Inspection days", 0),
      closingCosts: ["buyer", "split", "seller"].includes(raw.closingCosts) ? raw.closingCosts : "buyer",
      additionalTerms: s(raw.additionalTerms),
    };
    req(d.sellerName, "Seller full name"); req(d.propertyAddress, "Property address"); req(d.propertyState, "Property state");
    req(d.closingDate, "Closing date"); req(d.titleCompany, "Title company");
    if (!d.sellerEmail && !d.sellerPhone) throw new Error("Add the seller's email or phone so they can get the signing link.");
    if (d.seller2Name && !d.seller2Email && !d.seller2Phone) throw new Error("Add the second seller's email or phone.");
    if (!emailOk(d.sellerEmail) || !emailOk(d.seller2Email)) throw new Error("Check the seller email address.");
    return d;
  }
  const d: AssignmentData = {
    assigneeCompany: s(raw.assigneeCompany), assigneeSignerName: s(raw.assigneeSignerName), assigneeEmail: s(raw.assigneeEmail), assigneePhone: s(raw.assigneePhone),
    sellerNames: s(raw.sellerNames), propertyAddress: s(raw.propertyAddress), propertyState: s(raw.propertyState),
    originalContractDate: s(raw.originalContractDate), originalPrice: num(raw.originalPrice, "Original purchase price", 1),
    assignmentFee: num(raw.assignmentFee, "Assignment fee"), assigneeDeposit: num(raw.assigneeDeposit, "Assignee deposit"), depositDays: num(raw.depositDays ?? 2, "Deposit days", 1),
    closingDate: s(raw.closingDate), titleCompany: s(raw.titleCompany), additionalTerms: s(raw.additionalTerms),
  };
  req(d.assigneeCompany, "End buyer (assignee)"); req(d.assigneeSignerName, "Assignee signer name"); req(d.sellerNames, "Seller name(s)");
  req(d.propertyAddress, "Property address"); req(d.propertyState, "Property state"); req(d.originalContractDate, "Original contract date");
  req(d.closingDate, "Closing date"); req(d.titleCompany, "Title company");
  if (!d.assigneeEmail && !d.assigneePhone) throw new Error("Add the end buyer's email or phone so they can get the signing link.");
  if (!emailOk(d.assigneeEmail)) throw new Error("Check the end buyer email address.");
  return d;
}

const hashTerms = (kind: Kind, data: any, company: Company) =>
  createHash("sha256").update(JSON.stringify({ kind, data, company })).digest("hex");

async function event(contractId: string, ev: string, extra: { signerId?: string; detail?: string; ip?: string | null; ua?: string | null } = {}) {
  await db().from("contract_events").insert({ contract_id: contractId, signer_id: extra.signerId ?? null, event: ev, detail: extra.detail ?? null, ip: extra.ip ?? null, user_agent: extra.ua ?? null });
}

/** Create + counter-sign as the client (buyer/assignor), and issue signing links for the other side. */
export async function createContract(loc: Location, kind: Kind, raw: any, senderTypedName: string, meta: { ip: string | null; ua: string | null }) {
  const company = companyFor(loc);
  if (!company.companyName || !company.signerName) throw new Error("Fill in Your Company first (company name and who signs).");
  if (senderTypedName.trim().toLowerCase() !== company.signerName.trim().toLowerCase())
    throw new Error(`Type your name exactly as "${company.signerName}" to sign as ${kind === "psa" ? "Buyer" : "Assignor"}.`);
  const data = normalize(kind, raw);
  const built = build(kind, data, company);
  const prop = (data as any).propertyAddress as string;

  const { data: c, error } = await db().from("contracts").insert({
    location_id: loc.id, kind, title: `${built.title} - ${prop}`, data, company, content_hash: hashTerms(kind, data, company), status: "sent",
  }).select("*").single();
  if (error) throw error;

  const now = new Date().toISOString();
  const token = () => randomBytes(24).toString("base64url");
  const rows: any[] = [];
  if (kind === "psa") {
    const d = data as PsaData;
    rows.push({ role: "seller", name: d.sellerName, email: d.sellerEmail || null, phone: d.sellerPhone || null, token: token(), sort: 1 });
    if (d.seller2Name) rows.push({ role: "seller2", name: d.seller2Name, email: d.seller2Email || null, phone: d.seller2Phone || null, token: token(), sort: 2 });
    rows.push({ role: "buyer", name: company.signerName, email: company.email || null, phone: company.phone || null, sort: 3 });
  } else {
    const d = data as AssignmentData;
    rows.push({ role: "assignor", name: company.signerName, email: company.email || null, phone: company.phone || null, sort: 1 });
    rows.push({ role: "assignee", name: d.assigneeSignerName, email: d.assigneeEmail || null, phone: d.assigneePhone || null, token: token(), sort: 2 });
  }
  const senderRole = kind === "psa" ? "buyer" : "assignor";
  const insert = rows.map((r) => ({
    ...r, contract_id: c.id, role_label: ROLE_LABEL[r.role],
    ...(r.role === senderRole ? { status: "signed", signature_text: company.signerName, initials: initialsOf(company.signerName), signed_at: now, viewed_at: now, ip: meta.ip, user_agent: meta.ua } : {}),
  }));
  const { data: signers, error: sErr } = await db().from("contract_signers").insert(insert).select("*");
  if (sErr) throw sErr;
  const sender = signers!.find((s) => s.role === senderRole)!;
  await event(c.id, "Created");
  await event(c.id, `Signed by ${ROLE_LABEL[senderRole]} (typed signature, agreed to sign electronically)`, { signerId: sender.id, ip: meta.ip, ua: meta.ua });
  await db().from("contracts").update({ status: "partially_signed" }).eq("id", c.id);

  return {
    id: c.id,
    links: signers!.filter((s) => s.token).sort((a, b) => a.sort - b.sort).map((s) => ({ role: s.role_label, name: s.name, email: s.email, phone: s.phone, path: `/sign/${s.token}` })),
  };
}

export async function getBySigningToken(token: string) {
  const { data: signer } = await db().from("contract_signers").select("*").eq("token", token).maybeSingle();
  if (!signer) return null;
  const { data: contract } = await db().from("contracts").select("*").eq("id", signer.contract_id).single();
  const { data: signers } = await db().from("contract_signers").select("*").eq("contract_id", signer.contract_id).order("sort");
  return { signer, contract, signers: signers ?? [] };
}

export async function markViewed(token: string, ip: string | null, ua: string | null) {
  const r = await getBySigningToken(token);
  if (!r || r.signer.viewed_at || r.contract.status === "void") return;
  await db().from("contract_signers").update({ viewed_at: new Date().toISOString(), status: r.signer.status === "pending" ? "viewed" : r.signer.status }).eq("id", r.signer.id);
  await event(r.contract.id, `Viewed by ${r.signer.role_label} ${r.signer.name}`, { signerId: r.signer.id, ip, ua });
}

export async function signByToken(token: string, input: { consent: boolean; signaturePng?: string; signatureText?: string; initials?: string }, ip: string | null, ua: string | null) {
  const r = await getBySigningToken(token);
  if (!r) throw new Error("This signing link isn't valid.");
  if (r.contract.status === "void") throw new Error("This contract was cancelled by the sender.");
  if (r.signer.status === "signed") throw new Error("You've already signed this contract.");
  if (!input.consent) throw new Error("Please agree to sign electronically.");
  const png = input.signaturePng && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(input.signaturePng) && input.signaturePng.length < 400_000 ? input.signaturePng : null;
  const typed = (input.signatureText || "").trim().slice(0, 80);
  if (!png && !typed) throw new Error("Please draw or type your signature.");
  const initials = (input.initials || "").replace(/[^A-Za-z.\- ]/g, "").trim().slice(0, 6) || initialsOf(r.signer.name);

  const now = new Date().toISOString();
  const { data: updated } = await db().from("contract_signers").update({
    status: "signed", signature_png: png, signature_text: png ? null : typed, initials, signed_at: now, ip, user_agent: ua, viewed_at: r.signer.viewed_at || now,
  }).eq("id", r.signer.id).neq("status", "signed").select("id");
  if (!updated?.length) throw new Error("You've already signed this contract.");
  await event(r.contract.id, `Signed by ${r.signer.role_label} ${r.signer.name} (${png ? "drawn" : "typed"} signature, agreed to sign electronically)`, { signerId: r.signer.id, ip, ua });

  const { data: all } = await db().from("contract_signers").select("status").eq("contract_id", r.contract.id);
  if ((all ?? []).every((s) => s.status === "signed")) await finalize(r.contract.id);
  else await db().from("contracts").update({ status: "partially_signed" }).eq("id", r.contract.id);
}

async function pdfInputs(contractId: string) {
  const { data: c } = await db().from("contracts").select("*").eq("id", contractId).single();
  const { data: signers } = await db().from("contract_signers").select("*").eq("contract_id", contractId).order("sort");
  const { data: events } = await db().from("contract_events").select("*").eq("contract_id", contractId).order("at");
  const built = build(c.kind, c.data, c.company);
  const pdfSigners: PdfSigner[] = (signers ?? []).map((s) => ({
    role: s.role, roleLabel: s.role_label, name: s.name, email: s.email, phone: s.phone,
    company: s.role === "buyer" || s.role === "assignor" ? c.company.companyName : s.role === "assignee" ? c.data.assigneeCompany : undefined,
    title: s.role === "buyer" || s.role === "assignor" ? c.company.signerTitle : undefined,
    signaturePng: s.signature_png, signatureText: s.signature_text, initials: s.initials,
    signedAt: s.signed_at, viewedAt: s.viewed_at, ip: s.ip, userAgent: s.user_agent,
  }));
  return { c, built, pdfSigners, events: (events ?? []).map((e) => ({ at: e.at, event: e.event, ip: e.ip })) };
}

async function finalize(contractId: string) {
  const { c, built, pdfSigners, events } = await pdfInputs(contractId);
  const completedAt = new Date().toISOString();
  const allEvents = [...events, { at: completedAt, event: "Completed - all parties signed", ip: null }];
  const bytes = await renderContractPdf({ built, docId: c.id, contentHash: c.content_hash, signers: pdfSigners, events: allEvents, completedAt });
  const path = `${c.location_id}/${c.id}.pdf`;
  const { error } = await db().storage.from("contracts").upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (error) throw error;
  const sha = createHash("sha256").update(bytes).digest("hex");
  await db().from("contracts").update({ status: "completed", completed_at: completedAt, pdf_path: path, pdf_sha256: sha }).eq("id", contractId);
  await event(contractId, "Completed - all parties signed");
}

/** Signed PDF if complete, otherwise a live draft showing who has signed so far. */
export async function contractPdf(contractId: string): Promise<{ url?: string; bytes?: Uint8Array; filename: string }> {
  const { c, built, pdfSigners, events } = await pdfInputs(contractId);
  const filename = `${built.title} - ${(c.data.propertyAddress || "").replace(/[^\w\s,.-]/g, "")}.pdf`;
  if (c.status === "completed" && c.pdf_path) {
    const { data, error } = await db().storage.from("contracts").createSignedUrl(c.pdf_path, 300, { download: filename });
    if (error) throw error;
    return { url: data.signedUrl, filename };
  }
  const bytes = await renderContractPdf({ built, docId: c.id, contentHash: c.content_hash, signers: pdfSigners, events, draft: true });
  return { bytes, filename };
}

export async function listContracts(locationId: string) {
  const { data: cs, error } = await db().from("contracts").select("id,kind,title,status,created_at,completed_at,data")
    .eq("location_id", locationId).order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  const ids = (cs ?? []).map((c) => c.id);
  const { data: ss } = ids.length
    ? await db().from("contract_signers").select("contract_id,role_label,name,status,signed_at,viewed_at,token,email,phone,sort").in("contract_id", ids).order("sort")
    : { data: [] as any[] };
  return (cs ?? []).map((c) => ({
    id: c.id, kind: c.kind, title: c.title, status: c.status, createdAt: c.created_at, completedAt: c.completed_at,
    property: c.data?.propertyAddress, amount: c.kind === "psa" ? c.data?.price : c.data?.assignmentFee,
    signers: (ss ?? []).filter((s) => s.contract_id === c.id).map((s) => ({
      role: s.role_label, name: s.name, status: s.status, signedAt: s.signed_at, viewedAt: s.viewed_at,
      email: s.email, phone: s.phone, path: s.token && s.status !== "signed" ? `/sign/${s.token}` : null,
    })),
  }));
}

export async function voidContract(locationId: string, id: string) {
  const { data } = await db().from("contracts").update({ status: "void" }).eq("id", id).eq("location_id", locationId).neq("status", "completed").select("id");
  if (!data?.length) throw new Error("Only unsigned or partly signed contracts can be cancelled.");
  await event(id, "Cancelled by sender");
}

export async function saveCompany(locationId: string, raw: any) {
  const s = (v: any) => (v == null ? "" : String(v).trim().slice(0, 200));
  const company = { companyName: s(raw.companyName), signerName: s(raw.signerName), signerTitle: s(raw.signerTitle) || "Owner", email: s(raw.email), phone: s(raw.phone), address: s(raw.address) };
  if (!company.companyName || !company.signerName) throw new Error("Company name and signer name are required.");
  const { error } = await db().from("locations").update({ company }).eq("id", locationId);
  if (error) throw error;
  return company;
}
