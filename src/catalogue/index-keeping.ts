// What the tasks that fill the Scene index share (`index-task.ts`, `theporndb/index-task.ts`, `javstash/index-task.ts`): its share
// of the plugin's durable storage, the step of housekeeping each begins with, and whose walk goes first.

import type { Host } from "../host.ts";
import { sceneIndex, type IndexStatus } from "../index/scene-index.ts";
import type { TaskStep } from "../work/task.ts";
import { readIndexFilling, type IndexFilling } from "./index-filling.ts";
import { sourceAsked } from "./source-asked.ts";

/** Of the durable quota, what is not the index's (docs/scene-index/spec.md, "Its size"): Packs and the rest, under 2 MiB on the Owner's Ether (2026-12-28), and the lists' tables, each twice while one is made anew ("The lists"). */
export const KEPT_FOR_OTHERS = 128 * 1024 * 1024;
export const NO_ROOM = "Ether's storage for the plugin has no room for more (raise \"Saved data\" in the plugin's Limits)";

/** Whether the index is within its share of the durable quota. */
export async function hasRoom(host: Host): Promise<boolean> {
  if (!host.cache) return true;
  const { quotaBytes } = await host.cache.usage({ durable: true });
  return (await sceneIndex(host).status()).bytes < quotaBytes - KEPT_FOR_OTHERS;
}

/**
 * One step of the index's upkeep, or its filling begun again when its rows are gone from Ether's storage; null when neither
 * is needed. `again`: of the rows there are, whether the task's own are lost; it then forgets how far they were, and says what comes next.
 */
export async function houseStep(host: Host, again: (rows: IndexStatus["rows"]) => Promise<string | null>): Promise<TaskStep | null> {
  const index = sceneIndex(host);
  if (await index.upkeep()) return { done: false, progress: "Tidying the Scene index", continueInMs: 0 };
  const next = await again((await index.status()).rows);
  return next === null ? null : { done: false, progress: `The Scene index is gone from Ether's storage: ${next}`, continueInMs: 0 };
}

/** StashDB can be walked, and is not walked yet. */
export const stashDbWalkLeft = async (host: Host, { stashdb }: IndexFilling): Promise<boolean> => stashdb?.cursor !== null && (await sourceAsked(host, "stashdb"));

/** StashDB's walk is getting on: there is more of it, and it does not stand still (its key rejected, no answer, no room). ThePornDB's waits for it. */
export async function stashDbWalking(host: Host): Promise<boolean> {
  const state = await readIndexFilling(host);
  return state.waits === undefined && (await stashDbWalkLeft(host, state));
}
