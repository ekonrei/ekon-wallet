import { db, Location } from "./db";
import { getProducts, unitPrice } from "./products";
import type { WalletView } from "@/app/wallet/demo";

/** Shape the wallet screen needs, built from the database. */
export async function buildView(loc: Location): Promise<WalletView> {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const weekStart = new Date(now.getTime() - 6 * 86400_000);
  weekStart.setUTCHours(0, 0, 0, 0);

  const products = await getProducts();
  const [{ data: hist }, { data: monthUsage }, { data: weekUsage }] = await Promise.all([
    db().from("ledger").select("id,created_at,kind,description,amount_micros,balance_after")
      .eq("location_id", loc.id).order("created_at", { ascending: false }).limit(50),
    db().from("ledger").select("amount_micros").eq("location_id", loc.id).eq("kind", "usage").gte("created_at", monthStart),
    db().from("ledger").select("amount_micros,created_at").eq("location_id", loc.id).eq("kind", "usage").gte("created_at", weekStart.toISOString()),
  ]);

  const daily = Array(7).fill(0);
  for (const r of weekUsage ?? []) {
    const i = Math.floor((new Date(r.created_at).getTime() - weekStart.getTime()) / 86400_000);
    if (i >= 0 && i < 7) daily[i] += -Number(r.amount_micros);
  }

  return {
    name: loc.name,
    priceSmsMicros: unitPrice(products, "sms_out", loc),
    balanceMicros: Number(loc.balance_micros),
    usedThisMonthMicros: (monthUsage ?? []).reduce((a, r) => a - Number(r.amount_micros), 0),
    paused: loc.paused,
    chargesReplies: unitPrice(products, "sms_in", loc) > 0,
    dailyUsageMicros: daily,
    card: loc.default_pm ? { brand: loc.card_brand || "card", last4: loc.card_last4 || "" } : null,
    autoRecharge: { on: loc.auto_recharge, thresholdMicros: Number(loc.ar_threshold_micros), amountCents: loc.ar_amount_cents, lastError: loc.ar_last_error },
    history: (hist ?? []).map((h) => ({
      id: String(h.id), at: h.created_at, kind: h.kind, description: h.description,
      amountMicros: Number(h.amount_micros), balanceAfterMicros: Number(h.balance_after),
    })),
  };
}
