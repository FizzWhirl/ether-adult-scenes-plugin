// A library of Scenes held in Ether and in the Scene index, answered through StashFlow's `FindScenes`,
// and one check that a filter lists the same Scenes in every order, alone and beside another filter.

import assert from "node:assert/strict";

import { NOTHING_FOUND, sceneToItem } from "../catalogue/item.ts";
import { TRENDING_KEY } from "../catalogue/trending.ts";
import type { KindBrowseQuery, KindItemInput } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { localSceneItem, withLocalFile } from "../local/scenes.ts";
import { answer } from "../stash/graphql.ts";
import { nameLookup } from "../stash/known-names.ts";
import type { rowsAsked } from "../stash/rows-listed.ts";
import { sceneFinder } from "../stash/scene-finder.ts";
import { readingOf } from "../stash/search-words.ts";
import type { StashScene } from "../stashdb/client.ts";
import { API_KEY_SECRET } from "../stashdb/key.ts";
import { etherBrowse } from "./ether-browse.ts";
import { FakeStashDB, stashdbFetch, T0 } from "./fake-stashdb.ts";
import { httpOf, MemoryHost } from "./memory-host.ts";
import { indexItems } from "./work.ts";

type Result = { data?: Record<string, any>; errors?: { message: string }[] };

let n = 0;
/**
 * A Scene whose cast is given as gender and Age in the Scene (none: an unknown age). Each Scene
 * made is of another month of the years 2000 to 2024, as a library's are spread; the birth dates are worked back from it.
 */
export function castScene(title: string, ...cast: [gender: string | null, age?: number][]): StashScene {
  const s = FakeStashDB.scene(++n, T0 - n * 60_000);
  const year = 2000 + (n % 25);
  s.title = title;
  s.tags = [];
  s.release_date = `${year}-${String(1 + (n % 12)).padStart(2, "0")}-15`;
  s.performers = cast.map(([gender, age], i) => ({
    as: null,
    performer: { id: `p-${n}-${i}`, name: `Performer ${n}-${i}`, disambiguation: null, gender, deleted: false, merged_into_id: null, aliases: [], birth_date: age === undefined ? null : `${year - age}-01-01` },
  })) as StashScene["performers"];
  return s;
}

/** The same Scene with these Tags. */
export const tagged = (s: StashScene, ...tags: string[]): StashScene => ({ ...s, tags: tags.map((name) => ({ id: `t-${name}`, name })) }) as StashScene;

/** What a Viewer did before a list is asked, by Scene id (a StashDB one, a UUID): a rating out of 100, a play each. */
interface ViewerHistory {
  rated?: Record<string, number>;
  played?: string[];
}

/** A Local Scene of a library: its title, the Performers, Tags and Studio it was given, by name, and its file's MD5 where a test asks by its id. */
interface LocalSceneOf {
  title: string;
  performers?: string[];
  tags?: string[];
  studio?: string;
  md5?: string;
}

/** The Scenes of a library that are not StashDB's alone: its Local Scenes, and the StashDB Scenes (by title) with a Local file, or whose last search found nothing. */
export interface LocalFiles {
  scenes?: LocalSceneOf[];
  matched?: string[];
  unavailable?: string[];
}

let files = 0;
/** A Local Scene's item, as the scan writes one from its first Local file and its details (`localSceneItem`). */
function localItem({ title, performers = [], tags = [], studio, md5 = (++files).toString(16).padStart(32, "0") }: LocalSceneOf): KindItemInput {
  const named = (kind: string, name: string) => ({ id: `${kind}-${name}`, name });
  return localSceneItem(
    { root: "/clips", path: `${title}.mp4`, size: 1, state: "unmatched", md5, sceneId: `local-${md5}`, seenAt: T0 },
    { title, performers: performers.map((n) => named("p", n)), tags: tags.map((n) => named("t", n)), ...(studio ? { studio: named("st", studio) } : {}), guessed: [] },
  );
}

/** The lists of an app that is shown other rows than a Stash app, and the StashDB Scenes (by title) that Ether does not hold. */
interface OtherRows {
  rows: typeof rowsAsked;
  notHeld: string[];
}

/** The Viewer a library with a history is asked as. */
const VIEWER = "7";

/**
 * A library whose Performers screens list these genders (none: everyone). With a `history`, a Viewer rated and played those Scenes first and asks every list.
 * With `local`, its Local Scenes are in it too, and the StashDB Scenes named have a Local file.
 * With `trending`, StashDB's trending list kept is those Scenes (by title), most trending first:
 * the Trending Group and the "trending" search and sort.
 * With `settings`, the Owner chose those too.
 * With `other`, it is asked for that app's lists, and not over GraphQL.
 */
export async function sceneLibrary(list: string[], scenes: StashScene[], history?: ViewerHistory, local: LocalFiles = {}, trending?: string[], other?: OtherRows, settings: Record<string, unknown> = {}) {
  const matched = new Set(local.matched ?? []);
  const items = [
    ...scenes.filter((s) => !other?.notHeld.includes(s.title!)).map((s) => sceneToItem(s, local.unavailable?.includes(s.title!) ? NOTHING_FOUND : true, { keep: [], drop: [], list })).map((item) => (matched.has(item.title) ? withLocalFile(item) : item)),
    ...(local.scenes ?? []).map(localItem),
  ];
  const host = new MemoryHost();
  (host as unknown as { settings: unknown }).settings = { get: () => ({ ...settings, listGenders: list }) };
  await indexItems(host, items);
  if (other) await sceneIndex(host).put("stashdb", scenes.filter((s) => other.notHeld.includes(s.title!)));
  if (trending) {
    const ids = trending.map((title) => scenes.find((s) => s.title === title)?.id ?? assert.fail(`no Scene ${title}`));
    await host.kv.put(TRENDING_KEY, JSON.stringify({ at: 1, tried: 1, ids }));
  }
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: (kind: string, query: KindBrowseQuery) => etherBrowse(other ? [...items, ...host.storedItems(kind)] : items).browse(kind, query) };
  const db = new FakeStashDB();
  db.scenes = scenes;
  const options = { stashdb: db, ...(history ? { viewer: VIEWER } : {}) };
  // A history is kept for a StashDB id only: such a library's Scenes have UUIDs for ids.
  const did = async (operationName: string, variables: Record<string, unknown>) => {
    const r = (await answer(host, { operationName, variables }, options)) as Result;
    assert.equal(r.errors, undefined, r.errors?.[0]?.message);
  };
  for (const [id, rating] of Object.entries(history?.rated ?? {})) await did("UpdateSceneRating", { id, rating });
  for (const id of history?.played ?? []) await did("SceneAddPlay", { id });
  if (other) {
    host.secrets.set(API_KEY_SECRET, "key");
    (host as unknown as { http: unknown }).http = httpOf(stashdbFetch(db));
  }
  const finder = other && sceneFinder(host, { names: nameLookup(host), piecemeal: { of: "test", rows: other.rows, atOnce: 40 } });
  const find = async (scene_filter: Record<string, unknown>, filter: Record<string, unknown> = {}) => {
    if (finder) {
      const { count, items } = await finder.find({ per_page: 50, ...filter }, scene_filter, { words: readingOf(host, String(filter.q ?? ""), undefined, false).words });
      return { count, titles: items.map((i) => i.title) };
    }
    const r = (await answer(host, { operationName: "FindScenes", variables: { filter: { per_page: 50, ...filter }, scene_filter } }, options)) as Result;
    assert.equal(r.errors, undefined, r.errors?.[0]?.message);
    return { count: r.data!.findScenes.count as number, titles: (r.data!.findScenes.scenes as { title: string }[]).map((s) => s.title) };
  };
  const listed = async (scene_filter: Record<string, unknown>) => (await find(scene_filter)).titles.sort();
  return { find, listed };
}

/** A Tag on every Scene, for the filter to be asked beside. */
const EVERY = "On every Scene";
/** The Studio of every Scene, for a filter on the Tags themselves (their number, or having none). */
const EVERY_STUDIO = { id: "st-every", name: "Every Scene's Studio", parent: null };

interface InEveryOrder {
  /** The genders the Performers screens list (none: everyone). */
  list: string[];
  /** The library, of which `want` are a few (at most 40). */
  scenes: StashScene[];
  /** StashFlow's `scene_filter`. */
  filter?: Record<string, unknown>;
  /** The search typed with it. */
  q?: string;
  /** What the Viewer asking did first (a history filter needs one); absent, no Viewer asks. */
  history?: ViewerHistory;
  /** The library's Local Scenes, and which of `scenes` (by title) have a Local file. */
  local?: LocalFiles;
  /** StashDB's trending list kept, by title, most trending first (`sceneLibrary`). */
  trending?: string[];
  /**
   * What every Scene has, for the filter to be asked beside: a Tag, or, for a filter on the Tags
   * themselves (the Tag would be one more of each Scene's), a Studio in place of each Scene's own.
   */
  every?: "tag" | "studio";
  /** The titles the filter lists. */
  want: string[];
  /** Listed for an app that is shown other rows (`sceneLibrary`). */
  other?: OtherRows;
  /**
   * StashFlow sorts to list in instead of newest first, oldest first and two random orders: a new
   * sort calls this with its own. Each lists `want` in the same order each way.
   */
  sorts?: Record<string, unknown>[];
  /** What the Owner chose besides. */
  settings?: Record<string, unknown>;
}

/** Scenes a page of a scrolled list holds here: few, so that a list of a few Scenes has several. */
const SCROLL_PAGE = 3;

/**
 * The filter lists `want`, and counts as many, newest first, oldest first and in two random orders, alone and
 * beside a Tag every Scene has (`every`: or a Studio), on one page and a few Scenes a page. A new filter, or a
 * new thing a query can carry, calls this once. Returns the order each of `sorts` lists in.
 */
export async function listedInEveryOrder({ list, scenes, filter = {}, q, history, local = {}, trending, every = "tag", want, other, sorts, settings }: InEveryOrder): Promise<string[][]> {
  assert.ok(want.length > 0 && want.length <= 40, "list a few Scenes: one page of 50 holds them");
  const byStudio = every === "studio";
  const all = byStudio ? scenes.map((s) => ({ ...s, studio: EVERY_STUDIO }) as StashScene) : scenes.map((s) => tagged(s, ...(s.tags ?? []).map((t) => t.name), EVERY));
  const files: LocalFiles = { ...local, scenes: (local.scenes ?? []).map((l) => (byStudio ? { ...l, studio: EVERY_STUDIO.name } : { ...l, tags: [...(l.tags ?? []), EVERY] })) };
  const expected = [...want].sort();
  const everyScene = byStudio ? { studios: { modifier: "INCLUDES", value: [EVERY_STUDIO.id] } } : { tags: { modifier: "INCLUDES_ALL", value: [`t-${EVERY}`] } };
  const beside = (byStudio ? filter.studios : filter.tags) === undefined ? [filter, { ...filter, ...everyScene }] : [filter];
  const search = q === undefined ? {} : { q };
  const { find } = await sceneLibrary(list, all, history, files, trending, other, settings);
  const orders: string[][] = [];
  for (const order of sorts ?? [{}, { sort: "date", direction: "ASC" }, { sort: "random_1" }, { sort: "random_7" }]) {
    let first: string[] | undefined;
    for (const asked of beside) {
      const what = `${JSON.stringify(order)}, ${asked === filter ? "alone" : `beside a ${byStudio ? "Studio" : "Tag"} every Scene has`}`;
      const whole = await find(asked, { ...order, ...search });
      assert.deepEqual([...whole.titles].sort(), expected, `the Scenes listed: ${what}`);
      assert.equal(whole.count, expected.length, `the count: ${what}`);
      if (sorts) assert.deepEqual(whole.titles, (first ??= whole.titles), `the order: ${what}`);
      const paged: string[] = [];
      for (let page = 1; ; page++) {
        const got = await find(asked, { ...order, ...search, page, per_page: SCROLL_PAGE });
        paged.push(...got.titles);
        assert.equal(got.count, expected.length, `the count: ${what}, page ${page}`);
        if (got.titles.length < SCROLL_PAGE) break;
      }
      assert.deepEqual(paged, whole.titles, `a few a page: ${what}`);
    }
    orders.push(first ?? []);
  }
  return orders;
}
