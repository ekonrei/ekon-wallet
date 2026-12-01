/**
 * Ready adapter — the only file that talks to Ready. Built from Ready's API docs (docs.tryready.com/api).
 *  - Auth: X-API-Key. Act as a client with X-Sub-Account-Id (only on /v1 paths).
 *  - Messages: GET /v1/messages (newest first, paged with before_id) returns segments + cost_usd per message.
 *  - Webhooks: PUT /v1/webhooks with include_sub_accounts; signed with X-Ready-Signature-V2.
 *  - Daily report: GET /v1/reports/daily (per client via X-Sub-Account-Id) for screening + other usage cost.
 *  - Numbers: GET /v1/numbers/available, POST /v1/numbers/checkout, POST /v1/numbers, DELETE /v1/numbers/:id.
 *  - Pausing: Ready has no single "pause sub-account" call. We turn off its shared capacity
 *    (PUT /v1/sub-accounts/:id/sharing) and turn texting off on its numbers (PUT /v1/numbers/:id/usage).
 */
import { createHmac, randomUUID, timingSafeEqual } from "crypto";

const BASE = process.env.READY_BASE_URL || "https://api.tryready.com";

export class ReadyError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

async function ready(path: string, init: { method?: string; body?: any; subAccountId?: string | null; idem?: string } = {}, tries = 0): Promise<any> {
  const headers: Record<string, string> = { "X-API-Key": process.env.READY_API_KEY!, "Accept-Version": "1" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.subAccountId) headers["X-Sub-Account-Id"] = String(init.subAccountId);
  if (init.idem) headers["Idempotency-Key"] = init.idem;
  const res = await fetch(BASE + path, {
    method: init.method || "GET", headers, cache: "no-store",
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if ((res.status === 429 || res.status >= 500) && tries < 3) {
    const wait = Math.min(10, Number(res.headers.get("retry-after") || 1 + tries * 2));
    await new Promise((r) => setTimeout(r, wait * 1000));
    return ready(path, init, tries + 1);
  }
  const text = await res.text();
  let body: any = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!res.ok || body.success === false) {
    const code = body.code || body.error?.code || body.error || `http_${res.status}`;
    const msg = body.message || body.error?.message || (typeof body.error === "string" ? body.error : "") || text.slice(0, 200);
    throw new ReadyError(res.status, String(code), `Ready ${init.method || "GET"} ${path}: ${msg || res.status}`);
  }
  return body;
}

export const readyConfigured = () => !!process.env.READY_API_KEY;

// ---------------- Messages (billing source of truth) ----------------

export type ReadyMessage = {
  id: number; kind: "sms_out" | "sms_in" | "mms"; segments: number; readyCostMicros: number; at: string; peer?: string | null;
};

/** Ready's list item → billable message, or null if Ready didn't send it (blocked before send). */
function toBillable(m: any): ReadyMessage | null {
  if (!m || m.id == null) return null;
  if (m.blocked === true || m.error_reason === "blocked_before_send") return null;
  const inbound = m.direction === "inbound";
  const isMms = !!m.media_url;
  const cost = m.cost_usd == null ? 0 : Math.round(Number(m.cost_usd) * 1_000_000);
  return {
    id: Number(m.id),
    kind: isMms && !inbound ? "mms" : inbound ? "sms_in" : "sms_out",
    segments: Math.max(1, Number(m.segments) || 1),
    readyCostMicros: Number.isFinite(cost) ? cost : 0,
    at: m.created_at || new Date().toISOString(),
    peer: (inbound ? m.from : m.to) || null,
  };
}

/** Every message newer than `afterId` for one client (newest first from Ready; returned oldest first). */
export async function listMessagesAfter(subAccountId: string, afterId: number) {
  const out: ReadyMessage[] = [];
  let maxId = afterId;
  let before: number | null = null;
  for (let page = 0; page < 100; page++) {
    const q = new URLSearchParams({ limit: "200" });
    if (before) q.set("before_id", String(before));
    const body = await ready(`/v1/messages?${q}`, { subAccountId });
    const items: any[] = body.data || [];
    let reachedOld = false;
    for (const m of items) {
      const id = Number(m.id);
      if (id <= afterId) { reachedOld = true; break; }
      if (id > maxId) maxId = id;
      const b = toBillable(m);
      if (b) out.push(b);
    }
    if (reachedOld || !body.has_more || !items.length) break;
    before = body.next_before_id ?? Number(items[items.length - 1].id);
  }
  return { messages: out.reverse(), maxId };
}

/** Newest message id for a client, so billing starts from "now" and never charges old history. */
export async function newestMessageId(subAccountId: string): Promise<number> {
  const body = await ready(`/v1/messages?limit=1`, { subAccountId });
  return Number(body.data?.[0]?.id || 0);
}

// ---------------- Webhooks ----------------

/** Verify Ready's V2 signature: HMAC-SHA256(secret, `${X-Ready-Timestamp}.${rawBody}`), 5-minute window. */
export function verifyReadyWebhook(raw: string, h: Headers): boolean {
  const secret = process.env.READY_WEBHOOK_SECRET;
  if (!secret) return false;
  const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const v2 = h.get("x-ready-signature-v2");
  const ts = h.get("x-ready-timestamp");
  if (v2 && ts) {
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
    const expected = "v2=" + createHmac("sha256", secret).update(ts + ".").update(raw).digest("hex");
    return safeEq(expected, v2.trim());
  }
  const v1 = h.get("x-signature"); // older signature: sha256=<hex of raw body>
  if (v1) return safeEq("sha256=" + createHmac("sha256", secret).update(raw).digest("hex"), v1.trim());
  return false;
}

/** One webhook for your account and every client's sub-account. Returns the signing secret (shown once). */
export async function registerWebhook(url: string) {
  const body = await ready(`/v1/webhooks`, {
    method: "PUT",
    body: { url, enabled: true, include_sub_accounts: true, events: ["message_delivered", "message_failed", "inbound_reply", "contact_opted_out", "number_active", "number_rejected", "number_status_changed", "sub_account_created"] },
  });
  return { secret: body.secret ?? body.data?.secret ?? null, raw: body };
}

// ---------------- Daily report (screening + other usage) ----------------

export async function dailyReport(subAccountId: string, day: string) {
  const body = await ready(`/v1/reports/daily?from=${day}&to=${day}&timezone=UTC`, { subAccountId });
  const d = (body.data || [])[0];
  if (!d) return null;
  const m = (v: any) => (v == null ? null : Math.round(Number(v) * 1_000_000));
  return { complete: !!d.complete, smsCost: m(d.sms_cost_usd), screeningCost: m(d.screening_cost_usd), totalCost: m(d.total_usage_cost_usd) };
}

// ---------------- Sub-accounts + HighLevel mapping ----------------

export async function listSubAccounts() {
  const all: any[] = [];
  let before: number | null = null;
  for (let page = 0; page < 50; page++) {
    const body = await ready(`/v1/sub-accounts?limit=200${before ? `&before_id=${before}` : ""}`);
    all.push(...(body.data || []));
    if (!body.has_more || !(body.data || []).length) break;
    before = body.next_before_id;
  }
  return all.map((s) => ({ id: String(s.id), name: s.company_name || [s.first_name, s.last_name].filter(Boolean).join(" ") || s.email || `Sub-account ${s.id}`, status: s.status, billing: s.billing }));
}

/** Which Ready account each HighLevel location sends from. */
export async function listGhlConnections() {
  const body = await ready(`/integration/ghl/connections`);
  const rows: any[] = body.data || body.connections || [];
  return rows.map((c) => ({ id: String(c.id), locationId: String(c.location_id), accountId: c.account_id != null ? String(c.account_id) : null, name: c.location_name || c.name || null }));
}

// ---------------- Pause / resume at $0 ----------------

export type PauseState = { sharing?: boolean; numbers?: string[] };

/** Stop a client's texting. Returns what was changed so resume can undo exactly that. */
export async function pauseSubAccount(subAccountId: string): Promise<PauseState> {
  const state: PauseState = { numbers: [] };
  const sub = await ready(`/v1/sub-accounts/${encodeURIComponent(subAccountId)}`);
  const s = sub.data || sub;
  if (s.shares_owner_capacity) {
    await ready(`/v1/sub-accounts/${encodeURIComponent(subAccountId)}/sharing`, { method: "PUT", body: { shares_owner_capacity: false } });
    state.sharing = true;
  }
  const nums = await ready(`/v1/numbers?limit=500`, { subAccountId });
  for (const n of nums.data || []) {
    if (n.use_for_texting === false || n.status === "deleted") continue;
    try {
      await ready(`/v1/numbers/${n.id}/usage`, { method: "PUT", subAccountId, body: { use_for_texting: false, ...(n.use_for_calling ? {} : { use_for_calling: true }) } });
      state.numbers!.push(String(n.id));
    } catch (e) { console.error("pause number failed", n.id, e); }
  }
  return state;
}

export async function resumeSubAccount(subAccountId: string, state: PauseState | null) {
  if (state?.sharing) await ready(`/v1/sub-accounts/${encodeURIComponent(subAccountId)}/sharing`, { method: "PUT", body: { shares_owner_capacity: true } });
  for (const id of state?.numbers || []) {
    try { await ready(`/v1/numbers/${id}/usage`, { method: "PUT", subAccountId, body: { use_for_texting: true } }); }
    catch (e) { console.error("resume number failed", id, e); }
  }
}

// ---------------- Phone numbers ----------------

export async function checkAreaCode(areaCode: string) {
  const body = await ready(`/v1/numbers/available?area_code=${encodeURIComponent(areaCode)}`);
  const d = body.data || body;
  return { available: !!d.available, alternatives: (d.alternatives || []).map((a: any) => ({ areaCode: String(a.area_code), state: a.state || null })) };
}

/** Checkout then buy. Ready assigns the number; it may take a few minutes if ordered from the carrier. */
export async function buyNumber(subAccountId: string, areaCode: string, nonce: string) {
  const checkout = await ready(`/v1/numbers/checkout`, { method: "POST", subAccountId, idem: `co-${nonce}`, body: { area_code: areaCode, checkout_id: randomUUID() } });
  const pi = checkout.payment_intent_id ?? checkout.data?.payment_intent_id;
  if (!pi) throw new Error("Ready didn't start the number purchase. Try again in a minute.");
  const body = await ready(`/v1/numbers`, { method: "POST", subAccountId, idem: `buy-${nonce}`, body: { area_code: areaCode, payment_intent_id: pi } });
  const n = body.data || body;
  return { id: String(n.id ?? n.phone_number_id), phone: n.instant ? String(n.phone_number) : "", pending: !n.instant || !!n.pending_provisioning };
}

export async function getNumber(subAccountId: string, numberId: string) {
  const body = await ready(`/v1/numbers/${encodeURIComponent(numberId)}`, { subAccountId });
  const n = body.data || body;
  return { phone: n.phone_number ? String(n.phone_number) : "", status: String(n.status || "") };
}

/** Permanent: the number goes back to the carrier. */
export async function releaseNumber(subAccountId: string, numberId: string) {
  await ready(`/v1/numbers/${encodeURIComponent(numberId)}`, { method: "DELETE", subAccountId });
}
