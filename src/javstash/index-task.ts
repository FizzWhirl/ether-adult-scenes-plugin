// JAVStash's Scenes in the Scene index, as a task of Background work (docs/javstash/spec.md, "In the Scene index"):
// StashDB's walk (`catalogue/index-walk.ts`) at JAVStash's pace, one request a step; then each hour what changed,
// by the streams StashDB's sync reads (`stashdb/sync.ts`).
//
// - **What is new or changed is read from the Scenes themselves,** the last updated first, back to the run before. JAVStash's
//   edits do not name a new Scene: most are added many at a time, without one. So its edits say only what the Scenes cannot:
//   the deleted, and the Merges and renames, which change no Scene's own time.
// - **Pages are gathered in memory,** `SCENES_A_PUT` Scenes for one put into the index: a put of one page
//   would be written to disk once more than a page of StashDB's walk is, in parts of little
//   but names. How far the task is, is stored with the put: after a restart the pages since are read again.
// - **Another instance may take the next step,** with nothing in its memory. It then begins at the last put, for half as many
//   Scenes; each has its own, and the first to have enough puts them. So the walk goes on however often they
//   change places, down to a put a page, and back to the whole once one instance has the steps to itself.
// - **Its turns:** the walk is a long queue, and a Viewer's request goes ahead of it (`pace.ts`). The changes are due each
//   hour, a request for each stream; the Scenes of a Tag, Performer or Studio renamed, which may be many, are a long queue again.
// - **It stops at the index's share of storage** (`hasRoom`), and goes on when there is room. The changes go on without.
// - **Once a day a step asks for JAVStash's trending Scenes instead** (`catalogue/trending.ts`), before the walk's next page and
//   without room for the walk too: they are few.
// - **Off while JAVStash's card is off, or its key gone or rejected:** what was read stays, and it goes on from there.

import { NO_ROOM, hasRoom, houseStep } from "../catalogue/index-keeping.ts";
import { indexDropped, indexWalked } from "../catalogue/index-writes.ts";
import { nextPage, walkFrom } from "../catalogue/index-walk.ts";
import { keyWhileAsked, sourceAsked } from "../catalogue/source-asked.ts";
import { refreshTrending, trendingDue } from "../catalogue/trending.ts";
import { reasonOf } from "../ether-error.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { n } from "../numbers.ts";
import { StashDBError, type RowScene, type StashDB } from "../stashdb/client.ts";
import { batchRefetches, EDIT_STREAMS, isoMs, startRefetch, startWalk, walkStep } from "../stashdb/sync.ts";
import { FIRST, QUEUE, UPKEEP, type Level } from "../work/chooser.ts";
import { stopped, type Task, type TaskStep } from "../work/task.ts";
import { untilJavStashTurn } from "./client.ts";
import { changeJavStashIndex, PAGE_SIZE, readJavStashIndex, type ChangesRun, type JavStashIndex } from "./index-state.ts";
import { javStashForRows } from "./key.ts";
import { javStashRefused } from "./refusals.ts";

/** Five pages: enough for a part that is written again but once (`TIERS`, `index/durable-index.ts`), and no more, as a Japanese title takes a put more than twice a Latin one's time. */
const SCENES_A_PUT = 2_200;
/** What changed is seldom a hundred Scenes an hour. */
const CHANGES_PAGE_SIZE = 100;
const CHANGES_EVERY_MS = 60 * 60_000;

/** What an instance read since the last put. */
interface Gathered {
  /** The state it follows (`markOf`). */
  after: string;
  /** How far it is with these pages. */
  state: JavStashIndex;
  /** How much was read: its Scenes, and a page of few or none as `LEAST_A_PAGE`, so that every page counts towards a put. */
  read: number;
  scenes: Map<string, RowScene>;
  /** Deleted on JAVStash. */
  gone: Set<string>;
}
const LEAST_A_PAGE = 100;
const gathered = instanceMemory<{ now?: Gathered }>(() => ({}));
const markOf = ({ begun = "", saved }: JavStashIndex): string => `${begun}/${saved}`;

const asksJavStash = async (host: Host): Promise<boolean> => host.kinds !== undefined && (await sourceAsked(host, "javstash"));
const isWalked = ({ walk }: JavStashIndex): boolean => walk?.cursor === null;
const changesDue = ({ walk, caughtUp, asked, changes }: JavStashIndex, now: number): boolean => changes !== undefined || !caughtUp || asked === true || now - isoMs(walk!.since) >= CHANGES_EVERY_MS;

const stand = (host: Host, why: string, wrong: boolean): Promise<void> => changeJavStashIndex(host, (state) => (state.waits?.why === why ? null : { ...state, waits: { why, wrong } }));
const standForRoom = (host: Host): Promise<void> => stand(host, `${NO_ROOM}: the oldest are left out`, false);

async function wanted(host: Host, now: number): Promise<Level | null> {
  if (!(await asksJavStash(host))) return null;
  const level = await indexWanted(host, now);
  return level !== FIRST && (await trendingDue(host, "javstash", now)) ? UPKEEP : level;
}

async function indexWanted(host: Host, now: number): Promise<Level | null> {
  const state = await readJavStashIndex(host);
  if (isWalked(state)) return !changesDue(state, now) ? null : state.changes?.streams.length === 0 ? QUEUE : FIRST;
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
  return (memory.now = { after, state: { ...stored, walk: stored.walk ?? walkFrom(now, PAGE_SIZE) }, read: 0, scenes: new Map(), gone: new Set() });
}

/** The gathered Scenes put in the index, and the state with them. */
async function put(host: Host, { after, state, scenes, gone }: Gathered, full: boolean): Promise<void> {
  await indexWalked(host, "javstash", [...scenes.values()]);
  await indexDropped(host, "javstash", [...gone]);
  const { walk, changes, caughtUp } = state;
  await changeJavStashIndex(host, (had) => {
    if (markOf(had) !== after) return null;
    const { gathering: _, waits: _waits, atOnce = SCENES_A_PUT, asked, ...rest } = had;
    return { ...rest, walk, changes, caughtUp, saved: had.saved + 1, atOnce: full ? Math.min(SCENES_A_PUT, atOnce * 2) : atOnce, ...(asked && changes ? { asked } : {}) };
  });
  delete gathered(host).now;
}

async function walkPage(db: StashDB, into: Gathered): Promise<void> {
  const { walk, scenes } = await nextPage(db, into.state.walk!);
  for (const scene of scenes) into.scenes.set(scene.id, scene);
  into.read += Math.max(LEAST_A_PAGE, scenes.length);
  into.state = { ...into.state, walk };
}

/** One page of what changed: the Scenes themselves, then the edits that say so of others, then those Scenes. */
async function changesPage(db: StashDB, into: Gathered, now: number): Promise<void> {
  const walk = into.state.walk!;
  const run: ChangesRun = into.state.changes ?? { startedAt: new Date(now).toISOString(), streams: ["scenes", ...EDIT_STREAMS], refetch: [] };
  const [stream, ...streams] = run.streams;
  const [filter, ...later] = run.refetch;
  const { changes, next } = await walkStep(db, run.cursor ?? (stream ? startWalk(stream, walk.since, CHANGES_PAGE_SIZE) : startRefetch(filter!, PAGE_SIZE)));
  for (const scene of changes.upserts) into.scenes.set(scene.id, scene);
  into.read += Math.max(LEAST_A_PAGE, changes.upserts.length);
  for (const id of changes.deletes) {
    into.scenes.delete(id);
    into.gone.add(id);
  }
  const refetch = stream ? batchRefetches([...run.refetch, ...changes.refetch]) : next ? run.refetch : later;
  const left: ChangesRun = { startedAt: run.startedAt, streams: stream && !next ? streams : run.streams, refetch, ...(next ? { cursor: next } : {}) };
  const { changes: _, ...state } = into.state;
  into.state = left.streams.length > 0 || left.refetch.length > 0 ? { ...state, changes: left } : { ...state, walk: { ...walk, since: run.startedAt }, caughtUp: true };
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
  const changes = isWalked(stored);
  const trending = await trendingDue(host, "javstash", now);
  if (changes && !trending && !changesDue(stored, now)) return { done: true, progress: "JAVStash's Scenes in the Scene index are up to date." };
  if (gathered(host).now?.after !== markOf(stored)) {
    const kept = await houseStep(host, async (rows) => {
      if (rows.javstash > 0 || (stored.walk?.walked ?? 0) === 0) return null;
      await changeJavStashIndex(host, ({ begun, saved }) => ({ v: 1, saved: saved + 1, ...(begun ? { begun } : {}) }));
      return "reading JAVStash again";
    });
    if (kept) return kept;
    if (!changes && !trending && !(await hasRoom(host))) {
      await standForRoom(host);
      return { done: true, progress: `JAVStash's walk stands still: ${NO_ROOM}.` };
    }
  }
  if (trending) return trendingStep(host, javStashForRows(host, key), now);
  const into = await goOn(host, stored, now);
  const doing = changes ? "Bringing JAVStash's changes into the Scene index" : "Reading JAVStash into the Scene index";
  try {
    const db = javStashForRows(host, key);
    await (changes ? changesPage(db, into, now) : walkPage(db, into));
  } catch (caught) {
    if (!(caught instanceof StashDBError)) throw caught;
    const step = javStashRefused(caught, doing);
    // A rejected key the Status page says by itself.
    if (caught.failure !== "paced" && caught.failure !== "key_rejected") await stand(host, caught.status === 429 ? "JAVStash asked for a wait; it is asked again after" : "JAVStash did not answer; it is asked again later", true);
    return step ?? { done: true, failed: true, progress: `${doing} stopped, and carries on from here: ${reasonOf(caught)}` };
  }
  const over = changes ? !into.state.changes : isWalked(into.state);
  const full = into.read >= ((await readJavStashIndex(host)).atOnce ?? SCENES_A_PUT);
  if (over || full) await put(host, into, full);
  else if (stored.waits) await changeJavStashIndex(host, ({ waits: _, ...state }) => state);
  if (over && changes) return { done: true, progress: "JAVStash's changes are in the Scene index." };
  return { done: false, progress: over ? `Read all ${n(into.state.walk!.walked)} JAVStash Scenes into the Scene index; what changed meanwhile comes next` : changes ? doing : walkLine(into.state), continueInMs: await untilJavStashTurn(host.kv) };
}

export const javStashIndexTask: Task = {
  id: "javstash-index",
  name: "Scene index: JAVStash",
  does: "Reads JAVStash's Scenes for lists and searches, and each hour's changes",
  periodMs: CHANGES_EVERY_MS,
  sources: ["javstash"],
  wanted,
  nextDueAt: async (host) => {
    const { walk } = await readJavStashIndex(host);
    return walk?.cursor === null ? isoMs(walk.since) + CHANGES_EVERY_MS : null;
  },
  step: (host, now) => indexStep(host, now).catch(stopped("Reading JAVStash into the Scene index")),
  runNow: async (host, now) => {
    if (!(await asksJavStash(host))) return false;
    // The walk goes on by itself; the changes are asked for before they are due.
    await changeJavStashIndex(host, (state) => (isWalked(state) ? { ...state, asked: true } : null));
    return (await wanted(host, now)) !== null;
  },
};
