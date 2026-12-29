// The Catalogue button on the Status page (Start importing, then Sync now): it asks for the
// import from each stash-box connected, StashDB and JAVStash, and is then Run now for their syncs (background-work spec,
// "Run now"): it answers the Run now job, which Ether starts, or hands back when it runs. While a stash-box is not wholly in the
// Scene index the same press has its walk run there too, behind the syncs and at a request's priority (`Task.toItsEnd`). On a ThePornDB-only
// install it is Run now on ThePornDB's days to import (`theporndb/widening.ts`): Run now's job walks
// them at once (level 1 until they are walked), the newest first, so the first Scenes are kept within a minute.

import type { Host } from "../host.ts";
import { IMPORT_EVENTS, noteSetup } from "../status/setup.ts";
import { pressRunNow, RUN_NOW_JOB } from "../work/routes.ts";
import { runTaskAnswer, type RunNowAnswer } from "../work/status.ts";
import { readIndexFilling } from "./index-filling.ts";
import { javStashWalkLeft, stashDbWalkLeft } from "./index-keeping.ts";
import { sceneIndexTask } from "./index-task.ts";
import { ADD_A_KEY, KEY_PLACE } from "./integration.ts";
import { askForImport } from "./job.ts";
import { SYNC_TASKS } from "./work-task.ts";
import { javStashIndexTask } from "../javstash/index-task.ts";
import { readJavStashKey } from "../javstash/key.ts";
import { thePornDBAlone, thePornDBWideningTask } from "../theporndb/widening.ts";
import { readThePornDBKey } from "../theporndb/key.ts";
import { NO_THEPORNDB_DAYS, readThePornDBRecentDays } from "./settings.ts";
import { offText, STASH_BOXES, type StashBox } from "./stash-box.ts";

/** A ThePornDB token saved, and ThePornDB the install's one source (`thePornDBAlone`, and no JAVStash key). */
export const thePornDBOnlyInstall = async (host: Host): Promise<boolean> => (await readThePornDBKey(host)) !== null && (await readJavStashKey(host)) === null && (await thePornDBAlone(host));

/** Start importing on a ThePornDB-only install: Run now on ThePornDB's days to import. */
async function newScenesAction(host: Host, now = Date.now()): Promise<RunNowAnswer> {
  if ((await readThePornDBRecentDays(host)) === 0) return { toast: { text: NO_THEPORNDB_DAYS, kind: "info" } };
  await noteSetup(host, "newScenesAsked", now);
  return runTaskAnswer(host, thePornDBWideningTask, now);
}

/** Has the walks into the Scene index that are not over run in the Run now job: JAVStash's first, as StashDB's waits for it. */
async function pressWalks(host: Host, now: number): Promise<RunNowAnswer[]> {
  if (host.kinds === undefined) return [];
  const left = [...((await javStashWalkLeft(host)) ? [javStashIndexTask] : []), ...((await stashDbWalkLeft(host, await readIndexFilling(host))) ? [sceneIndexTask] : [])];
  for (const [i, task] of left.entries()) await pressRunNow(host, task.id, now + i);
  return left.map((task) => ({ job: RUN_NOW_JOB, toast: { text: `${task.name} runs next`, kind: "info" }, refresh: true }));
}

export async function syncNowAction(host: Host, now = Date.now()): Promise<RunNowAnswer> {
  if (await thePornDBOnlyInstall(host)) return newScenesAction(host, now);
  const saved: StashBox[] = [];
  for (const box of STASH_BOXES) if ((await box.readKey(host)) !== null) saved.push(box);
  if (saved.length === 0) {
    return { toast: { text: `${(await readThePornDBKey(host)) !== null ? `Add your StashDB API key on ${KEY_PLACE}` : ADD_A_KEY} first.`, kind: "error" } };
  }
  const answers: RunNowAnswer[] = [];
  for (const box of saved) {
    if (!(await box.isOn(host))) continue;
    await askForImport(host, box);
    // Set-up step 2 is done once the import is asked for (`status/setup.ts`).
    await noteSetup(host, IMPORT_EVENTS[box.source].started);
    answers.push(await runTaskAnswer(host, SYNC_TASKS[box.source], now));
  }
  answers.push(...(await pressWalks(host, now)));
  // One job runs them all: the first that has work answers for it.
  return answers.find((a) => "job" in a && a.job) ?? answers[0] ?? { toast: { text: offText(saved[0]!), kind: "info" } };
}
