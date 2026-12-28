// Performers a stash-box merged into others since its last sync: the lists show each as whom it was merged into at once (`directory/collect.ts`), and of
// StashDB's every pairing goes with them (`theporndb/performer-pair-store.ts`), whichever other sources are asked. The Scenes that name them are read again by the sync itself.

import { tellOfMerged } from "../directory/collect.ts";
import type { Host } from "../host.ts";
import { inGroups } from "../http-many.ts";
import { PERFORMERS_BY_ID, type StashDB } from "../stashdb/client.ts";
import { repointPairs } from "../theporndb/performer-pair-store.ts";
import { aliveStashDbPerformer, refOf } from "../theporndb/performer-pairs.ts";
import type { StashBoxName } from "./source.ts";

/** Throws as the source refuses: nothing is left half done that doing it again does not mend. */
export async function performersMerged(host: Host, source: StashBoxName, db: StashDB, merges: { from: string; to: string }[], now: number): Promise<void> {
  const survivors = new Map<string, Awaited<ReturnType<typeof aliveStashDbPerformer>>>();
  for (const ids of inGroups([...new Set(merges.map(({ to }) => to))], PERFORMERS_BY_ID)) {
    // One merged on since names another.
    for (const [i, found] of (await db.performersById!(ids)).entries()) survivors.set(ids[i]!, found?.deleted ? await aliveStashDbPerformer(db, ids[i]!) : found);
  }
  const merged = merges.flatMap(({ from, to }) => {
    const into = survivors.get(to);
    return into && into.id !== from ? [{ from, into }] : [];
  });
  if (source === "stashdb") for (const { from, into } of merged) await repointPairs(host.kv, from, refOf(into), now);
  await tellOfMerged(host, merged);
}
