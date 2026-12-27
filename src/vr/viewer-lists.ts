// Which lists a Viewer has in a VR player, and the ids of each from the Scene index. A request asks for the Scenes held alone, and
// Background work for all of them, to fetch those not held (`lists-task.ts`).
//
// None of a Viewer's ids are kept: a list is asked of the index in some tens of milliseconds, so what they star, rate, play or save shows at
// once, and nothing kept can name a Scene that is gone or Merged since. Only what no request has the time for is kept (`lists-record.ts`).

import { trendingIds } from "../catalogue/trending.ts";
import { markedScenes, VR_TAGS } from "../catalogue/vr.ts";
import type { BrowseFacetAlt, Host, KindBrowseQuery } from "../host.ts";
import { sceneIndex, type IndexView } from "../index/scene-index.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { CATALOGUE_SOURCES } from "../catalogue/source.ts";
import { keptNames, nameLookup, noteStudioNames } from "../stash/known-names.ts";
import { nameReader, searchReader } from "../stash/name-reader.ts";
import { bothOf } from "../stash/query-both.ts";
import { askOfRows, rowsAsked, type RowsAsked } from "../stash/rows-listed.ts";
import { savedCriteria } from "../stash/saved-form.ts";
import { sceneFinder } from "../stash/scene-finder.ts";
import type { FindFilter, NameLookup } from "../stash/scenes.ts";
import { noteTagIds } from "../stash/tag-ids.ts";
import { etherStateOf, ViewerState, type Preset, type Watched } from "../stash/viewer-state.ts";
import { thePornDBNames } from "../theporndb/names.ts";
import { performerTwins } from "../theporndb/performer-pair-store.ts";
import { studioTwins } from "../theporndb/stashdb-lists.ts";
import { type DayChoice, readLists } from "./lists-record.ts";

interface Stretch {
  ids: string[];
  /** How many the whole list has. */
  count: number;
}

export interface ViewerList {
  name: string;
  /** Its ids from a place on. */
  ids(offset: number, limit: number): Promise<Stretch>;
  /** Its first Scenes are Prepared ahead. */
  prepared?: true;
}

/** The most Studios with a list of their own. */
const STUDIOS = 10;
/** A list has at most as many. */
export const LIST_SIZE = 50;
/** Held VR Scenes read at once: more than Background work and a Viewer's Plays bring in for long. */
const MOST_HELD = 2_000;
export const MOST_LISTS = 25;

const NONE: Stretch = { ids: [], count: 0 };
const NEWEST = "released:desc";
const VR: KindBrowseQuery = { facets: { tags: [...VR_TAGS] } };
/** The rows of a Viewer's lists that are VR Scenes: by their Tags, or by id those a file's name says are (`marked`). */
async function vrRows(host: Host, view: IndexView, marked: string[], touched: () => Promise<string[]>): Promise<RowsAsked> {
  const rows = await rowsAsked(host, view, touched);
  const among: KindBrowseQuery[] = marked.length > 0 ? [VR, { facets: { stashId: marked } }] : [VR];
  return { ...rows, any: among.flatMap((vr) => rows.any.map((q) => bothOf(q, vr))) };
}

/** Names no source is asked for. One not kept fails the filter that has it: it would list other Scenes than it says. */
const namesKept = (host: Host): NameLookup => async (kind, ids) => {
  const names = new Map([...(await keptNames(host, kind, ids)), ...(await thePornDBNames(host, kind, ids.filter((id) => sourceOfId(id) === "theporndb")))]);
  return ids.map((id) => names.get(id) ?? failed(`no name is kept for ${kind} ${id}`));
};
/** Names as their source gives them, kept for the requests after: no Scene held need have them, as with a Tag left out. */
const namesAsked = (host: Host): NameLookup => async (kind, ids) => {
  const lookUp = nameLookup(host);
  const known = (await Promise.all(ids.map(async (id) => (await lookUp(kind, [id])).map((name) => ({ id, name }))))).flat();
  if (kind === "studio") await noteStudioNames(host, known);
  if (kind === "tag") await noteTagIds(host, new Map(known.map(({ id, name }) => [name, id])));
  return known.map(({ name }) => name);
};
const failed = (why: string): never => {
  throw new Error(why);
};

/**
 * A Viewer's lists in their order, some of which may turn out empty. `held`: of the Scenes held, and no source is asked anything.
 * `marked`: the Local Scenes that are VR Scenes by their files' names (`markedScenes`).
 */
export async function listsOf(host: Host, viewer: string | null, { held, marked }: { held: boolean; marked: string[] }): Promise<ViewerList[]> {
  const view = await sceneIndex(host).at();
  const state = viewer ? new ViewerState(host.kv, viewer, etherStateOf(host)) : null;
  const history: Record<string, Watched> = (await state?.history()) ?? {};
  const asked = await vrRows(host, view, marked, async () => Object.keys(history));
  const rowsHeld: RowsAsked = { ...asked, heldOnly: [...CATALOGUE_SOURCES] };
  const rows = held ? rowsHeld : asked;
  const favourites = (await state?.favourites()) ?? { performer: [], studio: [], tag: [] };

  const newest = (query: KindBrowseQuery) => (offset: number, limit: number) => view.page({ query: { ...query, sort: NEWEST }, ...askOfRows(rows), offset, limit });
  // Read once for the lists that need no more than which Scenes these are: to look 500 ids up in the whole index costs as much as to read this.
  const near = held ? await newest({})(0, MOST_HELD) : null;
  const all = near && near.count <= near.ids.length ? near.ids : null;
  const listed = new Set(all ?? []);
  // A title played or rated as the Scene of a source that is not listed stays that Scene in a list that names it, which the index alone settles.
  const unlisted = new Set(all ? (await view.page({ query: {}, ...askOfRows(rows), everyRow: true, offset: 0, limit: MOST_HELD })).ids.filter((id) => !listed.has(id)) : []);
  const tellsAll = (ids: string[]): boolean => all !== null && !ids.some((id) => unlisted.has(id));
  const cut = (ids: string[]) => async (offset: number, limit: number): Promise<Stretch> => ({ ids: ids.slice(offset, offset + limit), count: ids.length });
  /** Those of these the index lists, in this order. */
  const inOrder = (ids: string[]) => async (offset: number, limit: number): Promise<Stretch> => {
    if (ids.length === 0) return NONE;
    const found = tellsAll(ids) ? listed : new Set((await view.page({ query: { facets: { stashId: ids } }, ...askOfRows(rows), offset: 0, limit: ids.length })).ids);
    return cut(ids.filter((id) => found.has(id)))(offset, limit);
  };
  /** The Scenes with a value of the Viewer's own, by a number of theirs, the highest first. */
  const theirs = (value: (w: Watched) => number | undefined, by: (w: Watched) => number | undefined) =>
    inOrder(Object.entries(history).filter(([, w]) => value(w)).sort(([a, v], [b, w]) => (by(w) ?? 0) - (by(v) ?? 0) || (a < b ? -1 : 1)).map(([id]) => id));

  const names = held ? namesKept(host) : namesAsked(host);
  const favourite = await anyFavourite(host, favourites, names);
  const played = Object.entries(history).flatMap(([id, w]) => (w.plays ? [id] : []));
  const without = (ids: string[]) => {
    const those = new Set(ids);
    if (all && tellsAll(ids)) return cut(all.filter((id) => !those.has(id)));
    return newest(ids.length > 0 ? { excludeFacets: { stashId: ids } } : {});
  };
  const day = await readLists(host);
  const finder = sceneFinder(host, {
    id: viewer,
    names,
    favouritePerformers: favourites.performer,
    ...(state ? { history: async () => history } : {}),
    // Words that name a Studio, Performer or Tag are read as Background work last asked them; else the search is as typed.
    understand: held ? searchReader(host, undefined, nameReader(host, undefined, async () => failed("no source is asked"))) : searchReader(host),
    groups: { host, viewer, favourites, names },
  });
  const saved = ({ name, find_filter, object_filter }: Preset): ViewerList => ({
    name,
    async ids(offset, limit) {
      try {
        const { q, sort, direction } = (find_filter ?? {}) as FindFilter;
        const of = (rows: RowsAsked, offset: number, limit: number) => finder.ids({ q, sort, direction }, savedCriteria(object_filter), rows, offset, limit);
        // In a random order each run would bring as many others.
        if (!held && String(sort).startsWith("random") && (await of(rowsHeld, 0, 1)).count >= LIST_SIZE) return NONE;
        return await of(rows, offset, limit);
      } catch {
        // One that cannot be read is left out.
        return NONE;
      }
    },
  });

  return [
    { name: "Ready to play", ids: newest({ facets: { availability: ["yes"] } }) },
    { name: "Continue watching", ids: theirs((w) => w.resume, (w) => w.playedAt) },
    { name: "Recent", ids: without([]), prepared: true },
    ...(favourite ? [{ name: "Your Favourites", ids: newest({ anyOf: [favourite] }), prepared: true as const }] : []),
    { name: "Trending", ids: inOrder(await trendingIds(host)), prepared: true },
    { name: "Top rated by you", ids: theirs((w) => w.rating, (w) => w.rating) },
    { name: "Not watched yet", ids: without(played) },
    { name: "Random", ids: inOrder(day?.random ?? []) },
    ...((await state?.presets()) ?? []).filter((p) => p.mode === "SCENES").slice(0, MOST_LISTS).map(saved),
    ...(day?.studios ?? []).map((name) => ({ name, ids: newest({ facets: { studio: [name] } }) })),
  ];
}

/** A Scene with any of the Viewer's favourite Performers or Studios; null with no Favourite. A Studio whose name is not known now is passed over. */
async function anyFavourite(host: Host, { performer, studio }: { performer: string[]; studio: string[] }, names: NameLookup): Promise<BrowseFacetAlt[] | null> {
  const nameOf = (id: string) => names("studio", [id]).catch(() => []);
  const any = [
    { field: "performerIds", values: await performerTwins(host.kv, performer) },
    { field: "studio", values: (await Promise.all((await studioTwins(host.kv, studio)).map(nameOf))).flat() },
  ].filter(({ values }) => values.length > 0);
  return any.length > 0 ? any : null;
}

/** The day's choice, of the Scenes any Viewer may list. */
export async function chooseForDay(host: Host, day: number): Promise<DayChoice> {
  const view = await sceneIndex(host).at();
  const ask = { query: {}, ...askOfRows(await vrRows(host, view, await markedScenes(host), async () => [])) };
  const scenes = new Map<string, number>();
  for (let from: number | null = 0; from !== null; ) {
    const { values, counts, next } = await view.values("studio", ask, from);
    values.forEach((name, i) => scenes.set(name, (scenes.get(name) ?? 0) + counts[i]!));
    from = next;
  }
  const studios = [...scenes].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1)).slice(0, STUDIOS).map(([name]) => name);
  return { random: (await view.page({ ...ask, offset: 0, limit: LIST_SIZE, random: day })).ids, studios };
}
