// Counts the Scenes the plugin holds in Ether (`held-counts.ts`), in the Scene index. Apart from the
// record, which modules the index itself needs read.

import type { Host } from "../host.ts";
import { HELD_ONLY } from "../index/marks.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { FAVOURITE } from "../theporndb/favourites.ts";
import { walksWantedFor } from "../theporndb/history.ts";
import { HELD_COUNTS_KEY, type HeldCounts } from "./held-counts.ts";
import { readIndexFilling } from "./index-filling.ts";

/** Counts them, as a sync ends. Never fails its caller: the next one counts again. */
export async function noteHeldCounts(host: Host, now: number): Promise<void> {
  try {
    if ((await readIndexFilling(host)).held !== "in") return;
    const view = await sceneIndex(host).at();
    // No row is asked for: finding the first of a list puts the whole of it in order.
    const count = async (ask: Omit<Parameters<typeof view.page>[0], "offset" | "limit">) => (await view.page({ ...ask, everyRow: true, offset: 0, limit: 0 })).count;
    const counts: HeldCounts = {
      v: 1,
      at: now,
      scenes: await count({ query: { facets: HELD_ONLY } }),
      available: await count({ query: { facets: { ...HELD_ONLY, availability: ["yes"] } } }),
      stashDb: await count({ query: { facets: HELD_ONLY }, sources: { stashdb: [] } }),
      // One no walk lists is ThePornDB's too, unless it is a Local Scene.
      thePornDB: await count({ query: { facets: HELD_ONLY }, sources: { theporndb: [], held: [{ excludeFacets: { localScene: ["yes"] } }] } }),
      javStash: await count({ query: { facets: HELD_ONLY }, sources: { javstash: [] } }),
      thePornDBStudios: (await walksWantedFor(host, "studio", FAVOURITE)).length,
    };
    await host.kv.put(HELD_COUNTS_KEY, JSON.stringify(counts));
  } catch {
    // Storage failing: the counts before stand.
  }
}
