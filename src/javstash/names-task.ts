// Ether's own items named as the Owner chose, once the setting "JAVStash's names" changes (`names.ts`; docs/javstash/spec.md, "Names"). The apps
// show the names chosen at once; Ether's own pages, Vela and Rules read them in the items, so those are written again here. JAVStash is
// asked nothing: a held Scene keeps both names of its Performers. Only Scenes whose names change are written.
//
// It goes through JAVStash's Scenes, and Local Scenes, which may credit its Performers. One written meanwhile has the names chosen already.

import { KIND, kindsOf } from "../catalogue/kind.ts";
import { JAVSTASH_PREFIX, sourceOfId } from "../catalogue/scene-id.ts";
import { upsertScenes } from "../catalogue/scene-writes.ts";
import { readSettings } from "../catalogue/settings.ts";
import type { Host, KindItemInput } from "../host.ts";
import { count } from "../numbers.ts";
import { readJSON } from "../storage.ts";
import { QUEUE } from "../work/chooser.ts";
import { QUEUE_PERIOD_MS, stopped, wantedAs, type Task, type TaskStep } from "../work/task.ts";
import { itemNamedIn, type Names, namesIn } from "./names.ts";

const STATE_KEY = "javstash/names";
/** Items a step reads, and writes at most. */
const PAGE = 100;

interface State {
  v: 1;
  /** The names the items have, but for those a pass has written since. */
  written: Names;
  /** Going through the items: to which names, after which id, and how many were written. */
  pass?: { to: Names; cursor: string; written: number };
}

/** With none kept, no Owner has changed the setting yet. */
const readState = async (host: Host): Promise<State> => (await readJSON<State>(host.kv, STATE_KEY, (v) => v?.v === 1)) ?? { v: 1, written: "latin" };
const chosen = async (host: Host): Promise<Names> => namesIn(await readSettings(host));

async function wanted(host: Host): Promise<boolean> {
  const { written, pass } = await readState(host);
  // Changed back while a pass was on its way: some have the other names.
  return pass !== undefined || (await chosen(host)) !== written;
}

async function step(host: Host): Promise<TaskStep> {
  const state = await readState(host);
  const to = await chosen(host);
  if (!state.pass && state.written === to) return { done: true, progress: "Every Scene has the names chosen." };
  const pass = state.pass?.to === to ? state.pass : { to, cursor: JAVSTASH_PREFIX, written: 0 };
  const { items } = await kindsOf(host).items(KIND, pass.cursor, PAGE);
  // Ids are in order, and a Local Scene's come next.
  const ours = items.filter((i) => sourceOfId(i.id) === "javstash" || sourceOfId(i.id) === "local");
  const changed = ours.flatMap((item): KindItemInput[] => {
    const { unavailable: _, ...held } = item as KindItemInput & { unavailable?: unknown };
    const named = itemNamedIn(held, to);
    return JSON.stringify(named.fields) === JSON.stringify(held.fields) ? [] : [named];
  });
  if (changed.length > 0) await upsertScenes(host, changed);
  const written = pass.written + changed.length;
  const last = ours.at(-1);
  if (ours.length === PAGE && last) {
    await host.kv.put(STATE_KEY, JSON.stringify({ v: 1, written: state.written, pass: { to, cursor: last.id, written } } satisfies State));
    return { done: false, progress: `Named the Performers of ${count(written, "Scene")} as you chose`, continueInMs: 0 };
  }
  await host.kv.put(STATE_KEY, JSON.stringify({ v: 1, written: to } satisfies State));
  return { done: true, progress: `Named the Performers of ${count(written, "Scene")} as you chose.` };
}

export const namesTask: Task = {
  id: "javstash-names",
  name: "JAVStash's names",
  does: "Names JAVStash's Performers on Ether's pages as you chose, after a change",
  periodMs: QUEUE_PERIOD_MS,
  sources: ["javstash"],
  wanted: wantedAs(QUEUE, wanted),
  step: (host) => step(host).catch(stopped("Changing JAVStash's names")),
  runNow: wanted,
};
