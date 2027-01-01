// What a write or a removal of a Scene's item in Ether does to the Scene index (ADR-0010), called from
// the one place either passes (`scene-writes.ts`); and a source's Scenes put in, or taken out, as its walk
// and what follows its changes read them (`indexWalked`, `indexDeleted`, `indexDropped`).
//
// **A row is put whole,** its marks among it (`index/marks.ts`), so whoever puts one gives them:
// a written item has its own, and a Scene read from StashDB gets them from the plugin's stores, as
// its item does when it is written (`sceneItem`). So both put the same row for a Scene held. One not
// held has them too ("no" to Available). That it is held is one: a walk's row keeps it from the row it takes the place of.
//
// **A write with only the item in hand** (a change of Available, a Scene hidden: `rewriteHeld`,
// `theporndb/merge.ts`) changes nothing but those fields, so only they change in the row it has: an item says
// less of its Performers than its Scene does. A Local Scene's item is all there is of it, and is put.
//
// **A ThePornDB Scene Merged into StashDB's** leaves the index, whoever had put it there.
//
// **Whose row.** A Scene written from StashDB's or JAVStash's answer is its walk's, wherever that walk is: all of
// either is indexed, so its row outlives its item. Anything else is "held", and leaves with its item
// unless a walk holds it.
//
// **The index failing never fails a write to Ether:** the ids are noted, and the index's task puts them
// right from what Ether then holds (`takeMissed`). So they are when somebody waits for the answer (a Viewer's page, a Play)
// and others are changing the index for longer than `REQUEST_WAITS_MS`; Background work waits.

import { hasWaited, isBackgroundWork, noteWaited } from "../call-kind.ts";
import type { Host, KindItemInput } from "../host.ts";
import { HELD, marksFrom, marksOf } from "../index/marks.ts";
import { sceneIndex, TurnTaken, type IndexView, type SceneIndex, type SceneToIndex, type TitleKeys } from "../index/scene-index.ts";
import { isHiddenFromLists } from "../local/file-marks.ts";
import { LocalFileStore } from "../local/store.ts";
import { ReleaseStore } from "../playback/store.ts";
import type { RowScene, StashScene } from "../stashdb/client.ts";
import { mergedInto } from "../theporndb/merged.ts";
import { withAgreedLengths } from "./agreed-lengths.ts";
import { heldSceneItem } from "./held-item.ts";
import { markedHeld } from "./index-held.ts";
import { mended, missedIn, missesDue, noteMissed } from "./index-filling.ts";
import { sourceOfId } from "./scene-id.ts";
import { CATALOGUE_SOURCES, type CatalogueSourceName } from "./source.ts";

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
  const [walks, held]: [Record<"stashdb" | "javstash", SceneToIndex[]>, SceneToIndex[]] = [{ stashdb: [], javstash: [] }, []];
  const itemOnly = items.filter((i) => !from.has(i.id) && sourceOfId(i.id) !== "local");
  const known = itemOnly.length > 0 ? await (await index.at()).known(itemOnly.map((i) => i.id)) : new Map<string, unknown>();
  for (const item of items) {
    const scene = from.get(item.id);
    const source = sourceOfId(item.id);
    if (scene) (source === "stashdb" || source === "javstash" ? walks[source] : held).push({ scene, fields: marksOf(item) });
    else if (!known.has(item.id)) held.push({ ...item, fields: { ...item.fields, ...HELD } });
  }
  for (const source of ["stashdb", "javstash"] as const) if (walks[source].length > 0) await index.put(source, walks[source]);
  if (held.length > 0) await index.put("held", held);
  if (known.size > 0) await index.mark(new Map(itemOnly.filter((i) => known.has(i.id)).map((i) => [i.id, marksOf(i)])));
}

async function takeOut(index: SceneIndex, ids: string[]): Promise<void> {
  await index.remove(ids, "held");
  // Those a walk holds stay, as Scenes not held.
  await index.mark(new Map(ids.map((id) => [id, marksFrom({})])));
}

/** These items were written; `from`: the Scenes, of those built from one. */
export const indexWritten = (host: Host, items: KindItemInput[], from: ReadonlyMap<string, StashScene>): Promise<void> => orNote(host, items.map((i) => i.id), (index) => putWritten(index, items, from));

/** These Scenes' items were removed. */
export const indexRemoved = (host: Host, ids: string[]): Promise<void> => orNote(host, ids, (index) => takeOut(index, ids));

/** A source's Scenes as it gives them now, held or not, as its walk's. Throws when the index is not changed: the caller reads its page again. */
export async function indexWalked(host: Host, source: CatalogueSourceName, scenes: RowScene[], index: SceneIndex = sceneIndex(host), titleKeys?: ReadonlyMap<string, TitleKeys>): Promise<void> {
  if (scenes.length === 0) return;
  const ids = scenes.map((s) => s.id);
  // From here to the put is most of a minute for a page of the walk: a Scene played or held meanwhile has newer marks in its row.
  const { mark } = await index.at();
  const local = await new LocalFileStore(host.kv).scenesWithFiles(ids);
  const available = await new ReleaseStore(host).availability(ids);
  const held = await markedHeld(host, ids);
  await index.put(source, (await withAgreedLengths(host.kv, scenes)).map((scene) => {
    const keys = titleKeys?.get(scene.id);
    return { scene, fields: marksFrom({ held: held.has(scene.id), available: available.has(scene.id), localFile: local.has(scene.id) }), ...(keys ? { titleKeys: keys } : {}) };
  }), mark);
}
export const indexStashDbScenes = (host: Host, scenes: RowScene[]): Promise<void> => indexWalked(host, "stashdb", scenes);

/**
 * What the row of a StashDB Scene is told apart by, for each of these of ThePornDB's that was Merged into it, by ThePornDB's id: they are surely one
 * title, whatever name either source credits a Performer by, so their rows must share a key (`index/twins.ts`). One whose StashDB Scene has no row, or none with a key, is absent.
 */
async function keysOfMerged(host: Host, view: IndexView, scenes: StashScene[]): Promise<Map<string, TitleKeys>> {
  const merged = await mergedInto(host.kv, scenes.map((s) => s.id));
  if (merged.size === 0) return new Map();
  const keys = await view.titleKeys([...merged.values()]);
  return new Map(scenes.flatMap(({ id }): [string, TitleKeys][] => {
    const of = keys.get(merged.get(id.toLowerCase()) ?? "");
    return of ? [[id, of]] : [];
  }));
}

/**
 * These Scenes are left out for a Performer's age (`leave-by-age.ts`): the row of each says so from now on, one no walk has come to, or
 * comes to (a ThePornDB JAV title), among them: it keeps the same title of another source out. The row of one its source has deleted goes.
 * Background work throws when the index is not changed; while somebody waits it is noted, and the next look at the Scene does it.
 */
export async function indexLeftOut(host: Host, scenes: StashScene[]): Promise<void> {
  const ids = scenes.map((s) => s.id);
  const [gone, there] = [scenes.filter((s) => s.deletedThere).map((s) => s.id), scenes.filter((s) => !s.deletedThere)];
  const say = async (index: SceneIndex) => {
    if (gone.length > 0) await index.remove(gone);
    const view = await index.at();
    const said = await view.leftOutByAge(ids);
    const merged = await keysOfMerged(host, view, there);
    // One Merged is put again each time: StashDB's row may have come, or changed, since.
    const unsaid = there.filter((s) => !said.get(s.id)?.own || merged.has(s.id));
    for (const source of CATALOGUE_SOURCES) await indexWalked(host, source, unsaid.filter((s) => sourceOfId(s.id) === source), index, merged);
  };
  await (isBackgroundWork(host) ? say(sceneIndex(host)) : orNote(host, ids, say));
}

/** These Scenes, which the index has a row of for a Performer's age alone, are left out for it no more: the row goes. Throws when the index is not changed. */
export async function indexNoLongerLeftOut(host: Host, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const index = sceneIndex(host);
  const said = [...(await (await index.at()).leftOutByAge(ids))].flatMap(([id, { own }]) => (own ? [id] : []));
  if (said.length > 0) await index.remove(said);
}

/** A stash-box deleted these Scenes: out of the index, held or not. Throws when the index is not changed. */
export const indexDeleted = (host: Host, ids: string[]): Promise<void> => sceneIndex(host).remove(ids);

/** Scenes a source's walk had and the source no longer has: out of the index, but for one held in Ether, which stays as such. Throws when the index is not changed. */
export async function indexDropped(host: Host, source: "theporndb", ids: string[]): Promise<void> {
  const index = sceneIndex(host);
  const walks = [...(await (await index.at()).known(ids))].filter(([, had]) => had.source === source).map(([id]) => id);
  if (walks.length === 0) return;
  const held = (await Promise.all(walks.map((id) => heldSceneItem(host, id)))).filter((item) => item !== null);
  await index.remove(walks);
  if (held.length > 0) await indexHeld(host, held);
}

export const anyMissed = async (host: Host): Promise<boolean> => (await missesDue(host, Date.now())).length > 0;

/** Puts right up to `most` of the Scenes one miss left out of step, by what Ether holds of them now. */
export async function takeMissed(host: Host, most: number): Promise<void> {
  const [miss] = await missesDue(host, Date.now());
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
