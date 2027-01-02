// The lists of Performers, Studios and Tags an app shows: one of every Catalogue source (docs/scene-index/spec.md, "The lists").
//
// - **Which rows, in which order and how many** the plugin's own table says (`directory/`), without a source being asked: whoever has a Scene
//   listed is in it, once, whichever sources have them. The details of a page's rows come from their sources (`directory-details.ts`).
// - **What only a source can judge** (`BOX_SORTS`, a Performer's Studio, a death date) is asked of StashDB, or of JAVStash where that is the only
//   stash-box asked: a sort puts the rows it does not tell of last, a criterion leaves them out.
// - **Favourites are the Viewer's own** (`viewer-state.ts`): a "favourites only" list is that Viewer's stars, most recent first unless a sort
//   is asked, and a sort by rating has their rated ones first. They are listed with no Scene too.
// - **Before anybody is known**, while the first pages of a walk come in, StashDB or ThePornDB answers with its own list.
//
// A row's number of Scenes is what its page lists, not narrowed by an owner's Rules (`index-counts.ts`).
//
// What no source has is answered empty: ratings, Tag images, Performer Tags, galleries and groups.

import { aboutOwnTag, facetOf, isOwnTag, OWN_TAGS, ownTagsMeant } from "./own-tags.ts";
import { isBarredTag } from "../catalogue/adults-only.ts";
import type { NameKind } from "../catalogue/kind.ts";
import { thePornDBNames } from "../theporndb/names.ts";
import { isSourceId, sourceOfId } from "../catalogue/scene-id.ts";
import { CATALOGUE_SOURCES, type CatalogueSourceName } from "../catalogue/source.ts";
import { sourceAsked } from "../catalogue/source-asked.ts";
import { tell } from "../directory/collect.ts";
import { performerFacts, studioFacts, tagFacts } from "../directory/facts.ts";
import { Listed, type Ask, type Found } from "../directory/find.ts";
import { KINDS, leaveOut, overTables, type Question, readTables, rowsFor, rowsScrolled } from "../directory/state.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { sha256Hex } from "../playback/sha256.ts";
import type { DirectoryQuery, StashDB, StashPerformer, StashStudio, StashTag } from "../stashdb/client.ts";
import { askStashDb } from "../stashdb/lookups.ts";
import { asksNothing, isSet, passes, UnsupportedFilter, type IntCriterion } from "./criteria.ts";
import { directoryCriteria, localMatch, tableCriteria } from "./directory-criteria.ts";
import { boxRows, drawnRows, membersOf, notePairsBeside, scenesOf, type ListSources, type Mine, NAMED, type RowOf, type StashRow, tagOf } from "./directory-details.ts";
import { chooseLogos, toStashPerformer, toStashStudio, toStashTag, withRelatives } from "./directory-rows.ts";
import type { IndexCounts } from "./index-counts.ts";
import { keptAnswer } from "./kept-answers.ts";
import { namesShown, rowNamedIn } from "../javstash/names.ts";
import { keptLatin, keptNames, NoCatalogueSource, noteNames } from "./known-names.ts";
import { inGroups } from "../http-many.ts";
import { answeredPage, PageNotFoundYet, rowsFrom, type ListSource } from "./list-places.ts";
import { randomSeed } from "./random-order.ts";
import { type FindFilter, pageAsked } from "./scenes.ts";
import { sortInWords } from "./sort-words.ts";
import { letGoOfOldNames } from "./tag-ids.ts";
import { thePornDBList, thePornDBNamed } from "./theporndb-directory.ts";

/** Rows whose details JAVStash is asked for at once by Background work: of the pages after the one that is looked at. */
const ABOUT = 100;
/** The most one page may hold; Stash's `per_page: -1` ("all") is capped here too. */
export const MAX_DIRECTORY_PAGE = 200;

/** Scene and marker counts as criteria. The plugin has no markers, so every marker count is 0. */
function countTests(criteria: Record<string, unknown>): { none: boolean; keep?: (scenes: number) => boolean } {
  const test = (key: string, label: string) => {
    const c = criteria[key];
    if (!isSet(c)) return undefined;
    const ic = c as IntCriterion;
    if (typeof ic.value !== "number" && ic.modifier !== "IS_NULL" && ic.modifier !== "NOT_NULL") throw new UnsupportedFilter(label);
    return (n: number) => passes(ic, n);
  };
  const [markers, keep] = [test("marker_count", "number of markers"), test("scene_count", "number of Scenes")];
  return { none: markers?.(0) === false, ...(keep ? { keep } : {}) };
}

/** Whether a Stash filter asks for favourites only (`filter_favorites` on Performers, `favorite` elsewhere). */
const favouritesOnly = (criteria: Record<string, unknown>) => criteria.filter_favorites === true || criteria.favorite === true;

/** Performer criteria no stash-box filters its Performers by: StashDB accepts and ignores them (measured 2026-11-25). A Viewer's own are few enough to read. */
const NOT_FILTERED: [string, string][] = [["height", "height"], ["career_end_year", "career end"], ["tattoos", "tattoos"], ["piercings", "piercings"]];

/** Others StashDB ignores, which the lists' own table goes by. */
const NOT_FILTERED_YET: [string, string][] = [["hair_color", "hair colour"], ["eye_color", "eye colour"], ["breast_type", "breast type"], ["career_start_year", "career start"]];

/** The plugin's own sort, for its screen in Vela: the Viewer's favourites, the newest star first, then the rest with most Scenes first. */
export const FAVOURITES_FIRST = "favourites_first";

/** Stash's sorts the table has not, as a stash-box's. */
const BOX_SORTS: Record<string, string> = { updated_at: "UPDATED_AT", death_date: "DEATHDATE", latest_scene: "LAST_SCENE", debut: "DEBUT" };
/** Those of them the plugin can put a Viewer's own rows in order by: what a row says of itself. */
const OWN_SORTS: Record<string, (row: StashPerformer) => string | null | undefined> = { updated_at: (r) => r.updated, death_date: (r) => r.death_date };

/**
 * A Stash sort as the table's, `box` for one of a stash-box's. Without one a search comes best first, else Performers with most Scenes first, and Studios
 * and Tags by name. A Performer sort nobody has (height, weight, tag count…) is refused by name rather than answered in another order,
 * which looked like a sort that did nothing; career length as Stash refuses it (`performerSortOptions`, pkg/sqlite/performer.go, v0.32.1).
 */
function sortOf(kind: NameKind, filter: FindFilter): { sort?: Ask["sort"]; ascending?: boolean; box?: string } {
  const asked = filter.sort ?? "";
  const up = filter.direction !== "DESC";
  if (asked.startsWith("random")) return { sort: "random" };
  if (BOX_SORTS[asked] && (kind === "performer" || asked === "updated_at")) return { sort: kind === "performer" ? "scenes" : "name", ascending: kind !== "performer", box: BOX_SORTS[asked] };
  switch (asked) {
    case FAVOURITES_FIRST:
      return { sort: "scenes" };
    case "name":
      return { sort: "name", ascending: up };
    case "scenes_count":
      return { sort: "scenes", ascending: filter.direction === "ASC" };
    case "created_at":
      return { sort: "added", ascending: up };
    case "birthdate":
    case "career_start":
      if (kind === "performer") return { sort: asked === "birthdate" ? "born" : "career", ascending: up };
  }
  if (kind !== "performer") return asked === "" && filter.q?.trim() ? {} : { sort: "name", ascending: true };
  if (asked === "" || asked === "popularity" || asked === "rating" || asked === "rating100") return asked === "" && filter.q?.trim() ? {} : { sort: "scenes" };
  throw new UnsupportedFilter(`sort Performers by ${sortInWords(asked)} (no Catalogue source has such a sort)`, true);
}

/** The Viewer's own rows a list is of, in order: newest star first, or best rated first; null when it is of everybody. */
function ownIds(criteria: Record<string, unknown>, { starred, ratings = {} }: Mine): string[] | null {
  const rating = criteria.rating100 as IntCriterion | undefined;
  const stars = favouritesOnly(criteria) ? [...starred].reverse() : null;
  if (!isSet(rating)) return stars;
  if (passes(rating!, null)) throw new UnsupportedFilter("your rating matching ones you haven't rated");
  const rated = Object.keys(ratings).filter((id) => passes(rating!, ratings[id]!)).sort((a, b) => ratings[b]! - ratings[a]!);
  return stars ? stars.filter((id) => rated.includes(id)) : rated;
}

/** What is asked for a list, the Viewer's own beside it. */
interface ListAsked {
  filter: FindFilter;
  criteria: Record<string, unknown>;
  mine: Mine;
  /** The genders the Performers screens list; none given: all. */
  shown: string[];
}
interface ListAnswer {
  count: number;
  rows: object[];
}

/** The state of the index, and which of its Scenes are listed. */
const markOf = ({ view, ask }: IndexCounts): string => `${view.mark} ${sha256Hex(JSON.stringify(ask)).slice(0, 12)}`;

/** A page of the list of a kind. The first of the Tags begins with the plugin's own, those with a Scene listed. */
export async function findRows(host: Host, kind: NameKind, asked: ListAsked, sources: ListSources): Promise<ListAnswer> {
  const found = await sourcesRows(host, kind, asked, sources);
  // Kodi asks for those with Scenes.
  if (kind !== "tag" || Object.keys(asked.criteria).some((key) => key !== "scene_count")) return found;
  const { keep = () => true } = countTests(asked.criteria);
  const own = (await ownTagRows(host, ownTagsMeant(asked.filter.q), asked.mine.indexed)).filter((row) => row.scene_count > 0 && keep(row.scene_count));
  return { count: found.count + own.length, rows: [...((asked.filter.page ?? 1) === 1 ? own : []), ...found.rows] };
}

async function sourcesRows(host: Host, kind: NameKind, asked: ListAsked, sources: ListSources): Promise<ListAnswer> {
  const until = Date.now() + FILL_BUDGET_MS;
  for (let isFirst = true; ; isFirst = false) {
    const found = await overTables(host, () => pageOf(host, kind, asked, sources, isFirst));
    if (found !== "again") return found;
    // Those found to have no Scene stay out, so the next ask goes on from here.
    if (Date.now() > until) throw new PageNotFoundYet();
  }
}

/** Rows looked at beside a page's when one of it has no Scene listed. */
const LOOKED_AT = 200;
/**
 * So many left out of a list are a source's that is asked no more: whom it alone has are then all left out at once, those of a Scene Ether holds too, until the
 * count that is due has them again. Of fewer, each is looked at.
 */
const MANY_LEFT_OUT = 200;
/**
 * Whether every one of these has a Scene listed as their pages do. Between What to import or a Scene changing and the next count some have none: they are left
 * out of this list, and the page is cut again. The table is not told: one whose Scene is on its way into the index has none for a moment.
 */
async function areListed(host: Host, listed: Listed, question: Question, rows: number[], scenes: number[], more: () => number[], mine: Mine): Promise<boolean> {
  if (scenes.every((n) => n > 0)) return true;
  const others = more().filter((row) => !rows.includes(row));
  const numbers = [...scenes, ...(await scenesOf(listed, others, mine))];
  await leaveOut(host, listed.kind, question, [...rows, ...others].flatMap((row, i) => (numbers[i] === 0 ? [listed.number("no", row)] : [])));
  return false;
}

async function pageOf(host: Host, kind: NameKind, { filter, criteria, mine, shown }: ListAsked, sources: ListSources, isFirst: boolean): Promise<ListAnswer | "again"> {
  const counts = countTests(criteria);
  const query = directoryCriteria(kind, criteria);
  const { sort, ascending, box: boxSort } = sortOf(kind, filter);
  const own = ownIds(criteria, mine);
  if (counts.none) return { count: 0, rows: [] };
  if (!own) for (const [key, what] of NOT_FILTERED) if (key in query) throw new UnsupportedFilter(`${what} (no Catalogue source filters its Performers by it; available on your favourites)`);
  const { page, perPage } = pageAsked(filter, MAX_DIRECTORY_PAGE);
  const { ask: ofTable, left } = tableCriteria(query);
  const byRating = (filter.sort === "rating" || filter.sort === "rating100") && kind !== "tag";
  const sign = filter.direction === "ASC" ? 1 : -1;
  const ratings = mine.ratings ?? {};
  const rated = byRating ? Object.keys(ratings).sort((a, b) => sign * (ratings[a]! - ratings[b]!) || (a < b ? -1 : 1)) : [];
  const first = filter.sort === FAVOURITES_FIRST ? [...mine.starred].reverse() : rated;
  const { page: _, ...unpaged } = filter;
  const words = filter.q?.trim();
  const seed = sort === "random" ? randomSeed(filter.sort!) : undefined;
  const question = [unpaged, criteria, shown, own, first, seed ?? null];
  if (own) await knownHere(host, kind, own, sources);
  // What a row is counted of.
  const asked: Question = { asked: question, first: page === 1, mark: markOf(mine.indexed) };
  const { rows: all, but } = await rowsScrolled(host, kind, asked);
  const listed = new Listed(host, kind, all);
  if (listed.size === 0 && !own) return listNow(host, kind, { filter, criteria, mine, shown }, query, sources);

  const ask: Ask = {
    ...ofTable,
    ...(words ? { words } : {}),
    ...(counts.keep ? { numbers: { ...ofTable.numbers, scenes: counts.keep } } : {}),
    // One whose gender no source gives is listed.
    ...(kind === "performer" && shown.length > 0 && !own && !("gender" in query) ? { worded: { ...ofTable.worded, gender: (word) => word === null || shown.includes(word) } } : {}),
    ...(own ? { of: own } : {}),
    ...(first.length > 0 ? { first } : {}),
    ...(sort ? { sort } : {}),
    ...(ascending ? { ascending } : {}),
    ...(seed === undefined ? {} : { seed }),
    ...(own ? {} : { notOnlyOf: but.length >= MANY_LEFT_OUT ? await askedNoMore(host, kind, mine.indexed.ask.heldOnly) : [], but }),
  };
  /** Names a list for its next page. */
  const named = (more: string | null = null) => [question, more, ask.notOnlyOf ?? null, but];
  const from = (page - 1) * perPage;
  const answer = async (found: Found, count: number, rows: number[], later: number[][] = []): Promise<ListAnswer | "again"> => {
    const scenes = await scenesOf(listed, rows, mine);
    if (!own && !(await areListed(host, listed, asked, rows, scenes, () => found.rows(from, LOOKED_AT), mine))) return "again";
    return { count, rows: await drawnRows(host, listed, rows, scenes, mine, sources, later) };
  };
  /** A page of a list the table has all of, with those after it that a request holds: up to the end of a hundred rows, as many whole pages as are in them, or once this is their last the next hundred. */
  const pageIn = (found: Found) => {
    const whole = Math.floor(ABOUT / perPage);
    const pages = whole - ((page - 1) % whole) - 1 || whole;
    const later = whole === 0 ? [] : inGroups(found.rows(from + perPage, pages * perPage), perPage);
    return answer(found, found.count, found.rows(from, perPage), later);
  };
  if (own) {
    const ordered = await ownOrder(host, listed, own, filter, left, sources);
    // A sort a row says nothing of leaves the newest star first.
    const isSorted = byRating || (sort !== undefined && !boxSort && (filter.sort ?? "") !== "" && filter.sort !== "popularity") || (words && !filter.sort);
    const found = listed.find(named(), { ...ask, ...(ordered ? { of: ordered } : {}), ...(isSorted ? {} : { first: ordered ?? own }) });
    return pageIn(found);
  }
  if (Object.keys(left).length === 0 && !boxSort) {
    const found = listed.find(named(), ask);
    return pageIn(found);
  }

  const box = boxFor(sources);
  if (!box) throw new UnsupportedFilter(boxSort ? `sort by ${sortInWords(filter.sort!)} (only StashDB and JAVStash have it, and neither can be asked now)` : "a filter only StashDB or JAVStash can check, and neither can be asked now", true);
  // What the table can judge it judges: the source is asked for the rest, with what narrows it.
  const input: Unpaged = {
    sort: boxSort ?? { name: "NAME", added: "CREATED_AT", born: "BIRTHDATE", career: "CAREER_START_YEAR" }[sort as string] ?? (kind === "performer" ? "SCENE_COUNT" : "NAME"),
    direction: boxSort || sort === "name" || sort === "added" || sort === "born" || sort === "career" ? (filter.direction === "DESC" ? "DESC" : "ASC") : filter.direction === "ASC" ? "ASC" : "DESC",
    ...(words ? { names: words } : {}), ...query,
  };
  if (!boxSort) {
    const ids = await idsOf(host, box, kind, input);
    if (ids) {
      const found = listed.find(named(sha256Hex(ids.join())), { ...ask, among: ids });
      return pageIn(found);
    }
  }
  const found = listed.find(named(), ask);
  // Without a sort of its own the criterion's rows are the source's alone.
  const rest = Object.keys(left).length > 0 ? null : listed.find(named("rest"), { ...ask, notOf: box.source });
  const got = await inBoxOrder(host, box, listed, input, found, from, perPage);
  if (!rest) return answer(found, got.count, got.rows);
  const more = got.rows.length < perPage ? rest.rows(Math.max(0, from - got.count), perPage - got.rows.length) : [];
  return answer(found, found.count, [...got.rows, ...more]);
}

/** The sources that were asked when the lists were counted and are not now: whom they alone have no list shows until the next count, which is due at once. */
async function askedNoMore(host: Host, kind: NameKind, heldOnly: readonly string[] = []): Promise<CatalogueSourceName[]> {
  if (heldOnly.length === 0) return [];
  const { now } = await readTables(host, kind);
  return now?.counted ? CATALOGUE_SOURCES.filter((source) => heldOnly.includes(source) && !now.counted!.heldOnly.includes(source)) : [];
}

/** Tells the table of a Viewer's own rows it has nothing of: starred before it was there, with no Scene in the index. */
async function knownHere(host: Host, kind: NameKind, own: string[], { stashdb, javstash, theporndb, answerBy }: ListSources): Promise<void> {
  const listed = new Listed(host, kind, await rowsFor(host, kind));
  const lacking = own.filter((id) => listed.shownBy(id) === -1).slice(0, MOST_NAMED);
  if (lacking.length === 0) return;
  const names = new Map([...(await keptNames(host, kind, lacking)), ...(await thePornDBNames(host, kind, lacking.filter((id) => sourceOfId(id) === "theporndb")))]);
  for (const [source, db] of [["stashdb", stashdb], ["javstash", javstash], ["theporndb", undefined]] as const) {
    const wanted = lacking.filter((id) => sourceOfId(id) === source);
    if (wanted.length === 0) continue;
    const found = db && kind === "performer" ? await boxRows(db, kind, wanted.map((id) => ({ id, name: "" }))) : new Map<string, RowOf[NameKind]>();
    if (db && kind !== "performer") for (const [id, name] of await namesById(db, kind, wanted.filter((id) => !names.has(id)))) names.set(id, name);
    if (source === "theporndb" && theporndb) for (const [id, name] of await thePornDBNamed(host, kind, wanted.filter((id) => !names.has(id)), answerBy)) names.set(id, name);
    await tellOf(host, kind, wanted.flatMap((id) => found.get(id) ?? (names.has(id) ? [{ id, name: names.get(id)! }] : [])));
  }
}
/** Keeps what a source's own record says of these, for the lists. Never throws: it is told again when one is opened again. */
const tellOf = (host: Host, kind: NameKind, rows: ({ id: string; name: string } & Partial<RowOf[NameKind]>)[], seen = false): Promise<void> =>
  tell(host, kind, rows.map((row) => ({ ...(kind === "performer" ? performerFacts(row, "urls" in row) : kind === "studio" ? studioFacts(row as StashStudio, "urls" in row) : tagFacts(row as StashTag, "aliases" in row)), ...(seen ? { seen: true as const } : {}) }))).catch(() => undefined);

/** At most this many of a Viewer's own rows the table lacks are named for one answer, a request a hundred. */
const MOST_NAMED = 2000;
/** The names by id a stash-box has of these: it leaves out one it does not have, so those of such a request are asked by halves. */
async function namesById(db: StashDB, kind: NameKind, ids: string[]): Promise<[id: string, name: string][]> {
  if (ids.length > BATCH) return (await Promise.all(Array.from({ length: Math.ceil(ids.length / BATCH) }, (_, i) => namesById(db, kind, ids.slice(i * BATCH, (i + 1) * BATCH))))).flat();
  const names = ids.length === 0 ? [] : await db.names(kind, ids).catch(() => []);
  if (names.length === ids.length) return ids.map((id, i) => [id, names[i]!]);
  if (names.length === 0) return [];
  const half = Math.ceil(ids.length / 2);
  return [...(await namesById(db, kind, ids.slice(0, half))), ...(await namesById(db, kind, ids.slice(half)))];
}
/** At most this many of a Viewer's own rows are read at once, to filter or sort them by what only their source tells. */
const MAX_OWN = 500;
/** A Viewer's own that pass what only their source can judge, in the order asked where that is one of `OWN_SORTS`; null when neither is asked. */
async function ownOrder(host: Host, listed: Listed, own: string[], { sort, direction }: FindFilter, left: Record<string, unknown>, { stashdb, javstash }: ListSources): Promise<string[] | null> {
  const valueOf = OWN_SORTS[sort ?? ""];
  if (Object.keys(left).length === 0 && !valueOf) return null;
  const keep = localMatch(left);
  const asked = own.slice(0, MAX_OWN).flatMap((id) => {
    const row = listed.shownBy(id);
    return row === -1 ? [] : [{ id: listed.idOf(row), name: listed.ownName(row) }];
  });
  const rows = new Map<string, RowOf[NameKind]>();
  for (const [source, db] of [["stashdb", stashdb], ["javstash", javstash]] as const) {
    const theirs = asked.filter(({ id }) => sourceOfId(id) === source);
    if (db && theirs.length > 0) for (const [id, row] of await boxRows(db, listed.kind, theirs)) rows.set(id, row);
  }
  const passing = Object.keys(left).length === 0 ? asked.map(({ id }) => id) : asked.flatMap(({ id }) => (rows.has(id) && keep(rows.get(id) as StashPerformer) ? [id] : []));
  if (!valueOf) return passing;
  const value = (id: string) => (rows.has(id) ? valueOf(rows.get(id) as StashPerformer) : null) ?? null;
  const sign = direction === "DESC" ? -1 : 1;
  return passing.sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    return x === null || y === null ? Number(x === null) - Number(y === null) : sign * (x < y ? -1 : x > y ? 1 : 0);
  });
}

/** A query of a stash-box but for its page. Spelled out, as `DirectoryQuery` takes any criterion by its key. */
type Unpaged = Pick<DirectoryQuery, "sort" | "direction"> & Record<string, unknown>;
interface Box {
  source: "stashdb" | "javstash";
  db: StashDB;
  /** Rows of a search or filter read whole at most, in requests of a hundred: of JAVStash, a tenth of its minute. */
  most: number;
}
const boxFor = ({ stashdb, javstash }: ListSources): Box | null => (stashdb ? { source: "stashdb", db: stashdb, most: 2000 } : javstash ? { source: "javstash", db: javstash, most: 500 } : null);
const BATCH = 100;
/** How long one answer goes on reading. */
const FILL_BUDGET_MS = 8000;

/** A page of a stash-box's own list. */
async function boxPage<K extends NameKind>(db: StashDB, kind: K, input: DirectoryQuery): Promise<{ count: number; rows: RowOf[K][] }> {
  const read = async (): Promise<{ count: number; rows: RowOf[NameKind][] }> => {
    if (kind === "performer") return db.performers(input).then((r) => ({ count: r.count, rows: r.performers }));
    return kind === "studio" ? db.studios(input).then((r) => ({ count: r.count, rows: r.studios })) : db.tags(input).then((r) => ({ count: r.count, rows: r.tags }));
  };
  return read().catch((caught: unknown) => {
    // A criterion names a value there is not ("a" as an ethnicity): said plainly, not with the source's enum error.
    const m = /([A-Z0-9_]+) is not a valid ([A-Za-z]+?)(?:Filter)?Enum/.exec(caught instanceof Error ? caught.message : String(caught));
    if (!m) throw caught;
    const what = m[2]!.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace("color", "colour");
    throw new UnsupportedFilter(`"${m[1]!.toLowerCase().replace(/_/g, " ")}" as ${/^[aeiou]/.test(what) ? "an" : "a"} ${what} (there is no such value)`);
  }) as Promise<{ count: number; rows: RowOf[K][] }>;
}

/** The ids a stash-box has for a query, whatever the order; null when they are too many to read at once. */
async function idsOf(host: Host, { source, db, most }: Box, kind: NameKind, input: Unpaged): Promise<string[] | null> {
  return keptAnswer(host, ["ids", source, kind, { ...input, sort: "NAME", direction: "ASC" }], async () => {
    const batch = (page: number) => boxPage(db, kind, { ...input, sort: "NAME", direction: "ASC", page, per_page: BATCH });
    const first = await batch(1);
    if (first.count > most) return null;
    const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.count / BATCH) - 1) }, (_, i) => batch(i + 2)));
    return [first, ...rest].flatMap((r) => r.rows.map((row) => row.id));
  });
}

/** The rows of `found` in a stash-box's own order, those it tells of; and how many they are, as far as was read. */
async function inBoxOrder(host: Host, box: Box, listed: Listed, input: Unpaged, found: Found, from: number, want: number): Promise<{ count: number; rows: number[] }> {
  const { kind } = listed;
  const all = new Set(found.rows(0, found.count));
  const source: ListSource<{ id: string }, number> = {
    size: BATCH,
    read: async (page) => {
      const got = await boxPage(box.db, kind, { ...input, page, per_page: BATCH });
      return { rows: got.rows, total: got.count };
    },
    keep: (rows) => [...new Set(rows.map(({ id }) => listed.shownBy(id)))].filter((row) => all.has(row)),
    most: Math.min(40, box.most / BATCH),
    deadlineMs: Date.now() + FILL_BUDGET_MS,
  };
  const { count, list } = answeredPage(await rowsFrom(host, JSON.stringify(["in the order of", box.source, kind, input, listed.rows.key, found.count]), source, from, want));
  return { count, rows: list };
}

/** A source's own list while nobody is known here yet: StashDB's, else ThePornDB's. */
async function listNow(host: Host, kind: NameKind, { filter, criteria, mine, shown }: ListAsked, query: Record<string, unknown>, sources: ListSources): Promise<ListAnswer> {
  const { stashdb: db } = sources;
  if (db) {
    for (const [key, what] of NOT_FILTERED_YET) if (key in query) throw new UnsupportedFilter(`${what} until the first of StashDB's Scenes are read`);
    const { page, perPage } = pageAsked(filter, MAX_DIRECTORY_PAGE);
    const genders = kind === "performer" && shown.length > 0 && !("gender" in query) ? shown : [];
    const up = filter.direction !== "DESC";
    const by = { name: "NAME", created_at: "CREATED_AT", ...BOX_SORTS, ...(kind === "performer" ? { birthdate: "BIRTHDATE", career_start: "CAREER_START_YEAR" } : {}) }[filter.sort ?? ""];
    const order: Pick<DirectoryQuery, "sort" | "direction"> = by ? { sort: by, direction: up ? "ASC" : "DESC" } : kind === "performer" ? { sort: "POPULARITY", direction: "DESC" } : { sort: "NAME", direction: "ASC" };
    const input: Unpaged = { ...order, ...(filter.q?.trim() ? { names: filter.q.trim() } : {}), ...query, ...(genders.length === 1 ? { gender: genders[0] } : {}) };
    const source: ListSource<RowOf[NameKind], RowOf[NameKind]> = {
      size: BATCH,
      read: async (n) => boxPage(db, kind, { ...input, page: n, per_page: BATCH }).then(({ count, rows }) => ({ rows, total: count })),
      keep: (rows) => (kind === "performer" ? (rows as StashPerformer[]).filter((p) => p.scene_count !== 0 && (genders.length <= 1 || (p.gender && genders.includes(p.gender)))) : kind === "tag" ? rows.filter(({ name }) => !isBarredTag(name)) : rows),
      most: 10,
      deadlineMs: Date.now() + FILL_BUDGET_MS,
    };
    const { count, list } = answeredPage(await rowsFrom(host, JSON.stringify(["now", kind, input, genders]), source, (page - 1) * perPage, perPage));
    await noteNames(host, kind, list);
    const logos = kind === "studio" ? await chooseLogos(host, withRelatives(list as StashStudio[]), sources.newLogos) : undefined;
    const isStarred = (id: string) => mine.starred.includes(id);
    return {
      count,
      rows: list.map((row) => (kind === "tag" ? toStashTag(row as StashTag, 0, isStarred(row.id)) : kind === "studio" ? toStashStudio(row as StashStudio, 0, isStarred(row.id), mine.ratings?.[row.id] ?? null, logos) : toStashPerformer(row as StashPerformer, 0, isStarred(row.id), mine.ratings?.[row.id] ?? null))),
    };
  }
  if (sources.theporndb) {
    const asked = Object.fromEntries(Object.entries(criteria).filter(([, c]) => isSet(c) && c !== false && !asksNothing(c)));
    return thePornDBList(host, kind, filter, asked, shown, sources.answerBy);
  }
  if (!db && !sources.javstash) throw new NoCatalogueSource(false);
  return { count: 0, rows: [] };
}

/** How many of each kind the lists have, for the home screen. */
export async function listSizes(host: Host, shown: string[]): Promise<{ performers: number; studios: number; tags: number }> {
  const notAsked: CatalogueSourceName[] = [];
  for (const source of CATALOGUE_SOURCES) if (!(await sourceAsked(host, source).catch(() => true))) notAsked.push(source);
  const [performers, studios, tags] = await Promise.all(KINDS.map((kind) => overTables(host, async () => {
    const listed = new Listed(host, kind, await rowsFor(host, kind));
    const notOnlyOf = await askedNoMore(host, kind, notAsked);
    return listed.find(["size", shown, notOnlyOf], { notOnlyOf, ...(kind === "performer" && shown.length > 0 ? { worded: { gender: (word) => word === null || shown.includes(word) } } : {}) }).count;
  })));
  return { performers: performers!, studios: studios!, tags: tags! };
}

/** The names of the Studios (networks among them) or Tags with a Scene listed, as each source has them: for reading a search. */
export async function namesListed(host: Host, kind: "studio" | "tag"): Promise<string[]> {
  return overTables(host, async () => new Listed(host, kind, await rowsFor(host, kind)).namesWithScenes());
}

// ---------------------------------------------------------------------------------------------
// One of them, as its page is opened

/** Does this with all the rows of a kind. */
const overListed = <T>(host: Host, kind: NameKind, work: (listed: Listed) => Promise<T>): Promise<T> => overTables(host, async () => work(new Listed(host, kind, await rowsFor(host, kind))));
const sceneCount = async (indexed: IndexCounts, kind: NameKind, row: { id: string; name: string }): Promise<number> => (await indexed.of(kind, [row]))[0]!;
/** The Scenes of one that is opened, with those of whoever the lists show it for since their table was made: their page lists them from now on. */
function scenesOfOpened(host: Host, kind: NameKind, row: { id: string; name: string }, mine: Mine): Promise<number> {
  return overListed(host, kind, async (listed) => {
    const at = listed.shownBy(row.id);
    if (at === -1 || listed.idOf(at) !== row.id) return sceneCount(mine.indexed, kind, row);
    await notePairsBeside(host, listed, [at]);
    return (await mine.indexed.of(kind, [[row, ...membersOf(listed, [at])[0]!.slice(1)]]))[0]!;
  });
}
/** Whether a stash-box's page of the id can be read: StashDB's or JAVStash's, each from its own `db`. */
const ofStashBox = (id: string) => sourceOfId(id) === "stashdb" || sourceOfId(id) === "javstash";

export async function findPerformer(host: Host, db: StashDB, id: string, mine: Mine) {
  if (!ofStashBox(id)) return null;
  const p = await db.performer(id);
  if (!p) return null;
  if (sourceOfId(id) === "stashdb") await askStashDb(host, { kind: "performer", id });
  await noteNames(host, "performer", [p]);
  const scenes = await scenesOfOpened(host, "performer", p, mine);
  await tellOf(host, "performer", [p], scenes > 0);
  return toStashPerformer(p, scenes, mine.starred.includes(p.id), mine.ratings?.[p.id] ?? null);
}

export async function findStudio(host: Host, db: StashDB, id: string, mine: Mine) {
  if (!ofStashBox(id)) return null;
  const s = await db.studio(id);
  if (!s) return null;
  if (sourceOfId(id) === "stashdb") await askStashDb(host, { kind: "studio", id });
  await noteNames(host, "studio", [s]);
  const logos = await chooseLogos(host, withRelatives([s]));
  const scenes = await scenesOfOpened(host, "studio", s, mine);
  await tellOf(host, "studio", [s], scenes > 0);
  return toStashStudio(s, scenes, mine.starred.includes(s.id), mine.ratings?.[s.id] ?? null, logos);
}

export async function findTag(host: Host, db: StashDB, id: string, mine: Mine) {
  if (!ofStashBox(id)) return null;
  const t = await db.tag(id);
  if (!t) return null;
  if (sourceOfId(id) === "stashdb") await letGoOfOldNames(host, t.id, t.name);
  await noteNames(host, "tag", [t]);
  const scenes = await scenesOfOpened(host, "tag", t, mine);
  await tellOf(host, "tag", [t], scenes > 0);
  return toStashTag(t, scenes, mine.starred.includes(t.id));
}

/** One of a list as the lists know it, or by its kept name alone, with what `sources` add: none, while its own cannot be asked. Null when neither has it. */
export function keptRow(host: Host, kind: NameKind, id: string, mine: Mine, sources = NONE_ASKED): Promise<StashRow | null> {
  if (kind === "tag" && isOwnTag(id)) return ownTagRows(host, [id], mine.indexed).then(([row]) => row!);
  return overListed(host, kind, async (listed) => {
    const row = listed.shownBy(id);
    if (row !== -1 && listed.named(row).name !== "") return (await drawnRows(host, listed, [row], await scenesOf(listed, [row], mine), mine, sources))[0]!;
    const name = (await keptNames(host, kind, [id])).get(id);
    if (!name) return null;
    const scenes = await sceneCount(mine.indexed, kind, { id, name });
    const [isStarred, rating] = [mine.starred.includes(id), mine.ratings?.[id] ?? null];
    if (kind === "tag") return toStashTag(tagOf(id, name), scenes, isStarred);
    return kind === "studio" ? toStashStudio(NAMED.studio(id, name), scenes, isStarred, rating) : toStashPerformer(rowNamedIn({ ...NAMED.performer(id, name), ...keptLatin(host, id) }, await namesShown(host)), scenes, isStarred, rating);
  });
}
const NONE_ASKED: ListSources = { stashdb: null, javstash: null, theporndb: false, answerBy: undefined };

/** Every id of what the lists show as one with this, that of the row shown first: its own alone where they do not have it. A Tag of ThePornDB's they have by its name. */
export function idsOfRow(host: Host, kind: NameKind, id: string): Promise<string[]> {
  return overListed(host, kind, async (listed) => {
    let row = listed.shownBy(id);
    if (row === -1 && kind === "tag") {
      const name = (await thePornDBNames(host, kind, [id])).get(id);
      row = name ? listed.shownNamed(name) : -1;
    }
    const ids = row === -1 ? [] : listed.allOf(row).map((one) => listed.idOf(one)).filter(isSourceId);
    return ids.includes(id) ? ids : [...ids, id];
  });
}

/** A row opened, with the picture of another source that has them too where its own has none. */
export async function withPicture<T extends { id: string; image_path: string | null }>(host: Host, kind: "performer" | "studio", opened: T | null, mine: Mine, sources: ListSources): Promise<T | null> {
  if (!opened || opened.image_path) return opened;
  return overListed(host, kind, async (listed) => {
    const row = listed.shownBy(opened.id);
    if (row === -1 || listed.allOf(row).length === 1) return opened;
    const [other] = await drawnRows(host, listed, [row], [0], mine, { ...sources, stashdb: null }).catch(() => []);
    return { ...opened, image_path: other?.image_path ?? null };
  });
}

/**
 * A Tag by its name alone, when no source is known to have it (`tagNamed`): its page, over the
 * Scenes that carry it, saying `why` it cannot be starred. Null when no Scene here carries it.
 */
export async function heldTag(name: string, why: string | null, indexed: IndexCounts) {
  const listed = await sceneCount(indexed, "tag", { id: name, name });
  return listed > 0 ? toStashTag(tagOf(name, name, why), listed) : null;
}

/** The plugin's own Tags of these names (`own-tags.ts`), as their pages and a list have them. */
export async function ownTagRows(host: Host, names: string[], indexed: IndexCounts) {
  const last = countedLast(host);
  const of = markOf(indexed);
  // Half a second in a full index, and each page of a list has its count.
  if (last.of !== of) Object.assign(last, { of, scenes: await indexed.any(OWN_TAGS.map((name) => [facetOf(name)])) });
  return names.map((name) => toStashTag(tagOf(name, name, aboutOwnTag(name)), last.scenes[OWN_TAGS.indexOf(name)]!));
}
const countedLast = instanceMemory(() => ({ of: "", scenes: [] as number[] }));
