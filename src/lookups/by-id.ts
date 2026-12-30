// Scenes the Scene index lists and Ether does not hold, fetched by id from the source that has them
// and kept, for a Viewer's page (`stash/index-list.ts`) and for the one after it (`fetch-ahead.ts`); and
// those a new Release may be of (`playback/feed-scenes.ts`).
//
// - **StashDB** answers them with `findScene` under aliases, `SCENES_BY_ID` a request (`scenesById`), the
//   requests sent side by side.
// - **ThePornDB** answers `GRAPH_SCENES` in one request (`theporndb/scenes-by-id.ts`), at a Viewer's place in its pace
//   (`viewerThePornDB`), sent with StashDB's first in one round.
// - **JAVStash** answers as StashDB does, but takes longer: those that lie together in a list of its own are asked for as a stretch of it
//   (`javstash/stretch.ts`), and the others by id in smaller requests beside it, so that a page out of time keeps what came.
//
// A ThePornDB Scene the index lists is kept as it is: it asked StashDB nothing when it was indexed
// either, and one that is surely StashDB's too is not listed (`index/twins.ts`) or is Merged later
// (`theporndb/merge.ts`). So a page costs no check of each Scene with StashDB, as a lookup's does.

import { isBackgroundWork } from "../call-kind.ts";
import { readFilters } from "../catalogue/filters.ts";
import { goneAtSource, leftOutByAge } from "../catalogue/adults-only.ts";
import { withAgreedLengths } from "../catalogue/agreed-lengths.ts";
import { heldSceneIds, heldSceneItem } from "../catalogue/held-item.ts";
import { maybeStored } from "../catalogue/index-held.ts";
import { indexWritten } from "../catalogue/index-writes.ts";
import { leaveByAge } from "../catalogue/leave-by-age.ts";
import { sourceOfId, thePornDbId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import { upsertScenes } from "../catalogue/scene-writes.ts";
import { writeScenes } from "../catalogue/write-scenes.ts";
import type { Host, KindItemInput } from "../host.ts";
import { type EnglishRecords, sceneIndex } from "../index/scene-index.ts";
import { askTogether, inGroups, sideBySide, takingAlong } from "../http-many.ts";
import { roomInMinute } from "../javstash/minute.ts";
import { englishFrom, idsOf, recordsFor, withEnglish, wordsHeld, wordsOf } from "../javstash/english.ts";
import { javStashNow } from "../javstash/key.ts";
import type { English } from "../javstash/names.ts";
import { byIdGroups, type ListOf, noteStretchFailed, stretchOf, stretchWaits } from "../javstash/stretch.ts";
import { noteLookedUp } from "../rolling-window/seen.ts";
import { SCENES_BY_ID, type SistersAsked, type StashDB, type StashScene, type Stretch } from "../stashdb/client.ts";
import { stashdbFor } from "../stashdb/key.ts";
import { noteTagIds } from "../stash/tag-ids.ts";
import { withKnownPairs } from "../theporndb/performer-pairs.ts";
import { noteThePornDBHeld } from "../theporndb/keep.ts";
import { thePornDBFor } from "../theporndb/key.ts";
import { mergedInto } from "../theporndb/merged.ts";
import { viewerThePornDB } from "../theporndb/on-demand.ts";
import { GRAPH_SCENES, graphScenes, scenesFromGraph } from "../theporndb/scenes-by-id.ts";
import { withKnownStashDbTags } from "../theporndb/tags.ts";
import { boundedBy, KEEP_MS, viewerAnswerBy, withHttp } from "./answer-time.ts";

/** `given`: StashDB's client. `lists`: of JAVStash's, those a page's Scenes are of, looked for when some are asked of it. */
interface Asked {
  given?: StashDB;
  lists?: () => Promise<readonly ListOf[]>;
  /** The Studios beside JAVStash's asked for: once a page, whatever number of requests and looks it takes. */
  sisters?: SistersAsked;
  /** Of JAVStash's, those that failed before: asked for in requests of their own, as one that always fails takes with it all that is asked for in its request. */
  apart?: ReadonlySet<string>;
  /** The most of StashDB's to ask for in one request, for an answer with little time; those `apart` go each alone then. */
  atOnce?: number;
}

type ById = Map<string, StashScene | null>;
const none = (ids: string[]): ById => new Map(ids.map((id) => [id, null]));

/**
 * The Scenes of these ids as their source gives them now, null for one it no longer has, or whose source is asked nothing now (`sourceAsked`),
 * or that is left out for a Performer's age by what it gives now, which the index did not know; an id it did not answer by `until` is absent. Never throws.
 */
export async function fetchById(host: Host, ids: string[], until: number, how: Asked = {}): Promise<ById> {
  const found = await askedById(host, ids, until, how);
  const barred = [...found.values()].filter((s) => s !== null && leftOutByAge(s)) as StashScene[];
  await leaveByAge(host, barred).catch(() => undefined);
  for (const { id } of barred) found.set(id, null);
  return found;
}

async function askedById(host: Host, ids: string[], until: number, how: Asked): Promise<ById> {
  const javs = ids.filter((id) => sourceOfId(id) === "javstash");
  if (javs.length > 0) {
    const others = ids.filter((id) => sourceOfId(id) !== "javstash");
    const [found, rest] = await Promise.all([fromJavStash(host, javs, until, how), others.length > 0 ? askedById(host, others, until, how) : new Map()]);
    return new Map([...found, ...rest]);
  }
  const [ours, theirs] = [ids.filter((id) => sourceOfId(id) === "stashdb"), ids.filter((id) => sourceOfId(id) === "theporndb")];
  if (theirs.length === 0) return fromStashDB(host, ours, until, how);
  if (ours.length === 0) return fromThePornDB(host, theirs, until);
  const along = takingAlong(host.http);
  const asked = fromThePornDB(withHttp(host, { ...host.http, fetch: along.fetch }), theirs, until);
  await Promise.race([along.given, asked]);
  const found = await fromStashDB(withHttp(host, along.http), ours, until, how);
  await along.send();
  return new Map([...found, ...(await asked)]);
}

/** Scenes fetched to be kept, JAVStash's with the English title and Tags of their other records (`StashScene.english`); and `english`, by their ids, that of Scenes held. */
interface ToKeep {
  scenes: ById;
  english: ReadonlyMap<string, English>;
}

/**
 * `fetchById` for Scenes that are kept and shown, with the words JAVStash's are shown with (`javstash/english.ts`): those of a record Ether does not hold are asked of its source with
 * the Scenes, so a page is one request a source, the other records' among them. `held`: Scenes held whose words are of earlier records, each with those there are now.
 */
export async function fetchToKeep(host: Host, ids: string[], until: number, { held = new Map(), ...how }: Asked & { held?: ReadonlyMap<string, EnglishRecords> } = {}): Promise<ToKeep> {
  const records = new Map([...((await recordsFor(host, ids)) ?? []), ...held]);
  if (records.size === 0) return { scenes: ids.length > 0 ? await fetchById(host, ids, until, how) : new Map(), english: new Map() };
  const words = new Map(await wordsHeld(host, records.values()).catch(() => []));
  const others = [...new Set([...records.values()].flatMap(idsOf))].filter((id) => !words.has(id));
  const got = await fetchById(host, [...new Set([...ids, ...others])], until, how);
  const fetched = others.flatMap((id) => got.get(id) ?? []);
  const [ours, theirs] = [fetched.filter((s) => sourceOfId(s.id) !== "theporndb"), fetched.filter((s) => sourceOfId(s.id) === "theporndb")];
  for (const scene of [...ours, ...(theirs.length > 0 ? await withKnownStashDbTags(host, theirs).catch(() => []) : [])]) words.set(scene.id, wordsOf(scene));
  // An app is given the ids of the Tags shown, and would have them asked for by name.
  if (ours.length > 0) await noteTagIds(host, new Map(ours.flatMap((s) => s.tags.map((t) => [t.name, t.id] as const)))).catch(() => undefined);
  const english = new Map([...records].flatMap(([id, of]): [string, English][] => {
    const own = englishFrom(of, words);
    return own ? [[id, own]] : [];
  }));
  const scenes: ById = new Map(ids.flatMap((id): [string, StashScene | null][] => {
    const scene = got.get(id);
    return scene === undefined ? [] : [[id, scene && english.has(id) ? { ...scene, english: english.get(id)! } : scene]];
  }));
  return { scenes, english };
}

/** Writes the items Ether holds of these Scenes again, each with this English, or with none. */
export async function keepEnglish(host: Host, of: ReadonlyMap<string, English | undefined>): Promise<void> {
  const items: KindItemInput[] = [];
  for (const [id, english] of of) {
    const item = await heldSceneItem(host, id);
    if (!item) continue;
    const { unavailable: _, ...held } = item as KindItemInput & { unavailable?: unknown };
    items.push(withEnglish(held, english));
  }
  if (items.length > 0) await upsertScenes(host, items);
}

/** Notes what a stash-box answered for these ids: a deleted Scene is one it no longer has. */
const answered = (out: ById, ids: string[], scenes: (StashScene | null)[]): void => ids.forEach((id, i) => out.set(id, scenes[i] && !goneAtSource(scenes[i]!) ? scenes[i]! : null));

async function fromJavStash(host: Host, asked: string[], until: number, { lists, sisters = new Map(), apart }: Asked): Promise<ById> {
  const out: ById = new Map();
  try {
    const key = await keyWhileAsked(host, "javstash");
    if (!key) return none(asked);
    const on = (http: Host["http"]) => javStashNow(boundedBy(withHttp(host, http), until), key, sisters);
    /** By id: for somebody waiting in several requests, so that what comes in time is there whatever the others do. */
    const byId = async (ids: string[]) => (isBackgroundWork(host) ? inGroups(ids, SCENES_BY_ID) : byIdGroups(ids, await roomInMinute(host.kv, Date.now()))).map((some) => async (http: Host["http"]) => answered(out, some, await on(http).scenesById!(some)));
    const failedBefore = asked.filter((id) => apart?.has(id));
    const groups = inGroups(asked.filter((id) => !apart?.has(id)), SCENES_BY_ID);
    if (groups.length === 0) groups.push([]);
    for (const [n, group] of groups.entries()) {
      const found = group.length > 0 ? await stretchFor(host, group, until, lists).catch(() => null) : null;
      const ofList = found && (async (http: Host["http"]) => {
        const scenes = await on(http).scenesInStretch!(found.stretch, found.inIt, found.waits);
        const came = found.inIt.flatMap((id, i) => (scenes[i] ? [{ id, scene: scenes[i] }] : []));
        answered(out, came.map(({ id }) => id), came.map(({ scene }) => scene));
      });
      const asks = [...(ofList ? [ofList] : []), ...(await byId(group.filter((id) => !found?.inIt.includes(id))))];
      // With the last, whose place in the minute goes before theirs; what becomes of them says nothing of the others.
      const again = n === groups.length - 1 ? await byId(failedBefore) : [];
      const settled = (await sideBySide(host.http, [...asks, ...again])).slice(0, asks.length);
      const isRefused = (some: PromiseSettledResult<void>[]) => some.some(({ status }) => status === "rejected");
      const [ofStretch, others] = found ? [settled[0]!, settled.slice(1)] : [null, settled];
      if (isRefused(others)) break;
      // Those the list did not bring, for which there is time (`stretchWaits`).
      const left = found ? found.inIt.filter((id) => !out.has(id)) : [];
      if (left.length > 0 && isRefused(await sideBySide(host.http, await byId(left)))) break;
      // The lists alone are at fault then: they are left in peace a while.
      if (found && ofStretch?.status === "rejected") await noteStretchFailed(host.kv, ofStretch.reason, found.waits, Date.now()).catch(() => undefined);
    }
  } catch {
    // Paced, resting, slow or failing: the rest are not answered.
  }
  return out;
}

/** Those of these that lie together in one stretch of a list, and how long it is waited for; null when they are all asked for by id. */
async function stretchFor(host: Host, ids: string[], until: number, lists: Asked["lists"]): Promise<{ stretch: Stretch; inIt: string[]; waits: number } | null> {
  const waits = await stretchWaits(host.kv, ids, until, Date.now());
  const found = waits === null ? null : await stretchOf(await sceneIndex(host).at(), ids, await lists?.());
  return found && { ...found, waits: waits! };
}

async function fromStashDB(host: Host, asked: string[], until: number, { given, atOnce, apart }: Asked): Promise<ById> {
  const out: ById = new Map();
  if (asked.length === 0) return out;
  try {
    const key = given ? null : await keyWhileAsked(host, "stashdb");
    const db = given ?? (key ? stashdbFor(boundedBy(host, until), key) : null);
    if (!db) return none(asked);
    if (!db.scenesById) return out;
    const alone = asked.filter((id) => atOnce !== undefined && apart?.has(id));
    const groups = [...inGroups(asked.filter((id) => !alone.includes(id)), atOnce ?? SCENES_BY_ID), ...inGroups(alone, 1)];
    await askTogether(groups, (group) => db.scenesById!(group), (group, scenes) => answered(out, group, scenes));
  } catch {
    // Its key cannot be read now: as if it did not answer.
  }
  return out;
}

async function fromThePornDB(host: Host, asked: string[], until: number): Promise<ById> {
  const out: ById = new Map();
  try {
    const key = await keyWhileAsked(host, "theporndb");
    if (!key) return none(asked);
    const tpdb = viewerThePornDB(thePornDBFor(host, key), until);
    for (const group of inGroups(asked, GRAPH_SCENES)) {
      const { found, gone, failed } = await graphScenes(tpdb, group.map(thePornDBUuidOf));
      for (const scene of await scenesFromGraph(host, found)) out.set(scene.id, scene);
      // One it alone fails on is passed over as well: it may fail every time.
      for (const uuid of [...gone, ...failed]) out.set(thePornDbId(uuid), null);
    }
  } catch {
    // Paced, cooling down, slow or failing: the rest are not answered.
  }
  return out;
}

/**
 * Keeps these Scenes as looked up today. What to import is not asked: the list that names them was
 * asked with it, and it lists a Scene the Viewer touched whatever it says. `lookedUp: false`: a Rule may hide them, so the
 * caller notes those looked up, or they leave Ether soon (`rolling-window/removal.ts`). Throws when Ether writes nothing.
 */
export async function keepFetched(host: Host, scenes: StashScene[], now: number, { lookedUp = true } = {}): Promise<void> {
  if (scenes.length === 0) return;
  const [ours, given] = [scenes.filter((s) => sourceOfId(s.id) !== "theporndb"), scenes.filter((s) => sourceOfId(s.id) === "theporndb")];
  // One Merged since the list was cut is never written again.
  const merged = given.length > 0 ? await mergedInto(host.kv, given.map((s) => s.id)) : new Map<string, string>();
  const theirs = given.filter((s) => !merged.has(s.id.toLowerCase()));
  const paired = await withKnownPairs(host, await withKnownStashDbTags(host, theirs));
  // A pairing made since a row was put may have the birth date the row lacks.
  await leaveByAge(host, paired);
  const written = await writeScenes(host, [...ours, ...paired], {
    filters: await readFilters(host),
    stored: await maybeStored(host, scenes.map((s) => s.id)),
  });
  const ids = new Set(written.map((i) => i.id));
  if (theirs.some((s) => ids.has(s.id))) await noteThePornDBHeld(host, theirs.filter((s) => ids.has(s.id)));
  if (lookedUp) await noteLookedUp(host, [...ids], now);
}

/** Puts a Scene Ether holds in the index again, as its source gives it now, by `until`; as it is when its source does not answer. */
export async function indexFetched(host: Host, id: string, until: number): Promise<void> {
  const [scene, item] = [(await fetchById(host, [id], until)).get(id), await heldSceneItem(host, id)];
  if (!scene || !item) return;
  const [named] = sourceOfId(id) === "theporndb" ? await withKnownPairs(host, await withKnownStashDbTags(host, [scene])) : [scene];
  await indexWritten(host, [item], new Map([[id, (await withAgreedLengths(host.kv, [named!]))[0]!]]));
}

/** Fetches and keeps a Scene the index has and Ether does not hold (an app may still have its id), by `answerBy`; whether it did. Never throws. */
export async function holdAgain(host: Host, id: string, answerBy?: number, given?: StashDB): Promise<boolean> {
  try {
    const index = await sceneIndex(host).at();
    if (!(await index.known([id])).has(id) || (await index.leftOutByAge([id])).size > 0 || (await heldSceneIds(host, [id])).size > 0) return false;
    const until = (answerBy ?? viewerAnswerBy(undefined, Date.now())) - KEEP_MS;
    const scene = (await fetchToKeep(host, [id], until, { given })).scenes.get(id);
    if (!scene) return false;
    // One a Rule hides leaves again soon: opening it is what notes it.
    await keepFetched(host, [scene], Date.now(), { lookedUp: false });
    return true;
  } catch {
    return false;
  }
}
