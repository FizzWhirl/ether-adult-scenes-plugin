// What the plugin's rules say of Releases, asked outside a Play.

import type { Host, ReleaseFile } from "../host.ts";
import { packMatcher } from "../matching/in-pack.ts";
import { withoutOtherScenes, type SceneFacts } from "../matching/rule-f.ts";
import { isVideoFile } from "../playback/pack-rule.ts";
import { NOTHING_ASIDE, type Aside } from "../playback/put-aside.ts";
import { failedReleases } from "../playback/resolve.ts";
import { MAX_RELEASES, rank, releaseKey, searchDone, searchWave, startSearch, type Candidate } from "../playback/search.ts";

/**
 * The Scene's own searches to their end, as the prepare job makes them a wave per step (`searchWave`), ranked.
 * `first`: exact release names from a hint. `alongside`: the pack searches, whose answers of the last wave come by query.
 */
export async function findReleases(
  host: Host,
  facts: SceneFacts,
  aside: Aside = NOTHING_ASIDE,
  first: string[] = [],
  alongside: string[] = [],
): Promise<{ releases: Candidate[]; searches: number; alongside: Map<string, unknown> }> {
  const state = startSearch(facts, first, alongside);
  let answers = new Map<string, unknown>();
  while (!searchDone(state)) answers = await searchWave(host, facts, state, aside);
  return { releases: rank(withoutOtherScenes(facts, state.found)).slice(0, MAX_RELEASES), searches: state.searches, alongside: answers };
}

/** The Releases Ether says failed, as `releaseKey`s. */
export const failedReleaseKeys = (...asked: Parameters<typeof failedReleases>): string[] => failedReleases(...asked).map(releaseKey);

const basename = (path: string) => path.split(/[\\/]/).pop() ?? path;

/**
 * What the rule says about a pack for a Scene, read with the Pack's name as `ruleChoice` reads it:
 * its candidates, best first, and whether the best is tied.
 */
export function ruleView(facts: SceneFacts, files: ReleaseFile[], packName?: string): { candidates: ReleaseFile[]; tied: boolean } {
  const videos = files.filter(isVideoFile);
  const score = packMatcher(facts, { name: packName, videos: videos.map((f) => f.path) });
  const scored = videos.flatMap((f) => {
    const s = score(f.path);
    return s === null ? [] : [{ f, s }];
  });
  scored.sort((a, b) => b.s - a.s || b.f.size - a.f.size);
  const top = scored[0];
  const tied = !!top && scored.some((x) => x !== top && x.s === top.s && basename(x.f.path).toLowerCase() !== basename(top.f.path).toLowerCase());
  return { candidates: scored.map((x) => x.f), tied };
}
