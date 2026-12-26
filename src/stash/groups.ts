// StashFlow's Groups: lists of Scenes the plugin makes, shown on StashFlow's Groups tab (hidden by
// default: Settings → Interface → Customize Tabs).
//
// StashFlow (v1.42/1.43) asks `FindGroups($filter, $group_filter)` and `FindGroup($id)` for
// `id name date rating100 director synopsis scene_count sub_group_count`, and lists a Group's
// Scenes with an ordinary `FindScenes` whose `scene_filter.groups` is
// `{value: [id], modifier: INCLUDES, depth?}`. It cannot create or change a Group, so every Group
// here is the plugin's own:
//
// | Id | Group | Scenes, in this order |
// |---|---|---|
// | `trending` | Trending on StashDB | StashDB's trending list (`catalogue/trending.ts`), most trending first; listed only with a StashDB key |
// | `prepared` | Newly prepared | Scenes lately made Available (`playback/prepared.ts`, then the prewarm job's finished ids), newest first, Available only |
// | `fav-newest` | Your favourites' newest | the newest Scenes with the Viewer's favourite Performers or Studios (a Studio alone, not its sub-studios), newest first; listed only to a Viewer with favourites |
// | `unmatched` | Unmatched: every Local Scene (`local/scenes.ts`), newest first; listed once a folder is picked for the local library |
// | `matched` | Matched files: every Scene of a Catalogue source with a Local file, newest first; listed as Unmatched is |
//
// The first three are **listed** Groups: Scene ids, in the list's order (`ScenePlan.order`). The others are
// **criteria** Groups, which can outgrow any list: the plugin's own criteria `local_scene` and
// `local_matched` (`sceneQuery`), put into the request's. **A listed Group's own order wins** over the request's sort (StashFlow sends
// its usual Scene sort with a Group); the request's other criteria still narrow the Group.
//
// **Cost.** Listing Groups reads a few small keys (trending, prepared, the local library's) and,
// for each Group on the page asked, its count and newest Scene from the Scene index.

import { readTrending } from "../catalogue/trending.ts";
import type { Host, KindItemInput } from "../host.ts";
import { knownLocalRoots } from "../local/roots.ts";
import { LocalFileStore } from "../local/store.ts";
import { readPrepared } from "../playback/prepared.ts";
import { readPrewarmState } from "../playback/prewarm-queue.ts";
import { isSaved } from "../secret.ts";
import { readApiKey } from "../stashdb/key.ts";
import { idsOf, isSet, UnsupportedFilter } from "./criteria.ts";
import { indexCounts } from "./index-counts.ts";
import { bothOf } from "./query-both.ts";
import { type FindFilter, type NameLookup } from "./scenes.ts";
import { performerTwins } from "../theporndb/performer-pair-store.ts";
import { studioTwins } from "../theporndb/stashdb-lists.ts";
import { isoDate, toStashScene } from "./stash-scene.ts";
import type { Favourites } from "./viewer-state.ts";
import { instanceMemory } from "../instance-memory.ts";

type Item = KindItemInput & { unavailable?: unknown };

export const TRENDING_GROUP = "trending";
export const PREPARED_GROUP = "prepared";
export const FAVOURITES_GROUP = "fav-newest";
/** Every Local Scene (local library, ticket 05; grilling decision 20). */
export const UNMATCHED_GROUP = "unmatched";
/** Every Scene of a Catalogue source with a Local file (#123): the plugin's `local_matched` criterion. */
export const MATCHED_GROUP = "matched";
/** A listed Group holds at most this many Scenes. */
export const GROUP_SCENES_MAX = 200;
/** The favourites' Group's Scene ids are kept this long, so its pages stay put while browsed. */
export const FAVOURITES_TTL_MS = 5 * 60_000;
/** One Group. */
export interface Group {
  id: string;
  name: string;
  synopsis: string;
  /** A listed Group's Scene ids, in its order. */
  list?: () => Promise<string[]>;
  /** Only Available Scenes. */
  available?: boolean;
  /** The plugin's own criteria for its Scenes, and for the Scenes outside it (Unmatched; Matched files refuses it). */
  criteria?: { within: Record<string, unknown>; outside: Record<string, unknown> };
}

/** What Groups are made from: the Viewer's favourites, names for their ids, and a browse. */
export interface GroupContext {
  host: Host;
  viewer: string | null;
  favourites: Favourites;
  names: NameLookup;
  /** A StashDB client was handed in (the tests'), which stands for a saved key. */
  stashdb?: boolean;
}

const hasFavourites = (f: Favourites) => f.performer.length > 0 || f.studio.length > 0;

/**
 * Every Group this Viewer has, in the default order: Trending (with a StashDB key only: the list is
 * StashDB's), Newly prepared, favourites' newest, Unmatched, Matched files.
 */
export async function listGroups(ctx: GroupContext): Promise<Group[]> {
  const { kv } = ctx.host;
  const groups: Group[] = [];
  if (ctx.stashdb || (await isSaved(readApiKey(ctx.host)))) {
    groups.push({
      id: TRENDING_GROUP,
      name: "Trending on StashDB",
      synopsis: "What is trending on StashDB this week, most trending first. Refreshed daily.",
      list: async () => (await readTrending(kv)).ids.slice(0, GROUP_SCENES_MAX),
    });
  }
  groups.push({
    id: PREPARED_GROUP,
    name: "Newly prepared",
    synopsis: "Scenes made ready to play lately, by a Play or ahead of time, newest first.",
    available: true,
    list: () => preparedIds(ctx.host),
  });
  if (hasFavourites(ctx.favourites)) {
    groups.push({
      id: FAVOURITES_GROUP,
      name: "Your favourites' newest",
      synopsis: "The newest Scenes with your favourite Performers and Studios, newest first.",
      list: () => favouritesNewest(ctx),
    });
  }
  if (await hasLocalScenes(ctx.host)) {
    groups.push({
      id: UNMATCHED_GROUP,
      name: "Unmatched",
      synopsis: "Your own files that no Catalogue source knows, as Local Scenes, newest first.",
      criteria: { within: { local_scene: true }, outside: { local_scene: false } },
    });
    groups.push({
      id: MATCHED_GROUP,
      name: "Matched files",
      synopsis: "Scenes from a Catalogue source that you have a file of in your own folders, newest first.",
      criteria: { within: { local_matched: true }, outside: { local_matched: false } },
    });
  }
  return groups;
}

/**
 * Whether the Unmatched Group is listed: while a folder is picked, and while any Scene is in the
 * library through a Local file (two storage listings, no browse), so unpicking the folder does not
 * hide the Local Scenes still there.
 */
export async function hasLocalScenes(host: Host): Promise<boolean> {
  if ((await knownLocalRoots(host)).length > 0) return true;
  return new LocalFileStore(host.kv).anyInLibrary().catch(() => false);
}

export async function groupById(ctx: GroupContext, id: string): Promise<Group | null> {
  return (await listGroups(ctx)).find((g) => g.id === id) ?? null;
}

/** Scenes lately made Available, newest first: the prepared list, then the prewarm job's finished ids. */
async function preparedIds(host: Host): Promise<string[]> {
  const [prepared, prewarm] = await Promise.all([readPrepared(host.kv), readPrewarmState(host.kv).catch(() => null)]);
  const ids = [...prepared.entries.map((e) => e.id).reverse(), ...[...(prewarm?.done ?? [])].reverse()];
  return [...new Set(ids)].slice(0, GROUP_SCENES_MAX);
}

const favouriteCacheOf = instanceMemory(() => new Map<string, { at: number; ids: string[] }>());

/** The newest Scenes with any favourite Performer or Studio (that Studio's own Scenes, not its sub-studios', #151). */
async function favouritesNewest(ctx: GroupContext): Promise<string[]> {
  const favouriteCache = favouriteCacheOf(ctx.host);
  const key = JSON.stringify([ctx.viewer, ctx.favourites.performer, ctx.favourites.studio]);
  const now = Date.now();
  const kept = favouriteCache.get(key);
  if (kept && now - kept.at < FAVOURITES_TTL_MS) return kept.ids;
  const { kv } = ctx.host;
  const { performer, studio } = ctx.favourites;
  const any = [
    { field: "performerIds", values: performer.length > 0 ? await performerTwins(kv, performer) : [] },
    { field: "studio", values: studio.length > 0 ? await ctx.names("studio", await studioTwins(kv, studio)) : [] },
  ].filter(({ values }) => values.length > 0);
  if (any.length === 0) return [];
  const { view, ask } = await indexCounts(ctx.host, ctx.names);
  const { ids } = await view.page({ ...ask, query: { ...bothOf(ask.query, { anyOf: [any] }), sort: "released:desc" }, offset: 0, limit: GROUP_SCENES_MAX });
  if (favouriteCache.size > 100) favouriteCache.clear();
  favouriteCache.set(key, { at: now, ids });
  return ids;
}

/**
 * The Groups a Scene filter names (`groups`, or Stash's older `movies`), and whether a Scene must be in all of them (`INCLUDES_ALL`,
 * `EQUALS`) or any (`INCLUDES`, StashFlow's default when several are ticked; 2026-11-25). Null
 * when none; Stash's other modifiers are refused.
 */
export function groupsAsked(sceneFilter: Record<string, unknown>): { ids: string[]; all: boolean; mode: GroupMode } | null {
  const key = isSet(sceneFilter.groups) ? "groups" : isSet(sceneFilter.movies) ? "movies" : null;
  if (!key) return null;
  const c = sceneFilter[key] as { modifier?: string; excludes?: unknown };
  const modifier = c.modifier ?? "INCLUDES";
  const ids = [...new Set(idsOf(c))];
  const excluded = [...new Set(idsOf({ value: c.excludes }))];
  if (modifier === "IS_NULL") return { ids: [], all: false, mode: "in-none" };
  if (modifier === "NOT_NULL") return { ids: [], all: false, mode: "in-any" };
  if (modifier === "EXCLUDES" || modifier === "NOT_EQUALS") return { ids: [...new Set([...ids, ...excluded])], all: false, mode: "out" };
  if (!["INCLUDES", "INCLUDES_ALL", "EQUALS"].includes(modifier)) throw new UnsupportedFilter(`groups (${modifier})`);
  if (excluded.length > 0) throw new UnsupportedFilter("some groups while leaving others out");
  return ids.length > 0 ? { ids, all: modifier !== "INCLUDES", mode: "in" } : null;
}

/**
 * `in`: the Groups named; `out`: Scenes in none of them; `in-any` / `in-none`: in any listed
 * Group, or in none (StashFlow's "not empty" and "empty"; 2026-11-25).
 */
export type GroupMode = "in" | "out" | "in-any" | "in-none";

/**
 * The Scenes a Group criterion that is not "in these Groups" asks for (2026-11-25): those to leave
 * out (`unlisted`), or the only ones to show (`listed`). Only listed Groups (Trending, Newly
 * prepared, the favourites' newest) have members; leaving Unmatched out is its own criteria, and
 * "in any" or "in none" counts only the listed Groups.
 */
export async function groupMembers(
  mode: Exclude<GroupMode, "in">,
  named: (Group | null)[],
  every: Group[],
): Promise<{ listed?: string[]; unlisted?: string[]; criteria?: Record<string, unknown> }> {
  const groups = mode === "out" ? named.filter((g): g is Group => g !== null) : every.filter((g) => !g.criteria);
  // Leaving out a criteria Group (Unmatched): its criteria for the Scenes outside it.
  const criteria = Object.assign({}, ...groups.map((g) => g.criteria?.outside ?? {})) as Record<string, unknown>;
  const ids = inTurn(await Promise.all(groups.map(async (g) => (g.list ? await g.list() : []))));
  const more = Object.keys(criteria).length > 0 ? { criteria } : {};
  return mode === "in-any" ? { listed: ids, ...more } : { unlisted: ids, ...more };
}

/** A Scene from each list in turn, each once. */
function inTurn(lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
    for (const l of lists) {
      const id = l[i];
      if (id !== undefined && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

/**
 * The criteria of a Scene query within several Groups, theirs put in. Listed Groups' Scenes are joined (any
 * of them, taken from each Group in turn), or kept where every Group has them (all of them). A criteria Group's
 * (Unmatched) criteria can be ANDed with the rest, not ORed, so it joins other Groups only when a
 * Scene must be in all of them. Null when no Scene can match (a Group unknown, all of them asked).
 */
export async function withinGroups(found: (Group | null)[], all: boolean, sceneFilter: Record<string, unknown>): Promise<{ criteria: Record<string, unknown>; listed?: string[] } | null> {
  if (all && found.some((g) => g === null)) return null;
  const groups = found.filter((g): g is Group => g !== null);
  if (groups.length === 0) return null;
  const { groups: _g, movies: _m, ...rest } = sceneFilter;
  const ofCriteria = groups.filter((g) => g.criteria);
  const lists = await Promise.all(groups.filter((g) => !g.criteria).map(async (g) => (await g.list?.()) ?? []));
  if (ofCriteria.length > 0 && !all && groups.length > 1) throw new UnsupportedFilter(`${ofCriteria[0]!.name} or another group (ask for Scenes in all of them instead)`);
  // Newly prepared is Available only: so is a Scene that must be in it.
  const available = groups.some((g) => g.available) && (all || groups.length === 1);
  const criteria = Object.assign({ ...rest }, ...ofCriteria.map((g) => g.criteria!.within), available ? { organized: true } : {}) as Record<string, unknown>;
  if (lists.length === 0) return { criteria };
  const [first = [], ...others] = lists.map((l) => new Set(l));
  return { criteria, listed: all ? [...first].filter((id) => others.every((s) => s.has(id))) : inTurn(lists) };
}

/** What a Group shows besides its name: how many Scenes, the newest's date and cover. */
export interface GroupStats {
  count: number;
  date: string | null;
  cover: string | null;
}

/** Runs a Scene query as `FindScenes` does (`graphql.ts`), newest first whatever a Group's own order. */
export type SceneRunner = (filter: FindFilter, sceneFilter: Record<string, unknown>) => Promise<{ count: number; items: Item[] }>;

/** A Group's count, exactly as `FindScenes` reports it for the Group alone, and its newest Scene. */
async function groupStats(group: Group, run: SceneRunner): Promise<GroupStats> {
  const sceneFilter = { groups: { value: [group.id], modifier: "INCLUDES" } };
  try {
    const { count, items: [newest] } = await run({ page: 1, per_page: 1 }, sceneFilter);
    return { count, date: isoDate(newest?.released), cover: newest ? toStashScene(newest).paths.screenshot : null };
  } catch {
    return { count: 0, date: null, cover: null };
  }
}

/** One Group in Stash's shape. */
export function toStashGroup(group: Group, stats: GroupStats) {
  return {
    __typename: "Group",
    id: group.id,
    name: group.name,
    aliases: null,
    duration: null,
    date: stats.date,
    rating100: null,
    director: null,
    synopsis: group.synopsis,
    scene_count: stats.count,
    sub_group_count: 0,
    performer_count: 0,
    front_image_path: stats.cover,
    back_image_path: null,
    studio: null,
    tags: [],
    urls: [],
    containing_groups: [],
    sub_groups: [],
  };
}

/** Whether a criterion by ids asks for what has one of them, not for what lacks them. */
function asksForOnesWith(criterion: unknown): boolean {
  const { modifier = "INCLUDES" } = (criterion ?? {}) as { modifier?: string };
  return idsOf(criterion).length > 0 && ["INCLUDES", "INCLUDES_ALL"].includes(modifier);
}

/**
 * `FindGroups`: the Groups whose name holds `filter.q`, by name when sorted so, else in the default
 * order, one page of them. `criteria` (`group_filter`): the plugin's Groups have no Tags, Performers or
 * Studio of their own, so asked for those of one (StashFlow's Tag, Performer and Studio pages) there are
 * none. Its other criteria are not read.
 */
export async function findGroups(ctx: GroupContext, filter: FindFilter, run: SceneRunner, criteria: Record<string, unknown> = {}) {
  let groups = ["tags", "performers", "studios"].some((key) => asksForOnesWith(criteria[key])) ? [] : await listGroups(ctx);
  const q = filter.q?.trim().toLowerCase();
  if (q) groups = groups.filter((g) => g.name.toLowerCase().includes(q));
  const sign = filter.direction === "DESC" ? -1 : 1;
  if (filter.sort === "name") groups = [...groups].sort((a, b) => sign * a.name.localeCompare(b.name));
  // By their newest Scene's date or their count (2026-11-25: StashFlow's sorts).
  else if (filter.sort === "date" || filter.sort === "scenes_count") {
    const known = await Promise.all(groups.map(async (g) => ({ g, stats: await groupStats(g, run) })));
    const value = (stats: GroupStats) => (filter.sort === "date" ? stats.date ?? "" : stats.count);
    groups = known.sort((a, b) => {
      const x = value(a.stats), y = value(b.stats);
      return sign * (x < y ? -1 : x > y ? 1 : 0);
    }).map(({ g }) => g);
  } else if (filter.sort?.startsWith("random")) {
    const seed = Number(filter.sort.split("_")[1] ?? 0) || 1;
    const hash = (id: string) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, seed >>> 0);
    groups = [...groups].sort((a, b) => hash(a.id) - hash(b.id));
  }
  const perPage = filter.per_page == null || filter.per_page === 0 ? 25 : filter.per_page < 0 ? groups.length : filter.per_page;
  const start = (Math.max(1, filter.page ?? 1) - 1) * perPage;
  const page = groups.slice(start, start + perPage);
  const stats = await Promise.all(page.map((g) => groupStats(g, run)));
  return { __typename: "FindGroupsResultType", count: groups.length, groups: page.map((g, i) => toStashGroup(g, stats[i]!)) };
}

/** `FindGroup`: one Group by id, null when there is none. */
export async function findGroup(ctx: GroupContext, id: string, run: SceneRunner) {
  const group = await groupById(ctx, id);
  if (!group) return null;
  return toStashGroup(group, await groupStats(group, run));
}
