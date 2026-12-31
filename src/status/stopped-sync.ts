// A sync its source's refused key stopped. Background work leaves a task that failed alone for 15
// minutes (`FAILED_PAUSE_MS`), so once the Owner has corrected the key and a test of it passes, the
// sync is pressed as Run now presses it; until it has moved, the set-up step and the Status page say
// that it is about to start, not that it is importing.

import { STASH_BOXES } from "../catalogue/stash-box.ts";
import { readState, type CatalogueState } from "../catalogue/state.ts";
import { SYNC_TASKS } from "../catalogue/work-task.ts";
import type { Host } from "../host.ts";
import { THEPORNDB_KEY_REJECTED } from "../theporndb/refusals.ts";
import { readThePornDBSync, thePornDBSyncTask } from "../theporndb/sync.ts";
import { thePornDBWideningTask } from "../theporndb/widening.ts";
import { FAILED_PAUSE_MS, readWorkFacts, type WorkState } from "../work/job.ts";
import { pressRunNow } from "../work/routes.ts";
import type { Task } from "../work/task.ts";
import { ANSWERS, readSetup, type SetupRecord } from "./setup.ts";

/** The stash-box refused the key in the run under way, which has not moved since: its next answer clears the error. */
export const importStopped = (state: Pick<CatalogueState, "run" | "lastError"> | null): boolean => !!state?.run && state.lastError?.failure === "key_rejected";

/** The import of ThePornDB's days ended on a failure, and has not been stepped since. It keeps no error of its own. */
function newScenesFailed(work: WorkState): boolean {
  const rec = work.tasks[thePornDBWideningTask.id];
  return !rec?.underWay && rec?.lastRanAt !== undefined && rec.notBefore !== undefined && rec.notBefore - rec.lastRanAt >= FAILED_PAUSE_MS;
}

/** The same with no Scene of those days kept yet: nothing is being imported, though Start importing was pressed. */
export const newScenesStopped = (work: WorkState, record: SetupRecord): boolean => record.newScenesKept === undefined && newScenesFailed(work);

/** Run now's press for `task`, only while it has work to do. */
async function pressWanted(host: Host, task: Task, now: number): Promise<void> {
  if ((await task.wanted(host, now)) !== null) await pressRunNow(host, task.id, now);
}

/** `ask` tests the saved keys (Test, Check the keys, a card's Test connection): a key refused before it and accepted by it sets its source's stopped sync going. */
export async function carryOnOnceAccepted<T>(host: Host, ask: () => Promise<T>, now = Date.now()): Promise<T> {
  const before = await readSetup(host.kv);
  const answer = await ask();
  if (!Object.values(ANSWERS).some((source) => before[source] === "rejected")) return answer;
  try {
    const after = await readSetup(host.kv);
    for (const { source } of STASH_BOXES) {
      const answered = ANSWERS[source];
      if (before[answered] === "rejected" && after[answered] === "accepted" && importStopped(await readState(host, source))) await pressWanted(host, SYNC_TASKS[source], now);
    }
    if (before.thePornDB === "rejected" && after.thePornDB === "accepted") {
      const [sync, work] = await Promise.all([readThePornDBSync(host), readWorkFacts(host)]);
      if (sync.lastError === THEPORNDB_KEY_REJECTED) await pressWanted(host, thePornDBSyncTask, now);
      if (newScenesFailed(work)) await pressWanted(host, thePornDBWideningTask, now);
    }
  } catch {
    // The sync starts once its pause is over.
  }
  return answer;
}
