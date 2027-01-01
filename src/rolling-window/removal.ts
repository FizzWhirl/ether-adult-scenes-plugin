// The Rolling window and removal (ADR-0009; spec docs/stashdb-scopes/spec.md, "The Rolling window
// and removal"): Background work's daily pass "Removing untouched Scenes".
//
// - **The setting** "Keep untouched Scenes for (days)" (`keepUntouchedDays`, the What to import tab): 1 to
//   365, 30 as installed (unset or 0 reads as 30: Ether's drawer cannot leave a number empty).
// - **What is kept**, of each held Scene: a Local Scene and a Merged ThePornDB Scene always; a
//   Touched one (`touched.ts`: by what Touched a ThePornDB Scene Merged into it, too); one dated within the Rolling window or
//   its source's days to import, whichever is longer (a shorter window would remove what the next walk brings
//   back); one with a lookup record, or a Merged ThePornDB Scene's, within the Rolling window (`seen.ts`). The rest is removed (`kinds.delete`, with its Releases' records; images'
//   records are keyed by image id, shared with Studios and Performers, and drop their oldest
//   themselves).
// - **What the plugin is not told of:** a Scene starred, rated or put in a playlist in Ether's own apps by a
//   Viewer who never uses StashFlow or Kodi. Ether keeps those itself as they are removed (`keepTouched`), from 0.4.3 on;
//   an older Ether removes them (the Owner's decision, 2026-12-20), and one only opened there goes in any. Ether's own apps show the Scenes only when the Owner publishes the library to
//   them (the manifest has each of them off as installed); the removal runs whether or not they did, and the
//   setting's help says so. Plays there are seen, by Ether's watch events.
// - **Never kept:** a Scene the plugin leaves out for a Performer's age (`catalogue/adults-only.ts`), whatever
//   Touched it. One the index knows of goes at once, whichever source's row says it of the title (`IndexView.heldLeftOut`); any other
//   as the pass reads it, no list first. Its row stays in the index, out of every list.
// - **The pass:** once a UTC day, level 3, the plugin's items walked by id (`kinds.items`, a page of
//   1,000 a step). Untouched Scenes whose last day kept is tomorrow or earlier are written to the
//   pass's due list as it walks (`due.ts`: pages of 500, at most 50,000 Scenes), published at its
//   end, so each Viewer's sweeps read their Ether state of them before they go (`ether-touches.ts`:
//   Ether's state of a removed item never comes back). A Scene past its last day is removed only
//   when the list published on an earlier day named it; one past the list's most, or never listed
//   (a first pass, a dropped Favourite, a Tag left out), is listed now and waits a day. No
//   Catalogue source is asked.
// - **A Tag or Studio left out** (#167): the sync checks the Scenes of the days to import again, so
//   a held Scene of StashDB or JAVStash outside them that has one is this pass's to remove. Neither its
//   date nor a lookup record keeps it; what Touched it does. It goes 24 hours after a published list
//   first named it for that (`due.ts`), and after the last save that left a name out, however it was
//   listed before and whatever the UTC day, so each Viewer's sweep, and an Owner who puts the name
//   back, have a day. More names left out than the last pass started with make the task wanted at once.
// - **A read that fails removes nothing:** most readers answer a key they cannot read as empty, which
//   would make a Touched Scene look untouched, so the pass watches its own reads (`watchedReads`)
//   and a page with a failed read throws before anything is deleted; the step is tried again.
// - **`rolling-window/state`**: the pass under way (its cursor, tally, due list being written and the names left out
//   as it started), those the last pass started with, and the last pass's figures, for the Status page.

import { withoutLeftOut } from "../catalogue/index-held.ts";
import { deleteScenes } from "../catalogue/scene-writes.ts";
import type { Host, KindItemInput, KvService } from "../host.ts";
import { KIND } from "../catalogue/kind.ts";
import { forgetLate } from "../catalogue/late-scenes.ts";
import { heldInEther } from "../catalogue/held-counts.ts";
import { SCENE_LEVEL } from "../catalogue/item.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { hasNameLeftOut, NO_FILTERS, filtersIn, leavesOutNoMore, readFilters, type CatalogueFilters } from "../catalogue/filters.ts";
import { daysToImportIn, keptByDateDays, readSettings, rollingWindowIn } from "../catalogue/settings.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { kvRecords } from "../kv-records.ts";
import { isHiddenFromLists } from "../local/file-marks.ts";
import { hideLeftOut } from "../local/scenes.ts";
import { count, n } from "../numbers.ts";
import { ReleaseStore } from "../playback/store.ts";
import { goneFromCatalogue } from "../theporndb/left-out.ts";
import { mendRedirects, mergedInto, mergedIntoScene } from "../theporndb/merged.ts";
import { forgetOutdated } from "../theporndb/outdated.ts";
import { endTurn, takeTurn, TURN_WAIT_MS } from "../theporndb/turns.ts";
import { QUEUE } from "../work/chooser.ts";
import { stopped, type Task, type TaskStep } from "../work/task.ts";
import { addDue, dropPassed, dueListed, dueIdsUpTo, newDraft, openDue, publishDue, type DueDraft, type LeftOutSince } from "./due.ts";
import { pagesSweptByAll } from "./ether-touches.ts";
import { dayOf, lookupRecords } from "./seen.ts";
import { heldSceneOf, touchedCheck } from "./touched.ts";

const STATE_KEY = "rolling-window/state";
/** When a save last left out more Tags or Studios (a time in ms). Its own key: a pass under way writes the state. */
const LEFT_OUT_AT_KEY = "rolling-window/left-out-at";
/** Items read a step: `kinds.items`' most. */
const PAGE = 1_000;
/** Ids a `kinds.delete`. */
const DELETE_BATCH = 500;
const DAY_MS = 86_400_000;

/** What a pass counts for the Status page (`status.ts`). */
interface PassFigures {
  read: number;
  removed: number;
  /** Scenes of either source outside its days to import, kept, with a lookup record. */
  lookedUp?: number;
  /** Untouched Scenes at or past their last day kept (listed or waiting for a later list). */
  due?: number;
  /** Of those, the ones in the published due list (`due.ts`: at most 50,000). */
  listed?: number;
  /** Of those listed, the ones past their last day by the next pass: what it removes, once each recent Viewer's sweep has read them. */
  next?: number;
}

interface Pass extends Omit<PassFigures, "due" | "listed" | "next"> {
  /** The last item id read. */
  cursor: string;
  /** The due list this pass writes (`due.ts`), and the Scenes due so far, listed or not. */
  due: DueDraft;
  dueCount?: number;
  /** Of the Scenes listed so far, those the next pass removes (`PassFigures.next`). */
  nextCount?: number;
  /** The first page of the published due list the walk is not yet past. */
  duePage: number;
  startedAt: number;
  /** The Tags and Studios left out at its start. */
  leftOut?: NamesLeftOut;
  /** It removes from its first page on the Scenes left out for a Performer's age. */
  adultsOnly?: true;
}

interface RemovalState {
  v: 1;
  pass?: Pass;
  /** The last pass ended: its UTC day, when, and its figures. */
  last?: PassFigures & { day: number; endedAt: number };
  /** The Tags and Studios left out as the last pass started. */
  leftOut?: NamesLeftOut;
  /** The last pass was such a one (`Pass.adultsOnly`): until one was, a pass is wanted at once. */
  adultsOnly?: true;
}

type NamesLeftOut = Pick<CatalogueFilters, "noTags" | "noStudios">;
const namesLeftOut = async (host: Host): Promise<NamesLeftOut> => {
  const { noTags = [], noStudios = [] } = await readFilters(host);
  return { noTags, noStudios };
};

const freshPass = (now: number, leftOut: NamesLeftOut): Pass => ({ cursor: "", read: 0, removed: 0, due: newDraft(now), duePage: 0, startedAt: now, leftOut, adultsOnly: true });

/** Whether a Tag or Studio was left out since the last pass started. */
const moreLeftOutSince = async (host: Host, state: RemovalState) =>
  state.leftOut !== undefined && !leavesOutNoMore({ ...NO_FILTERS, ...state.leftOut }, { ...NO_FILTERS, ...(await namesLeftOut(host)) });
const states = kvRecords<RemovalState>((v) => v.v === 1, () => ({ v: 1 }));
export const readRemovalState = (host: Host): Promise<RemovalState> => states.read(host.kv, STATE_KEY);
const saveRemovalState = (host: Host, state: RemovalState) => host.kv.put(STATE_KEY, JSON.stringify(state));

/**
 * A settings save, before Ether stores it (`/ether/configure` gets the new values while
 * `settings.get` still answers the old): a Tag or Studio newly left out is timed
 * (`LEFT_OUT_AT_KEY`): put back and left out again between two passes, the due list's mark is from
 * before, and its Scenes wait 24 hours from this save. Never throws: a save never fails for it.
 */
export async function noteNamesLeftOut(host: Host, incoming: Record<string, unknown>): Promise<void> {
  try {
    if (!leavesOutNoMore(filtersIn(await readSettings(host)), filtersIn(incoming))) await host.kv.put(LEFT_OUT_AT_KEY, String(Date.now()));
  } catch {
    // Storage failing: they go 24 hours after the list that first named them.
  }
}

/** The UTC day of a Scene's date (`hints.date`, else `released`), or null when undated. */
function dateDayOf(item: KindItemInput): number | null {
  const date = (item.hints as { date?: unknown } | undefined)?.date;
  const ms = typeof date === "string" ? Date.parse(date.slice(0, 10)) : typeof item.released === "number" ? item.released * 1000 : NaN;
  return Number.isFinite(ms) ? dayOf(ms) : null;
}

/**
 * The host with its storage watched: a read that fails is remembered (and still thrown, which
 * most readers swallow, answering as if the key were empty). `failed()` says whether one did, so the
 * step removes nothing on a reading that may have missed a touch.
 */
function watchedReads(host: Host): { host: Host; failed: () => unknown } {
  let failure: unknown = null;
  const kv = host.kv;
  const watched: KvService = {
    ...kv,
    get: async (key) => {
      try {
        return await kv.get(key);
      } catch (caught) {
        failure ??= caught;
        throw caught;
      }
    },
    list: async (prefix) => {
      try {
        return await kv.list(prefix);
      } catch (caught) {
        failure ??= caught;
        throw caught;
      }
    },
    put: (key, value) => kv.put(key, value),
    delete: (key) => kv.delete(key),
    usage: () => kv.usage(),
  };
  return { host: Object.create(host, { kv: { value: watched } }) as Host, failed: () => failure };
}

/** What a page's reading decided: the Scenes to remove, and those for the next due list, in the walk's order. */
interface Verdicts {
  /** Left out for a Performer's age: whoever Touched them. */
  leftOutByAge: string[];
  /** Untouched, past their last day. */
  remove: string[];
  due: string[];
  /** Of `due`, those past their last day by the next pass's day. */
  dueNext: Set<string>;
  /** Of `due`, those with a Tag or Studio left out, and since when they are listed for it (null: from now). */
  leftOut: LeftOutSince;
  /** The page's Scenes kept outside their source's days to import with a lookup record. */
  lookedUp: number;
}

/** What the published list says of the page's Scenes (`dueIdsUpTo`). */
type Listed = Pick<Awaited<ReturnType<typeof dueIdsUpTo>>, "ids" | "leftOut">;

/**
 * The page's Scenes judged by the rule above. A Scene past its last day goes only when the due list
 * published on an earlier day named it, so a Viewer's sweep could read their Ether state of it first;
 * one it did not name (past the list's most, or never due) is due now and waits. One with a Tag or
 * Studio left out goes whatever its last day, 24 hours after it was first listed for that.
 */
async function judge(host: Host, items: KindItemInput[], settings: Record<string, unknown>, listed: Listed, now: number): Promise<Verdicts> {
  const today = dayOf(now);
  const windowDays = rollingWindowIn(settings);
  const scenes = items.filter((i) => (i.level ?? SCENE_LEVEL) === SCENE_LEVEL);
  const merged = await mergedInto(host.kv, scenes.filter((i) => sourceOfId(i.id) === "theporndb").map((i) => i.id));
  const seenOn = lookupRecords(host.kv);
  const mergedFrom = mergedIntoScene(host.kv);
  const allowed = new Set((await withoutLeftOut(host, scenes)).map((i) => i.id));
  const touched = await touchedCheck(host, mergedFrom);
  const names = await namesLeftOut(host);
  const leftOutAt = Number((await host.kv.get(LEFT_OUT_AT_KEY)) ?? 0);
  const out: Verdicts = { leftOutByAge: [], remove: [], due: [], dueNext: new Set(), leftOut: {}, lookedUp: 0 };
  for (const item of scenes) {
    const source = sourceOfId(item.id);
    if (source === "local") continue;
    if (!allowed.has(item.id)) {
      out.leftOutByAge.push(item.id);
      continue;
    }
    // A Merged ThePornDB Scene, by its redirect or, that lost to a damaged key, by its hidden item,
    // which only a Merge hides. A StashDB Scene is hidden only while its history moves (`local/deleted.ts`).
    if (merged.has(item.id.toLowerCase()) || (source === "theporndb" && isHiddenFromLists(item))) continue;
    const held = heldSceneOf(item);
    const dated = dateDayOf(item);
    const byDate = keptByDateDays(settings, source);
    const byItsDate = dated !== null && dated >= today - daysToImportIn(settings, source);
    const leftOut = source !== "theporndb" && !byItsDate && hasNameLeftOut(item, names);
    let seen = await seenOn(item.id);
    // The last day it is kept, by its date and by its lookup record.
    const lastDayKept = () => Math.max(dated === null ? -Infinity : dated + byDate, seen === null ? -Infinity : seen + windowDays);
    // The lookup records of the ThePornDB Scenes Merged into it are its own too, however it was
    // Merged: read here, no Merge made before the records were carried needs a repair.
    if (source === "stashdb" && lastDayKept() <= today + 1) {
      for (const from of await mergedFrom(item.id)) {
        const day = await seenOn(from);
        if (day !== null && (seen === null || day > seen)) seen = day;
      }
    }
    const lastDay = lastDayKept();
    const keptLookedUp = !byItsDate && seen !== null;
    if (lastDay > today + 1 && !leftOut) {
      if (keptLookedUp) out.lookedUp++;
      continue;
    }
    if (await touched(held)) {
      if (keptLookedUp) out.lookedUp++;
      continue;
    }
    const listedFor = leftOut ? listed.leftOut.get(item.id) : undefined;
    const since = listedFor === undefined ? undefined : Math.max(listedFor, leftOutAt);
    const goesBy = (day: number, at: number) => lastDay < day || (since !== undefined && at - since >= DAY_MS);
    if (goesBy(today, now) && listed.ids.has(item.id)) out.remove.push(item.id);
    else {
      out.due.push(item.id);
      if (leftOut) out.leftOut[item.id] = since ?? null;
      if (goesBy(today + 1, (today + 1) * DAY_MS)) out.dueNext.add(item.id);
    }
  }
  return out;
}

/** Removes these Scenes from Ether, with their Releases' records, and says how many went (`deleteScenes`). */
async function removeScenes(host: Host, ids: string[], options: { keepTouched?: boolean } = {}): Promise<number> {
  const gone: string[] = [];
  for (let i = 0; i < ids.length; i += DELETE_BATCH) gone.push(...(await deleteScenes(host, ids.slice(i, i + DELETE_BATCH), options)));
  if (gone.length === 0) return 0;
  await new ReleaseStore(host).forget(gone);
  await goneFromCatalogue(host.kv, gone);
  await forgetOutdated(host.kv, gone);
  await forgetLate(host.kv, gone);
  return gone.length;
}

/** Those Ether holds that the index leaves out for a Performer's age. None while the index cannot be read, as the pass goes on without. */
const heldLeftOut = (host: Host): Promise<string[]> => sceneIndex(host).at().then((view) => view.heldLeftOut()).catch(() => []);

/** One step of the pass, never beside a step of the Merge task (`turns.ts`): a Scene judged untouched could be Merged into before it is removed. */
async function removalStep(host: Host, now: number): Promise<TaskStep> {
  if (!(await takeTurn(host, "removal", now))) return { done: false, progress: "Removing untouched Scenes: waiting for ThePornDB Scenes to be Merged into StashDB's.", continueInMs: TURN_WAIT_MS };
  try {
    const leftOut = await heldLeftOut(host);
    if (leftOut.length === 0) return await passStep(host, now);
    const first = leftOut.slice(0, PAGE);
    await removeScenes(host, first);
    const more = first.length < leftOut.length || (await passWanted(host, now));
    return { progress: `Removed ${count(first.length, "Scene")} the plugin leaves out.`, ...(more ? { done: false, continueInMs: 0 } : { done: true }) };
  } finally {
    await endTurn(host, "removal");
  }
}

/** A page of items read, its untouched Scenes past the window removed. */
async function passStep(host: Host, now: number): Promise<TaskStep> {
  const settings = await readSettings(host);
  const state = await readRemovalState(host);
  if (!host.kinds) return { done: true, progress: "No untouched Scenes to remove." };
  const pass = state.pass ?? freshPass(now, await namesLeftOut(host));
  // As a pass starts, with a StashDB key or none: the Merge task, which mends them too, needs one.
  if (pass.cursor === "") await mendRedirects(host);
  const page = await host.kinds.items(KIND, pass.cursor, PAGE);
  const reads = watchedReads(host);
  // The published due list, read in step with the walk; its pages a recent Viewer has not swept name nothing.
  const cursor = await openDue(host.kv, pass.duePage, dayOf(now), (list) => pagesSweptByAll(reads.host.kv, list, dayOf(now)));
  const swept = cursor ? await dueIdsUpTo(host.kv, cursor, page.nextCursor ? (page.items.at(-1)?.id ?? null) : null) : null;
  const verdicts = await judge(reads.host, page.items, settings, swept ?? { ids: new Set(), leftOut: new Map() }, now);
  // A read that failed may have missed a touch: nothing is removed, and the step is tried again.
  const failure = reads.failed();
  if (failure) throw failure instanceof Error ? failure : new Error(String(failure));
  const removed = (await removeScenes(host, verdicts.leftOutByAge)) + (await removeScenes(host, verdicts.remove, { keepTouched: true }));
  await hideLeftOut(host, page.items);
  const due = await addDue(host.kv, pass.due, verdicts.due, verdicts.leftOut);
  // The list takes the page's due Scenes in order, until it is full.
  const listedNow = verdicts.due.slice(0, dueListed(due) - dueListed(pass.due));
  const next: Pass = {
    ...pass,
    cursor: page.items.at(-1)?.id ?? pass.cursor,
    read: pass.read + page.items.length,
    removed: pass.removed + removed,
    lookedUp: (pass.lookedUp ?? 0) + verdicts.lookedUp,
    dueCount: (pass.dueCount ?? 0) + verdicts.due.length,
    nextCount: (pass.nextCount ?? 0) + listedNow.filter((id) => verdicts.dueNext.has(id)).length,
    due,
    duePage: swept?.next.page ?? pass.duePage,
  };
  if (page.nextCursor) {
    await saveRemovalState(host, { ...state, pass: next });
    // The published pages the walk is past: their Scenes are removed or listed again.
    if (cursor && swept) await dropPassed(host.kv, cursor, swept.next);
    return { done: false, progress: `Removing untouched Scenes: ${count(next.removed, "Scene")} removed of ${n(next.read)} read.`, continueInMs: 0 };
  }
  await publishDue(host.kv, next.due, dayOf(now), now);
  const { pass: _done, ...rest } = state;
  const last = { day: dayOf(now), endedAt: now, read: next.read, removed: next.removed, lookedUp: next.lookedUp ?? 0, due: next.dueCount ?? 0, listed: dueListed(next.due), next: next.nextCount ?? 0 };
  await saveRemovalState(host, { ...rest, ...(next.leftOut ? { leftOut: next.leftOut } : {}), ...(next.adultsOnly ? { adultsOnly: true } : {}), last });
  return { done: true, progress: next.removed > 0 ? `Removed ${count(next.removed, "Scene")} left untouched past the Rolling window, of ${n(next.read)} read.` : `No untouched Scenes to remove (${n(next.read)} checked).` };
}

/**
 * A pass is wanted while one is under way, once a UTC day, at once until one has removed what a Performer's age leaves out, and at once when more names were left out since
 * the last pass started (the configure route starts no job, so the next schedule reads it).
 */
async function passWanted(host: Host, now: number): Promise<boolean> {
  const state = await readRemovalState(host);
  if (state.pass) return true;
  // An install that holds nothing yet has nothing to begin with.
  if (!state.last) return ((await heldInEther(host)) ?? 0) > 0;
  return state.last.day < dayOf(now) || !state.adultsOnly || moreLeftOutSince(host, state);
}

/** The pass as a task of Background work: a long queue (level 3), once a day. */
export const removalTask: Task = {
  id: "removal",
  name: "Removing untouched Scenes",
  does: "Removes Scenes nobody touched for the days you set",
  periodMs: DAY_MS,
  wanted: async (host, now) => ((await passWanted(host, now)) || (await heldLeftOut(host)).length > 0 ? QUEUE : null),
  nextDueAt: async (host) => {
    const last = (await readRemovalState(host)).last;
    return last ? (last.day + 1) * DAY_MS : null;
  },
  step: (host, now) => removalStep(host, now).catch(stopped("Removing untouched Scenes")),
  runNow: async (host, now) => {
    const state = await readRemovalState(host);
    if (!state.pass) await saveRemovalState(host, { ...state, pass: freshPass(now, await namesLeftOut(host)) });
    return true;
  },
};
