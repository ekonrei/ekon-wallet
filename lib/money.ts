// Money is stored in micro-dollars: 1_000_000 = $1.00
export const MICROS = 1_000_000;
export const centsToMicros = (c: number) => Math.round(c) * 10_000;
export const microsToDollars = (m: number) => m / MICROS;
export const fmtUSD = (m: number) =>
  (m < 0 ? "-" : "") + "$" + Math.abs(microsToDollars(m)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtRate = (m: number) => "$" + (m / MICROS).toFixed(4).replace(/0+$/, "").replace(/\.$/, ".00");
