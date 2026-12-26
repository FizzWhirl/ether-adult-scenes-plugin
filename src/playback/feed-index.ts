// The Scene index as the recent-release feed's finder of Scenes (`feed.ts`; ADR-0010, docs/scene-index/spec.md
// "New Releases"): which Scenes a Release may be of, without asking a Catalogue source about each Release.
//
// **The index only proposes.** Its rows say a Scene's day and whom it credits, not its title, its Studio's
// other names or the Performers' aliases, so nothing is Matched on them. The Scenes proposed are the ones a
// source would answer for the Release (`performersNamed`, `scenesOn`): those of exactly the name's day that
// credit a Performer of the name it starts with. (A StashDB search by name finds no alias either.) Each is
// fetched by id, the Scenes of all the Releases asked about together, and the Matching rule decides on it as
// it does on a source's answer (`releaseMatchesScene`, then `scenesItNames` among the day's).
//
// **Where the index could mislead, the source is asked as before** (undefined): the index is up to a sync
// behind StashDB, so another Scene of that Studio, day and Performer may be missing from it. A name that
// may be another Scene's (`mayBeAnothers`), or that fits two, is therefore the source's to answer; so
// is one whose Scenes were not all fetched.

import { releasedAt, sceneDate } from "../catalogue/item.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { CatalogueSourceName } from "../catalogue/source.ts";
import type { Host } from "../host.ts";
import { sceneIndex, type IndexAsk } from "../index/scene-index.ts";
import { fetchById } from "../lookups/by-id.ts";
import { sceneFacts } from "../matching/facts.ts";
import { mayBeAnothers, releaseMatchesScene, scenesItNames } from "../matching/rule-f.ts";
import { SCENES_BY_ID, type StashDB, type StashScene } from "../stashdb/client.ts";

/** Releases asked of the index at once: about as many Scenes as one request fetches by id. */
export const INDEX_RELEASES = SCENES_BY_ID;
/** Scenes fetched for one such ask, at most: three requests, sent side by side. More: the Releases are asked in halves. */
const MOST_SCENES = 3 * SCENES_BY_ID;
/** How long those requests may take together. */
const FETCH_WITHIN_MS = 20_000;

/** A Release named as a Scene's: its title, the day in it, and whom it may start with (`leadNames`). */
export interface NamedRelease {
  title: string;
  /** `YYYY-MM-DD`. */
  date: string;
  names: string[];
}

/** A Performer's name as the index compares it. */
const person = (name: string) => name.toLowerCase().split(/\s+/).filter(Boolean).join(" ");

/** Which rows a source's Scenes are: a ThePornDB Scene held before its walk came to it is "held" still. */
const ROWS: Record<CatalogueSourceName, NonNullable<IndexAsk["sources"]>> = { stashdb: { stashdb: [] }, theporndb: { theporndb: [], held: [] } };

/**
 * For each Release, in order, the source's Scene it Matches; null when the source has none; undefined
 * when the source is to be asked itself.
 */
export async function scenesInIndex(host: Host, source: CatalogueSourceName, releases: NamedRelease[], stashdb?: StashDB): Promise<(StashScene | null | undefined)[]> {
  if (releases.length === 0) return [];
  const unknown = releases.map(() => undefined);
  const ids = await proposed(host, source, releases).catch((caught) => {
    host.log?.(`The Scene index was not read for new Releases: ${caught instanceof Error ? caught.message : String(caught)}`);
    return null;
  });
  if (ids === null) return unknown;
  if (ids === "too many") {
    if (releases.length === 1) return unknown;
    const half = Math.ceil(releases.length / 2);
    return [...(await scenesInIndex(host, source, releases.slice(0, half), stashdb)), ...(await scenesInIndex(host, source, releases.slice(half), stashdb))];
  }
  const fetched = ids.length > 0 ? await fetchById(host, ids, Date.now() + FETCH_WITHIN_MS, stashdb) : new Map<string, StashScene | null>();
  // Whose Scene is missing cannot be told.
  if (ids.some((id) => !fetched.has(id))) return unknown;
  const scenes = ids.flatMap((id) => fetched.get(id) ?? []).filter((s) => !s.deleted);
  return releases.map((release) => {
    const matching = scenes.filter((s) => isProposedFor(s, release) && releaseMatchesScene(sceneFacts(s), release.title));
    if (matching.length === 0) return null;
    const [scene, ...others] = scenesItNames(matching, sceneFacts, release.title);
    return scene && others.length === 0 && !mayBeAnothers(sceneFacts(scene), release.title) ? scene : undefined;
  });
}

/** The source's Scenes in the index of any of these Releases' days with any of their Performers. */
async function proposed(host: Host, source: CatalogueSourceName, releases: NamedRelease[]): Promise<string[] | "too many"> {
  const all = (of: (r: NamedRelease) => string[]) => [...new Set(releases.flatMap(of))];
  const view = await sceneIndex(host).at();
  const { ids, count } = await view.page({
    query: {
      facets: { released: all((r) => [String(releasedAt(r.date))]), performers: all((r) => r.names) },
      // A JAV title or a movie is found by its code or not at all (`javTitleOfRelease`).
      empty: { sceneType: true },
      sort: "released:desc",
    },
    sources: ROWS[source],
    offset: 0,
    limit: MOST_SCENES,
  });
  return count > MOST_SCENES ? "too many" : ids.filter((id) => sourceOfId(id) === source);
}

/** Whether the Scene is of the Release's day with its Performer: the others were proposed for another Release. */
function isProposedFor(scene: StashScene, { date, names }: NamedRelease): boolean {
  if (releasedAt(sceneDate(scene)) !== releasedAt(date)) return false;
  const wanted = new Set(names.map(person));
  return scene.performers.some(({ performer }) => wanted.has(person(performer.name)));
}
