// Every write of a Scene's item to Ether, and every removal of one, goes through here, so that the
// Scene index follows (`index-writes.ts`), and its task knows whether any was written since its last upkeep
// (`changedSince`): one time, written after a write once in each `SPAN_MS` by each Ether instance. But one: the
// Tags of their types given to the Scenes held before there were any (`retagScenes`, `write-scenes.ts`), which neither need know.

import type { Host, KindItemInput } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { noteNewCovers, withKeptCovers } from "../javstash/cover.ts";
import { withEnglishAtHand } from "../javstash/english.ts";
import { itemNamedIn, namesShown } from "../javstash/names.ts";
import type { StashScene } from "../stashdb/client.ts";
import { indexRemoved, indexWritten } from "./index-writes.ts";
import { noteWrittenLater } from "./index-filling.ts";
import { KIND, kindsOf } from "./kind.ts";
import { withTypeTags } from "./scene-types.ts";

const CHANGED_KEY = "catalogue/changed";
const SPAN_MS = 5 * 60_000;
const spanOf = (ms: number) => Math.floor(ms / SPAN_MS);

/** The span this instance last marked. */
const marked = instanceMemory(() => ({ span: -1 }));

async function noteChange(host: Host): Promise<void> {
  const now = Date.now();
  const memory = marked(host);
  if (memory.span === spanOf(now)) return;
  try {
    await host.kv.put(CHANGED_KEY, String(now));
    memory.span = spanOf(now);
  } catch {
    // Storage full or busy: the next write marks it.
  }
}

/** These items as Ether is given them, whether they are written or only shown (`itemsToShow`): with what `upsertScenes` says goes with each. */
export async function asWritten(host: Host, items: KindItemInput[], from: ReadonlyMap<string, StashScene>): Promise<KindItemInput[]> {
  const names = await namesShown(host);
  return (await withEnglishAtHand(host, await withKeptCovers(host, items), from)).map((item) => withTypeTags(itemNamedIn(item, names)));
}

/**
 * Writes these Scenes' items; `from`: the Scenes they were built from, by id, which the Scene index
 * takes rather than the item wherever there is one. Marked though Ether failed: one that ran out of
 * time may be written yet. A JAVStash Scene's keeps the cover kept of it (`javstash/cover.ts`), and its title, Tags and
 * people are in the language the Owner chose (`javstash/names.ts`). `indexLater`: somebody waits, and the index has them as they
 * are but for the mark that they are held, which its task puts on.
 */
export async function upsertScenes(host: Host, items: KindItemInput[], from: ReadonlyMap<string, StashScene> = new Map(), { indexLater = false } = {}): Promise<void> {
  const written = await asWritten(host, items, from);
  try {
    await kindsOf(host).upsert(KIND, written);
  } finally {
    await noteChange(host);
  }
  await noteNewCovers(host, written);
  if (indexLater) await noteWrittenLater(host, written.map((i) => i.id));
  else await indexWritten(host, written, from);
}

/**
 * Removes these Scenes from Ether, and says which went. `keepTouched`: those some Viewer starred, rated, listed or
 * half watched in one of Ether's own apps stay, where Ether can tell (0.4.3 and later).
 */
export async function deleteScenes(host: Host, ids: string[], { keepTouched = false } = {}): Promise<string[]> {
  let kept = new Set<string>();
  try {
    const left = keepTouched ? await kindsOf(host).delete(KIND, ids, { keepTouched }) : await kindsOf(host).delete(KIND, ids);
    kept = new Set(left?.kept ?? []);
  } finally {
    await noteChange(host);
  }
  const gone = ids.filter((id) => !kept.has(id));
  await indexRemoved(host, gone);
  return gone;
}

const lastChange = async (host: Host): Promise<number> => Number((await host.kv.get(CHANGED_KEY)) ?? 0) || 0;

/** Whether any Scene ever was. */
export const everWritten = async (host: Host): Promise<boolean> => (await lastChange(host)) > 0;

/** Whether a Scene may have been written or removed since this time (ms); yes when storage fails. */
export async function changedSince(host: Host, at: number): Promise<boolean> {
  return lastChange(host).then((last) => spanOf(last) >= spanOf(at), () => true);
}
