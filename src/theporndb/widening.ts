// ThePornDB's Recent days (ADR-0008, "Optional, off by default"; spec user story 5). A Studio's
// whole history comes from a Viewer's Favourite (`favourites.ts`, `history.ts`): there is no list of
// Studios to always import (#88), since a Favourite does the same and its Scenes are Touched.
//
// - **ThePornDB's days to import** (`theporndbRecentDays`, `catalogue/settings.ts`; 0 = off): every Scene
//   ThePornDB dates today or on one of the last N days is kept, creator sites' and what What to import leaves out aside
//   (`keepThePornDBScenes`). A day that leaves the window no longer keeps what it kept: its untouched Scenes leave with
//   the Rolling window after their date (`rolling-window/removal.ts`).
// - **A new install pages through the days once,** 25 Scenes a page, a request a step: today and what is
//   dated later, then each day before, the newest first, so the newest show at once. Each page goes into the Scene
//   index too. What ThePornDB changes is followed from the moment this began (`begin`), so from then on the index has
//   every Scene of those days (`ThePornDBIndex.from`), and no day is paged through again.
// - **From then on** a Scene added to one of the days, however late, is kept from the answer that brings it into the
//   index (`changed-scenes.ts`). What the index had already is chosen from it and fetched `GRAPH_SCENES` a request
//   (`chooseStep`): as a day begins (a Scene listed ahead of its date), when What to import lets in more, when the days are raised
//   and the walk has read every Scene, and as the walk ends, the first or one after a gap. A day added before the walk ended is
//   paged through, once.
// - **After a gap** in the changes (`index-changes.ts`) the index has not every Scene of the days since: those that
//   ended meanwhile are paged through as on a new install, and the Scenes held of the days are fetched again (`chooseAgain`).
// - **JAV titles and movies** are not in the index. While the Owner keeps them (`jav-movies.ts`), a day's are read once it
//   is over, and again when it is 7 and when it is 30 days old (`AGAIN_AT`; the
//   Owner's decision, 2026-12-19): ThePornDB fills a day in over weeks. A re-walk keeps the
//   ones not held yet through the same keep (filters, gap-fill), writing none it holds again; it
//   is level 3, after every day of the window, newest first. The re-walk at
//   30 days runs only while an untouched Scene that old is still kept by its date (the Rolling window
//   or the Recent days longer than 30 days, `thePornDBKeptByDateDays`), else the Rolling window's pass would
//   remove what it brought as it came (#67). A day first
//   walked at 30 days old or more (the days raised) has no re-walk; one more than `LATE_DAYS` late
//   is dropped.
// - **What to import widened** (a Tag, a Studio, a gender, creator sites "On", JAV titles or movies
//   wanted again): the window remembers what its days were walked with (`Window.with`). Studios' Scenes let in are chosen
//   from the index; what it has not, creators' Scenes, JAV titles and movies, is read by walking the days again
//   (`Window.widened`), level 3, after every day not walked yet.
// - **What ThePornDB fails on every time** (`left-out.ts`): a page of a day is left out while the
//   page after it answers, and asked for again a day later; a day that fails there too rests a day,
//   and the others go on.
// - **30 as installed** (`DEFAULT_RECENT_DAYS`, the schema's default too), with StashDB's key too
//   (the Owner's decisions, 2026-12-19, #45): a fresh install has the
//   last month to browse, and with both keys StashDB's lag on its newest days is
//   filled from ThePornDB. An Owner's 0 stops it.
// - **Start importing** on a ThePornDB-only install (`catalogue/sync-now.ts`) is Run now on
//   this task, so the newest day's first Scenes are kept within a minute. Until the window is walked back
//   to its oldest day the task is level 1, so Run now carries the press to its end and Background
//   work puts it ahead of upkeep (`importLevel`), and the walk into the Scene index beside it (`index-task.ts`). With StashDB's
//   key too it is always level 3: StashDB's import comes first there.
//   ThePornDB's `/scenes` cannot leave creator sites out in the request (`site_operation` only
//   includes: Network, Parent, Site and their joins), so they are left out after the fetch.
//   Set-up's steps 2 and 3 note the press (`newScenesAsked`) and the first Scene kept
//   (`newScenesKept`, `status/setup.ts`).
// - **With a StashDB key too,** only the Scenes StashDB holds no Match for are kept
//   (`gap-fill.ts`, through the keep), as the other ThePornDB imports; with StashDB's key removed
//   from such an install, no day is walked until it is back (`key-removed.ts`).

import { filterKey, filtersOfKey, mayKeepMore, readFilters } from "../catalogue/filters.ts";
import { isoDay } from "../catalogue/upcoming.ts";
import type { StashScene } from "../stashdb/client.ts";
import { catalogueHoldsStashDbScenes } from "../catalogue/state-key.ts";
import { kvRecords } from "../kv-records.ts";
import { readApiKey } from "../stashdb/key.ts";
import { readThePornDBKeptByDateDays, readThePornDBRecentDays } from "../catalogue/settings.ts";
import { noteSetup } from "../status/setup.ts";
import type { Host } from "../host.ts";
import { n } from "../numbers.ts";
import { FIRST, QUEUE, type Level } from "../work/chooser.ts";
import { QUEUE_PERIOD_MS, stopped, type Task, type TaskStep } from "../work/task.ts";
import { PER_PAGE, untilNextTurn } from "./client.ts";
import { KEY_REMOVED_TEXT, stashDbKeyRemoved } from "./key-removed.ts";
import { refused } from "./refusals.ts";
import { creatorSiteLeftOut, keepThePornDBScenes, keptThePornDBItem, readCreatorSites, type CreatorSites } from "./keep.ts";
import { readThePornDBKey, thePornDBFor } from "./key.ts";
import { answersList, dueAgain as dueLeftOut, leaveOut, leaveOutPage, leftOut, noLongerLeftOut, resting, type LeftOut } from "./left-out.ts";
import { listsKept, type ThePornDBList } from "./jav-movies.ts";
import { noteOutdated } from "./outdated.ts";
import { countPage } from "./popular.ts";
import { sceneFromThePornDB } from "./source.ts";
import { releasedAt } from "../catalogue/item.ts";
import { HELD_ONLY } from "../index/marks.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { whatToImport } from "../index/what-to-import.ts";
import { writeRange } from "../browse/number-range.ts";
import { bothOf } from "../stash/query-both.ts";
import { indexDropped } from "../catalogue/index-writes.ts";
import { thePornDbId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { keepChanged } from "./changed-scenes.ts";
import { askScenes } from "./graph-asked.ts";
import { begin, changeThePornDBIndex, hasEvery, readThePornDBIndex, type ThePornDBIndex } from "./index-state.ts";
import { siteDirectory } from "./index-studios.ts";
import { indexThePornDBScenes } from "./index-walk.ts";
import { GRAPH_SCENES, sceneFromGraph } from "./scenes-by-id.ts";

/** The window's walk: the days walked and the one under way. */
export const WINDOW_KEY = "theporndb/window";

const DAY_MS = 86_400_000;

/** No StashDB key saved and none of StashDB's Scenes held: ThePornDB is the install's one source. */
export async function thePornDBAlone(host: Host): Promise<boolean> {
  return (await readApiKey(host)) === null && !(await catalogueHoldsStashDbScenes(host.kv));
}

interface Window {
  v: 1;
  /** Days walked to their end, or that the Scene index has, within the window. */
  walked: string[];
  /** The day under way, the list of it under way (absent: `/scenes`) and its next page. */
  day?: string;
  list?: ThePornDBList;
  page?: number;
  /** Scenes kept by the walk under way. */
  kept: number;
  /** Scenes kept of the days, however they came (absent: none yet). */
  total?: number;
  /** The day whose Scenes, and those dated later, are paged through first (`daysToWalk`), and once they are the index has every Scene from it on. */
  onward?: string;
  /** Scenes being chosen from the Scene index. */
  choose?: Choosing;
  /** The last day whose Scenes were chosen as it began. */
  begun?: string;
  /** Each day walked within `AGAIN_AT`'s last age (and `LATE_DAYS` after): when it is due again, and how often it was. */
  again?: Record<string, Again>;
  /** What the days were walked with: What to import (`filterKey`), creator sites and the lists kept; absent: not noted yet. */
  with?: Choices;
  /** Days to walk again, and the lists of each: walked before What to import was widened, or before changes were passed over (`walkDaysAgain`); or whose Scenes the index has, and not these. */
  widened?: Record<string, ThePornDBList[]>;
  /** Of those, the ones whose held Scenes are kept again too. */
  heldToo?: string[];
  /** How often the days were asked to be walked again: a step sees a request made since it began. */
  asks?: number;
  /** The re-walk under way (of a widened day too), kept apart so a day that ends meanwhile does not lose its place. */
  rewalk?: { day: string; list?: ThePornDBList; page: number; kept: number };
}

/** What the days were taken up with: What to import (`filterKey`), creator sites, the lists kept, and whether the Scene index had every Scene. */
interface Choices {
  filters: string;
  creatorSites: CreatorSites;
  lists: ThePornDBList[];
  every: boolean;
}

/** Scenes of the days to import not held in Ether, chosen from the Scene index, the newest first. */
interface Choosing {
  /** Released from this day on ("": the oldest of the window), up to this one (absent: today). */
  from: string;
  upTo?: string;
  /** Those asked for already that may be found again: a Scene not kept is still in the index. */
  skip: string[];
  /** Those ThePornDB failed on among others, to be asked for one by one before the rest. */
  alone?: string[];
  /** Scenes to ask for at once, while ThePornDB fails on more. */
  most?: number;
  /** Those held are asked for again too. */
  held?: true;
}

/** A day's re-walks: the age in days at which it is walked next (absent: none left), and how many it had. */
interface Again {
  next?: number;
  times?: number;
}

/**
 * The ages in days at which a day's JAV titles and movies are read again: ThePornDB fills a day in over weeks
 * (2026-12-18 listed 274 studio Scenes a day after it ended, 2026-11-18 440 a month on).
 */
const AGAIN_AT = [7, 30] as const;
/** A re-walk this many days late (the window was off, or the token gone) is dropped. */
const LATE_DAYS = 7;
const LAST_AGE = AGAIN_AT.at(-1)!;

const windowKept = kvRecords<Window>((v) => v.v === 1 && Array.isArray(v.walked), () => ({ v: 1, walked: [], kept: 0 }));
const readWindow = (host: Host): Promise<Window> => windowKept.read(host.kv, WINDOW_KEY);

/** The window's days, newest first: the `days` before today (UTC). */
function windowDays(days: number, now: number): string[] {
  return Array.from({ length: days }, (_, i) => new Date(now - (i + 1) * DAY_MS).toISOString().slice(0, 10));
}


/** The days to import, from the oldest to today; null while they are off. */
export async function daysToImport(host: Host, now: number): Promise<{ from: string; upTo: string } | null> {
  const from = windowDays(await readThePornDBRecentDays(host), now).at(-1);
  return from === undefined ? null : { from, upTo: isoDay(now) };
}

/** So many new Scenes of the days were kept. */
export async function noteNewKept(host: Host, kept: number, now: number): Promise<void> {
  if (kept === 0) return;
  await windowKept.change(host.kv, WINDOW_KEY, (state) => ({ ...state, total: (state.total ?? 0) + kept }));
  await noteSetup(host, "newScenesKept", now);
}

/** A day's age in whole days (UTC): yesterday is 1. */
const ageOf = (day: string, now: number): number => Math.floor((Date.parse(isoDay(now)) - Date.parse(day)) / DAY_MS);

/** The next age a day walked at `age` is walked again at, if any. */
const nextAgain = (age: number): number | undefined => AGAIN_AT.find((a) => a > age);

/** The re-walks kept still: none older than the last age and `LATE_DAYS`. */
function againKept(again: Window["again"], now: number): Record<string, Again> {
  return Object.fromEntries(Object.entries(again ?? {}).filter(([d]) => ageOf(d, now) <= LAST_AGE + LATE_DAYS));
}

/** The lists whose Scenes the index has not. */
const besideIndex = (lists: readonly ThePornDBList[]): ThePornDBList[] => lists.filter((l) => l !== "scenes");

/** The window with these days' Scenes to choose from the index, besides what it was choosing. */
const choosing = (state: Window, from: string, held?: true): Window => ({ ...state, choose: { from: state.choose && state.choose.from < from ? state.choose.from : from, skip: [], ...(held || state.choose?.held ? { held: true } : {}) } });

/** The window under What to import as it is now: what the days left out is chosen from the index, or walked again, when it may let in more. */
function withChoices(state: Window, now: Choices): Window {
  const before = state.with;
  if (!before) return { ...state, with: now };
  if (JSON.stringify(before) === JSON.stringify(now)) return state;
  const more = mayKeepMore(filtersOfKey(before.filters), filtersOfKey(now.filters));
  // The index has no creator's Scene.
  const creators = before.creatorSites !== "on" && now.creatorSites === "on";
  const lists = now.lists.filter((l) => !before.lists.includes(l) || (l === "scenes" ? creators : creators || more));
  // A list switched off meanwhile is no longer walked again.
  const widened = Object.fromEntries(Object.entries(state.widened ?? {}).map(([d, of]) => [d, of.filter((l) => now.lists.includes(l))] as const).filter(([, of]) => of.length > 0));
  let next: Window = { ...state, with: now, widened: Object.keys(widened).length > 0 ? widened : undefined };
  if (more || (now.every && !before.every)) next = choosing(next, "");
  if (lists.length === 0) return next;
  next = { ...next, ...toWalkAgain(next, lists) };
  // The day under way begins again when some of what it left out is not chosen from the index.
  return creators || (more && state.list !== undefined) ? { ...next, day: undefined, list: undefined, page: undefined, kept: 0 } : next;
}

/** The days whose Scenes the index has, from those that ended before `changedFrom` on, are walked: what it had of them before is chosen from it. */
function withIndex(state: Window, index: ThePornDBIndex, days: string[], { lists, creatorSites }: Choices, now: number): Window {
  const inIndex = inIndexFrom(index, creatorSites);
  if (days.length === 0 || index.changedFrom === undefined || inIndex === null) return state;
  // What changed since is not in it yet.
  const upTo = isoDay(index.changedFrom);
  const had = days.filter((d) => d >= inIndex && d < upTo && !state.walked.includes(d));
  const today = isoDay(now);
  const begins = upTo >= today && state.begun !== today ? [state.begun !== undefined && state.begun > days.at(-1)! ? state.begun : today] : [];
  const from = [...had, ...begins].sort()[0];
  if (from === undefined) return state;
  const next = choosing(state, from);
  if (begins.length > 0) next.begun = today;
  if (had.length === 0) return next;
  const beside = besideIndex(lists);
  next.walked = [...state.walked, ...had];
  if (state.day !== undefined && had.includes(state.day)) Object.assign(next, { day: undefined, list: undefined, page: undefined, kept: 0 });
  if (beside.length === 0) return next;
  next.widened = { ...state.widened, ...Object.fromEntries(had.map((d) => [d, beside])) };
  next.again = { ...againKept(state.again, now), ...Object.fromEntries(had.map((d) => [d, firstAgain(d, now)])) };
  return next;
}

/**
 * The day from which on a day's Scenes come from the index and what ThePornDB changes: "" for all days, null for none. The walk leaves
 * creators' out, so while the Owner keeps those it makes no day whole.
 */
const inIndexFrom = (index: ThePornDBIndex, creatorSites: CreatorSites): string | null => (hasEvery(index) && creatorSites !== "on" ? "" : (index.from ?? null));

/** A day walked once, with when it is due again. */
function firstAgain(day: string, now: number): Again {
  const next = nextAgain(ageOf(day, now));
  return next === undefined ? {} : { next };
}

/** The window brought in step with What to import and the Scene index as they are now. */
async function takeUp(host: Host, now: number): Promise<void> {
  const index = await readThePornDBIndex(host);
  const choices: Choices = { filters: filterKey(await readFilters(host)), creatorSites: await readCreatorSites(host), lists: await listsKept(host), every: hasEvery(index) };
  const days = windowDays(await readThePornDBRecentDays(host), now);
  await windowKept.change(host.kv, WINDOW_KEY, (state) => {
    const next = withIndex(withChoices(state, choices), index, days, choices, now);
    return JSON.stringify(next) === JSON.stringify(state) ? null : next;
  });
}

/** Every day walked, to walk these lists of again; the re-walk under way begins again. */
const toWalkAgain = (state: Window, lists: readonly ThePornDBList[]): Pick<Window, "widened" | "rewalk" | "asks"> => ({
  asks: (state.asks ?? 0) + 1,
  widened: Object.fromEntries(state.walked.map((d) => [d, [...new Set([...(state.widened?.[d] ?? []), ...lists])]])),
  rewalk: undefined,
});

/** The Scenes of the days to import are chosen again from the index, those held too: changes of them were missed (`index-changes.ts`). */
export const chooseAgain = (host: Host): Promise<void> => windowKept.change(host.kv, WINDOW_KEY, (state) => choosing(state, "", true));

/**
 * The days walked are walked again, those held kept again too: changes of these lists were
 * passed over (`sync.ts`), and a day's list has each of its titles as it is now.
 */
export async function walkDaysAgain(host: Host, lists: readonly ThePornDBList[]): Promise<void> {
  await windowKept.change(host.kv, WINDOW_KEY, (state) => (state.walked.length === 0 ? null : { ...state, ...toWalkAgain(state, lists), heldToo: state.walked }));
}

/** A day's id while it rests, and a page's (`left-out.ts`). */
const restId = (day: string) => `day/${day}`;
const pageId = (day: string, at: DayPlace) => `page/${day}/${at.list}/${at.page}`;

/**
 * The window's days to page through (`due`), those to walk again since What to import was widened, and those
 * due a re-walk, each newest first; none while it is off, and none that rests. Before the days, today and later,
 * unless the index has every Scene from a day on.
 */
async function daysToWalk(host: Host, now: number): Promise<{ due: string[]; widened: string[]; dueAgain: string[]; days: string[]; state: Window; left: LeftOut[]; onward: string | null }> {
  const days = windowDays(await readThePornDBRecentDays(host), now);
  const state = await readWindow(host);
  const left = await leftOut(host.kv, "window");
  const rest = resting(left, now);
  const rests = (d: string) => rest.has(restId(d));
  const inIndex = inIndexFrom(await readThePornDBIndex(host), await readCreatorSites(host));
  const before = inIndex ?? state.onward ?? isoDay(now);
  const unread = days.filter((d) => !state.walked.includes(d) && d < before);
  const onward = inIndex === null && (unread.length > 0 || (days.length > 0 && state.onward !== undefined)) ? before : null;
  const due = [...(onward === null ? [] : [onward]), ...unread].filter((d) => !rests(d));
  const widened = days.filter((d) => state.walked.includes(d) && state.widened?.[d] && !rests(d));
  const again = againKept(state.again, now);
  // A later re-walk only while a Scene that old is still kept by its date (#67): else the Rolling
  // window's pass would remove what it brought as it came.
  const keptDays = await readThePornDBKeptByDateDays(host);
  const walksAt = (age: number) => age === AGAIN_AT[0] || age < keptDays;
  const dueAgain = days.length === 0 ? [] : Object.keys(again).filter((d) => again[d]!.next !== undefined && walksAt(again[d]!.next!) && ageOf(d, now) >= again[d]!.next! && !due.includes(d) && !widened.includes(d) && !rests(d)).sort().reverse();
  return { due, widened, dueAgain, days, state, left, onward };
}

/** Whether a day of ThePornDB's days to import is not walked yet. */
export const daysLeftToImport = async (host: Host, now: number): Promise<boolean> => (await daysToWalk(host, now)).due.length > 0;

/** The days to import whose Scenes are still to be paged through; none while that waits. */
export const daysLeftToPage = async (host: Host, now: number): Promise<Set<string>> =>
  new Set((await readThePornDBKey(host)) && !(await stashDbKeyRemoved(host)) ? (await daysToWalk(host, now)).due : []);

/** Where a day's walk is: the list under way (`/scenes`, then JAV titles and movies while kept) and its page. */
interface DayPlace {
  list: ThePornDBList;
  page: number;
  /** Not that day alone: what is dated later too. */
  onward?: true;
}

/**
 * One page of a day's walk, its Scenes kept as new ones (`keepThePornDBScenes`, so What to import,
 * creator sites, JAV titles and movies decide): how many were written and where the day's walk goes
 * next, null at its end; or the step a refusal answers (`refused`, opened by `doing`). A failure
 * that is no refusal is `failed`'s to answer (`left-out.ts`): on without the page, the day to rest,
 * a step, or null to throw it on. `skipHeld`
 * (a re-walk): a Scene the Catalogue holds already is not written again, nor asked of StashDB.
 */
async function walkDayPage(host: Host, token: string, day: string, at: DayPlace, lists: readonly ThePornDBList[], now: number, doing: string, failed: (caught: unknown) => Promise<"page" | "whole" | TaskStep | null>, skipHeld = false, creatorSites?: CreatorSites): Promise<{ kept: number; next: DayPlace | null } | { refused: TaskStep } | "rests"> {
  let got;
  try {
    got = await thePornDBFor(host, token).scenesOn(at.list, day, at.page, at.onward);
  } catch (caught) {
    const later = refused(caught, doing);
    if (later) return { refused: later };
    const out = await failed(caught);
    if (out === null) throw caught;
    if (out === "whole") return "rests";
    return out === "page" ? { kept: 0, next: { ...at, page: at.page + 1 } } : { refused: out };
  }
  const listed = got.items.map(sceneFromThePornDB);
  let scenes = listed;
  if (skipHeld) {
    const held = new Set<string>();
    for (const s of scenes) if (await keptThePornDBItem(host, s.id.toLowerCase())) held.add(s.id);
    scenes = scenes.filter((s) => !held.has(s.id));
  }
  creatorSites ??= await readCreatorSites(host);
  let kept;
  try {
    if (at.list === "scenes") {
      const theirs = await creatorSiteLeftOut(host, listed, { choice: "off" });
      await indexThePornDBScenes(host, listed.filter((s) => !theirs(s)), now);
      if (!at.onward) await countPage(host, day, at.page, got, now);
    }
    kept = scenes.length === 0 ? { written: [] } : await keepThePornDBScenes(host, scenes, now, { newScenes: true, recentDaysWalk: true, creatorSites });
  } catch (caught) {
    // StashDB could not say which of them it holds: nothing kept, asked again later.
    const later = refused(caught, doing);
    if (later) return { refused: later };
    throw caught;
  }
  // One held and not written again may be under another Studio now: the Merge asks about it.
  await noteOutdated(host, listed, kept.written);
  const listEnded = !got.more || got.items.length < PER_PAGE;
  const nextList = listEnded ? lists[lists.indexOf(at.list) + 1] : at.list;
  return { kept: kept.written.length, next: nextList === undefined ? null : { ...at, list: nextList, page: listEnded ? 1 : at.page + 1 } };
}

/** Where a walk of days takes up: the day under way while still due, else the first due, at its list and page. */
function resumeAt(state: { day?: string; list?: ThePornDBList; page?: number }, due: readonly string[], lists: readonly ThePornDBList[]): { day: string; at: DayPlace } {
  const day = state.day && due.includes(state.day) ? state.day : due[0]!;
  const under = day === state.day ? (state.list ?? "scenes") : null;
  const list = under !== null && lists.includes(under) ? under : (lists[0] ?? "scenes");
  return { day, at: { list, page: list === under ? (state.page ?? 1) : 1 } };
}

/** A page of a day left out a day ago or more, asked for again; one of a day no longer imported is forgotten. */
async function retryPage(host: Host, token: string, entry: LeftOut, now: number): Promise<TaskStep> {
  const { day, ...at } = entry.again as unknown as DayPlace & { day: string };
  const doing = `Asking ThePornDB again for ${entry.what}`;
  const tpdb = thePornDBFor(host, token);
  const got = await walkDayPage(host, token, day, at, [at.list], now, doing, async (caught) => {
    const out = await leaveOut(host, "window", entry, caught, now, () => answersList(tpdb, `/${at.list}`, { date: otherDay(day) }));
    return out === "out" ? "whole" : out;
  }, true);
  if (got !== "rests" && "refused" in got) return got.refused;
  if (got !== "rests") {
    await noLongerLeftOut(host.kv, "window", entry.id);
    await noteNewKept(host, got.kept, now);
  }
  return { done: false, progress: `${doing}.`, continueInMs: await untilNextTurn(host.kv) };
}

/** A day four weeks before, whose list ThePornDB is asked for when it fails on this one's. */
const otherDay = (day: string) => new Date(Date.parse(day) - 28 * DAY_MS).toISOString().slice(0, 10);

/** The Scenes to choose next: their ids, the newest first; none when every one was asked for. */
async function chosenNext(host: Host, { from, upTo, skip, most = GRAPH_SCENES, held }: Choosing & { upTo: string }): Promise<string[]> {
  if (from > upTo) return [];
  const filters = await readFilters(host);
  const notHeld = bothOf(whatToImport(filters), { excludeFacets: HELD_ONLY });
  const { ids } = await (await sceneIndex(host).at()).page({
    query: { sort: "released:desc", facets: { released: [writeRange(releasedAt(from)!, releasedAt(upTo)!)] } },
    sources: { theporndb: held ? [notHeld, { facets: HELD_ONLY }] : [notHeld] },
    listed: filters.list,
    offset: 0,
    limit: most + skip.length,
  });
  return ids.filter((id) => !skip.includes(id)).slice(0, most);
}

/** One request of the Scenes chosen from the index: kept as a day's are. */
async function chooseStep(host: Host, token: string, days: string[], choose: Choosing, now: number): Promise<TaskStep> {
  const oldest = days.at(-1)!;
  const from = choose.from > oldest ? choose.from : oldest;
  const upTo = choose.upTo ?? isoDay(now);
  const [single, ...singles] = choose.alone ?? [];
  const ids = single !== undefined ? [single] : await chosenNext(host, { ...choose, from, upTo });
  /** Unless they were asked to be chosen anew meanwhile. */
  const goOn = (next: Choosing | undefined) => windowKept.change(host.kv, WINDOW_KEY, (had) => (JSON.stringify(had.choose) === JSON.stringify(choose) ? { ...had, choose: next } : null));
  const doing = "Importing ThePornDB's Scenes of the days to import from the Scene index";
  if (ids.length === 0) {
    await goOn(undefined);
    return { done: false, progress: `${doing}: every one is imported.`, continueInMs: 0 };
  }
  let next: Choosing;
  try {
    const got = await askScenes(host, thePornDBFor(host, token), ids.map(thePornDBUuidOf), now);
    const { alone: _, most, ...rest } = choose;
    const left = singles.length > 0 ? { alone: singles } : {};
    // The reader of the changes asks for it again a day later (`index-changes.ts`).
    if (got === "out") next = { ...rest, ...left, ...(most ? { most } : {}), skip: [...choose.skip, ...ids] };
    else if ("step" in got) return got.step;
    else if ("most" in got) next = { ...choose, most: got.most };
    else {
      const directory = siteDirectory(host);
      const scenes: StashScene[] = [];
      for (const s of got.found) scenes.push(sceneFromGraph(s, (s.studio && (await directory(s.studio)))?.above ?? null));
      await indexDropped(host, "theporndb", got.gone.map(thePornDbId));
      // Their rows as they are now, or one whose date changed would be chosen again and again.
      await indexThePornDBScenes(host, scenes, now);
      await keepChanged(host, scenes, now);
      const later = scenes.map((s) => s.release_date ?? "").filter((d) => single === undefined && d >= from && d <= upTo).sort()[0] ?? upTo;
      const failed = got.failed.map(thePornDbId);
      next = { ...rest, ...left, ...(failed.length > 0 ? { alone: failed } : {}), upTo: later, skip: [...(later === upTo ? choose.skip : []), ...ids], ...(most && most * 2 < GRAPH_SCENES ? { most: most * 2 } : {}) };
    }
  } catch (caught) {
    const later = refused(caught, doing);
    if (later) return later;
    throw caught;
  }
  await goOn(next);
  return { done: false, progress: `${doing}: back to ${next.upTo ?? upTo}.`, continueInMs: await untilNextTurn(host.kv) };
}

/** What the pages of a day under way or ended leave in the window. */
interface DayWalked {
  day: string;
  first: boolean;
  widening: boolean;
  /** Where its walk goes next, null at its end; how many it kept; and the lists the Owner keeps. */
  next: DayPlace | null;
  kept: number;
  lists: ThePornDBList[];
}

/** The window after a page of a day, from what it is now (`had`) and what it was as the step began. */
function afterPage(had: Window, state: Window, days: string[], { day, first, widening, next: at, kept, lists }: DayWalked, onward: string | null, now: number): Window {
  const ended = at === null;
  const next: Window = { ...had, walked: had.walked.filter((d) => days.includes(d)) };
  if (kept > 0) next.total = (had.total ?? 0) + kept;
  const again = againKept(had.again, now);
  if (first) {
    next.kept = (day === state.day ? state.kept : 0) + kept;
    Object.assign(next, { day: undefined, list: undefined, page: undefined, onward: onward ?? undefined });
    if (!ended) Object.assign(next, { day, page: at.page, ...(at.list !== "scenes" ? { list: at.list } : {}) });
    else if (day === onward) next.onward = undefined;
    else {
      if (!next.walked.includes(day)) next.walked.push(day);
      if (besideIndex(lists).length > 0 && ageOf(day, now) < LAST_AGE) again[day] = firstAgain(day, now);
    }
  } else {
    next.rewalk = ended ? undefined : { day, page: at.page, kept: (day === state.rewalk?.day ? state.rewalk.kept : 0) + kept, ...(at.list !== "scenes" ? { list: at.list } : {}) };
    if (ended && !widening) again[day] = { ...firstAgain(day, now), times: (again[day]?.times ?? 0) + 1 };
  }
  // Run now steps beside the sync: asked meanwhile to walk the days again, this step's day too.
  if (had.asks !== state.asks) {
    Object.assign(next, { rewalk: undefined, widened: { ...had.widened, ...(first && ended && day !== onward ? { [day]: lists } : {}) } });
    if (first && !ended) Object.assign(next, { day: undefined, list: undefined, page: undefined, kept: 0 });
  } else {
    next.widened = Object.fromEntries(Object.entries(had.widened ?? {}).filter(([d]) => days.includes(d) && !(widening && d === day && ended)));
  }
  next.heldToo = (had.heldToo ?? []).filter((d) => d in next.widened!);
  next.again = again;
  for (const key of ["widened", "again"] as const) if (Object.keys(next[key]!).length === 0) delete next[key];
  if (next.heldToo.length === 0) delete next.heldToo;
  return next;
}

/**
 * One step: the next of the Scenes chosen from the Scene index; else the next page of the newest day not walked yet, its Scenes kept; with every day walked,
 * the next page of the newest day to walk again, only the Scenes not held yet kept.
 */
async function windowStep(host: Host, now: number): Promise<TaskStep> {
  const token = await readThePornDBKey(host);
  if (token) await takeUp(host, now);
  const { due, widened, dueAgain, days, state, left: leftOutPages, onward } = await daysToWalk(host, now);
  const retries = dueLeftOut(leftOutPages, now);
  const choose = days.length > 0 ? state.choose : undefined;
  if (!token || (!choose && due.length + widened.length + dueAgain.length + retries.length === 0)) return { done: true, progress: "No new releases to import from ThePornDB." };
  if (await stashDbKeyRemoved(host)) return { done: true, progress: `Importing ThePornDB's new releases waits: ${KEY_REMOVED_TEXT}.` };
  // What ThePornDB changes from here on is followed, so nothing read now is read again.
  if ((await readThePornDBIndex(host)).changedFrom === undefined) await begin(host, now);
  if (choose) return chooseStep(host, token, days, choose, now);
  const creatorSites = await readCreatorSites(host);
  // What was left out of days no longer imported is forgotten.
  const imported = (id: string) => days.length > 0 && (id.split("/")[1]! >= days.at(-1)! || id.split("/")[1]! in (state.again ?? {}));
  if (leftOutPages.some((e) => !imported(e.id))) await noLongerLeftOut(host.kv, "window", (id) => !imported(id));
  const retry = retries.find((e) => e.again && imported(e.id));
  if (retry) return retryPage(host, token, retry, now);
  if (due.length + widened.length + dueAgain.length === 0) return { done: true, progress: "No new releases to import from ThePornDB." };
  const first = due.length > 0;
  const widening = !first && widened.length > 0;
  const under: Pick<Window, "day" | "list" | "page"> = first ? state : (state.rewalk ?? {});
  const ofDays = first ? due : widening ? widened : dueAgain;
  const kept = await listsKept(host);
  const dayNext = under.day && ofDays.includes(under.day) ? under.day : ofDays[0]!;
  const toWiden = widening ? kept.filter((l) => state.widened![dayNext]!.includes(l)) : [];
  // The index has the Scenes added to a day walked, and a title is on its own day alone.
  const lists: ThePornDBList[] = first ? (dayNext === onward ? ["scenes"] : kept) : toWiden.length > 0 ? toWiden : besideIndex(kept);
  const resumed = resumeAt(under, ofDays, lists);
  const { day } = resumed;
  const at: DayPlace = day === onward ? { ...resumed.at, onward: true } : resumed.at;
  const doing = `Importing ThePornDB's releases of ${day}${at.onward ? " on" : first ? "" : " again"}`;
  const walked = await walkDayPage(host, token, day, at, lists, now, doing, (caught) => {
    const tpdb = thePornDBFor(host, token);
    const what = `ThePornDB's releases of ${day}`;
    return leaveOutPage(
      host,
      "window",
      { page: { id: pageId(day, at), what: `page ${at.page} of ${what}`, again: { day, ...at } }, whole: { id: restId(day), what } },
      caught,
      now,
      () => answersList(tpdb, `/${at.list}`, { date: day, page: at.page + 1, per_page: PER_PAGE }),
      () => answersList(tpdb, `/${at.list}`, { date: otherDay(day) }),
    );
  }, !first && !(widening && state.heldToo?.includes(day)), creatorSites);
  if (walked === "rests") return { done: false, progress: `ThePornDB fails on its releases of ${day}: tried again in a day.`, continueInMs: await untilNextTurn(host.kv) };
  if ("refused" in walked) return walked.refused;
  if (leftOutPages.some((e) => e.id === restId(day))) await noLongerLeftOut(host.kv, "window", restId(day));
  const ended = walked.next === null;
  // Before the window says the day is over: read again, it says the same.
  if (ended && day === onward) await changeThePornDBIndex(host, (index) => ({ ...index, from: day }));
  await windowKept.change(host.kv, WINDOW_KEY, (had) => afterPage(had, state, days, { day, first, widening, next: walked.next, kept: walked.kept, lists: kept }, onward, now));
  if ((state.total ?? 0) + walked.kept > 0) await noteSetup(host, "newScenesKept", now);
  const dayKept = ((first ? day === state.day && state.kept : day === state.rewalk?.day && state.rewalk.kept) || 0) + walked.kept;
  const said = first ? `Kept ${n(dayKept)} of ThePornDB's releases of ${day}` : `Kept ${n(dayKept)} more of ThePornDB's releases of ${day}, walked again`;
  const left = due.length + widened.length + dueAgain.length - (ended ? 1 : 0);
  if (left === 0) return { done: true, progress: `${said}; done.` };
  return { done: false, progress: `${said}; ${n(left)} ${left === 1 ? "day" : "days"} to import.`, continueInMs: await untilNextTurn(host.kv) };
}

/**
 * The window's progress as set-up's facts take it (`SetupFacts`): `newScenes` as the Status page and
 * the set-up wizard show it, "3 of 7 days, 1,234 Scenes kept", and "; 2 days checked again" once any
 * day of the last `LAST_AGE` was, null while it is off; `newScenesDone` once every day was walked.
 * The days counted are those in the window now.
 */
export async function windowProgress(host: Host, now: number): Promise<{ newScenes: string | null; newScenesDone?: boolean }> {
  const { days, state } = await daysToWalk(host, now);
  if (days.length === 0) return { newScenes: null };
  const walked = days.filter((d) => state.walked.includes(d)).length;
  const kept = state.total ?? 0;
  const again = Object.entries(state.again ?? {}).filter(([d, a]) => (a.times ?? 0) > 0 && ageOf(d, now) <= LAST_AGE).length;
  const said = `${n(walked)} of ${n(days.length)} ${days.length === 1 ? "day" : "days"}, ${n(kept)} ${kept === 1 ? "Scene" : "Scenes"} kept`;
  return { newScenes: again > 0 ? `${said}; ${n(again)} ${again === 1 ? "day" : "days"} checked again` : said, newScenesDone: walked === days.length };
}

/**
 * The level of the days to import while one is left to page through; null when none is. On a ThePornDB-only install, level 1 while the
 * window is not yet walked back to its oldest day (the days Start importing begins, or those the Owner added),
 * as StashDB's first import is; level 3 always
 * with StashDB's key too, whose import comes first there. The walk into the Scene index goes beside them at the same level (`index-task.ts`).
 */
export async function importLevel(host: Host, now: number): Promise<Level | null> {
  if (!(await readThePornDBKey(host)) || (await stashDbKeyRemoved(host))) return null;
  const { due, days } = await daysToWalk(host, now);
  if (due.length === 0) return null;
  return due.includes(days.at(-1)!) && (await thePornDBAlone(host)) ? FIRST : QUEUE;
}

async function windowLevel(host: Host, now: number): Promise<Level | null> {
  if (!(await readThePornDBKey(host)) || (await stashDbKeyRemoved(host))) return null;
  await takeUp(host, now);
  const level = await importLevel(host, now);
  if (level !== null) return level;
  const { widened, dueAgain, days, left, state } = await daysToWalk(host, now);
  return (days.length > 0 && state.choose) || widened.length + dueAgain.length + dueLeftOut(left, now).length > 0 ? QUEUE : null;
}

const windowWanted = async (host: Host, now: number): Promise<boolean> => (await windowLevel(host, now)) !== null;

/**
 * The window as a task of Background work: with ThePornDB alone, level 1 until it is walked back to
 * its oldest day, so Run now carries the press to the week's end and it goes ahead of upkeep; then, and
 * with StashDB's key too, a long queue (level 3).
 */
export const thePornDBWideningTask: Task = {
  id: "theporndb-new-releases",
  name: "New Scenes from ThePornDB",
  does: "Imports ThePornDB's days to import, the newest first",
  sources: ["theporndb"],
  periodMs: QUEUE_PERIOD_MS,
  wanted: windowLevel,
  step: (host, now) => windowStep(host, now).catch(stopped("Importing new Scenes from ThePornDB")),
  runNow: windowWanted,
};
