// Which Scenes Ether holds, as the Scene index has it: a mark on their rows (`index/marks.ts`), written with every
// Scene's item and taken off with it (`index-writes.ts`). One read by ids, where Ether gives a job none
// (`held-item.ts` reads each id by itself).
//
// The mark can be behind Ether for a moment, or until the index's task puts right what it missed. So
// what is to be done on a "yes" that would lose a Scene is asked of Ether first.

import type { Host, KindBrowseQuery, KindItemInput } from "../host.ts";
import { HELD_ONLY, PLAYABLE } from "../index/marks.ts";
import { INDEX_SOURCES, sceneIndex, type LeftOutRow } from "../index/scene-index.ts";
import type { StashScene } from "../stashdb/client.ts";
import { itemLeftOutByAge, leftOutByAge } from "./adults-only.ts";
import { missedScenes, readIndexFilling } from "./index-filling.ts";
import { lateScenes } from "./late-scenes.ts";
import { sourceOfId } from "./scene-id.ts";

/** Those of these Scenes the index has as held in Ether. */
export async function markedHeld(host: Host, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const view = await sceneIndex(host).at();
  const { ids: listed } = await view.page({ query: { facets: { stashId: ids, ...HELD_ONLY } }, everyRow: true, offset: 0, limit: ids.length });
  // Those a Performer's age leaves out of every list say it of themselves.
  return new Set([...listed, ...[...(await view.leftOutByAge(ids))].filter(([, { held }]) => held).map(([id]) => id)]);
}

/**
 * These items but those of Scenes the plugin leaves out for a Performer's age (`adults-only.ts`), written before
 * that was so and not removed yet: by what each says, and by its row, which alone has a birth after the Scene.
 * For what is asked by id; a list from the index has none.
 */
export async function withoutLeftOut<I extends KindItemInput>(host: Host, items: I[]): Promise<I[]> {
  const some = items.filter((i) => !itemLeftOutByAge(i));
  const ids = some.map((i) => i.id).filter((id) => sourceOfId(id) !== "local");
  if (ids.length === 0) return some;
  const leftOut = await (await sceneIndex(host).at()).leftOutByAge(ids);
  return leftOut.size === 0 ? some : some.filter((i) => !leftOut.has(i.id));
}

/**
 * Those of these Scenes that are left out for the same Scene on the other source (`index/twins.ts`), which has a Performer
 * under 18 in it: their own answer does not say it. None while the index cannot be read, as no write fails for it.
 */
export async function leftOutAsTwins(host: Host, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const leftOut = await sceneIndex(host).at().then((view) => view.leftOutByAge(ids)).catch(() => new Map<string, LeftOutRow>());
  return new Set([...leftOut].filter(([, { twin }]) => twin).map(([id]) => id));
}

/** Whether the plugin leaves this Scene out for a Performer's age: by its own answer, or by the other source's of the same Scene. */
export const isSceneLeftOut = async (host: Host, scene: StashScene): Promise<boolean> => leftOutByAge(scene) || (await leftOutAsTwins(host, [scene.id])).size > 0;

/** What a row says of a Scene the plugin has something of. */
const HAS_SOMETHING: KindBrowseQuery[] = [{ facets: HELD_ONLY }, ...Object.entries(PLAYABLE).map(([field, value]) => ({ facets: { [field]: [value] } }))];

/**
 * Those of these Scenes the plugin's stores may have a Local file or Releases of: for a caller that
 * would ask them of each, a read or two a Scene. The others are, as the index has them, neither
 * held nor Available nor a file's; a Scene's Releases go as it is removed (`rolling-window/removal.ts`). All
 * of them while the index is not filled; and any it does not have, or that a write left out of step.
 *
 * Not for a caller that has just stored one of the two itself: the index hears of it by the item's write.
 */
export async function maybeStored(host: Host, ids: string[]): Promise<string[]> {
  if (ids.length === 0 || (await readIndexFilling(host)).held !== "in") return ids;
  const view = await sceneIndex(host).at();
  const known = await view.known(ids);
  const sources = Object.fromEntries(INDEX_SOURCES.map((source) => [source, HAS_SOMETHING]));
  const something = await view.page({ query: { facets: { stashId: ids } }, sources, everyRow: true, offset: 0, limit: ids.length });
  const asked = new Set([...something.ids, ...(await view.leftOutByAge(ids)).keys(), ...(await missedScenes(host)), ...Object.keys(await lateScenes(host.kv))]);
  return ids.filter((id) => !known.has(id) || asked.has(id));
}
