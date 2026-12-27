// What is trending on the Catalogue sources that say so, StashDB and JAVStash, as a daily list (owner's decision 2026-11-21: a list,
// not a field).
//
// Once a day one request asks a source for its 500 most trending Scenes (`queryScenes(sort: TRENDING)`), and their ids are kept in
// order in plugin storage (~20 KB a source). Each source's list is its own, so one that fails leaves the other's, and each is
// asked for by that source's Background work: StashDB's by its sync (`job.ts`), JAVStash's by its index task
// (`javstash/index-task.ts`).
//
// **They are put together as they are read** (`trendingIds`), for every reader alike: a Scene of each source in turn, StashDB's
// first, of the sources asked now (`sourceAsked`). So a list leaves with its key or its card, and is there again once that is back.
// StashFlow's search reads the word "trending" as "these Scenes, in this order" (`scenes.ts`), and
// a built-in preset asks for it. A field would rewrite 500 items a day and leave stale ranks on
// the ones that dropped out; a list costs nothing to replace.
//
// The Scenes themselves go into the Scene index, so the list is whole before the source's walk has come to them.
//
// **Another source's list** is a line in `LISTS`, and a `refreshTrending` in that source's Background work.

import { reasonOf } from "../ether-error.ts";
import type { Host, KvService } from "../host.ts";
import { inTurn } from "../in-turn.ts";
import { instanceMemory } from "../instance-memory.ts";
import { StashDBError, type RowScene } from "../stashdb/client.ts";
import { indexWalked } from "./index-writes.ts";
import type { CatalogueSourceName } from "./source.ts";
import { sourceAsked } from "./source-asked.ts";

export const TRENDING_KEY = "catalogue/trending";
/** The sources that have a list, in the order they take turns: their names, and where each list is kept. */
const LISTS = {
  stashdb: { name: "StashDB", key: TRENDING_KEY },
  javstash: { name: "JAVStash", key: "javstash/trending" },
} as const satisfies Partial<Record<CatalogueSourceName, { name: string; key: string }>>;
type TrendingSource = keyof typeof LISTS;
const SOURCES = Object.keys(LISTS) as TrendingSource[];

/** How many trending Scenes are kept of a source. */
const TRENDING_COUNT = 500;
/** Fetched again after a day. */
const TRENDING_EVERY_MS = 24 * 3600_000;
/** After a failed fetch, tried again an hour later (the next scheduled sync), not every call. */
const TRENDING_RETRY_MS = 3600_000;

interface Trending {
  /** When the list was fetched (ms); 0 when never. */
  at: number;
  /** When the last fetch was tried, failed or not (ms). */
  tried: number;
  /** Scene ids, most trending first. */
  ids: string[];
}

async function readTrending(kv: KvService, source: TrendingSource): Promise<Trending> {
  try {
    const raw = await kv.get(LISTS[source].key);
    const parsed = raw ? (JSON.parse(raw) as Partial<Trending>) : null;
    if (parsed && Array.isArray(parsed.ids)) return { at: parsed.at ?? 0, tried: parsed.tried ?? 0, ids: parsed.ids.filter((id) => typeof id === "string") };
  } catch {
    // A list that cannot be read is fetched again.
  }
  return { at: 0, tried: 0, ids: [] };
}

/** The sources whose lists are shown now, in their order. `given`: those whose client was handed in, so they are asked. One that cannot be told is asked. */
async function sourcesShown(host: Host, given: readonly CatalogueSourceName[]): Promise<TrendingSource[]> {
  const asked = await Promise.all(SOURCES.map((source) => given.includes(source) || sourceAsked(host, source).catch(() => true)));
  return SOURCES.filter((_, i) => asked[i]);
}

/** The trending Scenes' ids, most trending first, a source's in turn with the others'; empty when none is kept. */
export async function trendingIds(host: Host, given: readonly CatalogueSourceName[] = []): Promise<string[]> {
  const shown = await sourcesShown(host, given);
  return inTurn((await Promise.all(shown.map((source) => readTrending(host.kv, source)))).map(({ ids }) => ids));
}

/** What the list is called and says of itself, of the sources it has; null when no source with a list is asked. */
export async function trendingTexts(host: Host, given: readonly CatalogueSourceName[] = []): Promise<{ name: string; synopsis: string } | null> {
  const names = (await sourcesShown(host, given)).map((source) => LISTS[source].name);
  if (names.length === 0) return null;
  return { name: names.length === 1 ? `Trending on ${names[0]}` : "Trending", synopsis: `What is trending on ${names.join(" and ")} this week, most trending first, refreshed daily.` };
}

const tries = instanceMemory<Partial<Record<TrendingSource, number>>>(() => ({}));

/** Whether the source's list is due: over a day old, and not tried within the hour. */
export async function trendingDue(host: Host, source: TrendingSource, now: number): Promise<boolean> {
  // Also kept in memory, so a storage that refuses the write cannot make every call try again.
  if (now - (tries(host)[source] ?? 0) < TRENDING_RETRY_MS) return false;
  const { at, tried } = await readTrending(host.kv, source);
  return now - at >= TRENDING_EVERY_MS && now - tried >= TRENDING_RETRY_MS;
}

/**
 * Fetch and keep the source's list when due; `ask` answers its most trending Scenes. A source that fails, or names none, and a
 * full storage leave the old list, tried again within the hour, and the log says so. Returns how many ids were kept, or null when nothing was
 * asked. Throws only when the request's turn has not come (`pace.ts`): nothing was tried.
 */
export async function refreshTrending(host: Host, source: TrendingSource, ask: (most: number) => Promise<RowScene[]>, now: number): Promise<number | null> {
  if (!(await trendingDue(host, source, now))) return null;
  const { name, key } = LISTS[source];
  let next: Trending;
  try {
    const scenes = await ask(TRENDING_COUNT);
    if (scenes.length === 0) throw new Error("it named none");
    next = { at: now, tried: now, ids: scenes.map((s) => s.id) };
    // Failing here leaves the list as fetched: the walk brings its Scenes in.
    await indexWalked(host, source, scenes).catch(() => undefined);
  } catch (caught) {
    if (caught instanceof StashDBError && caught.failure === "paced") throw caught;
    host.log?.(`${name}'s trending Scenes could not be fetched, and are asked for again within the hour: ${reasonOf(caught)}`);
    next = { ...(await readTrending(host.kv, source)), tried: now };
  }
  tries(host)[source] = now;
  try {
    await host.kv.put(key, JSON.stringify(next));
  } catch {
    // Storage full: the list is a convenience, never worth a Viewer's data.
  }
  return next.at === now ? next.ids.length : 0;
}
