// The Scene index filled and kept, as a task of Background work (ADR-0010, docs/scene-index/spec.md "Filling it"):
//
// 1. **Every Scene held in Ether** is put in once, read back from Ether by id (`kinds.items`), before
//    anything else (level 2: a list needs them, and it takes a step a thousand Scenes). One written
//    meanwhile is in the index already, from its Scene, and is passed over; one a sync put there as StashDB's gets its item's marks.
// 2. **StashDB's walk:** every Scene of StashDB, as much of it as its row is made of, newest released first, a page of about 3,000 a step (level 3, so
//    anything due goes first; half as long as a page took is then for others' short steps, `work/chooser.ts`, rule 6). Nothing of it is written
//    to Ether. It resumes from the page it was at, after a restart, an outage or a key removed for a while. JAVStash's walk, which is
//    far shorter, goes first while it is getting on (`javStashWalking`).
// 3. **What changed on StashDB while it ran** is brought in by the sync, by its own streams from the walk's
//    start on (`job.ts`, `Run.indexSince`), which then keeps the index in step.
// 4. **Upkeep** (`SceneIndex.upkeep`): before each page of the walk, once an hour after, and as
//    soon as Viewers' requests have left many small parts (`SceneIndex.crowded`), which do none of it themselves, or a list unfinished (`SceneIndex.unfinished`). With the first,
//    the titles of rows put before a Tag left a Scene out are settled (`SceneIndex.settleTagged`).
//
// The walk's pages, and how none is missed as StashDB's list moves under them, are `index-walk.ts`'s.
//
// **It stops at its share of the plugin's durable storage:** what Ether's quota leaves after `KEPT_FOR_OTHERS`.
// The Scenes past it are then found by a lookup (`stashdb/lookups.ts`), until there is room.

import { reasonOf } from "../ether-error.ts";
import type { Host } from "../host.ts";
import { sceneIndex, type IndexStatus } from "../index/scene-index.ts";
import { n } from "../numbers.ts";
import { noteKeyAnswer } from "../status/setup.ts";
import { StashDBError, type StashDB } from "../stashdb/client.ts";
import { readApiKey, stashdbFor } from "../stashdb/key.ts";
import { ROWS_PAGE_SIZE } from "../stashdb/sync.ts";
import { QUEUE, UPKEEP, type Level } from "../work/chooser.ts";
import { QUEUE_PERIOD_MS, stopped, type Task, type TaskStep } from "../work/task.ts";
import { changeIndexFilling, readIndexFilling, type IndexFilling, type StashDbWalk } from "./index-filling.ts";
import { noteHeldCounts } from "./count-held.ts";
import { markedHeld } from "./index-held.ts";
import { hasRoom, houseStep, javStashWalking, NO_ROOM, notSaved, stashDbWalkLeft } from "./index-keeping.ts";
import { anyMissed, indexHeld, indexStashDbScenes, takeMissed } from "./index-writes.ts";
import { nextPage, walkFrom } from "./index-walk.ts";
import { SCENE_LEVEL } from "./item.ts";
import { KIND } from "./kind.ts";
import { changedSince, everWritten } from "./scene-writes.ts";

/** Held Scenes read a step: `kinds.items`' most. */
const HELD_PAGE = 1_000;
/** Scenes a failure left out of step put right a step, each a read of its own. */
const MISSED_A_STEP = 100;
/** Pause between StashDB requests, as the sync's. */
const REQUEST_GAP_MS = 1_000;
const UPKEEP_EVERY_MS = 60 * 60_000;

/** Changes how far the filling a step is of has come: nothing, once the index has begun again since the step read `of`. */
const change = (host: Host, of: IndexFilling, to: (state: IndexFilling) => IndexFilling) => changeIndexFilling(host, (state) => (state.begun === of.begun ? to(state) : null));

/** The index had Scenes as far as this state knows. */
const hadRows = ({ upkept, stashdb }: IndexFilling): boolean => (upkept?.rows ?? 0) > 0 || (stashdb?.walked ?? 0) > 0;

/** An hour since the last upkeep, unless the index was empty then and no Scene was written since. */
const upkeepDue = async (host: Host, state: IndexFilling, now: number): Promise<boolean> =>
  now - (state.upkept?.at ?? 0) >= UPKEEP_EVERY_MS && (hadRows(state) || (state.upkept ? await changedSince(host, state.upkept.at) : await everWritten(host)));

async function indexWanted(host: Host, now: number): Promise<Level | null> {
  if (!host.kinds) return null;
  const state = await readIndexFilling(host);
  // On an install with no Scene yet there is nothing to take in: a walk's first step says so.
  if (state.held === "in" ? await anyMissed(host) : await everWritten(host)) return UPKEEP;
  if ((await sceneIndex(host).crowded()) || (await sceneIndex(host).unfinished())) return UPKEEP;
  if ((await stashDbWalkLeft(host, state)) && !(await javStashWalking(host)) && (await hasRoom(host))) return QUEUE;
  return (await upkeepDue(host, state, now)) ? UPKEEP : null;
}

async function heldStep(host: Host, of: IndexFilling, after: string): Promise<TaskStep> {
  const page = await host.kinds!.items(KIND, after, HELD_PAGE);
  const marked = await markedHeld(host, page.items.map((i) => i.id));
  const missing = page.items.filter((i) => (i.level ?? SCENE_LEVEL) === SCENE_LEVEL && !marked.has(i.id));
  if (missing.length > 0) await indexHeld(host, missing);
  const last = page.items.at(-1)?.id;
  await change(host, of, ({ waits: _, ...state }) => ({ ...state, held: page.nextCursor && last !== undefined ? { after: last } : "in" }));
  return { done: false, progress: "Putting the Catalogue's Scenes in the Scene index", continueInMs: 0 };
}

/** One page of StashDB's walk. */
async function walkPage(host: Host, db: StashDB, of: IndexFilling, walk: StashDbWalk): Promise<TaskStep> {
  const { walk: next, scenes, moved, late } = await nextPage(db, walk);
  if (!late) await noteKeyAnswer(host, true);
  if (scenes.length > 0) await indexStashDbScenes(host, scenes);
  await change(host, of, ({ waits: _, ...state }) => ({ ...state, stashdb: next }));
  if (moved) return { done: false, progress: "StashDB's Scenes moved while the walk stood still: walking them again", continueInMs: REQUEST_GAP_MS };
  if (next.cursor) return { done: false, progress: walkLine(next), continueInMs: REQUEST_GAP_MS };
  return { done: true, progress: `Read all ${n(next.total ?? next.walked)} StashDB Scenes into the Scene index; the next sync brings in what changed meanwhile.` };
}

const walkLine = ({ walked, total }: StashDbWalk) => `Reading StashDB into the Scene index: ${n(walked)}${total === null ? "" : ` of ${n(total)}`} Scenes`;

/** The walk stands still, and why: the Status page says it. */
async function stand(host: Host, of: IndexFilling, waits: string): Promise<void> {
  await change(host, of, (state) => ({ ...state, waits }));
}

export async function indexStep(host: Host, now: number, options: { stashdb?: StashDB } = {}): Promise<TaskStep> {
  const state = await readIndexFilling(host);
  if (!host.kinds) return { done: true, progress: "Nothing to index." };
  if (state.held !== "in") return heldStep(host, state, state.held.after);
  if (await anyMissed(host)) {
    await takeMissed(host, MISSED_A_STEP);
    return { done: false, progress: "Putting right Scenes the Scene index missed", continueInMs: 0 };
  }
  const rowsOf = (rows: IndexStatus["rows"]) => Object.values(rows).reduce((a, b) => a + b, 0);
  const kept = await houseStep(host, async (rows) => {
    if (rowsOf(rows) > 0 || !hadRows(state)) return null;
    await change(host, state, ({ begun }) => ({ v: 1, held: { after: "" }, ...(begun ? { begun } : {}) }));
    return "building it again";
  });
  if (kept) return kept;
  if (await upkeepDue(host, state, now)) {
    if (state.tagged !== "settled") {
      const after = await sceneIndex(host).settleTagged(state.tagged?.after ?? "");
      await change(host, state, (had) => ({ ...had, tagged: after === null ? "settled" : { after } }));
      if (after !== null) return { done: false, progress: "Leaving out the same titles on other sources", continueInMs: 0 };
    }
    const rows = rowsOf((await sceneIndex(host).status()).rows);
    await change(host, state, (had) => ({ ...had, upkept: { at: now, rows } }));
    await noteHeldCounts(host, now);
  }
  if (!(await stashDbWalkLeft(host, state))) return { done: true, progress: "The Scene index is up to date." };
  if (await javStashWalking(host)) return { done: true, progress: "StashDB's walk goes on after JAVStash's." };
  if (!(await hasRoom(host))) {
    await stand(host, state, NO_ROOM);
    return { done: true, progress: `StashDB's walk stands still: ${NO_ROOM}.` };
  }
  const db = options.stashdb ?? stashdbFor(host, (await readApiKey(host))!);
  // The sync brings in what changed from here on once the last page is in.
  const walk = state.stashdb ?? walkFrom(now, ROWS_PAGE_SIZE);
  try {
    return await walkPage(host, db, state, walk);
  } catch (caught) {
    if (!(caught instanceof StashDBError)) throw caught;
    const refused = caught.failure === "key_rejected";
    if (refused) await noteKeyAnswer(host, false);
    await stand(host, state, refused ? "StashDB rejected the API key" : caught.retryInMs > QUEUE_PERIOD_MS ? "StashDB asked for a longer wait; it is asked again within the hour" : "StashDB did not answer; it is asked again every 15 minutes");
    return { done: true, failed: true, progress: `StashDB's walk stopped, and carries on from here: ${reasonOf(caught)}` };
  }
}

export const sceneIndexTask: Task = {
  id: "scene-index",
  name: "Scene index",
  does: "Keeps the record of every Scene that lists and searches are answered from",
  periodMs: QUEUE_PERIOD_MS,
  walkLeft: async (host) => host.kinds !== undefined && (await stashDbWalkLeft(host, await readIndexFilling(host))),
  wanted: indexWanted,
  nextDueAt: async (host) => {
    const state = await readIndexFilling(host);
    return state.upkept && hadRows(state) ? state.upkept.at + UPKEEP_EVERY_MS : null;
  },
  step: (host, now) =>
    indexStep(host, now)
      .catch(notSaved(host, "Filling the Scene index", async (why) => {
        const state = await readIndexFilling(host);
        if (state.stashdb?.cursor !== null) await stand(host, state, why);
      }))
      .catch(stopped("Filling the Scene index")),
  runNow: async (host, now) => {
    if (!host.kinds) return false;
    await changeIndexFilling(host, ({ upkept: _, ...state }) => state);
    return (await indexWanted(host, now)) !== null;
  },
};
