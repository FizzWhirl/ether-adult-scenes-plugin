// JAVStash's Performers with a name in Latin letters (docs/javstash/spec.md, "Performers, Studios and Tags"). JAVStash lists nearly all in
// Japanese, with the Latin name an alias, and `queryPerformers` reads no alias: `names` is matched to the name and disambiguation
// alone, and the search that reads aliases is barred. The Scene index has the aliases among the words of each Scene, but not whose
// they are. So it finds Scenes with the words; JAVStash is asked for a page of them, one request, whose Performers tell their aliases;
// and the index then gives Scenes without the Performers found, until there are none or `MOST_REQUESTS` were made. A whole name
// takes one request, mostly. A name many share finds those with most Scenes first, as the Scenes are drawn at random.
//
// Words with Japanese letters are left to `queryPerformers`: titles hold them as often as names do.

import { soughtWords, wordsIn } from "../browse/browse-match.ts";
import type { Host } from "../host.ts";
import { piecesOf } from "../index/cut-words.ts";
import type { IndexCounts } from "../stash/index-counts.ts";
import { SCENES_BY_ID, type StashDB } from "../stashdb/client.ts";
import { kept } from "./kept-lists.ts";

const MOST_REQUESTS = 4;

/** The ids of JAVStash's Performers one of whose names has all these words, in any order, those with most Scenes first; null for words JAVStash's own list is to be asked for. */
export async function performersNamed(host: Host, site: StashDB, indexed: IndexCounts, text: string): Promise<string[] | null> {
  const sought = soughtWords(text);
  if (sought.length === 0 || sought.some((word) => piecesOf(word) !== null)) return null;
  const isNamed = (name: string) => {
    const words = wordsIn(name);
    return sought.every(({ word, starts }) => words.some((w) => w === word || (starts && w.startsWith(word))));
  };
  const found = await kept(host, ["performers named", sought], async () => {
    const people = new Map<string, string>();
    const seen: string[] = [];
    const next = async (without: string[]) => (await indexed.view.page({
      ...indexed.ask, sources: { javstash: indexed.ask.sources?.javstash ?? [] },
      query: { query: text, excludeFacets: { performerIds: without, stashId: seen } }, random: 1, offset: 0, limit: SCENES_BY_ID,
    })).ids;
    for (let asked = 0; asked < MOST_REQUESTS; asked++) {
      let ids = await next([...people.keys()]);
      // Of a name several share, one may be only in Scenes with another found before.
      if (ids.length === 0 && people.size > 1) ids = await next([]);
      if (ids.length === 0) break;
      seen.push(...ids);
      // One late or refused leaves the Performers found before it.
      const scenes = await site.scenesById!(ids).catch((caught: unknown) => {
        if (people.size === 0) throw caught;
        return null;
      });
      if (!scenes) break;
      // One left out for a Performer's age is told as deleted (`catalogue/adults-only.ts`).
      for (const scene of scenes) for (const { performer: p } of (scene?.deleted ? null : scene?.performers) ?? []) if ([p.name, ...(p.aliases ?? [])].some(isNamed)) people.set(p.id, p.name);
    }
    return [...people].map(([id, name]) => ({ id, name }));
  });
  const scenes = await indexed.of("performer", found);
  return found.map(({ id }, i) => [id, scenes[i]!] as const).sort(([, a], [, b]) => b - a).map(([id]) => id);
}
