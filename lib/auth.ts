import { timingSafeEqual } from "crypto";
import { getLocation, Location } from "./db";

/** Each client's menu link carries ?loc=<GHL location id>&k=<access key>. */
export async function authLocation(loc?: string | null, key?: string | null): Promise<Location | null> {
  if (!loc || !key) return null;
  const l = await getLocation(loc);
  if (!l || !l.active) return null;
  const a = Buffer.from(l.access_key), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b) ? l : null;
}

export function isAdmin(req: Request) {
  const h = req.headers.get("authorization") || "";
  return !!process.env.ADMIN_SECRET && h === `Bearer ${process.env.ADMIN_SECRET}`;
}
export function isCron(req: Request) {
  const h = req.headers.get("authorization") || "";
  return !!process.env.CRON_SECRET && h === `Bearer ${process.env.CRON_SECRET}`;
}
