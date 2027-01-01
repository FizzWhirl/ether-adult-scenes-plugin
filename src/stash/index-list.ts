// A Scene list answered from the Scene index (docs/scene-index/spec.md, "A list"): any filter, search
// and sort, over every Scene it holds, whether Ether holds it or not.
//
// - **Its question** (`questionOf`): the plan's queries as **parts**, one list after another, each with
//   its count. Most lists are one part; Trending is its Scenes in its own order; a sort by the Viewer's
//   rating is the rated Scenes, then the rest.
//   What to import is asked of the rows as the list is (`rows-listed.ts`).
// - **A page** (`Reading.fill`) is the index's ids from a place on. Those Ether holds are read through the Viewer's own request,
//   so a Rule hides what it hides; the others are fetched by id (`lookups/by-id.ts`). One hidden, or gone at its source, is **passed over**
//   and the page goes on until it is full.
// - **A Scene Ether does not hold is shown as its source gives it and not written** (`Reading.keep`), as a write takes longer than all else an
//   answer does. It is kept for the next that ask (`lookups/listed-scenes.ts`), and held once an app opens it or asks for its picture or its file, or
//   Background work has kept it, which does so for every list but a random one. This is for an app that shows what it is given (`showsUnheld`)
//   and a Viewer who sees every Scene Ether holds (`seesEveryScene`). For any other each is written first and then read as the Viewer.
// - **A Viewer whose Rules hide most Scenes** (Ether tells a plugin nothing of one) makes a page take more than one answer's time.
//   It is then not found yet (`PageNotFoundYet`), page 1 too, and the next ask goes on from where it had got (`Scroll.part`).
//   Once `MOST_HIDDEN` were fetched in vain the list goes on with the Scenes held alone (`heldRest`). A hidden Scene is not noted as
//   looked up, so it leaves Ether with the next removals (`noteShown`).
// - **A scroll** (`Scroll`, one KV record a list) is what makes the pages one list: page 1 notes the state of
//   the index it was cut from (`mark`), the question and the count, and every later page asks the same of the same. A page
//   starts at its number times its size, and as many places on as were passed over before it: that number is
//   noted only where it changes, so a scroll is a few bytes a page. An app may ask for any page again.
// - **A source that is down or too slow** leaves its Scenes `owed`: the page goes on, at most `LOOK_ON`
//   places, for Scenes held, and the next pages show the owed ones first, once their source answers.
//   Page 1 shows what it has, and with nothing to show it is not found yet, as a later page that is not full is:
//   StashFlow ends a scroll at a short page, but asks one that failed again. Kodi pages by the count and gets it short.
// - **What the index may lack of the list** (`besideIndex`: a source's walk not finished, creator sites'
//   Scenes) is left to Background work by a first page the index fills, and by a random one that has any. Another it does not fill asks the sources and waits
//   (`filledLive`), and is then cut from the index as it is after, less the Scenes the pages before showed: a scroll
//   shows no Scene twice, nor passes one over. One that belongs further up comes first on the next page.
//
// The Scenes of the page after are left for Background work to fetch ahead (`lookups/fetch-ahead.ts`).
//
// **A piecemeal list** (`IndexedList.piecemeal`, the plugin's screen in Vela) has 4 s an answer, and an app that goes on for as long as it is told there is
// more. So a page that is not full is shown as it is and the next begins where it ended; only one with nothing to show is not found yet.
//
// **A random list** keeps its scrolls under one key whatever its seed (`Scroll.sort`), as StashFlow asks with another each time it
// is refreshed. Its page 1 begins with Scenes named beforehand (`IndexedList.first`), then goes on in the shuffle without them:
// - under the seed of a list opened within the hour, that list's page 1, less what the list no longer has: the shuffle is over places in the
//   index, and writing the Scenes fetched moves them. The pages after may come in another order;
// - then the Scenes fetched ahead for the list before and not shown (`Scroll.ahead`). They are each used once, and were drawn at random themselves.
//   Such a page 1 asks no source, and has the next page fetched ahead in its place, so the list after it opens as fast.

import { heldSceneIds } from "../catalogue/held-item.ts";
import { saidHeld } from "../catalogue/index-held.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { CATALOGUE_SOURCES } from "../catalogue/source.ts";
import type { Host, KindBrowseQuery } from "../host.ts";
import { inGroups } from "../http-many.ts";
import { sceneIndex, type IndexView } from "../index/scene-index.ts";
import { instanceMemory } from "../instance-memory.ts";
import { LOCAL_SCENE_FIELD } from "../local/scenes.ts";
import { behind } from "../javstash/english.ts";
import { roomInMinute } from "../javstash/minute.ts";
import type { ListOf } from "../javstash/stretch.ts";
import { type English, titlesOf } from "../javstash/names.ts";
import { fetchToKeep, itemsOfListed, keepEnglish, keepFetched } from "../lookups/by-id.ts";
import { fetchAhead } from "../lookups/fetch-ahead.ts";
import { keepListed, listedScenes } from "../lookups/listed-scenes.ts";
import { besideIndex, type BesideIndex } from "../lookups/found-scenes.ts";
import type { Known, SearchWords } from "../lookups/lookups.ts";
import { viewerAnswerBy, WRITE_MS } from "../lookups/answer-time.ts";
import { sha256Hex } from "../playback/sha256.ts";
import type { SistersAsked, StashDB, StashScene } from "../stashdb/client.ts";
import { readJSON } from "../storage.ts";
import { noteLookedUp } from "../rolling-window/seen.ts";
import { mergedInto } from "../theporndb/merged.ts";
import { forgetLacks } from "./name-reader.ts";
import { noteStudioLogos } from "./directory-rows.ts";
import { hasLocalScenes } from "./groups.ts";
import { PageNotFoundYet } from "./list-places.ts";
import { bothOf } from "./query-both.ts";
import { askOfRows, rowsAsked, type RowsAsked } from "./rows-listed.ts";
import { heldScenes, seesEveryScene, type Item } from "./scene-browse.ts";
import { trendingWord, type FindFilter, type ScenePlan, pageAsked } from "./scenes.ts";
import { javStashLists } from "./source-lists.ts";
import { isoDate } from "./stash-scene.ts";
import { isTitleOf, mayBeTitle, MAX_TITLE_FIRST, type AnsweredBy } from "./title-search.ts";
import { pageIsLate } from "../work/viewer-asking.ts";

/** The most Scenes one page may hold; Stash's `per_page: -1` ("all") is capped here too. */
const MAX_PER_PAGE = 1000;
const PREFIX = "stash/index-list/";
/** Raise it with any change to how a list is ordered: a scroll begun before, whose places are of the order it had, is then not gone on with. */
const ORDERED = 3;
/** When each list was last begun: the longest ago go first. */
const LISTS = "stash/index-lists";
const MOST_LISTS = 64;
/** How often an instance looks for lists the record does not name: Ether looks at every key the plugin has for it. */
const SWEEP_MS = 3_600_000;
const swept = instanceMemory(() => ({ at: 0 }));
/** A list's scrolls kept: page 1 asked again while an app scrolls on begins another. */
const MOST_SCROLLS = 2;
/** The same of a random list, whose seeds share them. */
const MOST_SEEDS = 8;
/** How long a random list's page 1 is the same under one seed. */
const SAME_PAGE_MS = 3_600_000;
/** What a Scene that is shown and not written takes, about. */
const SHOW_MS = 8;
/** Kept back from the answer's end for the Scenes' details and the record. */
const REST_MS = 1_500;
/** The same of a piecemeal list, whose answer has ids alone. */
const PIECE_REST_MS = 500;
/** Pages after this one that a piecemeal list leaves to Background work. */
const PIECES_AHEAD = 3;
/** Places a page looks on for Scenes held while a source does not answer. */
const LOOK_ON = 1_000;
/** Scenes shown at most of a list that is cut anew as a source gives more of it: they are named in the question. Past them the list goes on as it was. */
const MOST_SHOWN = 5_000;
/** Asks for a page not found yet as no source answered, or not for its next Scene, before the list goes on with what there is. */
const MOST_STALLS = 2;
/** Places read at once, past a page's first. */
const MOST_AT_ONCE = 200;
/** A first page of this many or fewer is an app asking for any Scene (StashFlow's Random Scene button asks for two): one is an answer. */
const ANY_SCENE = 2;
/**
 * StashFlow's page of a Scene asks for a random strip of each Performer and the Studio, this many Scenes each, all at once and together with the
 * video. Ether gives an app three of this plugin at a time, and the player waits 5 s for its turn: so a strip has `STRIP_SHOWN`, which take half as long.
 */
const STRIP_ASKED = 24;
const STRIP_SHOWN = 12;
/** Scenes of a late strip looked through for some to show. */
const STRIP_LOOKED = 200;
/** What a strip shows whose turn comes late (`pageIsLate`), as with a cast of many: those of its first Scenes that no source is to be asked for. None when it is not late, or there are none. */
async function stripInHaste({ host }: IndexedList, reading: Reading, question: Question): Promise<string[]> {
  if (!(await pageIsLate(host))) return [];
  const ids = await reading.ids(question, 0, STRIP_LOOKED);
  const held = new Set((await heldScenes(host, ids)).map((item) => item.id));
  // Where each is written before it is shown, those a list showed are no quicker.
  const atHand = held.size < STRIP_SHOWN && (await reading.showsUnheld()) ? new Set([...held, ...(await listedScenes(host, ids.filter((id) => !held.has(id)))).keys()]) : held;
  return ids.filter((id) => atHand.has(id)).slice(0, STRIP_SHOWN);
}
/** Scenes fetched one after another and none shown, after which a list goes on with the Scenes held alone (`heldRest`). */
const MOST_HIDDEN = 1_000;
/** The same for a Viewer another list ended so for lately, until a list shows them one it fetched; and of a piecemeal list, whose answers have time for few. */
const FEW_HIDDEN = 100;
/** The Viewers a list went on so for, and when. */
const NARROW = "stash/narrow-viewers";
/** The Scenes given up on: they failed while their source answered for others, ask after ask. No page waits for them again for `FAILING_MS`, though each asks for those it is owed. */
const FAILING = "scene-index/failing";
const FAILING_MS = 10 * 60_000;
const MOST_FAILING = 200;
const NARROW_MS = 24 * 3_600_000;
/** Scenes left for Background work to fetch ahead of a list that shows few, at most. */
const MOST_AHEAD = 500;
/** Scenes a search's words find best, looked at for the one whose title they are: the index keeps no titles. */
const TITLES_READ = 10;

/** One list of a question: set Scenes, or a query, `any` one of these asked of each row besides (`RowsAsked`). */
type Part = { ids: string[] } | { query: KindBrowseQuery; any: KindBrowseQuery[]; count: number; random?: number };

/** Whose rows, and for which genders. */
type Rows = Omit<RowsAsked, "any">;

interface Question extends Rows {
  parts: Part[];
  count: number;
  answeredBy: AnsweredBy;
  /** A search listing the Scenes of the words as typed, so those a source finds by them come into it. */
  asTyped?: true;
  /** From a place on it has the Scenes held alone (`heldRest`). */
  heldRest?: true;
}

/** The Scenes a scroll fetched that a Rule hid: how many since the last one shown, and whether any was. */
interface Run {
  hidden: number;
  shows?: true;
}

/** How far a page not found yet has got; its next ask goes on from there. */
interface Progress extends Run {
  /** It stopped at a Scene whose source answered for others of the page: how many asks in a row got no further since. */
  stalls?: number;
  /** Those that did not come at those asks. */
  failed?: string[];
  /** Its Scenes so far. */
  shown: string[];
  /** The place it goes on at, and what is `owed` before it. */
  end: number;
  owed: string[];
}

const countOf = (parts: Part[]): number => parts.reduce((n, p) => n + ("ids" in p ? p.ids.length : p.count), 0);

interface Scroll extends Question {
  /** The state of the index its pages are cut from. */
  mark: string;
  /** The furthest page shown. */
  last: number;
  /** From a page on, how many places its start is past its number times its size. */
  shifts: [page: number, places: number][];
  /** Places passed whose source did not answer. */
  owed: string[];
  /** A source asked beside the index had more for the list at the last page it was asked for: how many it seems to have, 0 when that is not known. */
  expects?: number;
  /** A source was asked beside the index as it began, so the index may have more of the list since. */
  grows?: true;
  /** Asks in a row for the page after `last` that no source answered. */
  stalls?: number;
  /** Of the pages up to `last`. */
  run?: Run;
  /** The page after `last`, not found yet. */
  part?: Progress;
  /** Of a random list: its sort as asked, seed and all. */
  sort?: string;
  /** Of a random list: page 1 as it was shown, and when it was first. */
  opened?: { at: number; ids: string[] };
  /** Of a random list: the Scenes after `last`, left to Background work to fetch ahead. */
  ahead?: string[];
}

interface IndexedList {
  host: Host;
  filter: FindFilter;
  criteria: Record<string, unknown>;
  /** Who asks, as Ether's Rules narrow a list by them. */
  viewer: string | null;
  /** The list as `sceneQuery` plans it, with this sort and page. */
  plan(view: IndexView, filter: FindFilter): Promise<ScenePlan>;
  /** The Scenes the Viewer touched. */
  touched(): Promise<string[]>;
  answerBy?: number;
  stashdb?: StashDB;
  /** The app takes a page that is not full for what it is (Kodi). */
  shortPages?: boolean;
  /**
   * The app shows what it is given, so a Viewer no Rule hides anything from is shown the Scenes Ether does not hold as their source gives them, and the answer
   * waits for no write (`lookups/listed-scenes.ts`). Background work keeps them after, but for a random list's, which is another each time.
   */
  showsUnheld?: boolean;
  /** Scenes a random list begins with, those of them it lists. */
  first?: string[];
  /** The app is told whether there is more (`IndexedPage.more`), and takes a page that is not full. */
  piecemeal?: Piecemeal;
}

export interface Piecemeal {
  /** Which rows it is of, others than a Stash app's lists (`rowsInVela`), and their name: its scrolls are its own. */
  of: string;
  rows: typeof rowsAsked;
  /** The most Scenes to ask of StashDB in one request (`lookups/by-id.ts`). */
  atOnce: number;
}

/** A list an app scrolls through. */
interface ScrolledList extends IndexedList {
  /** The search's words, for what a source finds by them. */
  words: SearchWords;
}

export interface IndexedPage {
  count: number;
  items: Item[];
  answeredBy: AnsweredBy;
  /** Of a piecemeal list: another page may have Scenes. */
  more?: boolean;
  /** Some before the page's end are not shown to this Viewer, though the count has them. */
  hides?: boolean;
  /** Of a first page asked for alone: Scenes that belong in it did not come yet. */
  waits?: boolean;
}

/** Newest first; not "trending" or a Group, lists in their own order whatever is asked. */
const isNewestFirst = ({ q, sort, direction }: FindFilter, { groups, movies }: Record<string, unknown>): boolean =>
  direction !== "ASC" && (sort === "date" || !sort) && !trendingWord(q ?? "").trending && !groups && !movies;

/**
 * The seed of a Stash random sort: `random_123` → 123. Plain `random` has one for each hour, so an
 * app that pages through it meets the same order; but a first page of one Scene is an app asking for
 * any Scene (StashFlow's Random Scene button, which asks up to three times for one that is not the
 * Scene open), so each such ask has a seed of its own.
 */
function listSeed(filter: FindFilter, page: { page: number; perPage: number }, now = Date.now()): number | null {
  const sort = randomSort(filter);
  if (!sort) return null;
  const m = /^random_(\d+)$/.exec(sort);
  if (m) return Number(m[1]) % 2 ** 32;
  return page.page === 1 && page.perPage === 1 ? Math.floor(Math.random() * 2 ** 32) : Math.floor(now / 3_600_000);
}

/** The count an app is shown while a source still has Scenes for the list: what it seems to find when that is known, and one more than shown at least, as an app that pages by the count would stop. A page that is not full ends the list there. */
function countWhileAdding(count: number, shown: number, found: number, page: number, size: number): number {
  return shown === 0 || shown < size ? count : Math.max(count, found, (page - 1) * size + shown + 1);
}

/** A page of the list from the Scene index. */
export async function indexedPage(asked: ScrolledList): Promise<IndexedPage> {
  const { host, filter } = asked;
  const { page, perPage: size } = pageAsked(filter, MAX_PER_PAGE);
  const key = keyOf(asked);
  const sort = randomSort(filter);
  const scrolls = size === 1 && page === 1 ? [] : await scrollsOf(host, key);
  const own = scrolls.filter((s) => s.sort === sort);
  // Page 1 begins a scroll, or goes on where it was not found yet, whatever the seed: StashFlow asks for a random list again under another.
  const begun = page === 1 ? scrolls.find((s) => s.last === 0 && s.part) : (own.find((s) => s.last >= page - 1) ?? own[0]);
  const opens = page === 1 && !begun && sort !== undefined && size > ANY_SCENE;
  const same = opens ? own.find((s) => Date.now() - (s.opened?.at ?? -Infinity) < SAME_PAGE_MS)?.opened : undefined;
  const first = opens ? [...new Set([...(same?.ids ?? []), ...(scrolls[0]?.ahead ?? [])])] : [];
  const list: ScrolledList = { ...asked, first };
  const view = await sceneIndex(host).at(begun?.mark);
  const goesOn = begun?.mark === view.mark ? begun : undefined;
  const reading = readingOf(list, view);
  // Paused for longer than its state is kept: the list as it is now, from the same place on.
  const asIs = goesOn ?? (await questionOf(list, reading, size));
  const isStrip = opens && size === STRIP_ASKED;
  const inHaste = isStrip ? await stripInHaste(list, reading, asIs) : [];
  const question = inHaste.length > 0 ? await withoutShown(reading, asIs, inHaste, size) : asIs;
  // One Scene alone is an app asking for any, or for the count.
  const beside = size > 1 ? await besideIndex(host, filter, list.criteria) : null;
  const scroll: Scroll = { mark: view.mark, ...bare(question), last: begun?.last ?? page, shifts: begun?.shifts ?? [], owed: begun?.owed ?? [], expects: begun?.expects, ...(beside || begun?.grows ? { grows: true as const } : {}), run: begun?.run, sort, opened: begun?.opened };
  const start = Math.max(0, (page - 1) * size + (scroll.shifts.filter(([from]) => from <= page).at(-1)?.[1] ?? 0));
  const place: Place = { page, size: isStrip ? inHaste.length || STRIP_SHOWN : size, start, owed: page > scroll.last ? scroll.owed : [], run: scroll.run ?? { hidden: 0 }, ...(list.shortPages ? { gaps: true as const } : {}) };
  const part = goesOn?.last === page - 1 ? goesOn.part : undefined;
  const cut = await cutPage(list, { question, reading, mark: view.mark }, place, part);
  // A random list with some Scenes, a strip on a Scene's page mostly, keeps nobody waiting for more: they are in the next one.
  const leftToLater = sort !== undefined && page === 1 && cut.items.length > 0;
  if (beside && page === 1 && !part && (cut.items.length === size || cut.unfinished || leftToLater)) await beside.later();
  // A page that ends with the index's last Scene of the list is asked for as one it does not fill: the count then says there are more.
  // Newest first, each new page of a list a source goes on giving is asked for too: what it gives belongs among the Scenes the index has.
  const isNew = page > 1 && page > (begun?.last ?? 0);
  const inPlace = isNew && scroll.expects !== undefined && isNewestFirst(filter, list.criteria);
  const live = scroll.grows && !cut.question.heldRest && (cut.items.length < size || cut.end >= cut.question.count || inPlace) && !cut.unfinished && !leftToLater ? await filledLive(list, beside, cut, place) : null;
  const { items, end, owed, unfinished, question: shown, mark, run } = live ?? cut;
  const expects = live ? live.more && (live.more.found ?? 0) : (scroll.expects ?? (scroll.grows && leftToLater ? 0 : undefined));
  const passedOver = end - start - items.length;
  await noteShown(host, [cut.reading, ...(live ? [live.reading] : [])], passedOver > 0 || start > (page - 1) * size || list.piecemeal ? items : []);
  /** The Scenes after this page's: a list that shows few of what it goes through needs as many more. */
  const after = (need: number) => (live ?? cut).reading.ids(shown, end, Math.max(need, Math.min(MOST_AHEAD, Math.ceil((need * (end - start)) / Math.max(1, items.length)))));
  const { stopped, resume, atGap, failed } = live ?? cut;
  const { piecemeal } = list;
  const hides = end - (page - 1) * size - owed.length > items.length;
  /** Leaves to Background work the `need` Scenes the next answer begins with, those that did not come and then the ones after; and those that failed, by themselves. When some are hidden the page that shows them notes them (`noteShown`). */
  const leave = async (need: number, goesOn: boolean) => {
    const apart = new Set(failed);
    const due = owed.filter((id) => !apart.has(id)).slice(0, need);
    const next = goesOn && due.length < need ? (await after(need + failed.length)).filter((id) => !apart.has(id)) : [];
    await fetchAhead(host, key, [...new Set([...due, ...next, ...failed])], { hides: hides || piecemeal !== undefined, apart: failed });
  };
  /** The list is through, but for Scenes that did not come when each was asked for alone. That is not said of one whose source has no room now. */
  const isOver = piecemeal?.atOnce === 1 && unfinished && !atGap && end >= shown.count && owed.every((id) => failed.includes(id)) && !(await hasNoRoom(host, owed));
  if (unfinished && size > 1 && !list.shortPages && (piecemeal ? items.length === 0 && !isOver : page > 1 || items.length === 0 || (stopped && size > ANY_SCENE))) {
    const further = resume.end > (part?.end ?? start) || resume.shown.length > (part?.shown.length ?? 0) || resume.owed.length < (part?.owed ?? place.owed).length;
    const before = part?.stalls ?? 0;
    // Once some were given up on, the page waits for no others.
    const stalls = before >= MOST_STALLS ? before : atGap ? (further ? 0 : before + (piecemeal && (await hasNoRoom(host, failed)) ? 0 : 1)) : undefined;
    const so = stalls === undefined ? resume : { ...resume, stalls, failed };
    if ((further || atGap) && page > (begun?.last ?? 0)) await keepScroll(host, key, { ...scroll, ...bare(shown), mark, last: page - 1, expects, part: so }, begun);
    await leave(size - resume.shown.length, (stopped || piecemeal !== undefined) && !shown.heldRest);
    throw new PageNotFoundYet(further ? "further" : atGap ? "gap" : undefined);
  }
  if (live?.stalled && begun && page > begun.last && (begun.stalls ?? 0) < MOST_STALLS) {
    await keepScroll(host, key, { ...begun, stalls: (begun.stalls ?? 0) + 1 }, begun);
    throw new PageNotFoundYet();
  }
  const isRandom = shown.parts.some((p) => !("ids" in p) && p.random !== undefined);
  const [part1] = shown.parts;
  // Not after page 1, which few go past: but for one shown from what was fetched ahead, which asked for nothing itself.
  const isGiven = first.length > 0 && isRandom && part1 !== undefined && "ids" in part1 && end <= part1.ids.length;
  const goesOnAhead = piecemeal ? !shown.heldRest : items.length === size && !shown.heldRest && (page > 1 || passedOver >= size || isGiven);
  const ahead = goesOnAhead ? await after(size) : [];
  // A page asked again changes nothing for those after it.
  if (!begun || page > begun.last) {
    const shift = end - page * size;
    const shifts = scroll.shifts.filter(([from]) => from <= page);
    if (shift !== (shifts.at(-1)?.[1] ?? 0)) shifts.push([page + 1, shift]);
    const ofRandom = !isRandom ? {} : { ahead, ...(page === 1 ? { opened: { at: same?.at ?? Date.now(), ids: items.map((i) => i.id) } } : {}) };
    // The next page of a piecemeal list begins at the Scene that did not come, and waits for it no longer than this one would have.
    const waits = piecemeal && atGap ? { part: { shown: [], end, owed, ...run, stalls: 0, failed } } : {};
    // Vela asks for the first page again each time its screen is opened: the pages it goes on from are of the scroll before.
    const again = piecemeal && page === 1 ? scrolls.find((s) => s.last === 1) : undefined;
    if (size > 1) await keepScroll(host, key, { ...scroll, ...bare(shown), mark, last: page, shifts, owed, expects, run, ...waits, ...ofRandom }, begun ?? again);
  }
  // Those shown and not written: a strip on a Scene's page has others each time it is opened, so they are not worth a write each.
  if (!isRandom && size > 1) await fetchAhead(host, `${key}/${page}`, [cut.reading, ...(live ? [live.reading] : [])].flatMap((r) => r.unkept(items)));
  await leave(piecemeal ? PIECES_AHEAD * size : size, goesOnAhead || ((atGap || failed.length > 0) && !shown.heldRest));
  const { count, answeredBy } = shown;
  const found = { count: expects === undefined ? count : countWhileAdding(count, items.length, expects, page, size), items, answeredBy };
  if (!piecemeal) return found;
  // A source asked beside the index may have more past its last Scene.
  const sourceHasMore = live ? live.more !== undefined && !live.stalled : scroll.grows === true && !shown.heldRest;
  const more = (unfinished && !isOver) || end < count || (owed.length > 0 && !isOver) || ((items.length === size || live !== null) && sourceHasMore);
  return { ...found, more, hides };
}

/** Whether JAVStash was asked as often as it allows in a minute, for a Scene of its among these: that they did not come says nothing of them. */
const hasNoRoom = async (host: Host, ids: string[]): Promise<boolean> => ids.some((id) => sourceOfId(id) === "javstash") && (await roomInMinute(host.kv, Date.now())) === 0;

/**
 * The first Scenes of the list, for what asks for no page after: one Scene pasted, Vela's search, and a row of the plugin's screen there. As the index has them now: no source
 * is asked for more of the list, no scroll is begun and nothing after them is fetched ahead. Its `count` is the index's, those a Rule hides among them.
 */
export async function firstPage(list: IndexedList): Promise<IndexedPage> {
  const { perPage: size } = pageAsked(list.filter, MAX_PER_PAGE);
  const view = await sceneIndex(list.host).at();
  const reading = readingOf(list, view);
  const question = await questionOf(list, reading, size);
  const { items, end, unfinished, owed, failed, question: shown } = await cutPage(list, { question, reading, mark: view.mark }, { page: 1, size, start: 0, owed: [], run: { hidden: 0 }, gaps: true });
  await noteShown(list.host, [reading], items);
  // Those that did not come: the next ask finds them, and notes those it shows.
  await fetchAhead(list.host, keyOf(list), owed.slice(0, size), { hides: true, apart: failed });
  if (unfinished && items.length === 0 && !list.shortPages) throw new PageNotFoundYet();
  // Not one given up on: whoever waits for the rest would wait on.
  const waits = owed.some((id) => !failed.includes(id)) || (items.length < size && end < shown.count);
  return { count: shown.count, items, answeredBy: shown.answeredBy, ...(waits ? { waits } : {}) };
}

/**
 * A stretch of the list's ids, of these `rows` alone, and how many it has in all: nothing is fetched, kept or noted, so the Scenes held are to be
 * asked for in `rows`, or the others fetched after. A Scene whose title is typed is not put first, as that one may have to be fetched.
 */
export async function listedIds(list: IndexedList, rows: RowsAsked, offset: number, limit: number): Promise<{ ids: string[]; count: number }> {
  const reading = readingOf(list, await sceneIndex(list.host).at());
  const question = await questionOf(list, reading, limit, { titled: false, rows });
  return { ids: await reading.ids(question, offset, limit), count: question.count };
}

/** The page's Scenes; past `MOST_HIDDEN` fetched in vain, those held alone from there on. */
async function cutPage(list: IndexedList, from: Pick<Cut, "question" | "reading" | "mark">, place: Place, part?: Progress): Promise<Cut> {
  const { question, reading } = from;
  const filled = await reading.fill(question, place, part);
  if (!filled.narrow) return { ...from, ...filled };
  if (!list.piecemeal) await noteNarrow(list.host, list.viewer);
  const rest = await heldRest(list, reading, question, filled.reached.end, place.size);
  return { ...from, question: rest, ...(await reading.fill(rest, place, filled.reached)) };
}

/** The list less the Scenes not held, from a place on: a Rule may hide every one that Ether does not hold (one that shows Available Scenes alone does). */
async function heldRest(list: IndexedList, reading: Reading, question: Question, end: number, size: number): Promise<Question> {
  const held = await questionOf(list, reading, size, { titled: false, heldAlone: true });
  return { ...(await withoutShown(reading, held, await reading.ids(question, 0, end), size)), answeredBy: question.answeredBy, heldRest: true };
}

/** Notes as looked up the Scenes fetched for this answer that the Viewer may see, and those `shown`. One a Rule hides is not, so it leaves Ether with the next removals. */
const noteShown = (host: Host, readings: Reading[], shown: Item[]): Promise<void> => noteLookedUp(host, [...readings.flatMap((r) => r.brought()), ...shown.map((i) => i.id)]);

const narrowViewers = async (host: Host): Promise<Record<string, number>> => (await readJSON<Record<string, number>>(host.kv, NARROW, (v) => typeof v === "object" && !Array.isArray(v)).catch(() => null)) ?? {};
const isNarrow = async (host: Host, viewer: string | null): Promise<boolean> => Date.now() - ((await narrowViewers(host))[viewer ?? ""] ?? -Infinity) < NARROW_MS;
/** Best effort: the next list then takes as long to find out. */
async function noteNarrow(host: Host, viewer: string | null): Promise<void> {
  const since = Object.entries(await narrowViewers(host)).filter(([, at]) => Date.now() - at < NARROW_MS);
  await Promise.resolve(host.kv.put(NARROW, JSON.stringify({ ...Object.fromEntries(since), [viewer ?? ""]: Date.now() }))).catch(() => undefined);
}

/** The Scenes given up on lately, and when each last failed. */
const failingScenes = async (kv: Host["kv"]): Promise<Record<string, number>> =>
  Object.fromEntries(Object.entries((await readJSON<Record<string, number>>(kv, FAILING, (v) => typeof v === "object" && !Array.isArray(v)).catch(() => null)) ?? {}).filter(([, at]) => Date.now() - at < FAILING_MS));
/** Best effort: a page then waits for them as at first. */
async function noteFailing(kv: Host["kv"], known: Record<string, number>, ids: string[]): Promise<void> {
  const now = Date.now();
  if (ids.every((id) => now - (known[id] ?? 0) < FAILING_MS / 2)) return;
  const newest = Object.entries({ ...known, ...Object.fromEntries(ids.map((id) => [id, now])) }).sort(([, a], [, b]) => b - a);
  await Promise.resolve(kv.put(FAILING, JSON.stringify(Object.fromEntries(newest.slice(0, MOST_FAILING))))).catch(() => undefined);
}

const readingOf = (list: IndexedList, view: IndexView): Reading => new Reading(list, view, (list.answerBy ?? viewerAnswerBy(undefined, Date.now())) - (list.piecemeal ? PIECE_REST_MS : REST_MS));

/** A question alone, of a scroll or not. */
const bare = ({ parts, listed, count, answeredBy, heldOnly, ownTitles, asTyped, heldRest }: Question): Question => ({ parts, listed, count, answeredBy, heldOnly, ...(ownTitles ? { ownTitles } : {}), ...(asTyped ? { asTyped } : {}), ...(heldRest ? { heldRest } : {}) });

type Filled = Awaited<ReturnType<Reading["fill"]>>;
/** Which page: where it starts, the Scenes `owed` before it, and the `run` they end with. */
interface Place {
  page: number;
  size: number;
  start: number;
  owed: string[];
  run: Run;
  /** Shown with what came, whatever did not: what asks for it takes a page that is not full, or asks for none after it. */
  gaps?: true;
}

/** A page cut from the index, and what of. */
interface Cut extends Filled {
  question: Question;
  reading: Reading;
  mark: string;
}

interface Live extends Cut {
  /** How far the sources are known, when they have more. */
  more?: Known;
  /** A later page is not full, and no source got further for it now. */
  stalled?: boolean;
}

/**
 * A page the index does not fill, once the sources it lacks, if any still does, were asked: the list as the index now has it, less what the
 * pages before `start` showed. Null when nothing changes.
 */
async function filledLive(list: ScrolledList, beside: BesideIndex | null, cut: Cut, place: Place): Promise<Live | null> {
  const { host, filter, criteria } = list;
  const { page, size, start } = place;
  const newest: FindFilter = { ...filter, sort: "date", direction: "DESC" };
  const newestFirst = isNewestFirst(filter, criteria);
  /** The list newest first as it is now. */
  const now = async () => {
    // The words may have been read before a Scene came which is the first with a name.
    forgetLacks(host);
    const reading = readingOf(list, await sceneIndex(host).at());
    return { reading, question: await questionOf({ ...list, filter: newest }, reading, size, { titled: false }) };
  };
  const target = page * size;
  let asTyped = cut.question.asTyped === true;
  const listed = async () => {
    const { question } = await now();
    asTyped = question.asTyped === true;
    return Math.min(question.count, target);
  };
  const grows = () => !filter.q?.trim() || asTyped;
  const asked = await beside?.now(list.answerBy ?? viewerAnswerBy(undefined, Date.now()), {
    async days() {
      const { reading, question } = await now();
      const ids = await reading.ids(question, target - size, size);
      const known = await reading.view.known(ids);
      return ids.map((id) => isoDate(known.get(id)?.released || undefined) ?? "");
    },
    listed,
    short: async () => (await listed()) < target && grows(),
    newestFirst,
    words: list.words,
  });
  // They have nothing to say of this list.
  if (asked && !asked.asked && page === 1) return null;
  if (asked?.grew) forgetLacks(host);
  const more = asked?.alone && (asked.more || asked.unheard) ? asked : undefined;
  const view = await sceneIndex(host).at();
  const out: Live = { ...cut, ...(more ? { more } : {}) };
  if (view.mark !== cut.mark) {
    const reading = readingOf(list, view);
    const question = await questionOf(list, reading, size);
    const shown = page === 1 ? [] : await cut.reading.ids(cut.question, 0, Math.min(start, MOST_SHOWN + 1));
    if (shown.length <= MOST_SHOWN) {
      const rest = shown.length === 0 ? question : await withoutShown(reading, question, shown, size);
      Object.assign(out, { question: rest, reading, mark: view.mark, ...(await reading.fill(rest, place)) });
    }
  }
  // The app would take it for the list's last while they get further.
  if (more && out.items.length < size && !list.shortPages && (grows() || asked?.unreached)) {
    if (more.moved && (page > 1 || (asked?.narrowed && (await mayWaitForFirst(list, out))))) throw new PageNotFoundYet("further");
    out.stalled = page > 1 && !more.moved;
  }
  return out;
}

/** Whether a first page may be said to be not found yet: once, or an app that does not ask again would never see the Scenes there are. */
async function mayWaitForFirst(list: IndexedList, { question, mark }: Cut): Promise<boolean> {
  const { host } = list;
  const key = keyOf(list);
  const sort = randomSort(list.filter);
  const isKept = async () => (await scrollsOf(host, key)).some((s) => s.sort === sort);
  if (await isKept()) return false;
  await keepScroll(host, key, { mark, ...bare(question), last: 0, shifts: [], owed: [], sort });
  // Not kept, it would be said each time.
  return isKept();
}

/** A question after the Scenes the pages before showed, in their places, and further on without them or a StashDB Scene one was Merged into since. */
async function withoutShown(reading: Reading, question: Question, shown: string[], size: number): Promise<Question> {
  const into = await mergedInto(reading.list.host.kv, shown).catch(() => new Map<string, string>());
  const had = new Set([...shown, ...into.values()]);
  const parts: Part[] = [{ ids: shown }];
  for (const part of question.parts) {
    if ("ids" in part) parts.push({ ids: part.ids.filter((id) => !had.has(id)) });
    else parts.push(await reading.part(bothOf(part.query, { excludeFacets: { stashId: [...had] } }), part.any, question, size, part.random));
  }
  return { ...question, parts, count: countOf(parts) };
}

/** Stash's random sort as asked (`random`, `random_123`); undefined for any other. */
const randomSort = ({ sort }: FindFilter): string | undefined => (sort && /^random(_\d+)?$/.test(sort) ? sort : undefined);

/** Where a list's scrolls are kept: a random one's together, whatever the seed. */
const keyOf = ({ viewer, filter, criteria, piecemeal }: IndexedList): string => {
  const { page: _page, ...unpaged } = filter;
  const asked = randomSort(filter) ? { ...unpaged, sort: "random" } : unpaged;
  return `${PREFIX}${sha256Hex(JSON.stringify([ORDERED, viewer, asked, criteria, ...(piecemeal ? [piecemeal.of] : [])])).slice(0, 32)}`;
};

const scrollsOf = async (host: Host, key: string): Promise<Scroll[]> => (await readJSON<Scroll[]>(host.kv, key, (v) => Array.isArray(v)).catch(() => null)) ?? [];

/** The scroll in place of `before`, or as a list's newest. Best effort: a page not noted is asked by its number. */
async function keepScroll(host: Host, key: string, scroll: Scroll, before?: Scroll): Promise<void> {
  try {
    const scrolls = await scrollsOf(host, key);
    const at = before ? scrolls.findIndex((s) => s.mark === before.mark && s.last === before.last && s.sort === before.sort) : -1;
    // What was fetched ahead for the list before is this one's now, or nobody's.
    const others = scrolls.map(({ ahead: _ahead, ...s }) => s);
    const next = at < 0 ? [scroll, ...others].slice(0, scroll.sort ? MOST_SEEDS : MOST_SCROLLS) : scrolls.map((s, i) => (i === at ? scroll : s));
    await host.kv.put(key, JSON.stringify(next));
    if (at >= 0) return;
    const lists = (await readJSON<Record<string, number>>(host.kv, LISTS, (v) => typeof v === "object" && !Array.isArray(v)).catch(() => null)) ?? {};
    const now = Date.now();
    // Of lists begun side by side the record keeps the last one's word: a list found that it does not name counts as begun now.
    const sweep = now - swept(host).at >= SWEEP_MS;
    if (sweep) swept(host).at = now;
    const kept = new Set([...(sweep ? await host.kv.list(PREFIX) : Object.keys(lists)), key]);
    const newest = [...kept].map((k): [string, number] => [k, k === key ? now : (lists[k] ?? now)]).sort(([, a], [, b]) => b - a);
    for (const [old] of newest.slice(MOST_LISTS)) await host.kv.delete(old);
    await host.kv.put(LISTS, JSON.stringify(Object.fromEntries(newest.slice(0, MOST_LISTS))));
  } catch {
    // Storage refuses: the next page starts where its number says.
  }
}

/** The index read for one answer, and the Scenes looked at for it. */
class Reading {
  readonly list: IndexedList;
  readonly view: IndexView;
  readonly until: number;
  /** Those the Viewer may see, as Ether holds them. */
  private readonly seen = new Map<string, Item>();
  /** Those passed over: hidden from the Viewer, gone at their source, or refused by Ether. */
  private readonly passed = new Set<string>();
  /** As their source gave them, not kept yet. */
  private readonly fetched = new Map<string, StashScene>();
  /** Those a source did not answer, or there was no time to keep. */
  private readonly unanswered = new Set<string>();
  /** Sources that answered nothing they were asked for: they are not asked again for this answer. */
  private readonly silent = new Set<string>();
  /** Those a source gave or no longer has: more of the list can be found, given time. */
  private readonly answered = new Set<string>();
  /** Sources that answered for some. */
  private readonly answering = new Set<string>();
  /** Those not waited for, and asked for by themselves: given up on (`FAILING`), or about to be. That they fail says nothing of their source. */
  private apart = new Set<string>();
  /** The Scenes owed by the pages before, which may be such as fail. */
  private due = new Set<string>();
  /** JAVStash's own lists that the question's Scenes are of. */
  private lists?: () => Promise<ListOf[]>;
  private readonly sisters: SistersAsked = new Map();
  /** The last stretch of a query read, which the next often begins in. */
  private stretch: { part: Part; from: number; ids: string[] } | null = null;

  constructor(list: IndexedList, view: IndexView, until: number) {
    this.list = list;
    this.view = view;
    this.until = until;
  }

  /** A query as a part, with its count; its first `size` ids are read with it. */
  async part(query: KindBrowseQuery, any: KindBrowseQuery[], { listed, heldOnly, ownTitles }: Rows, size: number, random?: number): Promise<Part & { count: number }> {
    const asked = { query, any, count: 0, ...(random === undefined ? {} : { random }) };
    const { ids, count } = await this.ask(asked, { listed, heldOnly, ownTitles }, 0, size);
    const part = { ...asked, count };
    this.stretch = { part, from: 0, ids };
    return part;
  }

  private ask({ query, any, random }: Exclude<Part, { ids: string[] }>, rows: Rows, offset: number, limit: number) {
    return this.view.page({ query, ...askOfRows({ any, ...rows }), offset, limit, ...(random === undefined ? {} : { random }) });
  }

  /** The ids of a question's list from a place on. */
  async ids({ parts, ...rows }: Question, offset: number, limit: number): Promise<string[]> {
    const out: string[] = [];
    let at = offset;
    for (const part of parts) {
      const count = "ids" in part ? part.ids.length : part.count;
      if (out.length < limit && at < count) out.push(...(await this.idsIn(part, rows, at, Math.min(limit - out.length, count - at))));
      at = Math.max(0, at - count);
    }
    return out;
  }

  private async idsIn(part: Part, rows: Rows, at: number, limit: number): Promise<string[]> {
    if ("ids" in part) return part.ids.slice(at, at + limit);
    const read = this.stretch;
    if (read?.part === part && at >= read.from && at + limit <= read.from + read.ids.length) return read.ids.slice(at - read.from, at - read.from + limit);
    // The page after is asked next, for Background work.
    const { ids } = await this.ask(part, rows, at, 2 * limit);
    this.stretch = { part, from: at, ids };
    return ids.slice(0, limit);
  }

  /** Reads those of these Ether holds, and fetches the others, in one round. */
  async look(ids: string[]): Promise<void> {
    const known = (id: string) => this.seen.has(id) || this.passed.has(id) || this.fetched.has(id) || this.unanswered.has(id);
    const unknown = [...new Set(ids)].filter((id) => !known(id));
    if (unknown.length === 0) return;
    const { host } = this.list;
    const held = await heldScenes(host, unknown);
    for (const item of held) this.seen.set(item.id, item);
    const late = await behind(host, held);
    const missing = unknown.filter((id) => !this.seen.has(id));
    const askable = this.awake(missing);
    if (askable.length === 0) return this.fetch([], late);
    // Held, yet not shown to this Viewer: a Rule hides it. Ether is asked of each that is said to be held, or it could be lost.
    for (const id of await heldSceneIds(host, [...(await saidHeld(host, askable))])) this.passed.add(id);
    const wanted = askable.filter((id) => !this.passed.has(id));
    const [first = [], ...others] = inGroups(wanted, MOST_AT_ONCE);
    await this.fetch(first, late);
    for (const some of others) await this.fetch(this.awake(some));
  }

  /** Those of these whose source is still asked; the others are not answered. */
  private awake(ids: string[]): string[] {
    for (const id of ids) if (this.silent.has(sourceOfId(id))) this.unanswered.add(id);
    return ids.filter((id) => !this.unanswered.has(id));
  }

  /** Asks their sources for these, sent side by side. `late`: Scenes seen whose English is of earlier records, with those there are now (`behind`), whose words are asked for along with them. */
  private async fetch(wanted: string[], late: Awaited<ReturnType<typeof behind>> = new Map()): Promise<void> {
    for (const [id, scene] of await listedScenes(this.list.host, wanted)) this.fetched.set(id, scene);
    wanted = wanted.filter((id) => !this.fetched.has(id));
    if (wanted.length + late.size === 0) return;
    // No more than there is time to keep, after a request of a second.
    const each = (await this.showsUnheld()) ? SHOW_MS : WRITE_MS;
    const room = Math.max(0, Math.floor((this.until - Date.now() - 1_000) / each) - this.fetched.size);
    const asked = wanted.slice(0, room);
    const held = new Map([...late].flatMap(([id, records]) => (records ? [[id, records] as const] : [])));
    const until = this.until - (this.fetched.size + asked.length + late.size) * each;
    const { scenes: got, english } = asked.length + held.size > 0 ? await fetchToKeep(this.list.host, asked, until, { given: this.list.stashdb, lists: this.lists, sisters: this.sisters, apart: this.apart, held, atOnce: this.list.piecemeal?.atOnce }) : { scenes: new Map<string, StashScene | null>(), english: new Map() };
    await this.reword(new Map([...late.keys()].flatMap((id) => (!held.has(id) || english.has(id) ? [[id, english.get(id)] as const] : []))));
    for (const [id, scene] of got) {
      this.answered.add(id);
      if (scene) this.fetched.set(id, scene);
      else this.passed.add(id);
    }
    // Their Studios' logos came with them: the answer need not ask for those by themselves.
    await noteStudioLogos(this.list.host, new Map([...got.values()].flatMap((s) => (s?.studio?.images ? [[s.studio.id, { id: s.studio.id, images: s.studio.images }]] : []))));
    // Out of time after some were answered: the others are left for the next ask, which goes on there.
    const out = this.answered.size > 0 ? asked : wanted;
    const answeredNow = new Set([...got.keys()].map(sourceOfId));
    for (const source of answeredNow) this.answering.add(source);
    for (const id of out) {
      if (got.has(id)) continue;
      this.unanswered.add(id);
      if (asked.length < wanted.length || !(answeredNow.has(sourceOfId(id)) || this.apart.has(id) || this.due.has(id))) this.silent.add(sourceOfId(id));
    }
  }

  /** Keeps the English of Scenes seen, and reads them again. Left as they are when Ether writes nothing now. */
  private async reword(english: ReadonlyMap<string, English | undefined>): Promise<void> {
    if (english.size === 0) return;
    const { host } = this.list;
    try {
      await keepEnglish(host, english);
      for (const item of await heldScenes(host, [...english.keys()])) this.seen.set(item.id, item);
    } catch {
      // The next page they are on looks for it again.
    }
  }

  /** The Scenes fetched for this answer that the Viewer may see. */
  brought = (): string[] => [...this.answered].filter((id) => this.seen.has(id) && !this.unheld.has(id));

  /** Those shown that Ether does not hold. */
  private readonly unheld = new Set<string>();
  unkept = (shown: Item[]): string[] => shown.map((i) => i.id).filter((id) => this.unheld.has(id));

  private showing?: Promise<boolean>;
  /** Whether Scenes Ether does not hold are shown as they are (`IndexedList.showsUnheld`). */
  readonly showsUnheld = (): Promise<boolean> => (this.showing ??= this.list.showsUnheld ? seesEveryScene(this.list.host) : Promise.resolve(false));

  /** The titles of a Scene looked at: of JAVStash's its own and the one shown for it. */
  titlesOf(id: string): string[] {
    const [seen, fetched] = [this.seen.get(id), this.fetched.get(id)];
    return seen ? titlesOf(seen) : [fetched?.title, fetched?.english?.title].flatMap((title) => title ?? []);
  }

  /** Keeps those of these Scenes that were fetched, and reads them back as the Viewer; or has them shown without (`showsUnheld`). */
  private async keep(ids: string[]): Promise<void> {
    const mine = ids.filter((id) => this.fetched.has(id));
    if (mine.length === 0) return;
    const { host } = this.list;
    if (await this.showsUnheld()) {
      const scenes = mine.map((id) => this.fetched.get(id)!);
      for (const item of await itemsOfListed(host, scenes)) {
        this.seen.set(item.id, item);
        this.unheld.add(item.id);
      }
      await keepListed(host, scenes);
      for (const id of mine) {
        if (!this.seen.has(id)) this.passed.add(id);
        this.fetched.delete(id);
      }
      return;
    }
    try {
      // A Rule may hide them: the page notes the ones looked up (`noteShown`).
      await keepFetched(host, mine.map((id) => this.fetched.get(id)!), Date.now(), { lookedUp: false, listed: true });
      for (const item of await heldScenes(host, mine)) this.seen.set(item.id, item);
      for (const id of mine) if (!this.seen.has(id)) this.passed.add(id);
    } catch {
      // Ether writes nothing now: as if its source had not answered.
      for (const id of mine) this.unanswered.add(id);
    }
    for (const id of mine) this.fetched.delete(id);
  }

  /**
   * A page's Scenes from `start` on, those `owed` first, or from where it had got (`part`); `end`, the place the next page begins at; and what is owed then.
   * `unfinished`: it is not full, and the list has more: for want of time alone when `stopped`, and it goes on from `resume`.
   * `narrow`: it stopped at `reached`, as a Rule hides all that is fetched. `atGap`: it stopped at a Scene that did not come while its source answered for others, now
   * or for the ask it goes on from: that one is soon there, and a page past it would have a hole. A source that answers nothing is looked past, for the Scenes held.
   * After `MOST_STALLS` such asks the page goes on without those that `failed`, which are owed to the next.
   */
  async fill(question: Question, { page, start, size, owed, run, gaps }: Place, part?: Progress): Promise<{ items: Item[]; end: number; owed: string[]; run: Run; unfinished: boolean; stopped: boolean; atGap: boolean; failed: string[]; narrow: boolean; resume: Progress; reached: Progress }> {
    this.lists = async () => (await Promise.all(question.parts.map((p) => ("ids" in p ? [] : javStashLists(this.list.host.kv, this.list.criteria, p.query))))).flat();
    const items: Item[] = [];
    const left: string[] = [];
    let { hidden, shows } = part ?? run;
    let late = false;
    let atGap = false;
    const { kv } = this.list.host;
    const failing = await failingScenes(kv);
    const givesUp = (part?.stalls ?? 0) >= MOST_STALLS;
    this.apart = new Set([...Object.keys(failing), ...(givesUp ? (part?.failed ?? []) : [])]);
    const isGap = (id: string) => {
      const source = sourceOfId(id);
      // It answered, and then no more, its minute full: what is held far down the list is not shown for what is next.
      const stuck = this.answering.has(source) && this.silent.has(source);
      if (gaps ? !this.list.shortPages : this.apart.has(id)) return false;
      return gaps || givesUp ? stuck : part?.stalls !== undefined || this.answering.has(source);
    };
    let resume: Progress | undefined;
    const soFar = (at: number, due: string[]): Progress => ({ shown: items.map((i) => i.id), end: at, owed: [...left, ...due].slice(0, LOOK_ON), hidden, ...(shows ? { shows } : {}) });
    if (part) {
      await this.look(part.shown);
      await this.keep(part.shown);
      items.push(...part.shown.flatMap((id) => this.seen.get(id) ?? []));
    }
    /** Takes what can be shown of these, in order, until the page is full or the time is out; answers how many were gone through. `at`: how far the page is, that many gone. */
    const take = async (ids: string[], at: (gone: number) => Progress): Promise<number> => {
      await this.look(ids);
      await this.keep(ids);
      let gone = 0;
      for (const id of ids) {
        if (items.length === size) break;
        const item = this.seen.get(id);
        if (item) {
          items.push(item);
          if (this.answered.has(id)) [hidden, shows] = [0, true];
        } else if (this.passed.has(id)) hidden += this.answered.has(id) ? 1 : 0;
        else if (this.unanswered.has(id) && !isGap(id)) {
          // Past one given up on, the page goes on from where it got to.
          if (!this.apart.has(id) && (this.silent.has(sourceOfId(id)) || !givesUp)) resume ??= at(gone);
          left.push(id);
        } else {
          late = true;
          atGap = this.unanswered.has(id);
          break;
        }
        gone++;
      }
      return gone;
    };
    const from = part?.end ?? start;
    const due = part?.owed ?? owed;
    const first = due.slice(0, size);
    this.due = new Set(first);
    // Together with what the page needs besides, should those that failed do so again: a slow one would leave no time for the others.
    const unsure = new Set([...first, ...(givesUp ? (part?.failed ?? []) : [])].filter((id) => this.apart.has(id))).size;
    if (first.length + unsure > 0) await this.look([...first, ...(await this.ids(question, from, Math.max(0, size - items.length - first.length + unsure)))]);
    const later = due.slice(await take(first, (gone) => soFar(from, due.slice(gone))));
    let end = from;
    let ended = false;
    let narrow = false;
    // As many as fill it when as many are passed over as so far.
    const enough = () => Math.ceil(((size - items.length) * (end - start)) / Math.max(1, items.length));
    const before = (page - 1) * size;
    let most = Math.max(size - items.length, part ? enough() : before > 0 ? Math.ceil(((size - items.length) * start) / before) : 0);
    // What is held of the page is shown even when the time is out.
    while (items.length < size && !ended && !late && !narrow && (end === from || Date.now() < this.until) && !(left.length > 0 && end - from >= LOOK_ON)) {
      const ids = await this.ids(question, end, Math.min(most, Math.max(size, MOST_AT_ONCE)));
      ended = ids.length === 0;
      const at = end;
      end += await take(ids, (gone) => soFar(at + gone, later));
      most = Math.max(size - items.length, Math.min(2 * most, enough()));
      narrow = items.length < size && !question.heldRest && end <= MOST_SHOWN && hidden >= FEW_HIDDEN && hidden >= (await this.mostHidden(shows));
    }
    const reached = soFar(end, later);
    const all = reached.owed;
    const unfinished = items.length < size && (!ended || all.length > 0);
    /** It failed, and not for want of its source, which answered for others or was asked for no other. */
    const isFailing = (id: string) => !this.silent.has(sourceOfId(id)) && (this.apart.has(id) || this.due.has(id) || this.answering.has(sourceOfId(id)));
    await noteFailing(kv, failing, left.filter(isFailing));
    const failed = [...new Set([...(part?.failed ?? []).filter((id) => !this.seen.has(id) && !this.passed.has(id)), ...[...this.unanswered].filter((id) => this.apart.has(id) || isFailing(id) || (atGap && this.answering.has(sourceOfId(id))))])].slice(0, MOST_FAILING);
    return { items, end, owed: all, run: { hidden, ...(shows ? { shows } : {}) }, unfinished, stopped: unfinished && !ended && (atGap || this.answered.size > 0), atGap: unfinished && atGap, failed, narrow, resume: resume ?? reached, reached };
  }

  /** How many may be fetched in vain, one after another. */
  private async mostHidden(shows?: true): Promise<number> {
    return !shows && (this.list.piecemeal || (await isNarrow(this.list.host, this.list.viewer))) ? FEW_HIDDEN : MOST_HIDDEN;
  }
}

/** `titled`: the Scene whose title is typed is looked for, which may be fetched. `heldAlone`: of the Scenes Ether holds. `rows`: those asked, when the caller has them. */
type PlanAsk = { titled?: boolean; heldAlone?: boolean; rows?: RowsAsked };

/** What a list asks of the index: its plan's Scenes, a random one's beginning with `IndexedList.first`. */
async function questionOf(list: IndexedList, reading: Reading, size: number, how: PlanAsk = {}): Promise<Question> {
  const question = await plannedBy(list, reading, size, how);
  const { first = [] } = list;
  const [part] = question.parts;
  if (first.length === 0 || !part || "ids" in part || part.random === undefined) return question;
  const { parts: _parts, ...rows } = question;
  const { ids } = await reading.view.page({ query: bothOf(part.query, { facets: { stashId: first } }), ...askOfRows({ ...rows, any: part.any }), offset: 0, limit: first.length });
  const listed = new Set(ids);
  return withoutShown(reading, question, first.filter((id) => listed.has(id)), size);
}

/** What a plan asks of the index. */
async function plannedBy(list: IndexedList, reading: Reading, size: number, { titled = true, heldAlone = false, rows }: PlanAsk): Promise<Question> {
  const plan = await list.plan(reading.view, list.filter);
  const { host, filter } = list;
  const asks = rows ?? await (list.piecemeal?.rows ?? rowsAsked)(host, reading.view, list.touched, list.stashdb ? ["stashdb"] : []);
  const listed: RowsAsked = heldAlone ? { ...asks, heldOnly: [...CATALOGUE_SOURCES] } : asks;
  const rowsOfAll = askOfRows(listed);
  const { any, ...whose } = listed;
  const seed = listSeed(filter, pageAsked(filter, MAX_PER_PAGE));
  const asked = (query: KindBrowseQuery, rows = any) => reading.part(query, rows, whose, size, seed ?? undefined);
  const question = (parts: Part[], answeredBy: AnsweredBy, asTyped = false): Question => ({ parts, ...whose, ...(asTyped ? { asTyped } : {}), answeredBy, count: countOf(parts) });

  /** The Scenes of a set order that are listed, then the rest. */
  const inOrder = async ({ query, order = [], rest, empty }: ScenePlan, by: AnsweredBy): Promise<Question> => {
    if (empty) return question([], by);
    const { ids } = await reading.view.page({ query, ...rowsOfAll, offset: 0, limit: order.length });
    const found = new Set(ids);
    return question([{ ids: order.filter((id) => found.has(id)) }, ...(rest ? [await asked(rest)] : [])], by);
  };
  if (plan.order) {
    const read = await inOrder(plan, "read");
    return read.count === 0 && plan.plain?.order ? inOrder(plan.plain, "typed") : read;
  }

  const { plain } = plan;
  if (!plain) {
    if (plan.empty) return question([], "read");
    if (seed === null && plan.query.sort === "index:asc") {
      // Shortest first: those of unknown length have 0 there, and come last.
      const lengths = (blank: boolean) => asked(bothOf(plan.query, { empty: { duration: blank } }));
      const known = await lengths(false);
      const unknown = await lengths(true);
      return question([known, unknown], "read");
    }
    return question([await asked(plan.query)], "read", Boolean(plan.query.query));
  }

  /** The reading's Scenes, with those of the words as typed when it may have missed some (`ScenePlan.typedToo`), else the words' alone; without the first ones. */
  const main = async (firsts: string[]): Promise<{ part: (Part & { count: number }) | null; by: AnsweredBy; asTyped: boolean }> => {
    const less = (q: KindBrowseQuery): KindBrowseQuery => (firsts.length > 0 ? bothOf(q, { excludeFacets: { stashId: firsts } }) : q);
    const read = plan.empty ? null : await asked(less(plan.query));
    if (read && read.count > 0) {
      if (!plan.typedToo || seed !== null || plain.empty) return { part: read, by: "read", asTyped: false };
      // One list in the order asked: a row passes when either query lists it.
      const { sort } = plan.query;
      return { part: await asked({ ...(sort ? { sort } : {}) }, [plan.query, plain.query].flatMap((q) => any.map((rows) => less(bothOf(q, rows))))), by: "read", asTyped: true };
    }
    return plain.empty ? { part: read, by: "read", asTyped: false } : { part: await asked(less(plain.query)), by: "typed", asTyped: true };
  };
  const found = await main([]);
  const firsts = titled && seed === null && !plain.empty && plain.query.query ? await firstOf(list, reading, plan, rowsOfAll, async () => (found.part ? await reading.ids(question([found.part], found.by), 0, size) : [])) : [];
  if (firsts.length === 0) return question(found.part ? [found.part] : [], found.by, found.asTyped);
  const { part, asTyped } = await main(firsts);
  return question([{ ids: firsts }, ...(part ? [part] : [])], "title", asTyped);
}

/** The Scenes a search shows first: those whose title it is, then the Local Scenes with its words, which have few Tags for a reading to find them by (`title-search.ts`). */
async function firstOf({ host }: IndexedList, reading: Reading, plan: ScenePlan, rowsOfAll: ReturnType<typeof askOfRows>, page: () => Promise<string[]>): Promise<string[]> {
  // Best first, whatever the list's sort.
  const { sort: _sort, ...query } = plan.plain!.query;
  const best = async (q: KindBrowseQuery, limit: number) => (await reading.view.page({ query: q, ...rowsOfAll, offset: 0, limit })).ids;
  const typed = plan.typed ?? "";
  const titled: string[] = [];
  if (mayBeTitle(typed, plan.leftText ?? false, plan.notTitle ?? false)) {
    const ids = await best(query, TITLES_READ);
    // The page's own Scenes are asked for in the same round.
    await reading.look([...ids, ...(await page())]);
    titled.push(...ids.filter((id) => reading.titlesOf(id).some((title) => isTitleOf(typed, title))));
  }
  const local = (await hasLocalScenes(host).catch(() => false)) ? await best(bothOf(query, { facets: { [LOCAL_SCENE_FIELD]: ["yes"] } }), MAX_TITLE_FIRST) : [];
  return [...new Set([...titled, ...local])].slice(0, MAX_TITLE_FIRST);
}
