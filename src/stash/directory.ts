// Performers, Studios and Tags for StashFlow (plan §7), from StashDB live, or from JAVStash when its key is the only one.
//
// The lists, their order and their search are the source's (`ListsOf`), as both run stash-box: where this file says StashDB, it
// is so of either, but where it tells them apart.
//
// **With ThePornDB and no StashDB key** ThePornDB's own lists answer instead,
// live within the Viewer's request, a search's budget and pace (`theporndb-directory.ts`, decided
// 2026-12-19).
//
// **JAVStash is asked 60 times a minute at most,** covers and lookups among them, so its lists are read a hundred rows a request
// whatever a page holds, each answer kept a while (`javstash/kept-lists.ts`), and an answer asks `MOST_JAVSTASH_BATCHES` times at most.
// Beside StashDB, a name search has JAVStash's own rows after StashDB's (`javstash-extras.ts`).
//
// **Scene counts and their order come from the Scene index** (`index-counts.ts`, `scene-orders.ts`): each
// is what the row's page lists, not narrowed by an owner's Rules. A row whose page would list none is left out, but
// for the time StashDB's walk takes (`stashDbToAsk`): its page then asks StashDB.
//
// **Favourites are the Viewer's own** (`viewer-state.ts`): each row says whether this Viewer
// starred it, and a "favourites only" list is that Viewer's stars, most recent first: StashDB's read by id, each apart,
// JAVStash's a page in one request (`ownRows`), ThePornDB's by the name kept.
//
// Apart: the criteria (`directory-criteria.ts`), a row's shape and pictures (`directory-rows.ts`), and names read in a Scene
// search (`name-reader.ts`).
//
// What StashDB does not have is answered empty: ratings, Tag images, Performer Tags, galleries
// and groups.

import type { NameKind } from "../catalogue/kind.ts";
import { stashDbToAsk } from "../catalogue/source-asked.ts";
import { askStashDb } from "../stashdb/lookups.ts";
import { readThePornDBKey } from "../theporndb/key.ts";
import { answeredPage, knownCount, rowsFrom, type ListPage, type ListSource } from "./list-places.ts";
import { randomBatch, randomSeed } from "./random-order.ts";
import { sortInWords } from "./sort-words.ts";
import { letGoOfOldNames } from "./tag-ids.ts";
import { thePornDBFound, thePornDBPerformerExtras } from "./theporndb-directory.ts";
import { heldJavStash, heldPage, NAMED, performerKept, studioOf, tagOf } from "./held-lists.ts";
import type { IndexCounts } from "./index-counts.ts";
import { keptOrder, type SceneOrder } from "./kept-order.ts";
import { sceneOrder } from "./scene-orders.ts";
import type { Host } from "../host.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { StashBoxName } from "../catalogue/source.ts";
import { inGroups } from "../http-many.ts";
import { thePornDBNames } from "../theporndb/names.ts";
import type { OtherRow } from "../javstash/performer-pairs.ts";
import { performersNamed } from "../javstash/named-performers.ts";
import { withJavStash } from "./javstash-extras.ts";
import type { DirectoryQuery, StashDB, StashPerformer, StashStudio, StashTag } from "../stashdb/client.ts";
import { isSet, passes, UnsupportedFilter, type IntCriterion } from "./criteria.ts";
import { javStashOf, keptNames, noteNames } from "./known-names.ts";
import { type FindFilter, pageAsked } from "./scenes.ts";
import { directoryCriteria, checkedHere, localMatch } from "./directory-criteria.ts";
import { toStashPerformer, chooseLogos, withRelatives, toStashStudio, toStashTag } from "./directory-rows.ts";


/** Whose lists they are: StashDB's or JAVStash's, its name as a sentence has it, and its client. */
export interface ListsOf {
  source: StashBoxName;
  name: string;
  db: StashDB;
  /** JAVStash is asked nothing: they are of what Ether holds (`held-lists.ts`). */
  held?: true;
}
export const stashDbLists = (db: StashDB): ListsOf => ({ source: "stashdb", name: "StashDB", db });
/** `db`: null while JAVStash is asked nothing. */
export const javStashLists = (host: Host, db: StashDB | null): ListsOf => ({ source: "javstash", name: "JAVStash", ...(db ? { db } : { db: heldJavStash(host), held: true }) });

/**
 * Scene and marker counts as criteria. StashDB cannot be asked either: a row's Scene count is
 * known once the page is read, and the plugin has no markers, so every marker count is
 * 0. So a Scene-count test is checked on the page's rows (Kodi's add-on lists only rows with
 * Scenes), and the page is filled from the rows after them (`list-places.ts`).
 */
export function countTests(criteria: Record<string, unknown>): { none: boolean; keep: (scenes: number) => boolean } {
  const test = (key: string, label: string) => {
    const c = criteria[key];
    if (!isSet(c)) return () => true;
    const ic = c as IntCriterion;
    if (typeof ic.value !== "number" && ic.modifier !== "IS_NULL" && ic.modifier !== "NOT_NULL") throw new UnsupportedFilter(label);
    return (n: number) => passes(ic, n);
  };
  const markers = test("marker_count", "number of markers");
  return { none: !markers(0), keep: test("scene_count", "number of Scenes") };
}

type Counted = { id: string; name: string };

/** A page's rows with their Scene counts. They were picked by their number already, so one that has changed since stays, or its page would be short. */
async function counted<T extends Counted>(indexed: IndexCounts, kind: NameKind, list: T[]): Promise<[T, number][]> {
  const n = await indexed.of(kind, list);
  return list.map((x, i) => [x, n[i]!]);
}

const sceneCount = async (indexed: IndexCounts, kind: NameKind, row: Counted): Promise<number> => (await indexed.of(kind, [row]))[0]!;

/** The rows whose exact numbers one answer asks the Scene index for at once: about 0.9 s of its time. */
const MOST_COUNTED = 100;

/**
 * The numbers rows are chosen or sorted by, as opposed to those shown. The index's own cost too much for
 * many rows, so more than `MOST_COUNTED`, or a filter by them that may go through rows by the thousand (`many`),
 * take those of the order Background work keeps (`scene-orders.ts`): then not `exact`, and the rows shown are counted
 * apart. While there is no order, exact.
 */
function numbersToPick(host: Host, whose: StashBoxName, kind: NameKind, indexed: IndexCounts, many = false) {
  let kept: Promise<ReadonlyMap<string, number> | null> | undefined;
  return async (list: Counted[]): Promise<{ n: number[]; exact: boolean }> => {
    const numbers = many || list.length > MOST_COUNTED ? await (kept ??= sceneOrder(host, kind, whose, false).then((order) => order?.numbers() ?? null)) : null;
    if (!numbers) return { n: await indexed.of(kind, list), exact: true };
    // An order of one source's rows has none of another's, which a Viewer's own may be.
    const theirs = list.filter((x) => sourceOfId(x.id) !== whose).slice(0, MOST_COUNTED);
    const asked = new Map((theirs.length > 0 ? await indexed.of(kind, theirs) : []).map((n, i) => [theirs[i]!.id, n]));
    return { n: list.map((x) => asked.get(x.id) ?? numbers.get(kind === "performer" ? x.id : x.name) ?? 0), exact: false };
  };
}

/** The most one page may hold; Stash's `per_page: -1` ("all") is capped here too. */
export const MAX_DIRECTORY_PAGE = 200;

/**
 * Stash sort keys as StashDB's (2026-11-25: StashDB sorts Performers by name, birth and death
 * date, Scene count, career start, debut, last Scene, popularity and creation; nothing else).
 * Without a sort, Performers come most popular first and Studios and Tags by name. A Performer
 * sort StashDB does not have (height, weight, measurements, tag count…) is refused by name rather
 * than answered most popular first, which looked like a sort that did nothing; random, rating and
 * a Studio's or Tag's Scene count are answered before this (`rows`). Career length is refused as
 * Stash refuses it: no sort of Stash's (`performerSortOptions`, pkg/sqlite/performer.go, v0.32.1).
 */
function sortOf(kind: NameKind, filter: FindFilter, whose: string): { sort: string; direction: "ASC" | "DESC" } {
  const direction = filter.direction === "DESC" ? "DESC" : "ASC";
  const common: Record<string, string> = { name: "NAME", created_at: "CREATED_AT", updated_at: "UPDATED_AT" };
  const performer: Record<string, string> = {
    ...common, birthdate: "BIRTHDATE", death_date: "DEATHDATE", scenes_count: "SCENE_COUNT", career_start: "CAREER_START_YEAR",
    latest_scene: "LAST_SCENE", debut: "DEBUT", popularity: "POPULARITY",
    // Your rated Performers come first (`ratedFirst`); the rest, or all with none rated, most popular first.
    rating: "POPULARITY", rating100: "POPULARITY",
  };
  const asked = filter.sort ?? "";
  const sort = (kind === "performer" ? performer : common)[asked];
  if (sort) return { sort, direction };
  if (kind === "performer" && asked && !asked.startsWith("random")) throw new UnsupportedFilter(`sort Performers by ${sortInWords(asked)} (${whose} has no such sort)`, true);
  return kind === "performer" ? { sort: "POPULARITY", direction: "DESC" } : { sort: "NAME", direction: "ASC" };
}

/**
 * A sort StashDB answers with the unknown first (birth date, newest first): those left out, unless
 * the filter asks about the same thing itself. Career start puts them first too, but StashDB
 * ignores a career start criterion, so they cannot be left out.
 */
function knownForSort(kind: NameKind, filter: FindFilter, criteria: Record<string, unknown>): Record<string, unknown> {
  if (kind !== "performer") return {};
  if (filter.sort === "birthdate" && !isSet(criteria.birthdate) && !isSet(criteria.age) && !isSet(criteria.birth_year)) return { birthdate: { value: "1900-01-01", modifier: "GREATER_THAN" } };
  return {};
}

/** What the asking Viewer has of their own for one kind: stars and (Performers, Studios) ratings. */
export interface Mine {
  starred: string[];
  ratings?: Record<string, number>;
  indexed: IndexCounts;
}

/** A Stash list query as StashDB's `PerformerQueryInput`, `StudioQueryInput` or `TagQueryInput`. */
function directoryQuery(kind: NameKind, filter: FindFilter, criteria: Record<string, unknown> = {}, whose = "StashDB"): DirectoryQuery {
  const { page, perPage } = pageAsked(filter, MAX_DIRECTORY_PAGE);
  const input: DirectoryQuery = {
    page,
    per_page: perPage,
    ...sortOf(kind, filter, whose),
  };
  const q = filter.q?.trim();
  // `names` matches by part ("riley" finds "Alex Riley"): a Studio's or Tag's aliases too, a Performer's name and disambiguation alone.
  if (q) input.names = q;
  return { ...input, ...knownForSort(kind, filter, criteria), ...directoryCriteria(kind, criteria) };
}

/** Whether a Stash filter asks for favourites only (`filter_favorites` on Performers, `favorite` elsewhere). */
const favouritesOnly = (criteria: Record<string, unknown> | undefined) => criteria?.filter_favorites === true || criteria?.favorite === true;

const present = <T>(list: (T | null)[]): T[] => list.flatMap((x) => (x === null ? [] : [x]));

/** At most this many of a Viewer's own rows are read at once, to search, filter or sort them. */
const MAX_OWN_SEARCH = 500;

/**
 * Whether a row is in a searched or filtered list: its name or an alias holds the search (`q`,
 * lowercase), as StashDB's search matches, and it passes `keep`.
 */
const searchedAndKept =
  <T extends { name: string; aliases?: string[] }>(q: string | undefined, keep: ((row: T) => boolean) | undefined) =>
  (row: T): boolean =>
    (!q || [row.name, ...(row.aliases ?? [])].some((n) => n.toLowerCase().includes(q))) && (!keep || keep(row));

const FILTERED_BATCH_SIZE = 100;
/** The most StashDB pages one answer reads to fill a page, and how long it goes on. */
const MOST_BATCHES = 40;
/** The same of JAVStash's: a ninth of its minute. */
const MOST_JAVSTASH_BATCHES = 6;
const FILL_BUDGET_MS = 8000;

/** What a list leaves out of the rows StashDB answers. */
interface Fill<T> {
  /** The rows of a StashDB page the list shows. */
  batch: (list: T[]) => Promise<T[]> | T[];
  /** Those of the Viewer's own rows (Favourites, rated) it shows. */
  asked?: (list: T[]) => Promise<T[]> | T[];
  /** What `batch` depends on besides the query, for the list's places (`list-places.ts`). */
  keyParts: unknown;
  maxBatches?: number;
  deadlineMs?: number;
}

const lookupDeadline = () => Date.now() + FILL_BUDGET_MS;

const limitsOf = <T>({ source }: ListsOf, fill?: Fill<T>) => ({ most: source === "javstash" ? MOST_JAVSTASH_BATCHES : (fill?.maxBatches ?? MOST_BATCHES), deadlineMs: fill?.deadlineMs ?? lookupDeadline() });

/** StashDB's list for a query, its page and size aside, as a source of batches. */
function stashDbBatches<T>(lists: ListsOf, base: DirectoryQuery, page: (input: DirectoryQuery) => Promise<{ count: number; list: T[] }>, keep: (rows: T[]) => T[] | Promise<T[]>, fill?: Fill<T>): ListSource<T, T> {
  return {
    size: FILTERED_BATCH_SIZE,
    read: async (n) => {
      const got = await page({ ...base, page: n, per_page: FILTERED_BATCH_SIZE });
      return { rows: got.list, total: got.count };
    },
    keep,
    ...limitsOf(lists, fill),
  };
}

/** Rows named one by one (ids, or names), read a page's worth at a time, those that are gone left out. */
function namedBatches<T>(names: string[], size: number, read: (names: string[]) => Promise<(T | null)[]>, shows: (rows: T[]) => T[] | Promise<T[]> = (rows) => rows): ListSource<T | null, T> {
  return {
    size,
    read: async (n) => ({ rows: await read(names.slice((n - 1) * size, n * size)), total: names.length }),
    keep: (rows) => shows(present(rows)),
    most: MOST_BATCHES,
    deadlineMs: lookupDeadline(),
  };
}

/** A page of StashDB's list less the rows `fill` leaves out, filled to its end (`list-places.ts`). */
function filledPage<T>(host: Host, lists: ListsOf, kind: NameKind, query: DirectoryQuery, page: (input: DirectoryQuery) => Promise<{ count: number; list: T[] }>, fill: Fill<T>): Promise<ListPage<T>> {
  const { page: n, per_page, ...asked } = query;
  return rowsFrom(host, JSON.stringify(["filled", lists.source, kind, asked, fill.keyParts]), stashDbBatches(lists, query, page, fill.batch, fill), (n - 1) * per_page, per_page);
}

/**
 * A page of the Viewer's own rows (starred, or rated as asked), those of StashDB's each read by id: one
 * StashDB request a row (`findPerformer`, `findStudio`, `findTag`), which Ether sends six at a
 * time (`FETCH_PER_ORIGIN`, `http-many.ts`); JAVStash's in one request (`ownRows`). So a page reads its own rows only, unless the list
 * is searched, filtered (`keep`) or sorted (`order`): that needs every row, and reads at most
 * `MAX_OWN_SEARCH` (some 84 rounds of six for one answer).
 *
 * Past that many rows (#203): a sort alone is not applied, and every row is listed in the order
 * given (newest star first, or best rated first), with the count of them all. A search or a
 * criterion matches names and aliases, as StashDB's would, within the first `MAX_OWN_SEARCH`
 * only, and its count is of what it found there: the user guide says so, a list having nowhere to.
 */
async function ownPage<T extends { id: string; name: string; aliases?: string[] }>(
  host: Host,
  kind: NameKind,
  ids: string[],
  filter: FindFilter,
  read: OwnRead<T>,
  keep?: (row: T) => boolean,
  order?: (rows: T[]) => Promise<T[]>,
  fill?: Fill<T>,
): Promise<ListPage<T>> {
  const { page, per_page } = directoryQuery("tag", { ...filter, q: null });
  const q = filter.q?.trim().toLowerCase();
  if (!q && !keep && (!order || ids.length > MAX_OWN_SEARCH)) {
    return rowsFrom(host, JSON.stringify(["own", kind, ids, per_page, fill?.keyParts]), namedBatches(ids, per_page, read, fill?.asked), (page - 1) * per_page, per_page);
  }
  const all = present(await read(ids.slice(0, MAX_OWN_SEARCH)));
  const matching = all.filter(searchedAndKept(q, keep));
  const found = fill?.asked ? await fill.asked(matching) : matching;
  const hits = order ? await order(found) : found;
  return { count: hits.length, list: hits.slice((page - 1) * per_page, page * per_page) };
}

/** Random Performers come from this many of the most popular: well-known ones, not empty entries. */
const RANDOM_POOL = 5000;

/** Rows a random page reads at least while some are left out. */
const RANDOM_BATCH = 25;

/**
 * A page in random order (2026-11-23). StashDB cannot sort at random, and its usual order would
 * make StashFlow's random button (one row, page 1) open the most popular Performer every time: so a
 * random page of the usual order (Performers: among the `RANDOM_POOL` most popular), shuffled.
 * The same `random_<seed>` gives the same page, so a list's pages stay put while scrolled.
 *
 * The list's pages take StashDB's pages in a seeded order that uses each once, so no row shows on
 * two pages of the list. A page past the pool is empty.
 */
async function randomPage<T>(
  host: Host,
  lists: ListsOf,
  kind: NameKind,
  filter: FindFilter,
  criteria: Record<string, unknown>,
  page: (input: DirectoryQuery) => Promise<{ count: number; list: T[] }>,
  fill?: Fill<T>,
): Promise<ListPage<T>> {
  const usual = directoryQuery(kind, { ...filter, sort: null }, criteria);
  const seed = randomSeed(filter.sort ?? "");
  const probe = await page({ ...usual, page: 1, per_page: 1 });
  const pool = kind === "performer" ? Math.min(probe.count, RANDOM_POOL) : probe.count;
  // With rows left out, a StashFlow page of one would mostly be none: at least `RANDOM_BATCH` are read.
  const size = fill ? Math.max(lists.source === "javstash" ? FILTERED_BATCH_SIZE : RANDOM_BATCH, usual.per_page) : usual.per_page;
  const batch = async (n: number): Promise<T[]> => {
    const { at, shuffle } = randomBatch(seed, pool / size, n);
    return at === null ? [] : shuffle((await page({ ...usual, page: at, per_page: size })).list);
  };
  if (!fill) return { count: pool, list: await batch(usual.page) };
  const { page: n, per_page, ...asked } = usual;
  const source: ListSource<T, T> = {
    size,
    read: async (b) => ({ rows: await batch(b), total: pool }),
    keep: fill.batch,
    ...limitsOf(lists, fill),
  };
  return rowsFrom(host, JSON.stringify(["random", lists.source, kind, asked, fill.keyParts, seed, size]), source, (n - 1) * per_page, per_page);
}

/**
 * A list sorted by the Viewer's rating (2026-11-23): their rated rows first, best first (worst
 * first when ascending), then everything else in StashDB's usual order (Performers most popular
 * first, Studios by name), as Stash lists unrated rows after rated ones: StashDB cannot sort by a
 * Viewer's rating. Under a criterion or a search,
 * the rated rows that match it, then StashDB's usual order for it (#157).
 *
 * Both parts are filled lists (`list-places.ts`): a rated row that is gone, or a StashDB row that is
 * rated or left out (`fill`), leaves no gap and shows no row twice.
 */
async function ratedFirst<T extends { id: string; name: string; aliases?: string[] }>(
  host: Host,
  lists: ListsOf,
  filter: FindFilter,
  ratings: Record<string, number>,
  read: OwnRead<T>,
  page: (input: DirectoryQuery) => Promise<{ count: number; list: T[] }>,
  kind: NameKind,
  asked: Record<string, unknown>,
  keep?: (row: T) => boolean,
  fill?: Fill<T>,
): Promise<ListPage<T>> {
  const sign = filter.direction === "ASC" ? 1 : -1;
  const all = Object.keys(ratings).sort((a, b) => sign * (ratings[a]! - ratings[b]!) || (a < b ? -1 : 1));
  const { page: n, per_page: limit } = directoryQuery(kind, { ...filter, sort: null, q: null });
  const start = (n - 1) * limit;
  // Under a criterion, a Scene count or a search, only the rated rows that match it come first: each
  // is read and checked here, as Favourites only checks them (#157).
  const q = filter.q?.trim().toLowerCase();
  let firsts: T[];
  let ratedCount: number;
  /** The rows that come first, left out of the rest. */
  let first = all;
  if (q || keep || fill?.asked) {
    const matching = present(await read(all.slice(0, MAX_OWN_SEARCH))).filter(searchedAndKept(q, keep));
    const rated = fill?.asked ? await fill.asked(matching) : matching;
    firsts = rated.slice(start, start + limit);
    ratedCount = rated.length;
    first = rated.map((r) => r.id);
  } else {
    const list = JSON.stringify(["rated", kind, all, limit]);
    const got = start < all.length ? await rowsFrom(host, list, namedBatches(all, limit, read), start, limit) : null;
    firsts = got?.list ?? [];
    ratedCount = got?.count ?? (await knownCount(host, list, all.length, limit));
  }
  const usual = directoryQuery(kind, { ...filter, sort: null });
  const { page: _page, per_page: _size, ...query } = usual;
  const skip = new Set(first);
  const notRated = async (rows: T[]) => (fill ? await fill.batch(rows) : rows).filter((r) => !skip.has(r.id));
  const rest = await rowsFrom(host, JSON.stringify(["after rated", lists.source, kind, query, asked, fill?.keyParts, [...first].sort()]), stashDbBatches(lists, usual, page, notRated, fill), Math.max(0, start - ratedCount), limit - firsts.length);
  return { ...rest, count: ratedCount + rest.count, list: [...firsts, ...rest.list] };
}

/** How a kind's rows are listed by their number of Scenes. */
interface ByScenes<T> {
  /** The rows of these keys of an order (`kept-order.ts`), in one request. */
  read: (keys: string[]) => Promise<(T | null)[]>;
  /** Whether a row of so many Scenes is listed. */
  lists: (scenes: number) => boolean;
  /** The rows of an order the list shows, their Scenes aside (the genders shown); absent: all. */
  shows?: (rows: T[]) => T[];
}

/**
 * The most rows of a search or filter that are read whole to be put in order: 20 requests, side by
 * side, for the first page. For more, all rows are gone through in order and each is checked here.
 */
const MOST_ORDERED = 2000;
/** The same of JAVStash's, 5 requests; for more the list has JAVStash's own order. */
const MOST_JAVSTASH_ORDERED = 500;
/** How old the order of a search or filter may be when its first page is asked. */
const ASKED_ORDER_MS = 10 * 60_000;

/**
 * A list in order of the number of Scenes, from the Scene index: every row of the kind from the order
 * Background work keeps (`scene-orders.ts`); those StashDB finds for a search or criteria put in order
 * here by the numbers it has, kept for the scroll. Null while there is none yet, or when JAVStash finds too many: the list then
 * has the source's own order.
 */
async function byIndex<T extends SortableRow>(
  host: Host,
  whose: ListsOf,
  kind: NameKind,
  filter: FindFilter,
  criteria: Record<string, unknown>,
  page: (input: DirectoryQuery) => Promise<{ count: number; list: T[] }>,
  { read, lists, shows }: ByScenes<T>,
  fixed: Record<string, unknown>,
  fill?: Fill<T>,
): Promise<ListPage<T> | null> {
  const every = await sceneOrder(host, kind, whose.source, (filter.page ?? 1) <= 1);
  if (!every) return null;
  const { page: n, per_page, sort: _sort, direction: _direction, ...query } = directoryQuery(kind, { ...filter, sort: null }, criteria);
  const asked = { ...query, ...fixed };
  const narrowed = Object.keys(asked).length > 0;
  const keyOf = (r: T) => (kind === "performer" ? r.id : r.name);
  const most = whose.source === "javstash" ? MOST_JAVSTASH_ORDERED : MOST_ORDERED;
  const found = async () => {
    const batch = (at: number) => page(directoryQuery(kind, { ...filter, sort: null, page: at, per_page: FILTERED_BATCH_SIZE }, criteria));
    const first = await batch(1);
    if (first.count > most) return null;
    const rest = await Promise.all(Array.from({ length: Math.ceil(first.count / FILTERED_BATCH_SIZE) - 1 }, (_, i) => batch(i + 2)));
    // A row that moved a page while they were read is there twice.
    const all = [...new Map([first, ...rest].flatMap((r) => r.list).map((r) => [keyOf(r), r])).values()];
    const scenes = await every.numbers();
    return all.map((r) => ({ key: keyOf(r), name: r.name, n: scenes.get(keyOf(r)) ?? 0 }));
  };
  let order: SceneOrder | null = narrowed ? await keptOrder(host, { key: JSON.stringify(["asked", whose.source, kind, asked, every.stamp]), mark: every.stamp, keepMs: ASKED_ORDER_MS, first: n === 1, make: found }) : every;
  let checked: ((row: T) => boolean) | undefined;
  if (!order) {
    if (whose.source === "javstash") return null;
    const match = checkedHere<T>(asked);
    if (match === null) {
      throw new UnsupportedFilter(`sort by number of scenes with a filter only StashDB can check matching more than ${MOST_ORDERED} ${kind === "studio" ? "Studios" : kind === "tag" ? "Tags" : "Performers"}; narrow it first`, true);
    }
    checked = match;
    order = every;
  }
  const { stamp, count, slice } = order;
  const fewest = filter.direction === "ASC";
  const size = checked || shows || whose.source === "javstash" ? FILTERED_BATCH_SIZE : per_page;
  const source: ListSource<T | null, T> = {
    size,
    read: async (at) => ({ rows: await read((await slice(lists, fewest, (at - 1) * size, size)).map((r) => r.key)), total: count(lists) }),
    keep: (rows) => {
      const known = checked ? present(rows).filter(checked) : present(rows);
      return shows ? shows(known) : known;
    },
    ...limitsOf(whose, fill),
    ...(whose.source === "stashdb" ? { most: MOST_BATCHES } : {}),
  };
  return rowsFrom(host, JSON.stringify(["by index", whose.source, kind, stamp, fewest, size, criteria.scene_count ?? null, checked ? asked : null, fill?.keyParts]), source, (n - 1) * per_page, per_page);
}

/** Performer criteria StashDB's `queryPerformers` accepts and ignores, measured 2026-11-25. */
const IGNORED_BY_STASHDB: [string, string][] = [
  ["hair_color", "hair colour"], ["eye_color", "eye colour"], ["height", "height"], ["breast_type", "breast type"],
  ["cup_size", "cup size"], ["band_size", "band size"], ["waist_size", "waist size"], ["hip_size", "hip size"],
  ["career_start_year", "career start"], ["career_end_year", "career end"], ["tattoos", "tattoos"], ["piercings", "piercings"],
];

/**
 * A StashDB list whose criterion names a value StashDB does not have ("dark blonde" as a hair
 * colour, "a" as an ethnicity) answers that plainly, not with StashDB's enum error.
 */
function notAValue<T>(whose: string, page: (input: DirectoryQuery) => Promise<T>): (input: DirectoryQuery) => Promise<T> {
  return (input) =>
    page(input).catch((caught: unknown) => {
      const m = /([A-Z0-9_]+) is not a valid ([A-Za-z]+?)(?:Filter)?Enum/.exec(caught instanceof Error ? caught.message : String(caught));
      if (!m) throw caught;
      const what = m[2]!.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace("color", "colour");
      throw new UnsupportedFilter(`"${m[1]!.toLowerCase().replace(/_/g, " ")}" as ${/^[aeiou]/.test(what) ? "an" : "a"} ${what} (${whose} has no such value)`);
    });
}

/**
 * The rows a list shows: the Viewer's own (favourites only, or a rating criterion) when asked,
 * else a StashDB page. Own rows come in the asked sort when the plugin can apply it
 * (`LOCAL_SORTS`), else newest star first, or best rated first.
 */
async function rows<T extends SortableRow>(
  host: Host,
  lists: ListsOf,
  kind: NameKind,
  filter: FindFilter,
  criteria: Record<string, unknown>,
  mine: Mine,
  read: OwnRead<T>,
  page: (input: DirectoryQuery) => Promise<{ count: number; list: T[] }>,
  scenes: ByScenes<T>,
  fill?: Fill<T>,
  /** What `page` asks StashDB besides the query (the one gender shown). */
  fixed: Record<string, unknown> = {},
): Promise<ListPage<T>> {
  const rating = criteria.rating100 as IntCriterion | undefined;
  const own = favouritesOnly(criteria) || isSet(rating);
  // StashDB takes these Performer criteria in its query and ignores them (2026-11-25: 70,441
  // Performers whatever the value, as with none), so its own lists refuse them rather than show
  // everyone; favourites and rated rows are checked here and take them.
  if (!own && kind === "performer") {
    const asked = directoryCriteria(kind, criteria);
    for (const [k, what] of IGNORED_BY_STASHDB) {
      if (k in asked) throw new UnsupportedFilter(`${what} (${lists.name} does not filter its Performers by it; available on your favourites)`);
    }
  }
  page = notAValue(lists.name, page);
  if (lists.source === "javstash" && !own) {
    // Nothing of it is listed yet: a hundred rows after another would be left out.
    if (mine.indexed.view.size === 0) return { count: 0, list: [] };
    fill ??= { batch: (list) => list, keyParts: null };
    if (lists.held) {
      const { sort: _, direction: _direction, names: _names, ...others } = { ...directoryCriteria(kind, criteria) } as Record<string, unknown>;
      return heldPage(host, kind, {
        filter, asked: directoryQuery(kind, filter, criteria, lists.name), indexed: mine.indexed, read: scenes.read, lists: scenes.lists, scenes: criteria.scene_count ?? null,
        passes: localMatch(others) as unknown as (row: T) => boolean, ...limitsOf(lists, fill),
      });
    }
  }
  if (lists.source === "javstash" && kind === "performer" && !own) {
    const asked = directoryQuery(kind, filter, criteria, lists.name);
    // The name filter's words too, which JAVStash would look for in the Japanese name alone: `localMatch` then goes by both.
    const words = asked.names ?? asked.name;
    const ids = typeof words === "string" ? await performersNamed(host, lists.db, mine.indexed, words) : null;
    if (ids) {
      // Few enough to read them all: sorted and filtered here, as a Viewer's own are. In another order than those, by their Scenes.
      const { names: _, ...others } = { ...directoryCriteria(kind, criteria), ...fixed };
      const inOrder = async (list: T[]) => {
        if (LOCAL_SORTS.has(filter.sort ?? "")) return sortRows(host, lists.source, kind, list, filter, mine);
        return (filter.sort ?? "").startsWith("random") ? randomBatch(randomSeed(filter.sort!), 1, 1).shuffle(list) : list;
      };
      return ownPage(host, kind, ids, { ...filter, q: null }, read, localMatch(others) as unknown as (row: T) => boolean, inOrder, { ...fill!, asked: fill!.batch });
    }
  }
  if (!own && filter.sort === "scenes_count") {
    const got = await byIndex(host, lists, kind, filter, criteria, page, scenes, fixed, fill);
    if (got) return got;
  }
  if (!own && (filter.sort === "rating" || filter.sort === "rating100") && Object.keys(mine.ratings ?? {}).length > 0) {
    const asked = directoryCriteria(kind, criteria);
    const match = Object.keys(asked).length > 0 ? checkedHere<T>(asked) : undefined;
    // A criterion only StashDB can check (a Performer's Studio): the rated rows cannot be told to
    // pass it here, so the list keeps StashDB's own order rather than put them first.
    if (match !== null) return ratedFirst(host, lists, filter, mine.ratings!, read, (input) => page({ ...input, ...asked }), kind, { ...fixed, ...asked }, match, fill);
  }
  if (!own && (filter.sort ?? "").startsWith("random")) {
    return randomPage(host, lists, kind, filter, criteria, page, fill);
  }
  const order = LOCAL_SORTS.has(filter.sort ?? "") ? (list: T[]) => sortRows(host, lists.source, kind, list, filter, mine) : undefined;
  if (!own) {
    const queryInput = directoryQuery(kind, filter, criteria, lists.name);
    return fill ? filledPage(host, lists, kind, queryInput, page, fill) : page(queryInput);
  }
  // StashDB cannot be asked to search within given ids, so its criteria are checked here, on
  // the rows StashDB returned for each id (the same fields its own search reads).
  const other = directoryCriteria(kind, criteria);
  const keep = Object.keys(other).length > 0 ? localMatch(other) : undefined;
  let ids = favouritesOnly(criteria) ? [...mine.starred].reverse() : undefined;
  if (isSet(rating)) {
    const ratings = mine.ratings ?? {};
    if (passes(rating!, null)) throw new UnsupportedFilter("your rating matching ones you haven't rated");
    const rated = Object.keys(ratings).filter((id) => passes(rating!, ratings[id]!)).sort((a, b) => ratings[b]! - ratings[a]!);
    ids = ids ? ids.filter((id) => rated.includes(id)) : rated;
  }
  return ownPage(host, kind, ids ?? [], filter, read, keep as ((row: T) => boolean) | undefined, order, fill);
}

/** What the plugin can sort rows it holds by (#155): StashFlow's keys. */
const LOCAL_SORTS = new Set(["name", "created_at", "updated_at", "scenes_count", "rating", "rating100", "birthdate", "death_date", "career_start"]);

/** A Performer, Studio or Tag row, with the values `sortRows` reads where it has them. */
type SortableRow = { id: string; name: string; shownAs?: string; aliases?: string[]; created?: string; updated?: string; birth_date?: string | null; death_date?: string | null; career_start_year?: number | null };

/**
 * Rows in the asked sort (`LOCAL_SORTS`): a Viewer's own rows, or StashDB's for a sort it lacks.
 * Rows without the value go last either way, as Stash lists them; ties by name. Your rating
 * sorts your rated rows, the rest after them.
 */
async function sortRows<T extends SortableRow>(host: Host, whose: StashBoxName, kind: NameKind, list: T[], filter: FindFilter, mine: Mine): Promise<T[]> {
  const key = filter.sort ?? "";
  const sign = filter.direction === "DESC" ? -1 : 1;
  const scenes = key === "scenes_count" ? (await numbersToPick(host, whose, kind, mine.indexed)(list)).n : [];
  const valueOf = (r: T, i: number): string | number | null => {
    switch (key) {
      case "name": return r.shownAs ?? r.name;
      case "created_at": return r.created ?? null;
      case "updated_at": return r.updated ?? null;
      case "scenes_count": return scenes[i] ?? null;
      case "rating":
      case "rating100": return mine.ratings?.[r.id] ?? null;
      case "birthdate": return r.birth_date ?? null;
      case "death_date": return r.death_date ?? null;
      case "career_start": return r.career_start_year ?? null;
      default: return null;
    }
  };
  const byName = (a: T, b: T) => (a.shownAs ?? a.name).localeCompare(b.shownAs ?? b.name, "en", { sensitivity: "base" });
  return list
    .map((r, i) => [r, valueOf(r, i)] as const)
    .sort(([a, x], [b, y]) => {
      if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { sensitivity: "base" });
      return sign * c || byName(a, b);
    })
    .map(([r]) => r);
}

/**
 * StashFlow's Performers screen, queried live from StashDB and limited to the genders the Performers
 * screens list (`readFilters`) unless the screen asks for a gender itself, and except for the
 * Viewer's own (starred, rated) rows. One gender is StashDB's own filter, exact; several are
 * checked across pages here so StashFlow receives a full page.
 *
 * Performers whose page lists no Scene are left out, but while StashDB's walk goes on, those StashDB has Scenes of
 * stay (unless `scene_count` is filtered explicitly). A name search of StashDB's also asks ThePornDB live within
 * `answerBy`, and JAVStash, appending the Performers of each that no source before has.
 */
export async function findPerformers(host: Host, lists: ListsOf, filter: FindFilter, criteria: Record<string, unknown> = {}, mine: Mine, shown: string[] = [], answerBy?: number) {
  const { db } = lists;
  // Nobody's gender is known of what Ether holds: `heldPage` leaves out those not shown.
  const limited = shown.length > 0 && !isSet(criteria.gender) && !lists.held;
  const tests = countTests(criteria);
  if (tests.none) return { __typename: "FindPerformersResultType", count: 0, performers: [] };
  const walking = await stashDbToAsk(host);
  const own = favouritesOnly(criteria) || isSet(criteria.rating100);
  const { perPage } = pageAsked(filter, MAX_DIRECTORY_PAGE);
  const multiGender = limited && shown.length > 1;
  const { indexed } = mine;
  const hasCountTest = isSet(criteria.scene_count);
  const listed = (n: number) => (hasCountTest ? tests.keep(n) : n > 0);
  /** Each Performer's Scenes, as last counted for this answer. */
  const scenes = new Map<string, number>();
  const ofGenders = (batch: StashPerformer[]) => batch.filter((p) => !!p.gender && shown.includes(p.gender));
  const toPick = numbersToPick(host, lists.source, "performer", indexed, hasCountTest);
  const passing = async (batch: StashPerformer[]) => {
    const { n, exact } = await toPick(batch);
    if (exact) batch.forEach((p, i) => scenes.set(p.id, n[i]!));
    return batch.filter((p, i) => listed(n[i]!) || (walking && !hasCountTest && p.scene_count > 0));
  };
  const postFilter = !own || hasCountTest;
  const deadlineMs = answerBy ? Math.min(answerBy - 500, lookupDeadline()) : lookupDeadline();
  const fixed = limited && shown.length === 1 ? { gender: shown[0] } : {};
  const query = (input: DirectoryQuery) => db.performers({ ...input, ...fixed }).then((r) => ({ count: r.count, list: r.performers }));
  const fill: Fill<StashPerformer> | undefined = postFilter
    ? {
        batch: (batch) => passing(multiGender ? ofGenders(batch) : batch),
        ...(hasCountTest ? { asked: passing } : {}),
        keyParts: [limited ? shown : null, criteria.scene_count ?? null, walking],
        deadlineMs,
      }
    : undefined;
  const { count, list } = answeredPage(await rows(host, lists, "performer", filter, criteria, mine, ownRows(host, lists, "performer"), query, { read: (ids) => db.performersListed(ids), lists: listed, ...(multiGender ? { shows: ofGenders } : {}) }, fill, fixed));
  await noteNames(host, "performer", list);
  const page: [StashPerformer, number][] = list.every((p) => scenes.has(p.id)) ? list.map((p) => [p, scenes.get(p.id)!]) : await counted(indexed, "performer", list);
  const performers = page.map(([p, n]) => toStashPerformer(p, n, mine.starred.includes(p.id), mine.ratings?.[p.id] ?? null));
  if (own || lists.source !== "stashdb") return { __typename: "FindPerformersResultType", count, performers };
  // The first 100 of the search tell another source's Performer StashDB has, whichever page is shown.
  let first: Promise<StashPerformer[]> | undefined;
  const stashPerformers = () => (first ??= count <= list.length ? Promise.resolve(list) : query(directoryQuery("performer", { ...filter, sort: null, page: 1, per_page: FILTERED_BATCH_SIZE }, criteria)).then((r) => r.list));
  let found: { count: number; performers: Counted[] } = { count, performers };
  if ((await readThePornDBKey(host).catch(() => null)) !== null) {
    const { extraCount, extras } = await thePornDBPerformerExtras(host, {
      filter: { ...filter, per_page: perPage },
      criteria,
      starred: mine.starred,
      indexed,
      keep: tests.keep,
      shown,
      stashCount: count,
      stashPerformers,
      answerBy,
    });
    found = { count: count + extraCount, performers: [...performers, ...extras] };
  }
  found = await withJavStash(host, "performer", "performers", found, {
    filter, criteria, starred: mine.starred, ratings: mine.ratings ?? {}, indexed, keep: tests.keep, count: found.count, stashdb: db, answerBy,
    others: async (words) => [...(await stashPerformers()), ...((await readThePornDBKey(host).catch(() => null)) === null ? [] : await thePornDBFound(host, "performer", words, answerBy))],
  });
  return { __typename: "FindPerformersResultType", ...found };
}

export async function findStudios(host: Host, lists: ListsOf, filter: FindFilter, criteria: Record<string, unknown> = {}, mine: Mine, kodi = false, answerBy?: number) {
  const { db } = lists;
  // Kodi lists only rows with Scenes; one whose Scenes the walk has not reached is found all the same.
  const effectiveCriteria = kodi && (await stashDbToAsk(host)) ? { ...criteria, scene_count: undefined } : criteria;
  const tests = countTests(effectiveCriteria);
  if (tests.none) return { __typename: "FindStudiosResultType", count: 0, studios: [] };
  const postFilter = isSet(effectiveCriteria.scene_count);
  const keptCounts = new Map<string, number>();
  const toPick = numbersToPick(host, lists.source, "studio", mine.indexed, postFilter);
  const withScenes = async (batch: StashStudio[]) => {
    const { n, exact } = await toPick(batch);
    if (exact) batch.forEach((s, i) => keptCounts.set(s.id, n[i]!));
    return batch.filter((_, i) => tests.keep(n[i]!));
  };
  const fill: Fill<StashStudio> | undefined = postFilter
    ? { batch: withScenes, asked: withScenes, keyParts: [effectiveCriteria.scene_count], maxBatches: 10 }
    : undefined;
  const query = (input: DirectoryQuery) => db.studios(input).then((r) => ({ count: r.count, list: r.studios }));
  const { count, list } = answeredPage(await rows(host, lists, "studio", filter, criteria, mine, ownRows(host, lists, "studio"), query, {
      read: (names) => db.studiosNamed(names),
      lists: tests.keep,
    },
    fill,
  ));
  await noteNames(host, "studio", list);
  const page: [StashStudio, number][] = postFilter && list.every((s) => keptCounts.has(s.id))
    ? list.map((s) => [s, keptCounts.get(s.id)!])
    : await counted(mine.indexed, "studio", list);
  const logos = await chooseLogos(host, withRelatives(page.map(([s]) => s)));
  const found = { __typename: "FindStudiosResultType", count, studios: page.map(([s, n]) => toStashStudio(s, n, mine.starred.includes(s.id), mine.ratings?.[s.id] ?? null, logos)) };
  return lists.source === "javstash" ? found : withJavStash(host, "studio", "studios", found, besideStashDb(db, { filter, criteria, mine, keep: tests.keep, count, list, answerBy }, (input) => query(input).then((r) => r.list)));
}

export async function findTags(host: Host, lists: ListsOf, filter: FindFilter, criteria: Record<string, unknown> = {}, mine: Mine, kodi = false, answerBy?: number) {
  const { db } = lists;
  const walking = await stashDbToAsk(host);
  const effectiveCriteria = kodi && walking ? { ...criteria, scene_count: undefined } : criteria;
  const tests = countTests(effectiveCriteria);
  if (tests.none) return { __typename: "FindTagsResultType", count: 0, tags: [] };
  // A Tag whose page lists no Scene is left out, once every Scene is there to be listed.
  const hideEmpty = !walking;
  const postFilter = hideEmpty || isSet(effectiveCriteria.scene_count);
  const keptCounts = new Map<string, number>();
  const toPick = numbersToPick(host, lists.source, "tag", mine.indexed, isSet(effectiveCriteria.scene_count));
  const withScenes = async (batch: StashTag[]) => {
    const { n, exact } = await toPick(batch);
    if (exact) batch.forEach((t, i) => keptCounts.set(t.id, n[i]!));
    return batch.filter((_, i) => tests.keep(n[i]!) && !(hideEmpty && n[i] === 0));
  };
  const fill: Fill<StashTag> | undefined = postFilter
    ? { batch: withScenes, asked: withScenes, keyParts: [hideEmpty, effectiveCriteria.scene_count ?? null], maxBatches: 10 }
    : undefined;
  const query = (input: DirectoryQuery) => db.tags(input).then((r) => ({ count: r.count, list: r.tags }));
  const { count, list } = answeredPage(await rows(host, lists, "tag", filter, criteria, mine, ownRows(host, lists, "tag"), query, {
      read: (names) => db.tagsNamed(names),
      lists: (n) => tests.keep(n) && n > 0,
    },
    fill,
  ));
  await noteNames(host, "tag", list);
  const page: [StashTag, number][] = postFilter && list.every((t) => keptCounts.has(t.id))
    ? list.map((t) => [t, keptCounts.get(t.id)!])
    : await counted(mine.indexed, "tag", list);
  const found = { __typename: "FindTagsResultType", count, tags: page.map(([t, n]) => toStashTag(t, n, mine.starred.includes(t.id))) };
  return lists.source === "javstash" ? found : withJavStash(host, "tag", "tags", found, besideStashDb(db, { filter, criteria, mine, keep: tests.keep, count, list, answerBy }, (input) => query(input).then((r) => r.list)));
}

/** What JAVStash's Studios or Tags beside StashDB's are found by: the first 100 of StashDB's for the search tell which it has. */
function besideStashDb<T extends OtherRow>(db: StashDB, { mine, list, ...q }: Pick<Parameters<typeof withJavStash>[4], "filter" | "criteria" | "keep" | "count" | "answerBy"> & { mine: Mine; list: T[] }, query: (input: DirectoryQuery) => Promise<T[]>): Parameters<typeof withJavStash>[4] {
  const others = async (names: string) => (q.count <= list.length ? list : query({ names, page: 1, per_page: FILTERED_BATCH_SIZE, sort: "NAME", direction: "ASC" }));
  return { ...q, starred: mine.starred, ratings: mine.ratings ?? {}, indexed: mine.indexed, stashdb: db, others };
}

/** Rows of a Viewer's own by id, in order; null for one that is gone. */
type OwnRead<T> = (ids: string[]) => Promise<(T | null)[]>;
interface RowOf {
  performer: StashPerformer;
  studio: StashStudio;
  tag: StashTag;
}

/** The Viewer's own rows of any source: of the one whose lists they are and of JAVStash as they are there, another's by the name kept for it. */
function ownRows<K extends NameKind>(host: Host, { source: whose, db }: ListsOf, kind: K): OwnRead<RowOf[K]> {
  const byName = async (id: string) => {
    const name = (await (sourceOfId(id) === "theporndb" ? thePornDBNames : keptNames)(host, kind, [id])).get(id);
    return name ? ((kind === "performer" ? await performerKept(host, id, name) : NAMED[kind](id, name)) as RowOf[K]) : null;
  };
  return async (ids) => {
    const theirs = ids.filter((id) => sourceOfId(id) === "javstash");
    const site = theirs.length === 0 ? null : whose === "javstash" ? db : await javStashOf(host).catch(() => null);
    const read = site ? await javStashRows(host, site, kind, theirs) : new Map<string, RowOf[K]>();
    return Promise.all(ids.map(async (id) => read.get(id) ?? (whose === "stashdb" && sourceOfId(id) === "stashdb" ? ((await db[kind](id)) as RowOf[K] | null) : byName(id))));
  };
}

/** These of JAVStash's by id, a hundred a request: a Performer by it, a Studio or Tag by the name kept for it. One it does not tell of now is left out. */
export async function javStashRows<K extends NameKind>(host: Host, site: StashDB, kind: K, ids: string[]): Promise<Map<string, RowOf[K]>> {
  const names = kind === "performer" ? new Map<string, string>() : await keptNames(host, kind, ids);
  const asked = kind === "performer" ? ids : [...names.values()];
  const read = (some: string[]): Promise<(RowOf[NameKind] | null)[]> => (kind === "performer" ? site.performersListed(some) : kind === "studio" ? site.studiosNamed(some) : site.tagsNamed(some));
  const found = await Promise.all(inGroups(asked, FILTERED_BATCH_SIZE).map((some) => read(some).catch(() => [])));
  return new Map(present(found.flat()).map((row) => [row.id, row as RowOf[K]]));
}

/** Whether a stash-box's page of the id can be read: StashDB's or JAVStash's, each from its own `db`. */
const ofStashBox = (id: string) => sourceOfId(id) === "stashdb" || sourceOfId(id) === "javstash";

export async function findPerformer(host: Host, db: StashDB, id: string, mine: Mine) {
  if (!ofStashBox(id)) return null;
  const p = await db.performer(id);
  if (!p) return null;
  if (sourceOfId(id) === "stashdb") await askStashDb(host, { kind: "performer", id });
  await noteNames(host, "performer", [p]);
  return toStashPerformer(p, await sceneCount(mine.indexed, "performer", p), mine.starred.includes(p.id), mine.ratings?.[p.id] ?? null);
}

export async function findStudio(host: Host, db: StashDB, id: string, mine: Mine) {
  if (!ofStashBox(id)) return null;
  const s = await db.studio(id);
  if (!s) return null;
  if (sourceOfId(id) === "stashdb") await askStashDb(host, { kind: "studio", id });
  await noteNames(host, "studio", [s]);
  const logos = await chooseLogos(host, withRelatives([s]));
  return toStashStudio(s, await sceneCount(mine.indexed, "studio", s), mine.starred.includes(s.id), mine.ratings?.[s.id] ?? null, logos);
}

export async function findTag(host: Host, db: StashDB, id: string, mine: Mine) {
  if (!ofStashBox(id)) return null;
  const t = await db.tag(id);
  if (!t) return null;
  if (sourceOfId(id) === "stashdb") await letGoOfOldNames(host, t.id, t.name);
  await noteNames(host, "tag", [t]);
  return toStashTag(t, await sceneCount(mine.indexed, "tag", t), mine.starred.includes(t.id));
}

const ROW_OF_NAME = {
  performer: async (id: string, name: string, mine: Mine, host: Host) => toStashPerformer(await performerKept(host, id, name), await sceneCount(mine.indexed, "performer", { id, name }), mine.starred.includes(id), mine.ratings?.[id] ?? null),
  studio: async (id: string, name: string, mine: Mine) => toStashStudio(studioOf(id, name), await sceneCount(mine.indexed, "studio", { id, name }), mine.starred.includes(id), mine.ratings?.[id] ?? null),
  tag: async (id: string, name: string, mine: Mine) => toStashTag(tagOf(id, name), await sceneCount(mine.indexed, "tag", { id, name }), mine.starred.includes(id)),
};

/** One of StashDB's or JAVStash's while its source cannot be asked: by its kept name, over the Scenes there are; null when none is kept. */
export async function keptRow<K extends NameKind>(host: Host, kind: K, id: string, mine: Mine): Promise<Awaited<ReturnType<(typeof ROW_OF_NAME)[K]>> | null> {
  const name = (await keptNames(host, kind, [id])).get(id);
  return name ? ((await ROW_OF_NAME[kind](id, name, mine, host)) as Awaited<ReturnType<(typeof ROW_OF_NAME)[K]>>) : null;
}

/**
 * A Tag by its name alone, when no source is known to have it (`tagNamed`): its page, over the
 * Scenes that carry it, saying `why` it cannot be starred. Null when no Scene here carries it.
 */
export async function heldTag(name: string, why: string | null, indexed: IndexCounts) {
  const listed = await sceneCount(indexed, "tag", { id: name, name });
  return listed > 0 ? toStashTag(tagOf(name, name, why), listed) : null;
}
