// What a Scene tells of its Performers, Studio and Tags is kept for the lists as the Scene goes into the index
// (`index/durable-index.ts`), before it does: whoever has a Scene in the index is in the lists. No source is asked for it.

import type { NameKind } from "../catalogue/kind.ts";
import { filtersForViewer, keepScene } from "../catalogue/filters.ts";
import { settingsForViewer } from "../catalogue/settings.ts";
import { VR_ONLY_SETTING, VR_TAGS } from "../catalogue/vr.ts";
import { isoDay, isUpcoming, SHOW_UPCOMING_SETTING } from "../catalogue/upcoming.ts";
import type { StashHints } from "../catalogue/item.ts";
import type { Host, KindItemInput } from "../host.ts";
import { ownNamed } from "../javstash/names.ts";
import { LOCAL_FILE_FIELD } from "../local/file-marks.ts";
import type { RowScene, StashScene } from "../stashdb/client.ts";
import { typesLeftOut } from "../theporndb/jav-movies.ts";
import { isBackgroundWork } from "../call-kind.ts";
import { factsOfScenes, ownNames, performerFacts, type Facts } from "./facts.ts";
import { keepNotes, KINDS, lackedBy, overTables, rowsFor, rowsStored, toldTo } from "./state.ts";

/** Of a kind, that an instance knows to be in the lists: most of what a page of a walk tells was told by the one before. */
const MOST_TOLD = 10_000;

/** Keeps what the lists lack of what these tell. A request someone waits for does not read the notes for it: what one of them has already is noted twice. */
export async function tell(host: Host, kind: NameKind, facts: Facts[]): Promise<void> {
  const told = toldTo(host, kind);
  const keys = facts.map((f) => JSON.stringify(f));
  const news = facts.filter((_, i) => !told.has(keys[i]!));
  if (news.length === 0) return;
  const lacked = await overTables(host, async () => lackedBy(kind, await (isBackgroundWork(host) ? rowsFor : rowsStored)(host, kind), news));
  if (lacked.length > 0) await keepNotes(host, kind, lacked);
  if (told.size > MOST_TOLD) told.clear();
  for (const key of keys) told.add(key);
}

/** Keeps for the lists that a source merged these Performers into others, of those the lists have. */
export async function tellOfMerged(host: Host, merged: { from: string; into: Parameters<typeof performerFacts>[0] }[]): Promise<void> {
  const { table, added } = await overTables(host, () => rowsFor(host, "performer"));
  const facts = merged.flatMap(({ from, into }): Facts[] => {
    const [part, row] = added.rowOf(from) === -1 ? [table, table.rowOf(from)] : [added, added.rowOf(from)];
    return row === -1 || part.isUnnamed(row) ? [] : [performerFacts(into, true), { id: from, name: ownNames(part.draftOf(row)).name, is: into.id }];
  });
  await tell(host, "performer", facts);
}

/** Whether apps list a Scene, as far as it tells itself: a new name is shown at once by it, before its Scenes are counted. What another source says against it shows when a page counts them (`stash/directory.ts`). */
async function listing(host: Host): Promise<(scene: RowScene) => boolean> {
  const filters = await filtersForViewer(host);
  const settings = await settingsForViewer(host);
  const types = settings ? typesLeftOut(settings) : [];
  const today = settings?.[SHOW_UPCOMING_SETTING] === true ? "9999" : isoDay(Date.now());
  const vrOnly = settings?.[VR_ONLY_SETTING] === true;
  return (scene) => {
    if (vrOnly && scene.tags.some((t) => VR_TAGS.has(t.name))) return false;
    const { sceneType, underAge } = scene as StashScene;
    return !underAge && keepScene(scene as StashScene, filters) && !isUpcoming(scene, today) && !(sceneType && types.includes(sceneType));
  };
}

/** What an item Ether holds tells of whom it names: as they were when it was written, so for one that is known only that they have a Scene. */
function factsOfItems(items: KindItemInput[]): Record<NameKind, Facts[]> {
  const scenes = items.map((item) => {
    // Its Tags as its own source has them, as the index has.
    const { id, fields = {}, hints } = ownNamed(item);
    const { studio = null, performers = [] } = ((hints as { stash?: StashHints } | undefined)?.stash ?? {}) as Partial<StashHints>;
    return {
      isListed: fields[LOCAL_FILE_FIELD] !== "no",
      scene: {
        id, performers: performers.filter((p) => !p.gone).map((p) => ({ performer: { id: p.id, name: p.name, ...(p.latin ? { aliases: [p.latin] } : {}) } })),
        studio: studio && { id: studio.id, name: studio.name, parent: studio.parent ? { id: studio.parent, name: "" } : null },
        tags: (Array.isArray(fields.tags) ? fields.tags : []).map((name) => ({ name: String(name) })),
      } as unknown as RowScene,
    };
  });
  const listed = new Set(scenes.filter((s) => s.isListed).map((s) => s.scene));
  const facts = factsOfScenes(scenes.map((s) => s.scene), (scene) => listed.has(scene));
  for (const kind of KINDS) for (const one of facts[kind]) one.asItWas = true;
  return facts;
}

export async function tellOfScenes(host: Host, given: (RowScene | StashScene | KindItemInput)[]): Promise<void> {
  if (given.length === 0) return;
  const items = given.filter((one): one is KindItemInput => "level" in one);
  const scenes = given.filter((one): one is RowScene => !("level" in one));
  const [ofItems, facts] = [factsOfItems(items), factsOfScenes(scenes, await listing(host))];
  for (const kind of KINDS) await tell(host, kind, [...facts[kind], ...ofItems[kind]]);
}
