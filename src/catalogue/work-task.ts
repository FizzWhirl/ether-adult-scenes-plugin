// StashDB's sync (`job.ts`) as a task of the Background work job (`work/job.ts`), always at level 1: due
// hourly, owed, or under way. So is the first import of the days to import, which is short: at two hundred
// Scenes a day, 30 days are some sixty requests.

import { logJobRun } from "../job-reply.ts";
import { FIRST } from "../work/chooser.ts";
import { fromJobStep, stopped, type Task } from "../work/task.ts";
import { publishStatus } from "./integration.ts";
import { askForSync, catalogueStep, stashDbSyncs, syncDueAt, syncWanted } from "./job.ts";
import { readState } from "./state.ts";

/** How often a sync is meant to run (`SYNC_DUE_MS` makes it due a little sooner). */
export const CATALOGUE_PERIOD_MS = 60 * 60_000;

export const catalogueTask: Task = {
  // Schedules and last runs are kept by the id, so it stays as the name changes.
  id: "catalogue",
  name: "StashDB sync",
  does: "Brings in StashDB's new and changed Scenes",
  sources: ["stashdb"],
  periodMs: CATALOGUE_PERIOD_MS,
  wanted: async (host, now) => ((await syncWanted(host, now)) ? FIRST : null),
  nextDueAt: syncDueAt,
  step: async (host) => {
    const step = await catalogueStep(host).then(fromJobStep, stopped("Syncing the catalogue"));
    if (!step.done) return step;
    // Its run's last line, for the plugin's log ("Catalogue: Synced StashDB: …"); a run that
    // stopped on StashDB or Ether trouble keeps its run, and is tried again `FAILED_PAUSE_MS` on (`work/job.ts`).
    logJobRun(host, "Catalogue", step.progress);
    const state = await readState(host).catch(() => null);
    const failed = step.failed === true || state?.lastError != null;
    // A step that threw (`stopped`) wrote no status: the card says so too.
    if (step.failed === true) await publishStatus(host, "error", state?.lastFinished ?? null);
    return { ...step, ...(failed ? { failed: true } : {}) };
  },
  runNow: async (host, now) => {
    if (!(await stashDbSyncs(host))) return false;
    await askForSync(host, now);
    return true;
  },
};
