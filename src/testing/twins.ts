// Which ThePornDB Scenes the index lists nowhere for their StashDB twin (`index/twins.ts`), worked out
// from the rows alone: what the index's own marks are held against.

import { sourceOfId } from "../catalogue/scene-id.ts";
import { PLAYABLE } from "../index/marks.ts";
import type { IndexRow } from "../index/row.ts";
import { twinKeys } from "../index/twins.ts";

/** Which of these rows are ThePornDB Scenes not listed: exactly one StashDB row shares a key with it; with `heldOnly`, one held in Ether. */
export function twinsNotListed(rows: Iterable<Pick<IndexRow, "id" | "title" | "released" | "fields">>, heldOnly = false): Set<string> {
  const stashdb = new Map<string, string[]>();
  const held = new Set<string>();
  const theirs: { id: string; keys: string[] }[] = [];
  for (const row of rows) {
    const source = sourceOfId(row.id);
    if (source === "theporndb" && !Object.entries(PLAYABLE).some(([field, value]) => row.fields[field] === value)) theirs.push({ id: row.id, keys: twinKeys(row) });
    if (source === "stashdb" && row.fields.held === "yes") held.add(row.id);
    if (source === "stashdb") for (const key of twinKeys(row)) stashdb.set(key, [...(stashdb.get(key) ?? []), row.id]);
  }
  const twinsOf = (keys: string[]) => [...new Set(keys.flatMap((k) => stashdb.get(k) ?? []))];
  return new Set(theirs.filter(({ keys }) => twinsOf(keys).length === 1 && (!heldOnly || held.has(twinsOf(keys)[0]!))).map(({ id }) => id));
}
