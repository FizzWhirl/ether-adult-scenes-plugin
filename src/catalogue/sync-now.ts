// The Catalogue button on the Status page (Start importing, then Sync now): it asks for the
// import from each stash-box connected, StashDB and JAVStash, and is then Run now for their syncs (background-work spec,
// "Run now"): it answers the Run now job, which Ether starts, or hands back when it runs. While a stash-box is not wholly in the
// Scene index the same press has its walk run there too, behind the syncs and at a request's priority (`Task.walkLeft`). On a ThePornDB-only
// install it is Run now on ThePornDB's days to import (`theporndb/widening.ts`): Run now's job walks
// them at once (level 1 until they are walked), the newest first, so the first Scenes are kept within a minute.

import type { Host } from "../host.ts";
import { IMPORT_EVENTS, noteSetup } from "../status/setup.ts";
import { pressRunNow } from "../work/routes.ts";
import type { Task } from "../work/task.ts";
import { runsNext, runTaskAnswer, type RunNowAnswer } from "../work/status.ts";
import { sceneIndexTask } from "./index-task.ts";
import { ADD_A_KEY, KEY_PLACE, THEPORNDB_KEY_PLACE } from "./integration.ts";
import { askForImport } from "./job.ts";
import { SYNC_TASKS } from "./work-task.ts";
import { javStashIndexTask } from "../javstash/index-task.ts";
import { readJavStashKey } from "../javstash/key.ts";
import { thePornDBAlone, thePornDBWideningTask } from "../theporndb/widening.ts";
import { readThePornDBKey, thePornDBOn } from "../theporndb/key.ts";
import { NO_THEPORNDB_DAYS, readThePornDBRecentDays } from "./settings.ts";
import { offText, STASH_BOXES, type StashBox } from "./stash-box.ts";

/** A ThePornDB token saved, and ThePornDB the install's one source (`thePornDBAlone`, and no JAVStash key). */
export const thePornDBOnlyInstall = async (host: Host): Promise<boolean> => (await readThePornDBKey(host)) !== null && (await readJavStashKey(host)) === null && (await thePornDBAlone(host));

/** Why nothing is imported while ThePornDB's card is off. */
export const THEPORNDB_OFF = offText({ name: "ThePornDB", keyPlace: THEPORNDB_KEY_PLACE });

/** Start importing on a ThePornDB-only install: Run now on ThePornDB's days to import. */
async function newScenesAction(host: Host, now = Date.now()): Promise<RunNowAnswer> {
  if (!(await thePornDBOn(host))) return { toast: { text: THEPORNDB_OFF, kind: "error" } };
  if ((await readThePornDBRecentDays(host)) === 0) return { toast: { text: NO_THEPORNDB_DAYS, kind: "info" } };
  await noteSetup(host, "newScenesAsked", now);
  return runTaskAnswer(host, thePornDBWideningTask, now);
}

/** Has the walks into the Scene index that are not over run in the Run now job: JAVStash's first, as StashDB's waits for it. */
async function pressWalks(host: Host, now: number): Promise<RunNowAnswer[]> {
  const left: Task[] = [];
  for (const task of [javStashIndexTask, sceneIndexTask]) if (await task.walkLeft!(host)) left.push(task);
  for (const [i, task] of left.entries()) await pressRunNow(host, task.id, now + i);
  return left.map(runsNext);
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
  return answers.find((a) => "job" in a && a.job) ?? answers[0] ?? { toast: { text: offText(saved[0]!), kind: "error" } };
}
