// Ether's own items in the language the Owner chose, once the setting "JAVStash's language" changes, or what other sources say of JAVStash's titles
// does (`names.ts`, `english.ts`; docs/javstash/spec.md, "The language"). The apps show the language chosen at once; Ether's own pages, Vela and Rules read
// the items, so those are written again here, only those that change. JAVStash is asked nothing: a held Scene keeps both names of its Performers, its
// own title and Tags, and the English ones. Those that are not of the records the Scene index has now are looked for anew: of Scenes Ether holds, else of their source by id.
//
// So are its Performers' Latin names that are not those the lists have now: JAVStash has a web address or an alias more since the Scene was read, which its
// edit of a Performer alone brings to no Scene.
//
// It goes through JAVStash's Scenes, and Local Scenes, which may credit its Performers: after a change of the setting, and each hour in which the index changed.
// One written meanwhile is in the language chosen already.

import { KIND, kindsOf } from "../catalogue/kind.ts";
import { JAVSTASH_PREFIX, sourceOfId } from "../catalogue/scene-id.ts";
import { upsertScenes } from "../catalogue/scene-writes.ts";
import { withTypeTags } from "../catalogue/scene-types.ts";
import { readSettings } from "../catalogue/settings.ts";
import type { Host, KindItemInput } from "../host.ts";
import { latinNamesListed } from "../directory/state.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { fetchToKeep } from "../lookups/by-id.ts";
import { count } from "../numbers.ts";
import { readJSON } from "../storage.ts";
import { QUEUE } from "../work/chooser.ts";
import { QUEUE_PERIOD_MS, stopped, wantedAs, type Task, type TaskStep } from "../work/task.ts";
import { behind, withEnglish } from "./english.ts";
import { englishIn, itemNamedIn, itemWithLatin, type Names, namesIn, peopleIn } from "./names.ts";

const STATE_KEY = "javstash/names";
/** Items a step reads, and writes at most. */
const PAGE = 100;
const FETCH_MS = 20_000;
/** How often a change of the index has the items looked through. */
const LOOK_MS = 3_600_000;

interface State {
  v: 1;
  /** The language the items are in, but for those a pass has written since. */
  written: Names;
  /** The state of the index the last pass whose every item is of it began at, and when the last one did (ms). */
  index?: string;
  at?: number;
  /** Going through the items: to which language, after which id, and how many were written. `index`: as above; absent once a source did not answer for one. */
  pass?: { to: Names; cursor: string; written: number; index?: string };
}

/** With none kept, no Owner has changed the setting yet. */
const readState = async (host: Host): Promise<State> => (await readJSON<State>(host.kv, STATE_KEY, (v) => v?.v === 1)) ?? { v: 1, written: "latin" };
const chosen = async (host: Host): Promise<Names> => namesIn(await readSettings(host));
const indexNow = async (host: Host): Promise<string> => (await sceneIndex(host).at()).mark;

const heldAfter = async (host: Host, cursor: string, limit: number) => (await kindsOf(host).items(KIND, cursor, limit)).items;

async function wanted(host: Host, now: number): Promise<boolean> {
  const { written, pass, index, at = -Infinity } = await readState(host);
  const to = await chosen(host);
  // Changed back while a pass was on its way: some are in the other language.
  if (pass !== undefined || to !== written) return true;
  return to === "latin" && now - at >= LOOK_MS && (await indexNow(host)) !== index && (await heldAfter(host, JAVSTASH_PREFIX, 1)).some((i) => sourceOfId(i.id) === "javstash");
}

async function step(host: Host, now: number): Promise<TaskStep> {
  const state = await readState(host);
  const to = await chosen(host);
  if (!(await wanted(host, now))) return { done: true, progress: "Every Scene is in the language chosen." };
  const begins = state.pass?.to !== to;
  const pass = begins ? { to, cursor: JAVSTASH_PREFIX, written: 0, index: await indexNow(host) } : state.pass!;
  const at = begins ? now : state.at;
  // Ids are in order, and a Local Scene's come next.
  const ours = (await heldAfter(host, pass.cursor, PAGE)).filter((i) => sourceOfId(i.id) === "javstash" || sourceOfId(i.id) === "local");
  const late = await behind(host, ours);
  const held = new Map([...late].flatMap(([id, records]) => (records ? [[id, records] as const] : [])));
  const { english } = held.size > 0 ? await fetchToKeep(host, [], Date.now() + FETCH_MS, { held }) : { english: new Map() };
  const latin = await latinNamesListed(host, ours.flatMap((i) => peopleIn(i).map((p) => p.id)));
  const changed = ours.flatMap((item): KindItemInput[] => {
    const { unavailable: _, ...before } = item as KindItemInput & { unavailable?: unknown };
    const known = late.has(item.id) && (!held.has(item.id) || english.has(item.id));
    const next = withTypeTags(itemNamedIn(itemWithLatin(known ? withEnglish(before, english.get(item.id)) : before, latin), to));
    const said = ({ title, fields, ...i }: KindItemInput) => JSON.stringify([title, fields, englishIn(i)?.mark, peopleIn(i).map((p) => p.latin)]);
    return said(next) === said(before) ? [] : [next];
  });
  if (changed.length > 0) await upsertScenes(host, changed);
  const written = pass.written + changed.length;
  const index = [...held.keys()].every((id) => english.has(id)) ? pass.index : undefined;
  const last = ours.at(-1);
  const keep = (next: Partial<State>) => host.kv.put(STATE_KEY, JSON.stringify({ ...state, at, ...next } satisfies State));
  if (ours.length === PAGE && last) {
    await keep({ pass: { to, cursor: last.id, written, index } });
    return { done: false, progress: `Wrote ${count(written, "Scene")} in the language chosen`, continueInMs: 0 };
  }
  await keep({ written: to, index, pass: undefined });
  return { done: true, progress: `Wrote ${count(written, "Scene")} in the language chosen.` };
}

export const namesTask: Task = {
  id: "javstash-names",
  name: "JAVStash's language",
  does: "Puts JAVStash's Scenes on Ether's pages in the language you chose",
  periodMs: QUEUE_PERIOD_MS,
  sources: ["javstash"],
  wanted: wantedAs(QUEUE, wanted),
  step: (host, now) => step(host, now).catch(stopped("Changing JAVStash's language")),
  runNow: wanted,
};
