// What a write or a removal of a Scene's item in Ether does to the Scene index (ADR-0010), called from
// the one place either passes (`scene-writes.ts`); and a source's Scenes put in, or taken out, as its walk
// and what follows its changes read them (`indexWalked`, `indexDeleted`, `indexDropped`).
//
// **A row is put whole,** the fields its item alone has among it (`MARKS`), so whoever puts one gives them:
// a written item has its own, and a Scene read from StashDB gets them from the plugin's stores, as
// its item does when it is written (`sceneItem`). So both put the same row for a Scene held. One not
// held has them too ("no" to Available). `HELD` is among them: a walk's row keeps it from the row it takes the place of.
//
// **A write with only the item in hand** (a change of Available, a Scene hidden: `rewriteHeld`,
// `theporndb/merge.ts`) changes nothing but those fields, so only they change in the row it has: an item says
// less of its Performers than its Scene does. A Local Scene's item is all there is of it, and is put.
//
// **A ThePornDB Scene Merged into StashDB's** leaves the index, whoever had put it there.
//
// **Whose row.** A Scene written from StashDB's answer is the walk's, wherever the walk is: all of
// StashDB is indexed, so its row outlives its item. Anything else is "held", and leaves with its item
// unless a walk holds it.
//
// **The index failing never fails a write to Ether:** the ids are noted, and the index's task puts them
// right from what Ether then holds (`takeMissed`). So they are when somebody waits for the answer (a Viewer's page, a Play)
// and others are changing the index for longer than `REQUEST_WAITS_MS`; Background work waits.

import { hasWaited, isBackgroundWork, noteWaited } from "../call-kind.ts";
import type { Host, KindItemInput } from "../host.ts";
import { sceneIndex, TurnTaken, type SceneIndex, type SceneToIndex } from "../index/scene-index.ts";
import { GUESSED_FIELD } from "../local/details.ts";
import { isHiddenFromLists, LOCAL_FILE_FIELD, LOCAL_SCENE_FIELD } from "../local/file-marks.ts";
import { LocalFileStore } from "../local/store.ts";
import { ReleaseStore } from "../playback/store.ts";
import type { RowScene, StashScene } from "../stashdb/client.ts";
import { heldSceneItem } from "./held-item.ts";
import { HELD, markedHeld } from "./index-held.ts";
import { mended, missedIn, misses, noteMissed } from "./index-state.ts";
import { sourceOfId } from "./scene-id.ts";

type Marks = Record<string, unknown>;
/** The fields a Scene's item has that its source does not say, and that it is held. */
const MARKS = ["availability", LOCAL_FILE_FIELD, LOCAL_SCENE_FIELD, GUESSED_FIELD];
const marksOf = (item: KindItemInput): Marks => ({ ...HELD, ...Object.fromEntries(MARKS.flatMap((key) => (item.fields?.[key] === undefined ? [] : [[key, item.fields[key]]]))) });
/** A Scene no item stands for: nothing of it is in the plugin. */
const NOT_HELD: Marks = { availability: "no" };

/** What a request waits at most for others to finish changing the index. */
const REQUEST_WAITS_MS = 2_000;

async function orNote(host: Host, ids: string[], change: (index: SceneIndex) => Promise<void>): Promise<void> {
  try {
    await change(sceneIndex(host, isBackgroundWork(host) ? undefined : Date.now() + (hasWaited(host) ? 0 : REQUEST_WAITS_MS)));
  } catch (caught) {
    if (caught instanceof TurnTaken) noteWaited(host);
    host.log?.(`The Scene index missed a change of ${ids.length} Scenes, made later: ${caught instanceof Error ? caught.message : String(caught)}`);
    await noteMissed(host, ids).catch(() => undefined);
  }
}

/** Puts these items of Ether's in the index. Throws when the index is not changed. */
export const indexHeld = (host: Host, items: KindItemInput[]): Promise<void> => putWritten(sceneIndex(host), items, new Map());

/** Merged into StashDB's Scene (`theporndb/merge.ts`): kept in Ether, and out of every list for good. */
const isMerged = (item: KindItemInput): boolean => sourceOfId(item.id) === "theporndb" && isHiddenFromLists(item);

async function putWritten(index: SceneIndex, written: KindItemInput[], from: ReadonlyMap<string, StashScene>): Promise<void> {
  const merged = written.filter(isMerged);
  if (merged.length > 0) await index.remove(merged.map((i) => i.id));
  const items = written.filter((i) => !isMerged(i));
  const [walks, held]: [SceneToIndex[], SceneToIndex[]] = [[], []];
  const itemOnly = items.filter((i) => !from.has(i.id) && sourceOfId(i.id) !== "local");
  const known = itemOnly.length > 0 ? await (await index.at()).known(itemOnly.map((i) => i.id)) : new Map<string, unknown>();
  for (const item of items) {
    const scene = from.get(item.id);
    if (scene) (sourceOfId(item.id) === "stashdb" ? walks : held).push({ scene, fields: marksOf(item) });
    else if (!known.has(item.id)) held.push({ ...item, fields: { ...item.fields, ...HELD } });
  }
  if (walks.length > 0) await index.put("stashdb", walks);
  if (held.length > 0) await index.put("held", held);
  if (known.size > 0) await index.mark(new Map(itemOnly.filter((i) => known.has(i.id)).map((i) => [i.id, marksOf(i)])));
}

async function takeOut(index: SceneIndex, ids: string[]): Promise<void> {
  await index.remove(ids, "held");
  // Those a walk holds stay, as Scenes not held.
  await index.mark(new Map(ids.map((id) => [id, NOT_HELD])));
}

/** These items were written; `from`: the Scenes, of those built from one. */
export const indexWritten = (host: Host, items: KindItemInput[], from: ReadonlyMap<string, StashScene>): Promise<void> => orNote(host, items.map((i) => i.id), (index) => putWritten(index, items, from));

/** These Scenes' items were removed. */
export const indexRemoved = (host: Host, ids: string[]): Promise<void> => orNote(host, ids, (index) => takeOut(index, ids));

/** A source's Scenes as it gives them now, held or not, as its walk's. Throws when the index is not changed: the caller reads its page again. */
export async function indexWalked(host: Host, source: "stashdb" | "theporndb", scenes: RowScene[]): Promise<void> {
  if (scenes.length === 0) return;
  const ids = scenes.map((s) => s.id);
  const index = sceneIndex(host);
  // From here to the put is most of a minute for a page of the walk: a Scene played or held meanwhile has newer marks in its row.
  const { mark } = await index.at();
  const local = await new LocalFileStore(host.kv).scenesWithFiles(ids);
  const available = await new ReleaseStore(host).availability(ids);
  const held = await markedHeld(host, ids);
  const marks = (id: string): Marks => ({ ...(held.has(id) ? HELD : {}), ...(local.has(id) ? { availability: "yes", [LOCAL_FILE_FIELD]: "yes" } : { availability: available.has(id) ? "yes" : "no" }) });
  await index.put(source, scenes.map((scene) => ({ scene, fields: marks(scene.id) })), mark);
}
export const indexStashDbScenes = (host: Host, scenes: RowScene[]): Promise<void> => indexWalked(host, "stashdb", scenes);

/** StashDB deleted these Scenes: out of the index, held or not. Throws when the index is not changed. */
export const indexDeleted = (host: Host, ids: string[]): Promise<void> => sceneIndex(host).remove(ids);

/** Scenes ThePornDB's walk had and no longer has: out of the index, but for one held in Ether, which stays as such. Throws when the index is not changed. */
export async function indexDropped(host: Host, ids: string[]): Promise<void> {
  const index = sceneIndex(host);
  const walks = [...(await (await index.at()).known(ids))].filter(([, { source }]) => source === "theporndb").map(([id]) => id);
  if (walks.length === 0) return;
  const held = (await Promise.all(walks.map((id) => heldSceneItem(host, id)))).filter((item) => item !== null);
  await index.remove(walks);
  if (held.length > 0) await indexHeld(host, held);
}

export const anyMissed = async (host: Host): Promise<boolean> => (await misses(host)).length > 0;

/** Puts right up to `most` of the Scenes one miss left out of step, by what Ether holds of them now. */
export async function takeMissed(host: Host, most: number): Promise<void> {
  const [miss] = await misses(host);
  if (miss === undefined) return;
  const all = await missedIn(host, miss);
  const ids = all.slice(0, most);
  const items: KindItemInput[] = [];
  for (const id of ids) {
    const item = await heldSceneItem(host, id);
    if (item) items.push(item);
  }
  const found = new Set(items.map((i) => i.id));
  if (items.length > 0) await indexHeld(host, items);
  if (found.size < ids.length) await takeOut(sceneIndex(host), ids.filter((id) => !found.has(id)));
  await mended(host, miss, all.slice(most));
}
