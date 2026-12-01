// Sample data so the screen can be previewed before the backend is connected.
export type WalletView = {
  name: string; priceSmsMicros: number; chargesReplies?: boolean; balanceMicros: number; usedThisMonthMicros: number;
  paused: boolean; dailyUsageMicros: number[]; card: { brand: string; last4: string } | null;
  autoRecharge: { on: boolean; thresholdMicros: number; amountCents: number; lastError?: string | null };
  history: { id: string; at: string; kind: "topup" | "auto_topup" | "usage" | "adjust" | "refund" | "fee"; description: string; amountMicros: number; balanceAfterMicros: number }[];
};

export const demoWallet: WalletView = {
  name: "Smith Home Buyers",
  priceSmsMicros: 12000,
  balanceMicros: 320_864_000,
  usedThisMonthMicros: 26_352_000,
  paused: false,
  dailyUsageMicros: [18_200_000, 24_900_000, 21_300_000, 9_800_000, 14_520_000, 18_264_000, 26_352_000],
  card: { brand: "visa", last4: "4242" },
  autoRecharge: { on: true, thresholdMicros: 20_000_000, amountCents: 10000 },
  history: buildHistory(),
};

// Builds a consistent running balance from oldest to newest.
function buildHistory(): WalletView["history"] {
  const price = 12000;
  const events: [string, WalletView["history"][number]["kind"], number, string][] = [
    ["2026-11-29T14:20:00Z", "usage", -1210 * price, "Texting · 1,210 text segments"],
    ["2026-11-29T16:02:00Z", "auto_topup", 100_000_000, "Auto-recharge $100.00"],
    ["2026-11-30T18:10:00Z", "usage", -1522 * price, "Texting · 1,522 text segments"],
    ["2026-11-30T21:40:00Z", "topup", 250_000_000, "Added $250.00"],
    ["2026-12-01T12:00:00Z", "usage", -912 * price, "Texting · 912 text segments"],
    ["2026-12-01T13:05:00Z", "usage", -1284 * price, "Texting · 1,284 text segments"],
  ];
  let bal = 320_864_000 - events.reduce((a, e) => a + e[2], 0);
  return events.map(([at, kind, amt, description], i) => {
    bal += amt;
    return { id: String(i), at, kind, description, amountMicros: amt, balanceAfterMicros: bal };
  }).reverse();
}
