// Background work in tests: a run with nothing to step waits for the next task to fall due
// (`work/chooser.ts`, rule 5) rather than ending, so a test that runs the job "until it is done"
// stops where the run has nothing to step for a while: no task wanted, or each wanted one held
// back past `WAIT_LIMIT_MS` (a failed step's pause).

import { KEPT_FOR_OTHERS } from "../catalogue/index-keeping.ts";
import { INDEX_FILLING_KEY, type IndexFilling } from "../catalogue/index-filling.ts";
import { indexHeld } from "../catalogue/index-writes.ts";
import type { Host, KindItemInput } from "../host.ts";
import { changeJavStashIndex } from "../javstash/index-state.ts";
import { THEPORNDB_INDEX_KEY, type ThePornDBIndex } from "../theporndb/index-state.ts";
import type { TpdbSite } from "../theporndb/client.ts";
import { POPULAR_DAYS_KEY, type Popular } from "../theporndb/popular.ts";
import type { MemoryHost } from "./memory-host.ts";
import { WAIT_LIMIT_MS } from "../work/chooser.ts";
import { readWorkState } from "../work/job.ts";
import { sceneOrdersTask } from "../stash/scene-orders.ts";

/** Nothing to step within `WAIT_LIMIT_MS`: the job's run only waits for a task to fall due. */
export async function workIdle(host: Host, now = Date.now()): Promise<boolean> {
  return Object.values((await readWorkState(host)).tasks).every((r) => r.level === undefined || (r.notBefore ?? -Infinity) > now + WAIT_LIMIT_MS);
}

/** The Scene index filled and tidied, for a test of the other tasks: its own (`catalogue/index-task.ts`) has nothing to do for an hour from `now`, and ThePornDB's (`theporndb/index-task.ts`) none at all. */
export async function indexFilled(host: Host, now = Date.now()): Promise<void> {
  const since = new Date(now).toISOString();
  const state: IndexFilling = { v: 1, held: "in", stashdb: { since, cursor: null, tail: [], walked: 0, total: 0, caughtUp: true }, upkept: { at: now, rows: 0 } };
  await host.kv.put(INDEX_FILLING_KEY, JSON.stringify(state));
  await thePornDBIndexFilled(host);
}

/** These items are in the Scene index as held in Ether, for a test that puts its Scenes there itself; both sources' walks are finished, so none is asked beside a list. */
export async function indexItems(host: Host, items: KindItemInput[]): Promise<void> {
  await indexHeld(host, items);
  await indexFilled(host);
}

/** The Studios, Performers and Tags put in order of their Scenes, as Background work keeps them (`stash/scene-orders.ts`): the names searched for a near miss among them. */
export async function ordersMade(host: Host, now = Date.now()): Promise<void> {
  while ((await sceneOrdersTask.wanted(host, now)) !== null) await sceneOrdersTask.step(host, now, Date.now);
}

/**
 * ThePornDB's part of the Scene index walked, with every Scene of the days to import, and what ThePornDB changes followed from
 * `changedFrom`: in ten years when not given, so the other tasks have ThePornDB's turns to themselves. `platforms`: the clip platforms its list of sites showed.
 */
export async function thePornDBIndexFilled(host: Pick<Host, "kv">, { platforms = [], changedFrom = Date.now() + 10 * 365 * 86_400_000 }: { platforms?: TpdbSite[]; changedFrom?: number } = {}): Promise<void> {
  const state: ThePornDBIndex = { v: 1, walked: true, read: 0, platforms: Object.fromEntries(platforms.map((s) => [s.uuid, s.name])), changedFrom };
  await host.kv.put(THEPORNDB_INDEX_KEY, JSON.stringify(state));
}

/** JAVStash's part of the Scene index walked, and what changes there asked for in ten years, so JAVStash's other tasks have its turns to themselves. */
export async function javStashIndexFilled(host: Host): Promise<void> {
  const since = new Date(Date.now() + 10 * 365 * 86_400_000).toISOString();
  await changeJavStashIndex(host, (state) => ({ ...state, walk: { since, cursor: null, tail: [], walked: 0, total: 0 }, caughtUp: true }));
}

/** Every day counted already, a year about `now`, and nobody with a file of a Scene: a test's days are not asked for beside its other work (`theporndb/popular-task.ts`). */
export async function popularCounted(host: Pick<Host, "kv">, now = Date.now()): Promise<void> {
  const days = Object.fromEntries(Array.from({ length: 730 }, (_, i) => [new Date(now + (i - 365) * 86_400_000).toISOString().slice(0, 10), []]));
  const state: Popular = { v: 1, days, reading: {}, changed: 0, listed: 0 };
  await host.kv.put(POPULAR_DAYS_KEY, JSON.stringify(state));
}

/** The Scene index not walked yet, and no room for a walk to go on: lists ask the sources beside it, and Background work has the other tasks alone. */
export async function walksStandStill(host: MemoryHost): Promise<void> {
  host.durableQuotaBytes = KEPT_FOR_OTHERS;
  await host.kv.delete(INDEX_FILLING_KEY);
  await host.kv.delete(THEPORNDB_INDEX_KEY);
}
