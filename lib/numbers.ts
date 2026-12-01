import { db, getLocation, Location } from "./db";
import { buyNumber, releaseNumber } from "./ready";
import { chargeDueFees } from "./fees";

export const numberPriceMicros = () => Number(process.env.NUMBER_PRICE_CENTS || 300) * 10_000;

export const fmtPhone = (p: string) => {
  const d = p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p;
};

export async function listNumbers(locationId: string) {
  const { data, error } = await db().from("numbers").select("id,phone,area_code,created_at")
    .eq("location_id", locationId).is("released_at", null).order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((n) => ({ id: n.id, phone: fmtPhone(n.phone), areaCode: n.area_code, since: n.created_at }));
}

/** Buy a number: needs one month's fee in the wallet, buys it in Ready, starts its monthly fee. */
export async function purchaseNumber(loc: Location, areaCode: string, nonce: string) {
  if (!/^[2-9]\d{2}$/.test(areaCode)) throw new Error("Enter a valid 3-digit US area code.");
  const price = numberPriceMicros();
  if (loc.balance_micros < price) throw new Error(`Add funds first. A number is $${(price / 1e6).toFixed(2)}/month, taken from your balance.`);

  let bought: { id: string; phone: string };
  if (!loc.ready_sub_account_id || !process.env.READY_API_KEY) {
    if (process.env.ALLOW_SIMULATE !== "1") throw new Error("Numbers aren't set up for this account yet. Contact support.");
    bought = { id: `sim-${nonce}`, phone: `+1${areaCode}555${String(Math.floor(1000 + Math.random() * 8999))}` }; // test mode
  } else {
    bought = await buyNumber(loc.ready_sub_account_id, areaCode, `num:${loc.id}:${nonce}`);
  }

  const { data: fee, error: fErr } = await db().from("fees").insert({
    location_id: loc.id, name: `Phone number ${fmtPhone(bought.phone)}`, amount_micros: price, every_months: 1,
  }).select("id").single();
  if (fErr) throw fErr;
  const { error: nErr } = await db().from("numbers").insert({
    location_id: loc.id, ready_number_id: bought.id, phone: bought.phone, area_code: areaCode, fee_id: fee.id,
  });
  if (nErr) throw nErr;
  await chargeDueFees(loc.id); // first month now
  return { phone: fmtPhone(bought.phone) };
}

/** Release a number: stops its monthly fee. Past charges stay. */
export async function removeNumber(loc: Location, id: number) {
  const { data: n } = await db().from("numbers").select("*").eq("id", id).eq("location_id", loc.id).is("released_at", null).maybeSingle();
  if (!n) throw new Error("Number not found.");
  if (loc.ready_sub_account_id && n.ready_number_id && !String(n.ready_number_id).startsWith("sim-")) {
    await releaseNumber(loc.ready_sub_account_id, n.ready_number_id);
  }
  await db().from("numbers").update({ released_at: new Date().toISOString() }).eq("id", id);
  if (n.fee_id) await db().from("fees").update({ active: false }).eq("id", n.fee_id);
}
