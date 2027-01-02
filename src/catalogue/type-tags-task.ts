// The Scenes Ether held before their types were among their Tags (`type-tags.ts`): written again once, those that are of a type alone. Every Scene
// written since has them. The Scene index is told nothing, as it has their types already (`retagScenes`).

import { isTimeout } from "../ether-error.ts";
import type { Host } from "../host.ts";
import { count } from "../numbers.ts";
import { readJSON } from "../storage.ts";
import { QUEUE } from "../work/chooser.ts";
import { QUEUE_PERIOD_MS, stopped, wantedAs, type Task, type TaskStep } from "../work/task.ts";
import { KIND, kindsOf } from "./kind.ts";
import { everWritten } from "./scene-writes.ts";
import { retagScenes } from "./write-scenes.ts";

const STATE_KEY = "catalogue/type-tags";
/** Items a step reads, and writes at most, while Ether writes as many in time. */
const PAGE = 100;

interface State {
  v: 1;
  /** The id of the last item gone through. */
  cursor: string;
  written: number;
  /** Items a step reads since Ether was late with more. */
  page?: number;
  /** The id of the one it was late with alone: passed over when it is so again. */
  late?: string;
  done?: true;
}
const readState = async (host: Host): Promise<State> => (await readJSON<State>(host.kv, STATE_KEY, (v) => v?.v === 1)) ?? { v: 1, cursor: "", written: 0 };
const wanted = async (host: Host): Promise<boolean> => (await everWritten(host)) && !(await readState(host)).done;

async function step(host: Host): Promise<TaskStep> {
  const state = await readState(host);
  const { page = PAGE } = state;
  const save = (next: State) => host.kv.put(STATE_KEY, JSON.stringify(next));
  const { items } = await kindsOf(host).items(KIND, state.cursor, page);
  let written = state.written;
  try {
    written += await retagScenes(host, items);
  } catch (caught) {
    if (!isTimeout(caught)) throw caught;
    const alone = items.length === 1 ? items[0]!.id : undefined;
    if (alone === undefined || state.late !== alone) {
      await save({ ...state, page: Math.max(1, Math.floor(page / 4)), ...(alone !== undefined ? { late: alone } : {}) });
      throw caught;
    }
  }
  const done = items.length < page;
  await save({ v: 1, cursor: items.at(-1)?.id ?? state.cursor, written, ...(page < PAGE ? { page } : {}), ...(done ? { done } : {}) });
  const progress = `Gave ${count(written, "Scene")} the Tags for what they are`;
  return done ? { done, progress: `${progress}.` } : { done, progress, continueInMs: 0 };
}

export const typeTagsTask: Task = {
  id: "type-tags",
  name: "Type Tags",
  does: "Gives the Scenes Ether already has their Tags for JAV, movies and VR, once",
  periodMs: QUEUE_PERIOD_MS,
  wanted: wantedAs(QUEUE, wanted),
  step: (host) => step(host).catch(stopped("Giving Scenes the Tags of their types")),
  runNow: wanted,
};
