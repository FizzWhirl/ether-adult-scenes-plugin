// Which ThePornDB Scenes the index lists nowhere for their StashDB twin (`index/twins.ts`), worked out
// from the rows alone: what the index's own marks are held against.

import { sourceOfId } from "../catalogue/scene-id.ts";
import { PLAYABLE } from "../index/marks.ts";
import type { IndexRow } from "../index/row.ts";
import { twinKeys } from "../index/twins.ts";

/**
 * Which of these rows are not listed for another: a ThePornDB Scene exactly one StashDB row shares a key with; with `heldOnly`, one
 * held in Ether; and one of either source beside one of the other with a Performer under 18 (`underAge`), whatever it has.
 */
export function twinsNotListed(rows: Iterable<Pick<IndexRow, "id" | "title" | "released" | "fields"> & { underAge?: boolean }>, heldOnly = false): Set<string> {
  const stashdb = new Map<string, string[]>();
  const held = new Set<string>();
  const barred = { stashdb: new Set<string>(), theporndb: new Set<string>() };
  const theirs: { id: string; keys: string[]; playable: boolean }[] = [];
  for (const row of rows) {
    const source = sourceOfId(row.id);
    if (source === "theporndb") theirs.push({ id: row.id, keys: twinKeys(row), playable: Object.entries(PLAYABLE).some(([field, value]) => row.fields[field] === value) });
    if (source !== "local" && row.underAge) for (const key of twinKeys(row)) barred[source].add(key);
    if (source === "stashdb" && row.fields.held === "yes") held.add(row.id);
    if (source === "stashdb") for (const key of twinKeys(row)) stashdb.set(key, [...(stashdb.get(key) ?? []), row.id]);
  }
  const twinsOf = (keys: string[]) => [...new Set(keys.flatMap((k) => stashdb.get(k) ?? []))];
  const one = (twins: string[]) => twins.length === 1 && (!heldOnly || held.has(twins[0]!));
  const off = theirs.filter(({ keys, playable }) => keys.some((k) => barred.stashdb.has(k)) || (!playable && one(twinsOf(keys)))).map(({ id }) => id);
  return new Set([...off, ...[...stashdb].flatMap(([key, ids]) => (barred.theporndb.has(key) ? ids : []))]);
}
