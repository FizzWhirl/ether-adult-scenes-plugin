// Performers, Studios and Tags known to be one before the lists' table was made, from Scenes kept of both (`theporndb/performer-pair-store.ts`,
// `theporndb/stashdb-lists.ts`) and Tags StashDB renamed (`stash/tag-ids.ts`); and those the table found, kept with them, so that either's page
// has the Scenes of both and a star on one is on the other.

import type { NameKind } from "../catalogue/kind.ts";
import type { Host } from "../host.ts";
import { renamedTags } from "../stash/tag-ids.ts";
import { noteFound } from "../theporndb/found-pairs.ts";
import { allPerformerTwins } from "../theporndb/performer-pair-store.ts";
import { allStudioTwins } from "../theporndb/stashdb-lists.ts";
import type { Table } from "./table.ts";

/** Each id with the one it is shown as. */
export async function knownPairs(host: Host, kind: NameKind, table: Table): Promise<Iterable<[id: string, as: string]>> {
  if (kind === "performer") return allPerformerTwins(host.kv);
  if (kind === "studio") return allStudioTwins(host.kv);
  return [...(await renamedTags(host))].flatMap(([old, name]) => {
    const to = table.rowsNamed(name)[0];
    return to === undefined ? [] : table.rowsNamed(old).map((row): [string, string] => [table.idOf(row), table.idOf(to)]);
  });
}

export async function notePairs(host: Host, kind: NameKind, found: { id: string; as: string }[]): Promise<void> {
  if (found.length > 0 && kind !== "tag") await noteFound(host.kv, found);
}
