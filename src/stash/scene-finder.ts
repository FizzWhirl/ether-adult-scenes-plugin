// The Scene finder (#167): a Stash Scene filter (StashFlow's find filter and Scene criteria)
// answered for a Viewer, as a page of Scenes (`find`, FindScenes and the Groups' counts) or as which
// of some Scenes it lists (`lists`, the check of Viewers' saved filters on newly written Scenes).
// It builds what the filter is read with itself (`SceneContext`: the trending list, the Tag names,
// the networks, the Featured genders) and, for a page, the Group the criteria name. The Scene index
// answers the page (`index-list.ts`). A search that is a Scene's link, id or hash is that Scene (`lookups/pasted.ts`).

import { twinContext } from "./scene-context.ts";
import { withoutTypes, withTypeTags } from "../catalogue/scene-types.ts";
import { listedForViewer } from "../catalogue/filters.ts";
import { sourceAsked } from "../catalogue/source-asked.ts";
import { trendingIds } from "../catalogue/trending.ts";
import type { Host, KindBrowseQuery, KindItemInput } from "../host.ts";
import { sceneIndex, type IndexView } from "../index/scene-index.ts";
import type { SearchWords } from "../lookups/lookups.ts";
import { itemWordedIn, titlesOf } from "../javstash/names.ts";
import { knownIds, lookUpPasted, pastedIn, type Pasted } from "../lookups/pasted.ts";
import { isThePornDbId } from "../catalogue/scene-id.ts";
import { noteLookedUp } from "../rolling-window/seen.ts";
import { preparesAhead, queueItemsForPrewarm } from "../playback/prewarm-queue.ts";
import type { StashDB } from "../stashdb/client.ts";
import { queryMatches } from "../browse/browse-match.ts";
import { groupById, groupMembers, groupsAsked, listGroups, withinGroups, type GroupContext } from "./groups.ts";
import { firstPage, indexedPage, listedIds, type IndexedPage, type Piecemeal } from "./index-list.ts";
import { PageNotFoundYet } from "./list-places.ts";
import type { RowsAsked } from "./rows-listed.ts";
import { namesListed } from "./directory.ts";
import { featuredGenders, pageAsked, sceneQuery, type FindFilter, type NameLookup, type SceneContext, type ScenePlan } from "./scenes.ts";
import { isTitleOf } from "./title-search.ts";
import type { Understood } from "./understand.ts";
import type { Watched } from "./viewer-state.ts";

/** Who the Scenes are found for, and how their words are read. */
interface FinderViewer {
  /** The Ether Viewer; absent when none is named. */
  id?: string | null;
  names: NameLookup;
  /** The Viewer's starred Performers, for `performer_favorite`. */
  favouritePerformers?: string[];
  /** The Viewer's history, read only when a criterion or sort needs it; absent without a Viewer. */
  history?: () => Promise<Record<string, Watched>>;
  /** Reads the search text for names (`understand.ts`); absent, it is searched as typed (Kodi). */
  understand?: (q: string) => Promise<Understood | null>;
  /** When the answer is due (`viewerAnswerBy`). */
  answerBy?: number;
  /** The Viewer's Groups (`groups.ts`): a page's criteria may name one. */
  groups?: GroupContext;
  /** The StashDB a list's Scenes are fetched from (tests); otherwise the saved key's. */
  stashdb?: StashDB;
  /** The app takes a page that is not full for what it is, not the list's end (Kodi). */
  shortPages?: boolean;
  /** The app shows what it is given, whether or not Ether holds it (`IndexedList.showsUnheld`). */
  showsUnheld?: boolean;
  /** Its lists come piecemeal, of rows of their own, to an app told whether there is more (the plugin's screen in Vela). */
  piecemeal?: Piecemeal;
}

/** What the caller knows already (the catalogue job, mid-write): else read from storage. */
interface FinderKnown {
  /** The genders the Performers screens list (`CatalogueFilters.list`). */
  featured?: string[];
}

interface PageAsked {
  /** The search's words, for what a source finds by them. */
  words: SearchWords;
  /** Told how the search box was read. */
  heard?: (q: string, meant: Understood | null) => void;
  /** Newest first, a Group's own order aside. */
  newest?: boolean;
  /** The first page alone, no other to be asked for (`firstPage`). */
  alone?: true;
}

interface SceneFinder {
  /** A page as FindScenes answers it, within the Group its criteria name (an unknown Group has no Scenes); a Scene pasted in the search alone, held or not. */
  find(filter: FindFilter, criteria: Record<string, unknown>, asked: PageAsked): Promise<IndexedPage>;
  /** A stretch of the list's ids, of these rows alone, and its count (`listedIds`): nothing is fetched, so a Scene pasted is one the index knows by id. Throws as `lists` does. */
  ids(filter: FindFilter, criteria: Record<string, unknown>, rows: RowsAsked, offset: number, limit: number): Promise<{ ids: string[]; count: number }>;
  /** The ids of these Scenes the filter lists. Throws when the filter cannot be answered (`UnsupportedFilter`). */
  lists(filter: FindFilter, criteria: Record<string, unknown>, items: KindItemInput[]): Promise<string[]>;
}

const NOTHING: IndexedPage = { count: 0, items: [], answeredBy: "read" };

/** A list's criteria as its Groups narrow it, and the Scenes the Groups name or leave out. */
interface WithinGroups {
  criteria: Record<string, unknown>;
  listed?: string[];
  unlisted?: string[];
}

const amongListed = ({ listed }: WithinGroups, ids: string[]): string[] => (listed ? ids.filter((id) => listed.includes(id)) : ids);

export function sceneFinder(host: Host, viewer: FinderViewer, known: FinderKnown = {}): SceneFinder {
  const contextOf = async (extra: Pick<SceneContext, "listed" | "unlisted" | "understand">, index: () => Promise<IndexView>): Promise<SceneContext> => ({
    names: viewer.names,
    ...twinContext(host),
    ...(viewer.favouritePerformers ? { favouritePerformers: viewer.favouritePerformers } : {}),
    ...(viewer.history ? { history: viewer.history } : {}),
    trending: () => trendingIds(host, viewer.stashdb ? ["stashdb"] : []),
    tagNames: () => namesListed(host, "tag"),
    alsoNamed: await sourceAsked(host, "javstash").catch(() => false),
    featured: featuredGenders({ featured: known.featured ?? (await listedForViewer(host)) }),
    isNetwork: async (name: string) => (await (await index()).page({ query: { facets: { network: [name] } }, offset: 0, limit: 1 })).count > 0,
    ...extra,
  });

  /** The list within the Groups its criteria name; null when no Scene can be in it. */
  async function inGroups(criteria: Record<string, unknown>): Promise<WithinGroups | null> {
    const asked = groupsAsked(criteria);
    if (!asked) return { criteria };
    const { groups } = viewer;
    if (!groups) return null;
    if (asked.mode === "in") return withinGroups(await Promise.all(asked.ids.map((id) => groupById(groups, id))), asked.all, criteria);
    const every = await listGroups(groups);
    const members = await groupMembers(asked.mode, asked.ids.map((id) => every.find((g) => g.id === id) ?? null), every);
    if (members.listed?.length === 0) return null;
    const { groups: _g, movies: _m, ...rest } = criteria;
    return { criteria: { ...rest, ...members.criteria }, ...(members.listed ? { listed: members.listed } : {}), ...(members.unlisted?.length ? { unlisted: members.unlisted } : {}) };
  }

  /** The Scene pasted, if the criteria list it: as the index has it, else as its source gives it. */
  async function findPasted(pasted: Pasted, { q: _q, ...filter }: FindFilter, asked: Record<string, unknown>): Promise<IndexedPage> {
    if (pageAsked(filter, 1).page > 1) return NOTHING;
    const within = await inGroups(asked);
    if (!within) return NOTHING;
    const show = async (ids: string[]): Promise<IndexedPage> => {
      const only = amongListed(within, ids);
      if (only.length === 0) return NOTHING;
      const { items } = await firstPage({
        host,
        viewer: viewer.id ?? null,
        filter,
        criteria: asked,
        plan: async (index, filter) => sceneQuery(filter, within.criteria, await contextOf({ listed: only, ...(within.unlisted ? { unlisted: within.unlisted } : {}) }, async () => index)),
        ...ofViewer,
      });
      await noteLookedUp(host, items.map((i) => i.id));
      return { count: items.length, items, answeredBy: "title" };
    };
    const known = await knownIds(host, pasted);
    const found = await show(known);
    // A ThePornDB Scene the index does not list may be one StashDB has: asking for it finds that one.
    if (found.count > 0 || (known.length > 0 && !known.some(isThePornDbId))) return found;
    const { ids, unheard } = await lookUpPasted(host, pasted, viewer.answerBy, viewer.stashdb);
    if (unheard && !viewer.shortPages) throw new PageNotFoundYet();
    return show(ids);
  }

  const ofViewer = {
    touched: async () => Object.keys((await viewer.history?.()) ?? {}),
    ...(viewer.answerBy !== undefined ? { answerBy: viewer.answerBy } : {}),
    ...(viewer.stashdb ? { stashdb: viewer.stashdb } : {}),
    ...(viewer.shortPages ? { shortPages: true } : {}),
    ...(viewer.showsUnheld ? { showsUnheld: true } : {}),
    ...(viewer.piecemeal ? { piecemeal: viewer.piecemeal } : {}),
  };

  return {
    async find(filter, asked, { words, heard, newest, alone }) {
      const pasted = pastedIn(filter.q ?? "");
      if (pasted) return findPasted(pasted, filter, asked);
      const within = await inGroups(asked);
      if (!within) return NOTHING;
      const { criteria, listed, unlisted } = within;
      const { understand } = viewer;
      const found = await (alone ? firstPage : indexedPage)({
        host,
        viewer: viewer.id ?? null,
        filter,
        // As asked, the Group among them: another Group's list is another scroll.
        criteria: asked,
        words,
        async plan(index, filter) {
          const read = understand && (async (q: string) => {
            const meant = await understand(q);
            heard?.(q, meant);
            return meant;
          });
          const plan = await sceneQuery(filter, criteria, await contextOf({
            ...(read ? { understand: read } : {}),
            ...(listed ? { listed } : {}),
            ...(unlisted ? { unlisted } : {}),
          }, async () => index));
          if (!newest) return plan;
          const { order: _order, rest: _rest, ...inAnyOrder } = plan;
          return { ...inAnyOrder, query: { ...plan.query, sort: "released:desc" } };
        },
        ...ofViewer,
      });
      // A Group's Scenes, listed or counted: queue the ones not ready for prewarming (2026-11-23).
      if (groupsAsked(asked)?.mode === "in" && (await preparesAhead(host).catch(() => false))) await queueItemsForPrewarm(host.kv, found.items, Date.now());
      return found;
    },

    async ids(filter, asked, rows, offset, limit) {
      const pasted = pastedIn(filter.q ?? "");
      let within = await inGroups(asked);
      if (within && pasted) within = { ...within, listed: amongListed(within, await knownIds(host, pasted)) };
      if (!within || within.listed?.length === 0) return { ids: [], count: 0 };
      const { criteria, ...named } = within;
      const { understand } = viewer;
      const plan = async (index: IndexView, filter: FindFilter) => sceneQuery(filter, criteria, await contextOf({ ...(understand ? { understand } : {}), ...named }, async () => index));
      return listedIds({ host, viewer: viewer.id ?? null, filter: pasted ? { ...filter, q: "" } : filter, criteria: asked, plan, ...ofViewer }, rows, offset, limit);
    },

    async lists(filter, criteria, items) {
      const plan = await sceneQuery(filter, criteria, await contextOf({ ...(viewer.understand ? { understand: viewer.understand } : {}), listed: items.map((i) => i.id) }, () => sceneIndex(host).at()));
      return items.filter((item) => planLists(plan, item)).map((item) => item.id);
    },
  };
}

/** Whether a search's plan lists this item: its reading, or its words as typed being the item's title. */
export function planLists(plan: ScenePlan, given: KindItemInput): boolean {
  const worded = itemWordedIn(given, "javstash");
  const [typed, untyped] = [withTypeTags(worded), withoutTypes(worded)];
  // The Tags of its types are asked for by name alone, as of the Scene index.
  const lists = ({ query, excludeQuery, empty, ...named }: KindBrowseQuery) => queryMatches(named, typed) && queryMatches({ ...(query ? { query } : {}), ...(excludeQuery ? { excludeQuery } : {}), ...(empty ? { empty } : {}) }, untyped);
  if (!plan.empty && lists(plan.query)) return true;
  return Boolean(plan.plain && !plan.plain.empty && titlesOf(given).some((title) => isTitleOf(plan.typed ?? "", title)) && lists(plan.plain.query));
}
