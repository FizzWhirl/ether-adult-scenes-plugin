// JAVStash's own covers fetched ahead by Background work, so that an app seldom has to wait for one (`covers.ts`;
// docs/javstash/spec.md, "Pictures"): those of the Scenes Ether holds whose shop has no picture. Never those of the Scene index's rows.
//
// - **The items are gone through once after any was written without a copy** (`COVERS_NEW_KEY`).
// - **A copy is in Ether's cache, and its Scene's item says where** (`withCover`). There is no other record of it: every instance,
//   Ether's own pages and Vela read the item. Ether lets go of what it opened longest ago when its cache is full.
// - **One picture a step,** each a turn of the pace; the items are written `GROUP` at a time, with this task's own state, so
//   a picture costs no write of its own. A run dropped before then fetches up to `GROUP` pictures again.
// - **It stops at `FILL_BYTES`,** and passes over a copy Ether has let go, so that the cache is never filled in
//   circles. What an app asks for is fetched all the same.

import { heldSceneItem } from "../catalogue/held-item.ts";
import { withoutLeftOut } from "../catalogue/index-held.ts";
import { KIND, kindsOf } from "../catalogue/kind.ts";
import { JAVSTASH_PREFIX } from "../catalogue/scene-id.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import type { Host } from "../host.ts";
import { count } from "../numbers.ts";
import { StashDBError } from "../stashdb/client.ts";
import { readJSON } from "../storage.ts";
import { QUEUE, type Level } from "../work/chooser.ts";
import { QUEUE_PERIOD_MS, stopped, type Task, type TaskStep } from "../work/task.ts";
import { untilJavStashTurn } from "./client.ts";
import { coverOf, COVERS_NEW_KEY, type FetchedCover, keptCover, lacksCover, saidOf } from "./cover.ts";
import { keepCovers, keepPicture } from "./covers.ts";
import { javStashPictures } from "./key.ts";
import { AlreadyAsked } from "./minute.ts";
import { javStashRefused } from "./refusals.ts";

const STATE_KEY = "javstash/covers/state";
/** Covers whose items are written together. */
const GROUP = 10;
/** A quarter of what Ether's cache gives a library by itself (2 GiB): some 8,000 covers of 60 KB. */
export const FILL_BYTES = 512 * 1024 * 1024;
const PAGE = 100;
/** Pages of items a step goes through, at most: a few MB. */
const PAGES_A_STEP = 5;
/** How long one is passed over that JAVStash or Ether refused; one that did not arrive. */
const REFUSED_MS = 86_400_000;
const NOT_ARRIVED_MS = 10 * 60_000;
const MOST_PASSED_OVER = 500;

interface State {
  v: 1;
  /** Going through the items: since when, after which id, and the size of the copies before it. */
  pass?: { from: number; cursor: string; bytes: number };
  /** When the last whole pass began. */
  passedAt: number;
  /** The last pass ended at `FILL_BYTES`. */
  full?: true;
  /** Until when a Scene's cover is not asked for. */
  passedOver: Record<string, number>;
}

/** What a step hands to the next. */
interface Tally {
  /** What was fetched and the items do not say yet. */
  fetched: FetchedCover[];
  /** The rest of the page of items being gone through, and where the page after it begins. */
  page?: { ids: string[]; next: string | null; bytes: number };
  /** Copies kept in all. */
  kept: number;
}

const readState = async (host: Host): Promise<State> => (await readJSON<State>(host.kv, STATE_KEY, (v) => v?.v === 1 && typeof v.passedOver === "object")) ?? { v: 1, passedAt: 0, passedOver: {} };

async function writeState(host: Host, state: State): Promise<void> {
  const now = Date.now();
  state.passedOver = Object.fromEntries(Object.entries(state.passedOver).filter(([, until]) => until > now).slice(-MOST_PASSED_OVER));
  await host.kv.put(STATE_KEY, JSON.stringify(state));
}

const isToGoThrough = async (host: Host, state: State) => state.pass !== undefined || (Number(await host.kv.get(COVERS_NEW_KEY)) || 0) > state.passedAt;

async function step(host: Host, now: number, carried: Tally | undefined): Promise<TaskStep> {
  const tally: Tally = carried ?? { fetched: [], kept: 0 };
  const state = await readState(host);
  const goesOn = (progress: string, continueInMs: number): TaskStep => ({ done: false, progress, continueInMs, carry: tally });

  const key = await keyWhileAsked(host, "javstash");
  if (key === null) {
    await keep(host, state, tally);
    return { done: true, progress: "JAVStash is not asked now." };
  }
  const next = await nextCover(host, state, tally, now);
  if (next === "more") return goesOn("Looking for Scenes without a picture.", 0);
  if (next === null) {
    await keep(host, state, tally);
    const what = tally.kept > 0 ? `Fetched ${count(tally.kept, "picture")}.` : "No picture to fetch.";
    return { done: true, progress: state.full ? `${what} There are enough: others are fetched when they are looked at.` : what };
  }

  const [answer] = await javStashPictures(host, key)([next.cover]);
  if (answer instanceof StashDBError) {
    // An app asked for it just now: it has it, or its next look asks again.
    if (answer instanceof AlreadyAsked) return goesOn("Fetching JAVStash's pictures", 0);
    const refused = javStashRefused(answer, "Fetching JAVStash's pictures");
    if (!refused) throw answer;
    if (answer.failure === "paced") tally.page?.ids.unshift(next.id);
    else {
      // One picture that fails each time does not hold up the others, nor rest the site again and again. A rejected key is no fault of the picture's.
      if (answer.failure !== "key_rejected") state.passedOver[next.id] = Date.now() + (answer.status === 403 ? REFUSED_MS : NOT_ARRIVED_MS);
      await keep(host, state, tally);
    }
    return { ...refused, carry: tally };
  }
  if (answer) {
    tally.fetched.push({ ...next, ref: await keepPicture(host, next.cover, answer.bodyBase64), bytes: answer.bytes });
    tally.page!.bytes += answer.bytes;
    tally.kept++;
  } else tally.fetched.push(next);
  if (tally.fetched.length >= GROUP) await keep(host, state, tally);
  return goesOn(`Fetched ${count(tally.kept, "picture")} of JAVStash's.`, await untilJavStashTurn(host.kv));
}

/** The next cover without a copy; null when there is none, "more" when this step has read enough. */
async function nextCover(host: Host, state: State, tally: Tally, now: number): Promise<{ id: string; cover: string } | "more" | null> {
  if (!(await isToGoThrough(host, state))) return null;
  const pass = (state.pass ??= { from: now, cursor: JAVSTASH_PREFIX, bytes: 0 });
  for (let pages = 0; ; ) {
    const { page } = tally;
    if (page) {
      for (let id = page.ids.shift(); id !== undefined && page.bytes < FILL_BYTES; id = page.ids.shift()) {
        if ((state.passedOver[id] ?? 0) > now || tally.fetched.some((f) => f.id === id)) continue;
        // Read again: an app may have asked for it since.
        const item = await heldSceneItem(host, id);
        if (item && lacksCover(item) && (await withoutLeftOut(host, [item])).length > 0) return { id, cover: coverOf(item)!.id };
      }
      delete tally.page;
      const full = page.bytes >= FILL_BYTES;
      if (page.next === null || full) {
        delete state.pass;
        state.passedAt = pass.from;
        if (full) state.full = true;
        else delete state.full;
        await keep(host, state, tally);
        return null;
      }
      pass.cursor = page.next;
      pass.bytes = page.bytes;
      if (tally.fetched.length > 0) await keep(host, state, tally);
      if (pages >= PAGES_A_STEP) {
        await keep(host, state, tally);
        return "more";
      }
    }
    pages++;
    const { items } = await kindsOf(host).items(KIND, pass.cursor, PAGE);
    const ours = items.filter((i) => i.id.startsWith(JAVSTASH_PREFIX));
    tally.page = {
      // One with a copy is passed over, whether Ether still has it or not.
      ids: ours.filter(lacksCover).map((i) => i.id),
      next: ours.length === PAGE ? ours.at(-1)!.id : null,
      bytes: pass.bytes + ours.reduce((sum, i) => sum + (keptCover(i) ? (saidOf(i)!.bytes ?? 0) : 0), 0),
    };
  }
}

/** Writes the items of what was fetched, and this task's state. */
async function keep(host: Host, state: State, tally: Tally): Promise<void> {
  for (const id of await keepCovers(host, tally.fetched)) state.passedOver[id] = Date.now() + REFUSED_MS;
  tally.fetched = [];
  await writeState(host, state);
}

async function wanted(host: Host): Promise<Level | null> {
  if (!(await isToGoThrough(host, await readState(host)))) return null;
  return (await keyWhileAsked(host, "javstash")) === null ? null : QUEUE;
}

export const picturesTask: Task = {
  id: "javstash-pictures",
  name: "JAVStash's pictures",
  does: "Fetches ahead the pictures of JAVStash's Scenes that no shop has",
  periodMs: QUEUE_PERIOD_MS,
  sources: ["javstash"],
  wanted,
  step: (host, now, carried) => step(host, now, carried as Tally | undefined).catch(stopped("Fetching JAVStash's pictures")),
  async runNow(host) {
    await writeState(host, { ...(await readState(host)), passedAt: 0, passedOver: {} });
    return (await wanted(host)) !== null;
  },
};
