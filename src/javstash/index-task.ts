// JAVStash's Scenes in the Scene index, as a task of Background work (docs/javstash/spec.md, "In the Scene index"):
// StashDB's walk (`catalogue/index-walk.ts`) at JAVStash's pace, one request a step. What changes from then on its sync
// brings in, each hour, as it does for the Scenes held in Ether (`catalogue/job.ts`): the list is read once for both.
//
// - **Pages are gathered in memory,** `SCENES_A_PUT` Scenes for one put into the index: a put of one page
//   would be written to disk once more than a page of StashDB's walk is, in parts of little
//   but names. How far the task is, is stored with the put: after a restart the pages since are read again.
// - **Another instance may take the next step,** with nothing in its memory. It then begins at the last put, for half as many
//   Scenes; each has its own, and the first to have enough puts them. So the walk goes on however often they
//   change places, down to a put a page, and back to the whole once one instance has the steps to itself.
// - **The walk is a long queue,** and a Viewer's request goes ahead of it (`pace.ts`).
// - **It stops at the index's share of storage** (`hasRoom`), and goes on when there is room.
// - **Once a day a step asks for JAVStash's trending Scenes instead** (`catalogue/trending.ts`), before the walk's next page and
//   without room for the walk too: they are few.
// - **Off while JAVStash's card is off, or its key gone or rejected:** what was read stays, and it goes on from there.

import { NO_ROOM, hasRoom, houseStep, javStashWalkLeft, notSaved } from "../catalogue/index-keeping.ts";
import { indexWalked } from "../catalogue/index-writes.ts";
import { nextPage, walkFrom } from "../catalogue/index-walk.ts";
import { keyWhileAsked, sourceAsked } from "../catalogue/source-asked.ts";
import { refreshTrending, trendingDue } from "../catalogue/trending.ts";
import { reasonOf } from "../ether-error.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { n } from "../numbers.ts";
import { StashDBError, type RowScene, type StashDB } from "../stashdb/client.ts";
import { QUEUE, UPKEEP, type Level } from "../work/chooser.ts";
import { stopped, type Task, type TaskStep } from "../work/task.ts";
import { untilJavStashTurn } from "./client.ts";
import { changeJavStashIndex, PAGE_SIZE, readJavStashIndex, type JavStashIndex } from "./index-state.ts";
import { javStashForRows } from "./key.ts";
import { javStashRefused } from "./refusals.ts";

/** Five pages: enough for a part that is written again but once (`TIERS`, `index/durable-index.ts`), and no more, as those gathered are asked for again when another instance takes the next step. */
const SCENES_A_PUT = 2_200;
/** It is one long run; after that a step a day, for the trending Scenes. */
const PERIOD_MS = 24 * 60 * 60_000;

/** What an instance read since the last put. */
interface Gathered {
  /** The state it follows (`markOf`). */
  after: string;
  /** How far it is with these pages. */
  state: JavStashIndex;
  /** How much was read: its Scenes, and a page of few or none as `LEAST_A_PAGE`, so that every page counts towards a put. */
  read: number;
  scenes: Map<string, RowScene>;
}
const LEAST_A_PAGE = 100;
const gathered = instanceMemory<{ now?: Gathered }>(() => ({}));
const markOf = ({ begun = "", saved }: JavStashIndex): string => `${begun}/${saved}`;

const asksJavStash = async (host: Host): Promise<boolean> => host.kinds !== undefined && (await sourceAsked(host, "javstash"));
const isWalked = ({ walk }: JavStashIndex): boolean => walk?.cursor === null;

const stand = (host: Host, why: string, wrong: boolean): Promise<void> => changeJavStashIndex(host, (state) => (state.waits?.why === why ? null : { ...state, waits: { why, wrong } }));
const standForRoom = (host: Host): Promise<void> => stand(host, `${NO_ROOM}: the oldest are left out`, false);

async function wanted(host: Host, now: number): Promise<Level | null> {
  if (!(await asksJavStash(host))) return null;
  if (await trendingDue(host, "javstash", now)) return UPKEEP;
  if (isWalked(await readJavStashIndex(host))) return null;
  if (await hasRoom(host)) return QUEUE;
  await standForRoom(host);
  return null;
}

/** The pages to go on with: this instance's own, or none yet, from what is stored. */
async function goOn(host: Host, stored: JavStashIndex, now: number): Promise<Gathered> {
  const after = markOf(stored);
  const memory = gathered(host);
  if (memory.now?.after === after) return memory.now;
  const atOnce = stored.atOnce ?? SCENES_A_PUT;
  await changeJavStashIndex(host, (state) => (markOf(state) === after ? { ...state, gathering: true, atOnce: state.gathering ? Math.max(LEAST_A_PAGE, Math.floor(atOnce / 2)) : atOnce } : null));
  return (memory.now = { after, state: { ...stored, walk: stored.walk ?? walkFrom(now, PAGE_SIZE) }, read: 0, scenes: new Map() });
}

/** The gathered Scenes put in the index, and the state with them. */
async function put(host: Host, { after, state, scenes }: Gathered, full: boolean): Promise<void> {
  await indexWalked(host, "javstash", [...scenes.values()]);
  const { walk } = state;
  await changeJavStashIndex(host, (had) => {
    if (markOf(had) !== after) return null;
    const { gathering: _, waits: _waits, atOnce = SCENES_A_PUT, ...rest } = had;
    return { ...rest, walk, saved: had.saved + 1, atOnce: full ? Math.min(SCENES_A_PUT, atOnce * 2) : atOnce };
  });
  delete gathered(host).now;
}

async function walkPage(db: StashDB, into: Gathered): Promise<void> {
  const { walk, scenes } = await nextPage(db, into.state.walk!);
  for (const scene of scenes) into.scenes.set(scene.id, scene);
  into.read += Math.max(LEAST_A_PAGE, scenes.length);
  into.state = { ...into.state, walk };
}

const walkLine = ({ walk }: JavStashIndex): string => `Reading JAVStash into the Scene index: ${n(walk!.walked)}${walk!.total === null ? "" : ` of ${n(walk!.total)}`} Scenes`;

async function trendingStep(host: Host, db: StashDB, now: number): Promise<TaskStep> {
  const doing = "Asking JAVStash for its trending Scenes";
  try {
    await refreshTrending(host, "javstash", (most) => db.trending!(most), now);
  } catch (caught) {
    const step = javStashRefused(caught, doing);
    if (step === null) throw caught;
    return step;
  }
  return { done: false, progress: doing, continueInMs: await untilJavStashTurn(host.kv) };
}

async function indexStep(host: Host, now: number): Promise<TaskStep> {
  const key = host.kinds === undefined ? null : await keyWhileAsked(host, "javstash");
  if (key === null) return { done: true, progress: "JAVStash is not asked for Scenes." };
  const stored = await readJavStashIndex(host);
  const walked = isWalked(stored);
  const trending = await trendingDue(host, "javstash", now);
  if (walked && !trending) return { done: true, progress: "JAVStash's Scenes in the Scene index are up to date." };
  if (gathered(host).now?.after !== markOf(stored)) {
    const kept = await houseStep(host, async (rows) => {
      if (rows.javstash > 0 || (stored.walk?.walked ?? 0) === 0) return null;
      await changeJavStashIndex(host, ({ begun, saved }) => ({ v: 1, saved: saved + 1, ...(begun ? { begun } : {}) }));
      return "reading JAVStash again";
    });
    if (kept) return kept;
    if (!trending && !(await hasRoom(host))) {
      await standForRoom(host);
      return { done: true, progress: `JAVStash's walk stands still: ${NO_ROOM}.` };
    }
  }
  if (trending) return trendingStep(host, javStashForRows(host, key), now);
  const into = await goOn(host, stored, now);
  const doing = "Reading JAVStash into the Scene index";
  const isFull = async () => into.read >= ((await readJavStashIndex(host)).atOnce ?? SCENES_A_PUT);
  try {
    // With enough gathered already, Ether refused their put: they are put again before more is asked for.
    if (!isWalked(into.state) && !(await isFull())) await walkPage(javStashForRows(host, key), into);
  } catch (caught) {
    if (!(caught instanceof StashDBError)) throw caught;
    const step = javStashRefused(caught, doing);
    // A rejected key the Status page says by itself.
    if (caught.failure !== "paced" && caught.failure !== "key_rejected") await stand(host, caught.status === 429 ? "JAVStash asked for a wait; it is asked again after" : "JAVStash did not answer; it is asked again later", true);
    return step ?? { done: true, failed: true, progress: `${doing} stopped, and carries on from here: ${reasonOf(caught)}` };
  }
  const over = isWalked(into.state);
  const full = await isFull();
  if (over || full) await put(host, into, full);
  else if (stored.waits) await changeJavStashIndex(host, ({ waits: _, ...state }) => state);
  if (over) return { done: true, progress: `Read all ${n(into.state.walk!.walked)} JAVStash Scenes into the Scene index; the next sync brings in what changed meanwhile.` };
  return { done: false, progress: walkLine(into.state), continueInMs: await untilJavStashTurn(host.kv) };
}

/** A step; one that fails of what nobody foresaw has the walk stand still too, as StashDB's waits for one that gets on (`javStashWalking`). */
async function step(host: Host, now: number): Promise<TaskStep> {
  try {
    return await indexStep(host, now);
  } catch (caught) {
    const standsStill = async (why: string) => void (isWalked(await readJavStashIndex(host)) || (await stand(host, why, true)));
    return await notSaved(host, "Reading JAVStash into the Scene index", standsStill)(caught).catch(async () => {
      await standsStill("JAVStash's Scenes could not be read; tried again later");
      throw caught;
    });
  }
}

export const javStashIndexTask: Task = {
  id: "javstash-index",
  name: "Scene index: JAVStash",
  does: "Reads JAVStash's Scenes for lists and searches",
  periodMs: PERIOD_MS,
  sources: ["javstash"],
  walkLeft: javStashWalkLeft,
  wanted,
  step: (host, now) => step(host, now).catch(stopped("Reading JAVStash into the Scene index")),
  runNow: async (host, now) => (await wanted(host, now)) !== null,
};
