// What a task's step answers when JAVStash would not answer it: its turn not come or the site resting (come back
// then), out of reach (come back later), or its key rejected (the step fails). As `theporndb/refusals.ts` for ThePornDB.

import { JAVSTASH_KEY_PLACE } from "../catalogue/integration.ts";
import { StashDBError } from "../stashdb/client.ts";
import { STASHDB_RETRY_MS } from "../theporndb/refusals.ts";
import type { TaskStep } from "../work/task.ts";

/** The step JAVStash put off or failed; null for any other error. `doing` opens the progress line. */
export function javStashRefused(caught: unknown, doing: string): TaskStep | null {
  if (!(caught instanceof StashDBError)) return null;
  if (caught.failure === "paced") return { done: false, progress: `${doing}: waiting for its turn to ask JAVStash.`, continueInMs: caught.retryInMs ?? STASHDB_RETRY_MS };
  if (caught.failure === "unreachable") return { done: false, progress: `${doing}: JAVStash did not answer (${caught.message.slice(0, 200)}); trying again later.`, continueInMs: caught.retryInMs ?? STASHDB_RETRY_MS };
  if (caught.failure === "key_rejected") return { done: true, failed: true, progress: `${doing} stopped: JAVStash rejected the API key; check it on ${JAVSTASH_KEY_PLACE}.` };
  return null;
}
