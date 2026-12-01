import { createClient, SupabaseClient } from "@supabase/supabase-js";

let _db: SupabaseClient | null = null;
export function db(): SupabaseClient {
  if (!_db) {
    _db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false },
      // Never let Next.js cache database reads: balances must always be live.
      global: { fetch: (input: any, init?: any) => fetch(input, { ...init, cache: "no-store" }) },
    });
  }
  return _db;
}

export type Location = {
  id: string; name: string; access_key: string; ready_sub_account_id: string | null;
  stripe_customer_id: string | null; default_pm: string | null; card_brand: string | null; card_last4: string | null;
  price_sms_micros: number | null; price_mms_micros: number | null; balance_micros: number;
  auto_recharge: boolean; ar_threshold_micros: number; ar_amount_cents: number; ar_in_flight: boolean; ar_last_error: string | null;
  paused: boolean; saved_daily_limit: number | null; usage_cursor: string | null; active: boolean;
  last_msg_id: number | null; pause_state: any; last_reconciled: string | null; company?: any;
};

export async function getLocation(id: string): Promise<Location | null> {
  const { data, error } = await db().from("locations").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as Location | null;
}

export async function updateLocation(id: string, patch: Partial<Location>) {
  const { error } = await db().from("locations").update(patch).eq("id", id);
  if (error) throw error;
}

/** Atomic + idempotent. Returns new balance, or null if `ref` was already applied. */
export async function applyLedger(p: {
  locationId: string; kind: "topup" | "auto_topup" | "usage" | "adjust" | "refund" | "fee";
  amountMicros: number; description: string; ref?: string | null; segments?: number | null; readyCostMicros?: number;
}): Promise<number | null> {
  const { data, error } = await db().rpc("apply_ledger", {
    p_location: p.locationId, p_kind: p.kind, p_amount: p.amountMicros,
    p_desc: p.description, p_ref: p.ref ?? null, p_segments: p.segments ?? null, p_ready_cost: p.readyCostMicros ?? 0,
  });
  if (error) {
    if (String(error.message).includes("duplicate key")) return null; // lost a race on ref
    throw error;
  }
  return data as number | null;
}
