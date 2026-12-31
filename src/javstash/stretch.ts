// A page of JAVStash's Scenes asked for as one stretch of a list (docs/javstash/spec.md, "What a page asks"): stash-box reads the Scenes of a list at once, and those
// asked for by id one after another, so a page of a Studio's or a Tag's newest Scenes comes in half the time or less.
//
// The Scene index says which list and how long a stretch: the Scenes of a page are wanted by id, whatever list and sort an app asked, and
// a stretch serves only when few other Scenes are dated among them. What it brings is looked up by id, so a page is the same either way: one
// the index has and the stretch lacks (its date has changed, or it is gone) is asked for by its id after it.

import { writeRange } from "../browse/number-range.ts";
import { isoDay } from "../catalogue/upcoming.ts";
import type { KindBrowseQuery, KvService } from "../host.ts";
import type { IndexView } from "../index/scene-index.ts";
import { inGroups } from "../http-many.ts";
import { type SceneFilter, StashDBError, type Stretch } from "../stashdb/client.ts";
import { bothOf } from "../stash/query-both.ts";

/** Scenes that a list asked for has, as JAVStash is asked for them and as the index is. */
export interface ListOf {
  filter?: SceneFilter;
  rows: KindBrowseQuery;
}

/** So few are as soon there by id. */
const FEWEST = 5;
/** Scenes read for each one wanted, at most: one of a list takes about half the time of one by id (docs/javstash/spec.md), and each read is taken apart here too. */
const MOST_FOR_ONE = 1.5;
/** Read past what the index has of it: Scenes JAVStash was given since, and those left out for a Performer's age, which the index does not count. */
const past = (n: number): number => 2 + Math.ceil(n / 10);

/** A stretch is waited for so long: those of 40 Scenes came in 1.0 to 4.4 s, one with many Performers a Scene last, and one that did not come once hung for 50. */
const STRETCH_WAITS_MS = 5_000;
/** One is not asked for with less time than most took. */
const LEAST_MS = 2_500;
/** Scenes asked for by id in one request while somebody waits, the others side by side with it: ten took 1.5 s where forty took 5.8, and those that come in time are kept. */
const BY_ID_AT_ONCE = 10;
/** These by id, so, at the slowest measured of a JAVStash not under load: 40 took 4.0 s. */
const byIdMs = (n: number): number => 1_000 + 75 * n;
/** What one page takes of the room its minute has left, at most: the pages after it have the rest. */
const PART_OF_ROOM = 1 / 4;
/** These in requests about as large as each other, as what comes, comes together; in fewer, larger ones where the minute has `room` for few. */
export function byIdGroups(ids: string[], room: number): string[][] {
  const most = Math.max(1, Math.floor(room * PART_OF_ROOM));
  return inGroups(ids, Math.max(1, Math.ceil(ids.length / Math.min(most, Math.ceil(ids.length / BY_ID_AT_ONCE)))));
}
/** After one that is late or fails while those by id come, the lists are asked for nothing so long. */
const LISTS_REST_MS = 10 * 60_000;
/** Until when, for every instance: written when one fails and at no other time. */
const RESTING_KEY = "javstash/lists-rest";

/** How long a stretch may be waited for, so that these are asked for by id in the time that is left should it not come; null when none is to be asked for. */
export async function stretchWaits(kv: Pick<KvService, "get">, ids: string[], until: number, now: number): Promise<number | null> {
  const waits = Math.min(STRETCH_WAITS_MS, until - now - byIdMs(ids.length));
  return ids.length >= FEWEST && waits >= LEAST_MS && !(now < Number(await kv.get(RESTING_KEY))) ? waits : null;
}

/** Notes why a stretch did not come, where that says something of JAVStash's lists: not that a request had to wait, that the key is rejected, or that it was given less time (`waits`) than one may take. */
export async function noteStretchFailed(kv: Pick<KvService, "put">, why: unknown, waits: number, now: number): Promise<void> {
  if (!(why instanceof StashDBError) || why.failure === "paced" || why.failure === "key_rejected" || why.retryInMs > 0 || (why.late && waits < STRETCH_WAITS_MS)) return;
  await kv.put(RESTING_KEY, String(now + LISTS_REST_MS));
}

/** A stretch that has most of these Scenes, of the first of these lists that has one or else of all of JAVStash's, and those of them it has; null when they are as soon asked for by id. */
export async function stretchOf(view: IndexView, ids: string[], lists: readonly ListOf[] = []): Promise<{ stretch: Stretch; inIt: string[] } | null> {
  const days = [...(await view.known(ids)).values()].flatMap(({ released }) => (released === 0 ? [] : [released]));
  if (days.length < FEWEST) return null;
  const [first, last] = [Math.min(...days), Math.max(...days)];
  for (const { filter, rows } of [...lists, { rows: {} } as ListOf]) {
    const ask = { query: { ...bothOf(rows, { facets: { released: [writeRange(first, last)] } }), sort: "released:desc" }, sources: { javstash: [{}] }, everyRow: true, offset: 0 };
    // How many, first: that takes no putting in order.
    const { count } = await view.page({ ...ask, limit: 0 });
    if (count > MOST_FOR_ONE * ids.length) continue;
    const listed = new Set((await view.page({ ...ask, limit: count })).ids);
    const inIt = ids.filter((id) => listed.has(id));
    if (inIt.length >= FEWEST && count <= MOST_FOR_ONE * inIt.length) return { stretch: { ...(filter ? { filter } : {}), before: isoDay((last + 86_400) * 1000), most: count + past(count) }, inIt };
  }
  return null;
}
