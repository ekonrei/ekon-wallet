/**
 * Ready adapter — the ONLY file that talks to Ready.
 *
 * Confirmed from Ready's API overview (docs.tryready.com/api):
 *   - Base URL https://api.tryready.com, auth header X-API-Key: rsms_...
 *   - Act as a sub-account by adding X-Sub-Account-Id to /v1 requests
 *   - GET /v1/messages lists messages; GET /v1/reports/daily gives daily costs
 *
 * NOT confirmed yet (waiting on Ready support) — marked "CONFIRM WITH READY":
 *   1. The query params / response fields of GET /v1/messages (date filter, paging, segments, direction).
 *   2. The endpoint that reads/sets a sub-account's daily send limit (used to pause at $0).
 * Everything else in the app is finished; only these two functions may need a small edit.
 */

const BASE = process.env.READY_BASE_URL || "https://api.tryready.com";

async function ready(path: string, init: RequestInit & { subAccountId?: string | null } = {}) {
  const headers: Record<string, string> = {
    "X-API-Key": process.env.READY_API_KEY!,
    "Content-Type": "application/json",
    "Accept-Version": "1",
  };
  if (init.subAccountId) headers["X-Sub-Account-Id"] = init.subAccountId;
  const res = await fetch(BASE + path, { ...init, headers: { ...headers, ...(init.headers as any) }, cache: "no-store" });
  if (res.status === 429) {
    const wait = Number(res.headers.get("retry-after") || 2);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return ready(path, init);
  }
  if (!res.ok) throw new Error(`Ready ${init.method || "GET"} ${path} → ${res.status}: ${await res.text()}`);
  return res.json();
}

/** One billable message, normalized from whatever shape Ready sends. */
export type BillableMessage = { id: string; subAccountId: string | null; isMms: boolean; segments: number; createdAt: string };

/** Normalize a Ready message object. CONFIRM WITH READY: exact field names. */
export function toBillable(m: any, subAccountId: string | null = null): BillableMessage | null {
  if (!m) return null;
  const id = m.id ?? m.message_id ?? m.messageId;
  if (!id) return null;
  const status = String(m.status ?? "").toLowerCase();
  if (["failed", "rejected", "blocked", "undelivered"].includes(status)) return null; // not billed
  const inbound = String(m.direction ?? "").startsWith("in");
  if (inbound && process.env.BILL_INBOUND === "0") return null;
  const isMms = m.type === "mms" || (Array.isArray(m.media_urls) && m.media_urls.length > 0) || (Array.isArray(m.media) && m.media.length > 0);
  return {
    id: String(id),
    subAccountId: m.sub_account_id ?? m.subAccountId ?? m.account_id ?? subAccountId,
    isMms,
    segments: Number(m.segments ?? m.num_segments ?? m.segment_count ?? 1) || 1,
    createdAt: m.created_at ?? m.createdAt ?? new Date().toISOString(),
  };
}

/**
 * Backup check: list a sub-account's messages since `since` (catches any missed webhook).
 * CONFIRM WITH READY: param names (created_after / cursor / limit) and response shape.
 */
export async function listMessagesSince(subAccountId: string, since: string | null) {
  const out: BillableMessage[] = [];
  let newCursor = since || new Date(Date.now() - 10 * 60_000).toISOString();
  let page: string | null = null;
  for (let guard = 0; guard < 200; guard++) {
    const q = new URLSearchParams({ limit: "200" });
    if (since) q.set("created_after", since);         // CONFIRM WITH READY
    if (page) q.set("cursor", page);                  // CONFIRM WITH READY
    const body: any = await ready(`/v1/messages?${q}`, { subAccountId });
    const items: any[] = body.data ?? body.messages ?? body.items ?? [];
    for (const m of items) {
      const b = toBillable(m, subAccountId);
      if (b) out.push(b);
      const t = m.created_at ?? m.createdAt;
      if (t && t > newCursor) newCursor = t;
    }
    page = body.next_cursor ?? body.nextCursor ?? (body.has_more ? items.at(-1)?.id : null) ?? null;
    if (!page || items.length === 0) break;
  }
  return { messages: out, newCursor };
}

/**
 * Verify a Ready webhook. Ready returns a signing secret once from PUT /v1/webhooks.
 * CONFIRM WITH READY: header name + scheme. This checks an HMAC-SHA256 of the raw body (hex or base64),
 * optionally Stripe-style "t=...,v1=..." with the timestamp prefixed.
 */
export function verifyReadyWebhook(raw: string, headers: Headers): boolean {
  const secret = process.env.READY_WEBHOOK_SECRET;
  if (!secret) return false;
  const { createHmac, timingSafeEqual } = require("crypto");
  const header = headers.get("x-ready-signature") || headers.get("ready-signature") || headers.get("x-signature") || headers.get("webhook-signature") || "";
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p: string) => p.trim().split("=")).filter((x: string[]) => x.length >= 2).map((x: string[]) => [x[0], x.slice(1).join("=")]));
  const candidates: string[] = [];
  const sig = parts.v1 || parts.sha256 || header.replace(/^sha256=/, "");
  const payloads = parts.t ? [`${parts.t}.${raw}`, raw] : [raw];
  for (const p of payloads) {
    const h = createHmac("sha256", secret).update(p);
    const d = h.digest();
    candidates.push(d.toString("hex"), d.toString("base64"));
  }
  return candidates.some((c) => c.length === sig.length && timingSafeEqual(Buffer.from(c), Buffer.from(sig)));
}

/** Point Ready's webhooks at this app. Returns the signing secret (shown once). CONFIRM WITH READY: body fields. */
export async function registerWebhook(url: string) {
  return ready(`/v1/webhooks`, {
    method: "PUT",
    body: JSON.stringify({ url, events: ["message_delivered", "message_failed", "inbound_reply", "contact_opted_out"] }),
  });
}

/**
 * Buy a local number for a sub-account. Ready docs list POST /v1/numbers/checkout and POST /v1/numbers (purchase).
 * CONFIRM WITH READY: request fields (area_code?) and response fields (id, phone_number).
 */
export async function buyNumber(subAccountId: string, areaCode: string, idemKey: string): Promise<{ id: string; phone: string }> {
  const body: any = await ready(`/v1/numbers`, {
    method: "POST", subAccountId,
    headers: { "Idempotency-Key": idemKey } as any,
    body: JSON.stringify({ area_code: areaCode, quantity: 1 }),
  });
  const n = body.data?.[0] ?? body.number ?? body.data ?? body;
  const id = n.id ?? n.number_id;
  const phone = n.phone_number ?? n.phoneNumber ?? n.number ?? n.e164;
  if (!id || !phone) throw new Error("Ready didn't return a number for that area code. Try a nearby area code.");
  return { id: String(id), phone: String(phone) };
}

/** Release a number (stops Ready billing it). CONFIRM WITH READY. */
export async function releaseNumber(subAccountId: string, numberId: string) {
  await ready(`/v1/numbers/${encodeURIComponent(numberId)}`, { method: "DELETE", subAccountId });
}

/** CONFIRM WITH READY: endpoint + field for the per-sub-account daily limit. */
export async function getDailyLimit(subAccountId: string): Promise<number | null> {
  const body: any = await ready(`/v1/sub-accounts/${encodeURIComponent(subAccountId)}`);
  return body.daily_limit ?? body.dailyLimit ?? null;
}

/** CONFIRM WITH READY. limit = 0 pauses texting; null removes the cap. */
export async function setDailyLimit(subAccountId: string, limit: number | null): Promise<void> {
  await ready(`/v1/sub-accounts/${encodeURIComponent(subAccountId)}`, {
    method: "PATCH",
    body: JSON.stringify({ daily_limit: limit }),
  });
}
