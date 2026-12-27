// A stash-box's sync (`job.ts`) as a task of the Background work job (`work/job.ts`), StashDB's and JAVStash's each its
// own, always at level 1: due hourly, owed, or under way. So is the first import of the days to import, which is short: at two hundred
// Scenes a day, 30 days are a few requests.

import { logJobRun } from "../job-reply.ts";
import { FIRST } from "../work/chooser.ts";
import { fromJobStep, stopped, type Task } from "../work/task.ts";
import { publishStatus } from "./integration.ts";
import { askForSync, boxSyncs, syncDueAt, syncStep, syncWanted } from "./job.ts";
import type { StashBoxName } from "./source.ts";
import { JAVSTASH, STASHDB, type StashBox } from "./stash-box.ts";
import { readState } from "./state.ts";

/** How often a sync is meant to run (`SYNC_DUE_MS` makes it due a little sooner). */
const CATALOGUE_PERIOD_MS = 60 * 60_000;

/** `id`: schedules and last runs are kept by it, so it stays as the name changes. */
const syncTask = (box: StashBox, id: string, what: string): Task => ({
  id,
  name: `${box.name} sync`,
  does: `Brings in ${box.name}'s new and changed Scenes`,
  sources: [box.source],
  periodMs: CATALOGUE_PERIOD_MS,
  wanted: async (host, now) => ((await syncWanted(host, now, box)) ? FIRST : null),
  nextDueAt: (host) => syncDueAt(host, box),
  step: async (host) => {
    const step = await syncStep(box, host).then(fromJobStep, stopped(`Syncing ${what}`));
    if (!step.done) return step;
    // Its run's last line, for the plugin's log ("Catalogue: Synced StashDB: …"); a run that
    // stopped on the source's or Ether's trouble keeps its run, and is tried again `FAILED_PAUSE_MS` on (`work/job.ts`).
    logJobRun(host, "Catalogue", step.progress);
    const state = await readState(host, box.source).catch(() => null);
    const failed = step.failed === true || state?.lastError != null;
    // A step that threw (`stopped`) wrote no status: the card says so too.
    if (step.failed === true) await publishStatus(host, box.source, "error", state?.lastFinished ?? null);
    return { ...step, ...(failed ? { failed: true } : {}) };
  },
  runNow: async (host, now) => {
    if (!(await boxSyncs(host, box))) return false;
    await askForSync(host, now, box);
    return true;
  },
});

export const catalogueTask = syncTask(STASHDB, "catalogue", "the catalogue");
export const javStashSyncTask = syncTask(JAVSTASH, "javstash-sync", "JAVStash");

export const SYNC_TASKS: Readonly<Record<StashBoxName, Task>> = { stashdb: catalogueTask, javstash: javStashSyncTask };
