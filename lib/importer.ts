import { db } from "./db";
import { listGhlConnections, listSubAccounts } from "./ready";
import { createClientWallet } from "./clients";

/**
 * Create a wallet for every HighLevel location that sends through one of your Ready sub-accounts.
 * Existing wallets just get their Ready sub-account linked. Imported clients keep texting at $0
 * (balance goes negative = owed) until their first top-up, so importing never cuts anyone off.
 */
export async function importFromReady(opts: { standardFees?: boolean } = {}) {
  const [connections, subs] = await Promise.all([listGhlConnections(), listSubAccounts()]);
  const subById = new Map(subs.map((s) => [s.id, s]));
  const { data: existing } = await db().from("locations").select("id,ready_sub_account_id");
  const byLoc = new Map((existing ?? []).map((l) => [l.id, l]));
  const summary = { created: [] as string[], linked: [] as string[], skipped: [] as { location: string; why: string }[] };

  for (const c of connections) {
    const sub = c.accountId ? subById.get(c.accountId) : undefined;
    if (!sub) { summary.skipped.push({ location: c.locationId, why: "sends from your main Ready account, not a client sub-account" }); continue; }
    if (sub.billing && sub.billing !== "agency") summary.skipped.push({ location: c.locationId, why: `sub-account billing is "${sub.billing}" (Ready bills this client directly) - imported anyway, check for double billing` });
    const have = byLoc.get(c.locationId);
    if (have) {
      if (!have.ready_sub_account_id) {
        await db().from("locations").update({ ready_sub_account_id: sub.id, last_msg_id: null }).eq("id", c.locationId);
        summary.linked.push(c.name || sub.name);
      } else if (have.ready_sub_account_id !== sub.id) {
        summary.skipped.push({ location: c.locationId, why: `already linked to Ready sub-account ${have.ready_sub_account_id}` });
      }
      continue;
    }
    await createClientWallet({ locationId: c.locationId, name: c.name || sub.name, readySubAccountId: sub.id, standardFees: opts.standardFees !== false, pauseEnabled: false });
    summary.created.push(c.name || sub.name);
  }
  return summary;
}
