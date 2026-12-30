// How many Scenes the plugin holds in Ether, for the Status page, Test and each source's card: counted from the
// Scene index as each source's sync ends (`count-held.ts`), as a page has 2 s and reads small keys only.
//
// A Scene Merged into another, or hidden with its files Missing, is not counted. Scenes in Ether is Ether's own number
// (`heldInEther`), asked as the page opens; the one here stands in when Ether does not answer.

import type { Host } from "../host.ts";
import { readJSON } from "../storage.ts";
import { KIND } from "./kind.ts";

export const HELD_COUNTS_KEY = "catalogue/held-counts";

export interface HeldCounts {
  v: 1;
  at: number;
  scenes: number;
  available: number;
  /** StashDB's of them; absent when counted before this was. */
  stashDb?: number;
  /** ThePornDB's of them. */
  thePornDB: number;
  /** JAVStash's of them; absent when counted before it had any. */
  javStash?: number;
  /** ThePornDB Studios whose whole history a Favourite brings in. */
  thePornDBStudios: number;
}

export const readHeldCounts = (host: Host): Promise<HeldCounts | null> => readJSON<HeldCounts>(host.kv, HELD_COUNTS_KEY, (v) => v?.v === 1).catch(() => null);

/**
 * The plugin's Scenes by Ether's tally; undefined where it gave none. Two short reads whatever the
 * Catalogue holds, so a page may ask as it opens: two items by the key's order (`KindItems`,
 * `internal/pluginitems/store.go`, Ether v0.4.2-beta.10) and the sum of `plugin_item_tally`, a row for
 * each library and level, kept up as items are written (`countKindItems`, `sync.go`).
 */
export async function heldInEther(host: Host): Promise<number | undefined> {
  const total = (await host.kinds?.items(KIND, "", 1))?.total;
  return typeof total === "number" ? total : undefined;
}
