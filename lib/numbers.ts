import { db, Location } from "./db";
import { buyNumber, checkAreaCode, getNumber, readyConfigured, releaseNumber } from "./ready";
import { addProductFee, chargeDueFees } from "./fees";
import { getProducts } from "./products";

export class OutOfStock extends Error {
  constructor(public alternatives: { areaCode: string; state: string | null }[]) { super("No numbers left in that area code right now."); }
}

/** Monthly price of a number from the admin price list. */
export async function numberPriceMicros() {
  const p = (await getProducts()).phone_number;
  return p?.enabled ? p.price_micros : 0;
}

export const fmtPhone = (p: string) => {
  const d = (p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p;
};

const simulated = (loc: Location) => !loc.ready_sub_account_id || !readyConfigured();

/** Numbers still being set up by the carrier get refreshed from Ready when the list is opened. */
async function refreshPending(loc: Location) {
  if (simulated(loc)) return;
  const { data } = await db().from("numbers").select("id,ready_number_id").eq("location_id", loc.id).eq("status", "pending").is("released_at", null);
  for (const n of data ?? []) {
    try {
      const r = await getNumber(loc.ready_sub_account_id!, n.ready_number_id);
      if (r.phone && r.status !== "pending") {
        await db().from("numbers").update({ phone: r.phone, status: r.status === "deleted" ? "released" : "active" }).eq("id", n.id);
        await db().from("fees").update({ name: `Phone number ${fmtPhone(r.phone)}` }).eq("id", (await db().from("numbers").select("fee_id").eq("id", n.id).single()).data?.fee_id);
      }
    } catch (e) { console.error("refresh number failed", n.id, e); }
  }
}

export async function listNumbers(loc: Location) {
  await refreshPending(loc);
  const { data, error } = await db().from("numbers").select("id,phone,area_code,created_at,status")
    .eq("location_id", loc.id).is("released_at", null).order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((n) => ({ id: n.id, phone: n.phone ? fmtPhone(n.phone) : `(${n.area_code}) setting up…`, areaCode: n.area_code, since: n.created_at, pending: n.status === "pending" }));
}

/** Buy a number: needs one month's price in the wallet, buys it in Ready, starts its monthly fee. */
export async function purchaseNumber(loc: Location, areaCode: string, nonce: string) {
  if (!/^[2-9]\d{2}$/.test(areaCode)) throw new Error("Enter a valid 3-digit US area code.");
  const price = await numberPriceMicros();
  if (loc.balance_micros < price) throw new Error(`Add funds first. A number is $${(price / 1e6).toFixed(2)}/month, taken from your balance.`);

  let bought: { id: string; phone: string; pending: boolean };
  if (simulated(loc)) {
    if (process.env.ALLOW_SIMULATE !== "1") throw new Error("Numbers aren't set up for this account yet. Contact support.");
    bought = { id: `sim-${nonce}`, phone: `+1${areaCode}555${String(Math.floor(1000 + Math.random() * 8999))}`, pending: false }; // test mode
  } else {
    const stock = await checkAreaCode(areaCode);
    if (!stock.available) throw new OutOfStock(stock.alternatives);
    bought = await buyNumber(loc.ready_sub_account_id!, areaCode, `num-${loc.id}-${nonce}`);
  }

  const feeId = await addProductFee(loc.id, "phone_number", `Phone number ${bought.phone ? fmtPhone(bought.phone) : `(${areaCode})`}`);
  const { error: nErr } = await db().from("numbers").insert({
    location_id: loc.id, ready_number_id: bought.id, phone: bought.phone, area_code: areaCode, fee_id: feeId, status: bought.pending ? "pending" : "active",
  });
  if (nErr) throw nErr;
  await chargeDueFees(loc.id); // first month now
  return { phone: bought.phone ? fmtPhone(bought.phone) : `A (${areaCode}) number`, pending: bought.pending };
}

/** Release a number (permanent in Ready): stops its monthly fee. Past charges stay. */
export async function removeNumber(loc: Location, id: number) {
  const { data: n } = await db().from("numbers").select("*").eq("id", id).eq("location_id", loc.id).is("released_at", null).maybeSingle();
  if (!n) throw new Error("Number not found.");
  if (!simulated(loc) && n.ready_number_id && !String(n.ready_number_id).startsWith("sim-")) {
    await releaseNumber(loc.ready_sub_account_id!, n.ready_number_id);
  }
  await db().from("numbers").update({ released_at: new Date().toISOString(), status: "released" }).eq("id", id);
  if (n.fee_id) await db().from("fees").update({ active: false }).eq("id", n.fee_id);
}
