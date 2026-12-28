// Keeps the lists of a VR player full: a request lists the Scenes held (`lists.ts`), and few VR Scenes are held until somebody lists them.
//
// Once an hour, for each Viewer a player asked as lately (`viewers.ts`), a run goes through their lists as they are with every Scene, fetches those
// not held, and leaves the first few of some to be Prepared ahead. Once a day it first chooses what no request has the time to (`lists-record.ts`).

import { heldSceneItem } from "../catalogue/held-item.ts";
import { markedHeld } from "../catalogue/index-held.ts";
import { markedScenes } from "../catalogue/vr.ts";
import type { Host } from "../host.ts";
import { LocalFileStore } from "../local/store.ts";
import { fetchToKeep, keepFetched } from "../lookups/by-id.ts";
import { count } from "../numbers.ts";
import { preparesAhead, queueItemsForPrewarm } from "../playback/prewarm-queue.ts";
import { UPKEEP } from "../work/chooser.ts";
import { stopped, wantedAs, type Task, type TaskStep } from "../work/task.ts";
import { keepLists, readLists } from "./lists-record.ts";
import { chooseForDay, LIST_SIZE, listsOf } from "./viewer-lists.ts";
import { viewersLately } from "./viewers.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A step begins no other list past this, nor with this many ids: Ether fails a job that carries over 64 KiB to its next step, and one is 40 bytes. */
const STEP_MS = 2_500;
const MOST_LISTED = 200;
/** Scenes a step fetches, at most: what it writes in some seconds. */
const MOST_FETCHED = 100;
const FETCH_MS = 20_000;
/** Of each list whose first Scenes are Prepared ahead. */
const PREPARED = 5;

/** How far a run is. */
interface Run {
  /** Whom it is for, as it was begun: one who asks meanwhile is the next run's. */
  of: string[];
  /** Those still to go through. */
  viewers: string[];
  /** The next list of the first of them. */
  list: number;
  /** Of the lists before it: Scenes to fetch, then those to Prepare ahead. */
  ids: string[];
  first: string[];
  fetched: number;
}

async function isDue(host: Host, now: number): Promise<boolean> {
  const viewers = await viewersLately(host, now);
  if (viewers.length === 0) return false;
  const made = await readLists(host);
  return !made || now - made.at >= HOUR || viewers.some((v) => !made.viewers.includes(v));
}

async function step(host: Host, now: number, carried: Run | undefined): Promise<TaskStep> {
  const viewers = await viewersLately(host, now);
  if (viewers.length === 0) return { done: true, progress: "No VR player asked for its lists lately." };
  const run = carried ?? { of: viewers, viewers, list: 0, ids: [], first: [], fetched: 0 };
  const made = await readLists(host);
  const day = Math.floor(now / DAY);
  const goesOn = (progress: string, carry: Run): TaskStep => ({ done: false, progress, carry, continueInMs: 0 });
  // Of few Scenes, as while the index is being filled, it is chosen again by each run.
  if (made?.day !== day || (!carried && made.random.length < LIST_SIZE)) {
    // Made anew each day, as what keeps it may have been stopped on the way.
    await new LocalFileStore(host.kv).recordMarked();
    await keepLists(host, { ...(await chooseForDay(host, day)), day, at: made?.at ?? 0, viewers: made?.viewers ?? [] });
    return goesOn("Chose the day's VR Scenes and Studios", run);
  }
  if (run.ids.length > 0) {
    const got = await fetchToKeep(host, run.ids.slice(0, MOST_FETCHED), Date.now() + FETCH_MS);
    const scenes = [...got.scenes.values()].filter((s) => s !== null);
    // As looked up, or the next removal would take them. One its source did not answer is asked for by the next run.
    await keepFetched(host, scenes, now);
    const fetched = run.fetched + scenes.length;
    return goesOn(`Fetched ${count(fetched, "Scene")} for the VR lists`, { ...run, ids: run.ids.slice(MOST_FETCHED), fetched });
  }
  if (run.first.length > 0) {
    if (await preparesAhead(host)) await queueItemsForPrewarm(host.kv, (await Promise.all(run.first.map((id) => heldSceneItem(host, id)))).filter((i) => i !== null), now, run.first.length);
    return goesOn("Queued the first Scenes of the VR lists to be prepared", { ...run, first: [] });
  }
  const [viewer, ...others] = run.viewers;
  if (viewer === undefined) {
    await keepLists(host, { ...made, at: now, viewers: run.of });
    return { done: true, progress: run.fetched > 0 ? `Fetched ${count(run.fetched, "Scene")} for the VR lists.` : "The VR lists have all their Scenes." };
  }
  const until = Date.now() + STEP_MS;
  const lists = await listsOf(host, viewer, { held: false, marked: await markedScenes(host) });
  const listed: string[] = [];
  const first: string[] = [];
  let at = run.list;
  do {
    const list = lists[at];
    if (!list) break;
    const { ids } = await list.ids(0, LIST_SIZE);
    listed.push(...ids);
    if (list.prepared) first.push(...ids.slice(0, PREPARED));
  } while (++at < lists.length && listed.length < MOST_LISTED && Date.now() < until);
  const here = await markedHeld(host, listed);
  const next = { ...run, ids: [...new Set(listed)].filter((id) => !here.has(id)), first: [...new Set(first)] };
  return goesOn("Going through the VR lists", at < lists.length ? { ...next, list: at } : { ...next, viewers: others, list: 0 });
}

export const vrListsTask: Task = {
  id: "vr-lists",
  name: "VR lists",
  does: "Fetches the Scenes of the lists a VR player shows",
  periodMs: HOUR,
  wanted: wantedAs(UPKEEP, isDue),
  nextDueAt: async (host, now) => ((await viewersLately(host, now)).length > 0 ? ((await readLists(host))?.at ?? now) + HOUR : null),
  step: (host, now, carried) => step(host, now, carried as Run | undefined).catch(stopped("Filling the VR lists")),
  async runNow(host, now) {
    if ((await viewersLately(host, now)).length === 0) return false;
    const made = await readLists(host);
    if (made) await keepLists(host, { ...made, at: 0 });
    return true;
  },
};
