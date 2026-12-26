// What the Scene index may lack of a Viewer's Scene list (`stash/index-list.ts`), looked up on its source
// within the request (`lookUpFoundScenes`) and kept, which puts it in the index: StashDB's first
// (`stashdb/lookups.ts`), then ThePornDB's (`theporndb/on-demand.ts`, with a StashDB Studio's or Performer's twin, or a
// StashDB Tag's paired ThePornDB Tags, beside it), so ThePornDB's keep finds StashDB's Scenes already held.
//
// - **While a source's walk goes on**, any search, or a Studio's, Performer's or Tag's page.
// - **Once it is finished**, StashDB nothing, whose every Scene is there; ThePornDB what its walk leaves out
//   (`theporndb/index-walk.ts`), when the Owner keeps it: creator sites' Scenes, and for a search JAV titles and
//   movies. A Studio the walk read whole is not asked for.

import type { Host } from "../host.ts";
import { stashDbToAsk } from "../catalogue/index-state.ts";
import { sourceOfId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { idsOf } from "../stash/criteria.ts";
import { trendingWord } from "../stash/scenes.ts";
import { stashDbLookups } from "../stashdb/lookups.ts";
import { siteDirectory } from "../theporndb/index-studios.ts";
import { thePornDBWalked } from "../theporndb/index-state.ts";
import { listsKept } from "../theporndb/jav-movies.ts";
import { readCreatorSites } from "../theporndb/keep.ts";
import { readThePornDBKey, thePornDBOn } from "../theporndb/key.ts";
import { thePornDBLookups } from "../theporndb/on-demand.ts";
import { thePornDBTwinOf } from "../theporndb/stashdb-lists.ts";
import { leaveFoundScenes, lookUpFoundScenes, type FoundScenesAsked, type Held, type LookupAdapter } from "./lookups.ts";

type Filter = { q?: string | null; page?: number | null; per_page?: number | null };

/** The sources asked for a list answered from the Scene index. */
export interface BesideIndex {
  /** Within the answer, for a page the index does not fill. */
  now(answerBy: number, held: Held): Promise<FoundScenesAsked>;
  /** By Background work, for one it does. */
  later(): Promise<void>;
}

/** The sources that may have more of this list than the Scene index; null when none has, or none is asked. Never throws. */
export async function besideIndex(host: Host, filter: Filter, criteria: Record<string, unknown>): Promise<BesideIndex | null> {
  // "trending" alone is a list's name, as the built-in saved filter sends it, not a word to look up.
  const { trending, rest } = trendingWord(filter.q ?? "");
  if (trending && rest === "") return null;
  const [stashdb, theporndb] = await Promise.all([
    stashDbToAsk(host).then((asked) => (asked ? stashDbLookups : null), () => null),
    thePornDBToAsk(host, filter, criteria).catch(() => null),
  ]);
  const adapters = [stashdb, theporndb].filter((adapter) => adapter !== null);
  if (adapters.length === 0) return null;
  return {
    now: (answerBy, held) => lookUpFoundScenes(host, adapters, filter, criteria, answerBy, Date.now(), held),
    later: async () => {
      for (const adapter of adapters) await leaveFoundScenes(host, adapter, filter, criteria);
    },
  };
}

async function thePornDBToAsk(host: Host, filter: Filter, criteria: Record<string, unknown>): Promise<LookupAdapter | null> {
  if (!(await readThePornDBKey(host)) || !(await thePornDBOn(host))) return null;
  if (!(await thePornDBWalked(host))) return thePornDBLookups;
  const creators = (await readCreatorSites(host)) !== "off";
  const others = (filter.q ?? "").trim() !== "" && (await listsKept(host)).some((list) => list !== "scenes");
  return creators || others ? withoutWholeStudios(host, criteria) : null;
}

/** ThePornDB's lookups, but for the Studios of these criteria the walk read whole: those its list of sites has as nobody's own. */
async function withoutWholeStudios(host: Host, criteria: Record<string, unknown>): Promise<LookupAdapter> {
  const { owns, besideList, besideLater } = thePornDBLookups;
  const directory = siteDirectory(host);
  const isWhole = async (id: string) => {
    const known = await directory(thePornDBUuidOf(id));
    return known !== undefined && known !== "creators";
  };
  const whole = new Set<string>();
  for (const id of idsOf(criteria.studios)) if (sourceOfId(id) === "theporndb" && (await isWhole(id))) whole.add(id);
  const twinIsWhole = async (list: Parameters<NonNullable<typeof besideLater>>[1]) => {
    const twin = list.kind === "studio" ? await thePornDBTwinOf(host.kv, { kind: "studio", id: list.id }) : null;
    return twin !== null && (await isWhole(twin));
  };
  return {
    ...thePornDBLookups,
    owns: (id) => owns(id) && !whole.has(id),
    besideList: async (of, list, answerBy, now) => ((await twinIsWhole(list)) ? null : besideList!(of, list, answerBy, now)),
    besideLater: async (of, list) => ((await twinIsWhole(list)) ? null : besideLater!(of, list)),
  };
}
