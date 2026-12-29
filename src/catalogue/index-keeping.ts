// What the tasks that fill the Scene index share (`index-task.ts`, `theporndb/index-task.ts`, `javstash/index-task.ts`): its share
// of the plugin's durable storage, the step of housekeeping each begins with, and whose walk goes first.

import type { Host } from "../host.ts";
import { sceneIndex, type IndexStatus } from "../index/scene-index.ts";
import { isQuotaError, NEAR_FULL } from "../storage.ts";
import type { TaskStep } from "../work/task.ts";
import { readJavStashIndex } from "../javstash/index-state.ts";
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

/** What Ether's floor of free space, 10 GiB or 5% of a smaller disk, comes to as an Owner reads it (`MinFreeBytes`, `internal/segcache/floor.go`, v0.4.2). */
export const DISK_FULL = "The disk Ether keeps its data on is nearly full, so the index cannot be saved. Keep more than 11 GB free, and it goes on by itself";
/** More than one put is, so that a put refused with this much of the quota left was not refused for it. */
const A_PUT = 16 * 1024 * 1024;

/**
 * Why Ether refused to save a part of the index, as the Status page says it; null for any other failure. Ether has one answer for a
 * quota that is used up and for a disk with too little free space (`BeginUpload`, `internal/blobcache/durable.go`, v0.4.2), and tells
 * the plugin nothing of the disk: with room left in the quotas, it is the disk.
 */
export async function whyNotSaved(host: Host, caught: unknown): Promise<string | null> {
  if (!host.cache || !isQuotaError(caught)) return null;
  const [kept, kv] = [await host.cache.usage({ durable: true }), await host.kv.usage()];
  if (kept.bytes > kept.quotaBytes - A_PUT || kept.files >= kept.quotaFiles) return NO_ROOM;
  return kv.bytes >= kv.quotaBytes * NEAR_FULL || kv.keys >= kv.quotaKeys * NEAR_FULL ? null : DISK_FULL;
}

/** For a step that threw: when Ether would not save the index, `stand` has the Status page say why, and the step ends as failed. Anything else is thrown on. */
export const notSaved =
  (host: Host, doing: string, stand: (why: string) => Promise<void>) =>
  async (caught: unknown): Promise<TaskStep> => {
    const why = await whyNotSaved(host, caught).catch(() => null);
    if (why === null) throw caught;
    await stand(why);
    return { done: true, failed: true, progress: `${doing} stopped, and carries on from here: ${why}` };
  };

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

/**
 * JAVStash's walk is getting on: there is more of it, and it does not stand still (no answer, no room). StashDB's waits for it: some
 * 900 requests of a few seconds each, beside StashDB's 400 pages of a minute or more, which would leave it the time between them.
 * One that cannot be told holds nobody up.
 */
export async function javStashWalking(host: Host): Promise<boolean> {
  try {
    const { walk, waits } = await readJavStashIndex(host);
    return waits === undefined && walk?.cursor !== null && (await sourceAsked(host, "javstash"));
  } catch {
    return false;
  }
}

/** JAVStash can be walked, and is not walked yet. */
export const javStashWalkLeft = async (host: Host): Promise<boolean> => host.kinds !== undefined && (await readJavStashIndex(host)).walk?.cursor !== null && (await sourceAsked(host, "javstash"));

/** StashDB can be walked, and is not walked yet. */
export const stashDbWalkLeft = async (host: Host, { stashdb }: IndexFilling): Promise<boolean> => stashdb?.cursor !== null && (await sourceAsked(host, "stashdb"));

/** StashDB's walk is getting on: there is more of it, and it does not stand still (its key rejected, no answer, no room). ThePornDB's waits for it. */
export async function stashDbWalking(host: Host): Promise<boolean> {
  const state = await readIndexFilling(host);
  return state.waits === undefined && (await stashDbWalkLeft(host, state));
}
