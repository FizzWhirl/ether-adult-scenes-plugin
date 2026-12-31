// A Favourite Studio's or Performer's whole history on the stash-box they are of, StashDB or JAVStash, walked into the Catalogue
// (ADR-0009): held in Ether, a Favourite's Scenes show in Vela and are Prepared ahead, whatever their date.
//
// - **Who wants a walk:** as `theporndb/history.ts`: each walk keeps the reasons it is wanted for
//   (`"favourite"`), `wantBoxHistory` adds one, `unwantBoxHistory` takes one away, and a
//   walk no reason wants is forgotten at once (its next page is not asked, and a page asked
//   meanwhile is not written back). The Scenes it kept stay; they are ordinary once the Favourite
//   goes (the removal task, #67, decides). A finished walk is kept as finished while wanted, so
//   favouring it again does not walk it again.
// - **The Favourites' upkeep** is the task's own: each step first wants the walk of every Favourite
//   Studio and Performer of its source (`favouredIds`: one that is another source's too with them)
//   and unwants those no Viewer favours any more. A star or unstar does the same
//   at once (`boxFavouriteChanged`, from StashFlow's mutation).
// - **The walk:** the source's `studioScenes` (its child Studios too) or `performerScenes`,
//   oldest created first (an order an edit does not change), pages of 100, at JAVStash's pace; none on StashDB, which has no
//   measured limit. One walk at a time of each source, the one wanted longest first, as a task of Background work
//   (level 3, a long queue). One key per walk (`<source>/history/<studio|performer>/<id>`).
//   It ends by the source's count, not by a short page.
// - **The keep** is the Catalogue's write of a stash-box's Scene (`catalogue/keep-stashdb.ts`): What to
//   import's filters apply, the days to import do not. A walk remembers the
//   filters it was made with (`Walk.with`): once they may keep a Scene they left out (a Tag or
//   Studio wanted again), it is walked again from its first page.
// - No walk steps while its source's key is missing, its card is off or its import is not started.
// - **Touched** (#66, #67): `boxHistoryWalks` and `ofWalkedHistory` say whether a Scene is a
//   Favourite's walked history.

import { filterKey, filtersOfKey, mayKeepMore, readFilters } from "../catalogue/filters.ts";
import { keepStashDbScenes } from "../catalogue/keep-stashdb.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { sourceAsked } from "../catalogue/source-asked.ts";
import { JAVSTASH, STASH_BOXES, STASHDB, type StashBox } from "../catalogue/stash-box.ts";
import { importAsked } from "../catalogue/state.ts";
import type { Host } from "../host.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import { count, n } from "../numbers.ts";
import { allFavourites } from "../stash/viewer-state.ts";
import { performerTwins } from "../theporndb/performer-pair-store.ts";
import { studioTwins } from "../theporndb/stashdb-lists.ts";
import { QUEUE } from "../work/chooser.ts";
import { QUEUE_PERIOD_MS, stopped, type Task, type TaskStep } from "../work/task.ts";
import { type Names, namesShown, shownNames } from "../javstash/names.ts";
import { StashDBError, type StashScene } from "./client.ts";
import { stashBoxSource } from "./source.ts";

/** A walk's reason while a Viewer favours it. */
const FAVOURITE = "favourite";
/** Scenes a page: one request. */
const HISTORY_PER_PAGE = 100;
/** The source unreachable, and saying nothing of how long: asked again after this long. */
const RETRY_MS = 5 * 60_000;

/** A Studio (its child Studios with it) or Performer of a stash-box, by its id. */
interface HistoryOf {
  kind: "studio" | "performer";
  id: string;
}

interface Walk {
  v: 1;
  of: HistoryOf;
  /** Why it is walked; none left, it is forgotten. */
  for: string[];
  /** When it was first wanted: the longest wanted is walked first. */
  since: number;
  /** The page to ask next. */
  page: number;
  kept: number;
  /** What to import when it was walked (`filterKey`); absent: not noted yet. */
  with?: string;
  /** When its last page was read. */
  doneAt?: number;
}

const prefixOf = ({ source }: StashBox): string => `${source}/history/`;
const keyOf = (box: StashBox, of: HistoryOf) => `${prefixOf(box)}${of.kind}/${of.id.toLowerCase()}`;
const isOf = ({ source }: StashBox, id: string): boolean => sourceOfId(id) === source;
const boxOf = (id: string): StashBox | undefined => STASH_BOXES.find((box) => isOf(box, id));

/** Strict: a walk that could not be read is not one never wanted, which would begin again at its first page. */
const walks = kvRecords<Walk | null>((v) => v?.v === 1 && isKeyed(v.of) && Array.isArray(v.for), () => null);
const readWalk = (host: Host, key: string): Promise<Walk | null> => walks.read(host.kv, key);

async function allWalks(host: Host, box: StashBox): Promise<{ key: string; walk: Walk }[]> {
  const keys = await host.kv.list(prefixOf(box));
  const out: { key: string; walk: Walk }[] = [];
  for (const key of keys) {
    const walk = await readWalk(host, key);
    if (walk && walk.for.length > 0) out.push({ key, walk });
  }
  return out;
}

/** Wants this Studio's or Performer's whole history walked for `reason`. */
export async function wantBoxHistory(host: Host, of: HistoryOf, reason: string, now = Date.now()): Promise<void> {
  const box = boxOf(of.id);
  if (!box) return;
  await walks.change(host.kv, keyOf(box, of), (known) => {
    if (known) return known.for.includes(reason) ? null : { ...known, for: [...known.for, reason] };
    return { v: 1, of: { kind: of.kind, id: of.id.toLowerCase() }, for: [reason], since: now, page: 1, kept: 0 };
  });
}

/** No longer wants it walked for `reason`; with no reason left, the walk stops and is forgotten (its Scenes stay). */
export async function unwantBoxHistory(host: Host, of: HistoryOf, reason: string): Promise<void> {
  const box = boxOf(of.id);
  if (!box) return;
  const key = keyOf(box, of);
  const known = await readWalk(host, key);
  if (!known?.for.includes(reason)) return;
  const rest = known.for.filter((r) => r !== reason);
  if (rest.length === 0) await host.kv.delete(key);
  else await host.kv.put(key, JSON.stringify({ ...known, for: rest }));
}

/** Whether any Viewer favours this Studio or Performer. */
const favouredIn = (favourites: Set<string>, id: string) => [...favourites].some((f) => f.toLowerCase() === id.toLowerCase());

/** Every id of these Performers or Studios on any source. */
const TWINS = { performer: performerTwins, studio: studioTwins };

/** Every Viewer's Favourites, with the ids they have on this source: one it shares with another is starred under the one it is shown as. */
async function favouredIds(host: Host, box: StashBox) {
  const { performer, studio } = await allFavourites(host.kv);
  // StashDB's own is the one shown: another id of a Performer there is one it merged away.
  return box === STASHDB ? { performer, studio } : { performer: new Set(await performerTwins(host.kv, [...performer])), studio: new Set(await studioTwins(host.kv, [...studio])) };
}

/**
 * After a star or unstar of a Studio or Performer: the walk of each id that is them on a stash-box wanted while any Viewer favours
 * it. Wanted only while walks may step (`walksMayStep`): the task's upkeep wants it then.
 */
export async function boxFavouriteChanged(host: Host, kind: HistoryOf["kind"], id: string, now = Date.now()): Promise<void> {
  for (const one of await TWINS[kind](host.kv, [id])) {
    const box = boxOf(one);
    if (!box) continue;
    if ((await walksMayStep(host, box)) && favouredIn((await favouredIds(host, box))[kind], one)) await wantBoxHistory(host, { kind, id: one }, FAVOURITE, now);
    else await unwantBoxHistory(host, { kind, id: one }, FAVOURITE);
  }
}

/** Every Favourite Studio and Performer of the source walked, and the walks of Favourites gone stopped. */
async function upkeepFavourites(host: Host, box: StashBox, now: number): Promise<void> {
  const favourites = await favouredIds(host, box);
  for (const kind of ["studio", "performer"] as const) for (const id of favourites[kind]) if (isOf(box, id)) await wantBoxHistory(host, { kind, id }, FAVOURITE, now);
  for (const { walk } of await allWalks(host, box)) if (walk.for.includes(FAVOURITE) && !favouredIn(favourites[walk.of.kind], walk.of.id)) await unwantBoxHistory(host, walk.of, FAVOURITE);
}

/** Whether a Favourite is not walked yet, or a walk's Favourite is gone. */
async function upkeepDue(host: Host, box: StashBox): Promise<boolean> {
  const favourites = await favouredIds(host, box);
  const walks = await allWalks(host, box);
  const wanted = new Set(walks.filter((w) => w.walk.for.includes(FAVOURITE)).map((w) => `${w.walk.of.kind}/${w.walk.of.id}`));
  for (const kind of ["studio", "performer"] as const) for (const id of favourites[kind]) if (isOf(box, id) && !wanted.has(`${kind}/${id.toLowerCase()}`)) return true;
  return walks.some((w) => w.walk.for.includes(FAVOURITE) && !favouredIn(favourites[w.walk.of.kind], w.walk.of.id));
}

/**
 * The walks wanted now on either stash-box, a Studio's and a Performer's ids apart, for Touched (#66, #67): their
 * Scenes are a Favourite's while the walk is wanted.
 */
export async function boxHistoryWalks(host: Host): Promise<{ studios: Set<string>; performers: Set<string> }> {
  const out = { studios: new Set<string>(), performers: new Set<string>() };
  for (const box of STASH_BOXES) for (const { walk } of await allWalks(host, box)) (walk.of.kind === "studio" ? out.studios : out.performers).add(walk.of.id.toLowerCase());
  return out;
}

/** What `ofWalkedHistory` reads of a Scene, its source's or a held one: its ids alone. */
export interface WalkedScene {
  studio?: { id: string; parent?: { id: string } | null } | null;
  performers: { performer: { id: string } }[];
}

/** Whether a Scene is of a walk wanted (`boxHistoryWalks`): its Studio, the Studio's parent, or one of its Performers. */
export function ofWalkedHistory(scene: WalkedScene, walks: { studios: Set<string>; performers: Set<string> }): boolean {
  const studios = [scene.studio?.id, scene.studio?.parent?.id].filter((id): id is string => !!id);
  if (studios.some((id) => walks.studios.has(id.toLowerCase()))) return true;
  return scene.performers.some(({ performer }) => walks.performers.has(performer.id.toLowerCase()));
}

/** Whether walks may step: the source's key, its card on, and the import started (a Favourite of ThePornDB's can be StashDB's too, so a key alone would bring in years of Scenes). */
const walksMayStep = async (host: Host, box: StashBox): Promise<boolean> => (await sourceAsked(host, box.source)) && (await importAsked(host, box.source));

/** This walk under What to import as it is now: from its first page again when that may keep a Scene it left out. */
async function withFiltersNow(host: Host, key: string, walk: Walk, now: string): Promise<Walk> {
  if (walk.with === now) return walk;
  const again = walk.with !== undefined && mayKeepMore(filtersOfKey(walk.with), filtersOfKey(now));
  let next = walk;
  await walks.change(host.kv, key, (w) => {
    if (!w) return null;
    const { doneAt: _done, ...rest } = w;
    return (next = again ? { ...rest, page: 1, kept: 0, with: now } : { ...w, with: now });
  });
  return next;
}

async function openWalks(host: Host, box: StashBox): Promise<{ key: string; walk: Walk }[]> {
  const now = filterKey(await readFilters(host));
  const all = [];
  for (const { key, walk } of await allWalks(host, box)) all.push({ key, walk: await withFiltersNow(host, key, walk, now) });
  return all.filter((w) => w.walk.doneAt === undefined).sort((a, b) => a.walk.since - b.walk.since);
}

/** What this page of theirs calls the Studio or Performer, as an app shows them; null when no Scene of it names them. */
function nameIn(scenes: StashScene[], { kind, id }: HistoryOf, by: Names): string | null {
  const named = scenes.flatMap((s): ({ id: string; name: string; aliases?: string[] } | null | undefined)[] => (kind === "studio" ? [s.studio, s.studio?.parent] : s.performers.map((p) => p.performer)));
  const found = named.find((x) => x?.id.toLowerCase() === id);
  return found ? (kind === "performer" ? shownNames(found, by).name : found.name) : null;
}

/** One step: the Favourites' upkeep, then the longest-wanted walk's next page, its Scenes kept. */
async function historyStep(host: Host, box: StashBox, now: number): Promise<TaskStep> {
  const { name, source } = box;
  const nothing = `No ${name} history to walk.`;
  const key = await box.readKey(host);
  if (!key || !(await walksMayStep(host, box))) return { done: true, progress: nothing };
  await upkeepFavourites(host, box, now);
  const walks = await openWalks(host, box);
  const head = walks[0];
  if (!head) return { done: true, progress: nothing };
  const asked = stashBoxSource(source, box.client(host, key));
  const { of } = head.walk;
  let whose = `a ${of.kind === "studio" ? "Studio" : "Performer"}'s`;
  let page;
  try {
    page = await (of.kind === "studio" ? asked.studioScenes(of.id, head.walk.page, HISTORY_PER_PAGE) : asked.performerScenes(of.id, head.walk.page, HISTORY_PER_PAGE));
  } catch (caught) {
    if (!(caught instanceof StashDBError) || (caught.failure !== "unreachable" && caught.failure !== "paced")) throw caught;
    const why = caught.failure === "paced" ? "waiting for its turn" : `${name} did not answer; trying again later`;
    return { done: false, progress: `Walking ${whose} history on ${name}: ${why}.`, continueInMs: caught.retryInMs || RETRY_MS };
  }
  const named = nameIn(page.scenes, of, await namesShown(host));
  if (named) whose = `${named}'s`;
  // Unwanted while the page was asked for: nothing written, so it stays forgotten.
  if (!(await readWalk(host, head.key))) return { done: walks.length <= 1, progress: `Stopped walking ${whose} history on ${name}.` };
  const written = (await keepStashDbScenes(host, page.scenes, await readFilters(host), now)).length;
  const still = await readWalk(host, head.key);
  if (!still) return { done: walks.length <= 1, progress: `Stopped walking ${whose} history on ${name}.` };
  const next: Walk = { ...still, page: head.walk.page + 1, kept: still.kept + written };
  if (page.scenes.length === 0 || head.walk.page * HISTORY_PER_PAGE >= page.count) next.doneAt = now;
  await host.kv.put(head.key, JSON.stringify(next));
  const left = walks.length - (next.doneAt === undefined ? 0 : 1);
  const said = `Kept ${count(next.kept, "Scene")} of ${whose} history from ${name}`;
  if (left === 0) return { done: true, progress: `${said}; done.` };
  return { done: false, progress: `${said}; ${n(left)} ${left === 1 ? "history" : "histories"} to walk.`, continueInMs: source === "stashdb" ? 0 : await box.untilNext(host) };
}

async function historyWanted(host: Host, box: StashBox): Promise<boolean> {
  if (!(await walksMayStep(host, box))) return false;
  return (await upkeepDue(host, box)) || (await openWalks(host, box)).length > 0;
}

/** The walks as a task of Background work, each source's its own: a long queue (level 3). */
const historyTask = (box: StashBox): Task => ({
  id: `${box.source}-history`,
  name: `Whole histories from ${box.name}`,
  does: "Brings in every Scene of each Favourite Studio and Performer",
  sources: [box.source],
  periodMs: QUEUE_PERIOD_MS,
  wanted: async (host) => ((await historyWanted(host, box)) ? QUEUE : null),
  step: (host, now) => historyStep(host, box, now).catch(stopped(`Walking histories on ${box.name}`)),
  runNow: (host) => historyWanted(host, box),
});

export const stashDbHistoryTask = historyTask(STASHDB);
export const javStashHistoryTask = historyTask(JAVSTASH);
