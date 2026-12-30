// The lengths found from the copies of Scenes no Catalogue source gives one (`playback/agreed-length.ts`), kept as the
// plugin's own, as whether a Scene is Available is: Ether replaces the whole item on a write, so whoever builds an
// item, or a row of the Scene index, from a source's answer puts the length on the answer first (`withAgreedLengths`).
//
// - **A sync neither loses it nor takes it for a change.** What a source says changed is told by its own time (`etag`), which
//   this leaves alone, and a source that comes to give a length of its own is written with that one.
// - **What to import is asked of the source's answer**, before the length is put on: a sync removes no Scene for it.
//
// Beside the Scene's Release record, which goes when storage is short (`playback/store.ts`).

import type { KvService } from "../host.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import type { RowScene } from "../stashdb/client.ts";
import { sceneDuration } from "./item.ts";

const KEY = "catalogue/agreed-lengths";
/** About 100 KB: only Scenes that were searched for are among them. The oldest go first, and are found again at a Play. */
const MOST = 2_000;

const kept = kvRecords<Record<string, number>>(isKeyed, () => ({}));

/** Keeps this Scene's length, in seconds. */
export const noteAgreedLength = (kv: KvService, id: string, seconds: number): Promise<void> =>
  kept.change(kv, KEY, ({ [id]: had, ...others }) => (had === seconds ? null : Object.fromEntries([...Object.entries(others), [id, seconds]].slice(-MOST))));

/** These Scenes, each that its source gives no length with the one its copies agreed on, when they did. */
export async function withAgreedLengths<S extends RowScene>(kv: Pick<KvService, "get">, scenes: S[]): Promise<S[]> {
  if (scenes.every((s) => sceneDuration(s) !== null)) return scenes;
  const lengths = await kept.read(kv, KEY);
  return scenes.map((s) => (lengths[s.id] !== undefined && sceneDuration(s) === null ? { ...s, duration: lengths[s.id]! } : s));
}
