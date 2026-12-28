// Scenes the Scene index lists and Ether does not hold, fetched by id from the source that has them
// and kept, for a Viewer's page (`stash/index-list.ts`) and for the one after it (`fetch-ahead.ts`); and
// those a new Release may be of (`playback/feed-scenes.ts`).
//
// - **StashDB** answers them with `findScene` under aliases, `SCENES_BY_ID` a request (`scenesById`), the
//   requests sent side by side.
// - **ThePornDB** answers `GRAPH_SCENES` in one request (`theporndb/scenes-by-id.ts`), at a Viewer's place in its pace
//   (`viewerThePornDB`), sent with StashDB's first in one round.
// - **JAVStash** answers as StashDB does, a request after another: they go at once, ahead of what nobody waits for.
//
// A ThePornDB Scene the index lists is kept as it is: it asked StashDB nothing when it was indexed
// either, and one that is surely StashDB's too is not listed (`index/twins.ts`) or is Merged later
// (`theporndb/merge.ts`). So a page costs no check of each Scene with StashDB, as a lookup's does.

import { readFilters } from "../catalogue/filters.ts";
import { goneAtSource, leftOutByAge } from "../catalogue/adults-only.ts";
import { heldSceneIds } from "../catalogue/held-item.ts";
import { maybeStored } from "../catalogue/index-held.ts";
import { leaveByAge } from "../catalogue/leave-by-age.ts";
import { sourceOfId, thePornDbId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import { writeScenes } from "../catalogue/write-scenes.ts";
import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { askTogether, inGroups, takingAlong } from "../http-many.ts";
import { javStashNow } from "../javstash/key.ts";
import { noteLookedUp } from "../rolling-window/seen.ts";
import { SCENES_BY_ID, type StashDB, type StashScene } from "../stashdb/client.ts";
import { stashdbFor } from "../stashdb/key.ts";
import { withKnownPairs } from "../theporndb/performer-pairs.ts";
import { noteThePornDBHeld } from "../theporndb/keep.ts";
import { thePornDBFor } from "../theporndb/key.ts";
import { mergedInto } from "../theporndb/merged.ts";
import { viewerThePornDB } from "../theporndb/on-demand.ts";
import { GRAPH_SCENES, graphScenes, scenesFromGraph } from "../theporndb/scenes-by-id.ts";
import { withKnownStashDbTags } from "../theporndb/tags.ts";
import { boundedBy, KEEP_MS, viewerAnswerBy, withHttp } from "./answer-time.ts";

type ById = Map<string, StashScene | null>;
const none = (ids: string[]): ById => new Map(ids.map((id) => [id, null]));

/**
 * The Scenes of these ids as their source gives them now, null for one it no longer has, or whose source is asked nothing now (`sourceAsked`),
 * or that is left out for a Performer's age by what it gives now, which the index did not know; an id it did not answer by `until` is absent. Never throws.
 */
export async function fetchById(host: Host, ids: string[], until: number, given?: StashDB): Promise<ById> {
  const found = await askedById(host, ids, until, given);
  const barred = [...found.values()].filter((s) => s !== null && leftOutByAge(s)) as StashScene[];
  await leaveByAge(host, barred).catch(() => undefined);
  for (const { id } of barred) found.set(id, null);
  return found;
}

async function askedById(host: Host, ids: string[], until: number, given?: StashDB): Promise<ById> {
  const javs = ids.filter((id) => sourceOfId(id) === "javstash");
  if (javs.length > 0) {
    const others = ids.filter((id) => sourceOfId(id) !== "javstash");
    const [found, rest] = await Promise.all([fromJavStash(host, javs, until), others.length > 0 ? askedById(host, others, until, given) : new Map()]);
    return new Map([...found, ...rest]);
  }
  const [ours, theirs] = [ids.filter((id) => sourceOfId(id) === "stashdb"), ids.filter((id) => sourceOfId(id) === "theporndb")];
  if (theirs.length === 0) return fromStashDB(host, ours, until, given);
  if (ours.length === 0) return fromThePornDB(host, theirs, until);
  const along = takingAlong(host.http);
  const asked = fromThePornDB(withHttp(host, { ...host.http, fetch: along.fetch }), theirs, until);
  await Promise.race([along.given, asked]);
  const found = await fromStashDB(withHttp(host, along.http), ours, until, given);
  await along.send();
  return new Map([...found, ...(await asked)]);
}

/** Notes what a stash-box answered for these ids: a deleted Scene is one it no longer has. */
const answered = (out: ById, ids: string[], scenes: (StashScene | null)[]): void => ids.forEach((id, i) => out.set(id, scenes[i] && !goneAtSource(scenes[i]!) ? scenes[i]! : null));

async function fromJavStash(host: Host, asked: string[], until: number): Promise<ById> {
  const out: ById = new Map();
  try {
    const key = await keyWhileAsked(host, "javstash");
    if (!key) return none(asked);
    const db = javStashNow(boundedBy(host, until), key);
    for (const group of inGroups(asked, SCENES_BY_ID)) answered(out, group, await db.scenesById!(group));
  } catch {
    // Paced, resting, slow or failing: the rest are not answered.
  }
  return out;
}

async function fromStashDB(host: Host, asked: string[], until: number, given?: StashDB): Promise<ById> {
  const out: ById = new Map();
  if (asked.length === 0) return out;
  try {
    const key = given ? null : await keyWhileAsked(host, "stashdb");
    const db = given ?? (key ? stashdbFor(boundedBy(host, until), key) : null);
    if (!db) return none(asked);
    if (!db.scenesById) return out;
    await askTogether(inGroups(asked, SCENES_BY_ID), (group) => db.scenesById!(group), (group, scenes) => answered(out, group, scenes));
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

/** Fetches and keeps a Scene the index has and Ether does not hold (an app may still have its id), by `answerBy`; whether it did. Never throws. */
export async function holdAgain(host: Host, id: string, answerBy?: number, given?: StashDB): Promise<boolean> {
  try {
    const index = await sceneIndex(host).at();
    if (!(await index.known([id])).has(id) || (await index.leftOutByAge([id])).size > 0 || (await heldSceneIds(host, [id])).size > 0) return false;
    const until = (answerBy ?? viewerAnswerBy(undefined, Date.now())) - KEEP_MS;
    const scene = (await fetchById(host, [id], until, given)).get(id);
    if (!scene) return false;
    // One a Rule hides leaves again soon: opening it is what notes it.
    await keepFetched(host, [scene], Date.now(), { lookedUp: false });
    return true;
  } catch {
    return false;
  }
}
