// The Catalogue button on the Status page (Start importing, then Sync now): it asks for the
// import, and is then Run now for StashDB's sync (background-work spec, "Run now"): it answers
// the Run now job, which Ether starts, or hands back when it runs. On a ThePornDB-only
// install it is Run now on ThePornDB's days to import (`theporndb/widening.ts`): Run now's job walks
// them at once (level 1 until they are walked), the newest first, so the first Scenes are kept within a minute.

import type { Host } from "../host.ts";
import { noteSetup } from "../status/setup.ts";
import { runTaskAnswer, type RunNowAnswer } from "../work/status.ts";
import { KEY_PLACE, OFF_TEXT, stashdbOn } from "./integration.ts";
import { askForImport } from "./job.ts";
import { readApiKey } from "../stashdb/key.ts";
import { catalogueTask } from "./work-task.ts";
import { thePornDBAlone, thePornDBWideningTask } from "../theporndb/widening.ts";
import { readThePornDBKey, THEPORNDB_KEY_PLACE } from "../theporndb/key.ts";
import { NO_THEPORNDB_DAYS, readThePornDBRecentDays } from "./settings.ts";

/** A ThePornDB token saved, and ThePornDB the install's one source (`thePornDBAlone`). */
export const thePornDBOnlyInstall = async (host: Host): Promise<boolean> => (await readThePornDBKey(host)) !== null && (await thePornDBAlone(host));

/** Start importing on a ThePornDB-only install: Run now on ThePornDB's days to import. */
async function newScenesAction(host: Host, now = Date.now()): Promise<RunNowAnswer> {
  if ((await readThePornDBRecentDays(host)) === 0) return { toast: { text: NO_THEPORNDB_DAYS, kind: "info" } };
  await noteSetup(host, "newScenesAsked", now);
  return runTaskAnswer(host, thePornDBWideningTask, now);
}

export async function syncNowAction(host: Host, now = Date.now()): Promise<RunNowAnswer> {
  if (await thePornDBOnlyInstall(host)) return newScenesAction(host, now);
  if ((await readApiKey(host)) === null) {
    const needs = (await readThePornDBKey(host)) !== null ? `your StashDB API key on ${KEY_PLACE}` : `a StashDB API key on ${KEY_PLACE}, or a ThePornDB API token on ${THEPORNDB_KEY_PLACE},`;
    return { toast: { text: `Add ${needs} first.`, kind: "error" } };
  }
  if (!(await stashdbOn(host))) return { toast: { text: OFF_TEXT, kind: "info" } };
  await askForImport(host);
  // Set-up step 2 is done once the import is asked for (`status/setup.ts`).
  await noteSetup(host, "importStarted");
  return runTaskAnswer(host, catalogueTask, now);
}
