// What Ether is given of ThePornDB's Scenes fetched by GraphQL for the Scene index's sake: those ThePornDB changed, from
// the answer that brings them into it (`index-changes.ts`), so no change is asked for twice, and those chosen from it (`widening.ts`):
//
// - **One held** is kept again (`keep.ts`, so the Owner's What to import still applies), with the pictures it
//   has and its trailer: GraphQL gives neither the site's own picture nor a trailer (`scenes-by-id.ts`). One surely StashDB's is noted for the task to
//   Merge, one Merged is left as it is, and one ThePornDB no longer has stays.
// - **One of the days to import** not held is kept as a new one is: added today, or late with a date days ago.

import { heldSceneItem } from "../catalogue/held-item.ts";
import { markedHeld } from "../catalogue/index-held.ts";
import type { Host, KindItemInput } from "../host.ts";
import type { StashScene } from "../stashdb/client.ts";
import { stashDbKeyRemoved } from "./key-removed.ts";
import { keepThePornDBScenes, readCreatorSites } from "./keep.ts";
import { noteStrictTwins } from "./merge.ts";
import { noteOutdated } from "./outdated.ts";
import { trailerOfItem } from "./trailers.ts";
import { daysToImport, noteNewKept } from "./widening.ts";

/** The Scene with the backdrop and the trailer its item has, which GraphQL may not say. */
function withWhatGraphLacks(given: StashScene, item: KindItemInput): StashScene {
  const trailer = trailerOfItem(item);
  const scene = trailer ? { ...given, trailer } : given;
  const had = item.art?.find((a) => a.role === "backdrop");
  if (!had?.url || !had.width || !had.height || scene.images.some((i) => i.url === had.url)) return scene;
  return { ...scene, images: [...scene.images, { url: had.url, width: had.width, height: had.height }] };
}

/** Those of these Scenes that `keepChanged` would write: the index's word for whether one is held, and those of the days to import. */
async function concerning(host: Host, scenes: StashScene[], now: number): Promise<{ marked: Set<string>; fresh: StashScene[] }> {
  const marked = await markedHeld(host, scenes.map((s) => s.id));
  const days = (await stashDbKeyRemoved(host)) ? null : await daysToImport(host, now);
  return { marked, fresh: days ? scenes.filter((s) => !marked.has(s.id) && s.release_date !== null && s.release_date >= days.from && s.release_date <= days.upTo) : [] };
}

/** Those of these creators' Scenes, which the index has none of, that are held or would be written. */
export async function creatorsWritten(host: Host, scenes: StashScene[], now: number): Promise<Set<string>> {
  if (scenes.length === 0) return new Set();
  const { marked, fresh } = await concerning(host, scenes, now);
  return new Set([...marked, ...((await readCreatorSites(host)) === "on" ? fresh.map((s) => s.id) : [])]);
}

/** Keeps those of these Scenes that are held, or are of the days to import. `whole`: they are REST's, and lack nothing. Throws when StashDB cannot say which it holds. */
export async function keepChanged(host: Host, scenes: StashScene[], now: number, { whole = false } = {}): Promise<void> {
  const held: StashScene[] = [];
  const { marked, fresh } = await concerning(host, scenes, now);
  for (const s of scenes) {
    const item = marked.has(s.id) ? await heldSceneItem(host, s.id) : null;
    if (item) held.push(whole ? s : withWhatGraphLacks(s, item));
  }
  if (held.length > 0) {
    const again = await noteStrictTwins(host, held, now);
    const kept = await keepThePornDBScenes(host, again, now);
    // Left out (StashDB holds it, say): its item stays as it was.
    await noteOutdated(host, again, kept.written);
  }
  if (fresh.length === 0) return;
  const { written } = await keepThePornDBScenes(host, fresh, now, { newScenes: true, recentDaysWalk: true });
  await noteOutdated(host, [], written);
  await noteNewKept(host, written.length, now);
}
