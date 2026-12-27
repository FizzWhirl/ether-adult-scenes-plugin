// ThePornDB's pace shared among Background work's tasks (#116): a request takes most of a second, so
// the task that made the last one is always ready a little after the pace's next turn comes. Driven
// through `workStep` with tasks that ask ThePornDB's fake at every step, the clock mocked and moved
// by each request, as on live.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf } from "../src/testing/memory-host.ts";
import { runBackgroundWork, thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import { untilNextTurn, type TpdbSite } from "../src/theporndb/client.ts";
import { thePornDBFor } from "../src/theporndb/key.ts";
import { refused } from "../src/theporndb/refusals.ts";
import { FIRST, QUEUE, UPKEEP, type Level } from "../src/work/chooser.ts";
import { workStep } from "../src/work/job.ts";
import type { Task } from "../src/work/task.ts";

const T0 = Date.parse("2026-12-23T10:00:00Z");
const MIN = 60_000;
/** What a request to ThePornDB took on live. */
const REQUEST_MS = 700;

/** An install whose requests to ThePornDB take `REQUEST_MS` of the clock. */
function slowInstall(options: Parameters<typeof thePornDBInstall>[1] = {}) {
  const w = thePornDBInstall(undefined, options);
  (w.h as unknown as { http: unknown }).http = httpOf((request) => {
    mock.timers.setTime(Date.now() + REQUEST_MS);
    return w.tpdb.fetch(request);
  });
  return w;
}

/**
 * A task always wanted that asks ThePornDB `requests` things a step, its answers counted in
 * `answered`; `nextInMs`: how soon it asks to be stepped again after one,
 * the pace's next turn (`untilNextTurn`) as the walks do when not given; `thenMs`: what its step does after them.
 */
function asking(id: string, level: Level, answered: Map<string, number>, { requests = 1, nextInMs, thenMs = 0 }: { requests?: number; nextInMs?: number; thenMs?: number } = {}): Task {
  return {
    id,
    name: id,
    does: "",
    periodMs: 30 * MIN,
    wanted: async () => level,
    runNow: async () => true,
    step: async (host) => {
      try {
        const tpdb = thePornDBFor(host, FakeThePornDB.TOKEN);
        for (let i = 0; i < requests; i++) {
          await tpdb.get("/sites/1");
          answered.set(id, (answered.get(id) ?? 0) + 1);
        }
      } catch (caught) {
        const later = refused(caught, id);
        if (later) return later;
        throw caught;
      }
      mock.timers.setTime(Date.now() + thenMs);
      return { done: false, progress: "asked", continueInMs: nextInMs ?? (await untilNextTurn(host.kv)) };
    },
  };
}

/** Background work stepping `tasks` for `ms`, each call after the wait the last answered. */
async function run(w: ReturnType<typeof slowInstall>, tasks: Task[], ms: number): Promise<void> {
  let continuation: unknown;
  while (Date.now() - T0 < ms) {
    const reply = await workStep(w.h, continuation === undefined ? {} : { continuation }, Date.now, tasks);
    continuation = reply.continuation;
    mock.timers.setTime(Date.now() + Math.max(100, reply.continueInMs ?? 0));
  }
}

const shares = (answered: Map<string, number>) => JSON.stringify(Object.fromEntries(answered));

describe("a walk alone with ThePornDB's pace", () => {
  it("asks at every turn it is allowed, 20 a minute and never more, however long its requests take", withClock(T0, async () => {
    const w = slowInstall({ newIndex: true });
    (w.h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 2 }) };
    const on: TpdbSite = { uuid: tpdbUuid(1, 1), id: 1, name: "Harbour Studio", url: null, parent_id: null, network_id: null };
    w.tpdb.sites = [on];
    w.tpdb.scenes = [1, 2].flatMap((back) => Array.from({ length: 1000 }, (_, i) => tpdbScene(back * 10_000 + i, new Date(T0 - back * 86_400_000).toISOString().slice(0, 10)))).map((s) => ({ ...s, site: on }));
    await runBackgroundWork(w);
    const at = w.tpdb.receivedAt;
    assert.ok(at.length >= 80, `every page read: ${at.length}`);
    const gaps = at.slice(1, 60).map((t, i) => t - at[i]!);
    assert.ok(gaps.every((g) => g >= 3_000), `no turn before its time: ${gaps.join(" ")}`);
    const minutes = (at[59]! - at[0]!) / MIN;
    assert.ok(minutes <= 3.1, `60 requests in ${minutes.toFixed(2)} minutes`);
  }));
});

describe("Background work's tasks sharing ThePornDB's pace", () => {
  it("gives the sync and New releases turns while a long first import runs", withClock(T0, async () => {
    const w = slowInstall();
    const answered = new Map<string, number>();
    await run(w, [asking("import", FIRST, answered), asking("sync", FIRST, answered)], 5 * MIN);
    for (const id of ["import", "sync"]) assert.ok((answered.get(id) ?? 0) >= 35, `${id} had its half of about 100 turns: ${shares(answered)}`);

    const w2 = slowInstall();
    mock.timers.setTime(T0);
    answered.clear();
    await run(w2, [asking("import", FIRST, answered), asking("feed", UPKEEP, answered, { nextInMs: 1000 })], 5 * MIN);
    for (const id of ["import", "feed"]) assert.ok((answered.get(id) ?? 0) >= 35, `${id} had its half of about 100 turns: ${shares(answered)}`);
  }));

  it("takes turns among three tasks of one level, the pace still used in full", withClock(T0, async () => {
    const w = slowInstall();
    const answered = new Map<string, number>();
    await run(w, ["a", "b", "c"].map((id) => asking(id, UPKEEP, answered)), 5 * MIN);
    for (const id of ["a", "b", "c"]) assert.ok((answered.get(id) ?? 0) >= 25, `${id} had its third of about 100 turns: ${shares(answered)}`);
    assert.ok([...answered.values()].reduce((x, y) => x + y) >= 90, `no turn left unused: ${shares(answered)}`);
  }));

  it("a task refused after one answer, at its step's second request, has had its turn", withClock(T0, async () => {
    const w = slowInstall();
    const answered = new Map<string, number>();
    await run(w, [asking("greedy", UPKEEP, answered, { requests: 2 }), asking("b", UPKEEP, answered), asking("c", UPKEEP, answered)], 5 * MIN);
    for (const id of ["greedy", "b", "c"]) assert.ok((answered.get(id) ?? 0) >= 25, `${id} had its third of about 100 turns: ${shares(answered)}`);
  }));

  it("a long queue gets turns while two others of a higher level ask", withClock(T0, async () => {
    const w = slowInstall();
    const answered = new Map<string, number>();
    await run(w, [asking("import", FIRST, answered), asking("feed", UPKEEP, answered), asking("histories", QUEUE, answered)], 3 * 60 * MIN);
    assert.ok((answered.get("histories") ?? 0) >= 100, `the queue, promoted after two periods, is not left out: ${shares(answered)}`);
  }));

  it("lower levels get turns while two level-1 tasks take turns between them", withClock(T0, async () => {
    const w = slowInstall();
    const answered = new Map<string, number>();
    await run(w, [asking("import", FIRST, answered), asking("lookups", FIRST, answered), asking("feed", UPKEEP, answered), asking("histories", QUEUE, answered)], 60 * MIN);
    for (const id of ["feed", "histories"]) assert.ok((answered.get(id) ?? 0) >= 20, `${id} had a turn every few minutes: ${shares(answered)}`);
    for (const id of ["import", "lookups"]) assert.ok((answered.get(id) ?? 0) >= 400, `${id} still has most turns: ${shares(answered)}`);
  }));

  it("with StashDB too: its first build keeps its speed, and ThePornDB's tasks each get turns between its requests", withClock(T0, async () => {
    const w = slowInstall();
    const answered = new Map<string, number>();
    let built = 0;
    // The first build as Background work steps it: a page of StashDB's each second, level 1.
    const build: Task = {
      id: "catalogue", name: "StashDB sync", does: "", periodMs: 60 * MIN, wanted: async () => FIRST, runNow: async () => true,
      step: async () => (built++, mock.timers.setTime(Date.now() + 400), { done: false, progress: "a page kept", continueInMs: 1000 }),
    };
    await run(w, [build, asking("sync", FIRST, answered), asking("feed", UPKEEP, answered), asking("new-scenes", QUEUE, answered)], 60 * MIN);
    for (const id of ["sync", "feed", "new-scenes"]) assert.ok((answered.get(id) ?? 0) >= 20, `${id} had turns: ${shares(answered)}`);
    assert.ok(built >= 1_900, `the build is held up by a request a turn at most, of about 2,570 pages an hour alone: ${built}`);
  }));

  it("a walk whose steps take longer than a gap leaves a long queue that asks ThePornDB nothing its steps", withClock(T0, async () => {
    for (const level of [FIRST, UPKEEP, QUEUE] as const) {
      const w = slowInstall();
      const start = Date.now();
      const answered = new Map<string, number>();
      const slow = asking("walk", level, answered, { thenMs: 2_800 });
      let counted = 0;
      const queue: Task = {
        id: "words", name: "words", does: "", periodMs: 15 * MIN, wanted: async () => QUEUE, runNow: async () => true,
        step: async () => (counted++, mock.timers.setTime(Date.now() + 500), { done: false, progress: "counted", continueInMs: 1000 }),
      };
      await run(w, [slow, queue], start - T0 + 30 * MIN);
      assert.ok(counted >= 300, `level ${level}: the queue stepped ${counted} times in 30 minutes`);
      assert.ok((answered.get("walk") ?? 0) >= 300, `level ${level}: the walk goes on: ${shares(answered)}`);
    }
  }));

  it("a task that never pauses does not keep the feed from its turns", withClock(T0, async () => {
    const w = slowInstall();
    const answered = new Map<string, number>();
    const busy: Task = {
      id: "words", name: "words", does: "", periodMs: 15 * MIN, wanted: async () => QUEUE, runNow: async () => true,
      step: async () => (mock.timers.setTime(Date.now() + 5000), { done: false, progress: "counted", continueInMs: 0 }),
    };
    await run(w, [busy, asking("import", FIRST, answered), asking("feed", UPKEEP, answered)], 60 * MIN);
    assert.ok((answered.get("feed") ?? 0) >= 8, `the feed had turns: ${shares(answered)}`);
  }));

  // The mix of a new install with both sites, in seconds a step as Ether's log had them (#280). Turns taken step by step gave
  // StashDB's walk 86% of these six hours, and ThePornDB 0.9 requests a minute, of which the list of Studios had two in all.
  it("beside StashDB's walk, whose pages take 27 to 154 s, ThePornDB is asked four times a minute, and the walk keeps most of the time", withClock(T0, async () => {
    const PAGES = [30, 74, 50, 45, 71, 45, 154, 42, 30, 28, 30, 40, 40, 80, 33, 36, 106, 41, 78, 44];
    const DAYS = [0.2, 2.8, 2.6, 3.8, 7.4, 3.9, 0, 0.7, 8, 0.2, 5.3, 2.5, 0.4, 4.2, 7.1, 9.4, 0.3, 0.8, 43];
    const SPAN = 6 * 60 * MIN;
    const w = slowInstall();
    const answered = new Map<string, number>();
    const steps = new Map<string, number>();
    const share = new Map<string, number>();
    /** A task whose steps take `seconds`, one after another; `runs`: so many steps a run, one run every so many minutes. */
    const taking = (id: string, level: Level, seconds: number[], runs?: { steps: number; everyMin: number }): Task => {
      let at = 0;
      let from = T0;
      return {
        id, name: id, does: "", periodMs: 15 * MIN, runNow: async () => true,
        wanted: async (_, now) => (now >= from ? level : null),
        step: async () => {
          const ms = seconds[at++ % seconds.length]! * 1000;
          steps.set(id, at);
          share.set(id, (share.get(id) ?? 0) + ms / SPAN);
          mock.timers.setTime(Date.now() + ms);
          const done = runs !== undefined && at % runs.steps === 0;
          if (done) from = Date.now() + runs.everyMin * MIN;
          return { done, progress: "", continueInMs: 1000 };
        },
      };
    };
    let read = 0;
    const asked = asking("days", QUEUE, answered);
    const days: Task = {
      ...asked,
      periodMs: 15 * MIN,
      step: async (...given) => {
        const step = await asked.step(...given);
        if (!step.refused) mock.timers.setTime(Date.now() + DAYS[read++ % DAYS.length]! * 1000);
        return step;
      },
    };
    const studios = { ...asking("studios", QUEUE, answered), periodMs: 60 * MIN };
    const others = [taking("sync", FIRST, [32, 50, 32], { steps: 3, everyMin: 60 }), taking("feed", UPKEEP, [4.5], { steps: 18, everyMin: 30 }), taking("removal", QUEUE, [40], { steps: 5, everyMin: 60 })];
    await run(w, [...others, taking("walk", QUEUE, PAGES), studios, days], SPAN);
    const said = `${shares(answered)} ${JSON.stringify(Object.fromEntries(share))} ${JSON.stringify(Object.fromEntries(steps))}`;
    const all = [...answered.values()].reduce((x, y) => x + y);
    assert.ok(all / (SPAN / MIN) >= 4, `ThePornDB is asked: ${said}`);
    assert.ok(answered.get("days")! >= 0.4 * all, `the days to import have their turns of it: ${said}`);
    assert.ok(share.get("walk")! >= 0.55, `the walk goes on: ${said}`);
    for (const [id, least] of [["sync", 15], ["feed", 144], ["removal", 20]] as const) assert.ok(steps.get(id)! >= least, `${id} has its runs: ${said}`);
  }));

  it("a walk of long steps has all the time while no other task is wanted, or ThePornDB is not to be asked for a while", withClock(T0, async () => {
    const w = slowInstall();
    let steps = 0;
    const walk: Task = { ...asking("walk", QUEUE, new Map()), step: async () => (steps++, mock.timers.setTime(Date.now() + 39_000), { done: false, progress: "", continueInMs: 1000 }) };
    const cooling: Task = { ...asking("days", QUEUE, new Map()), step: async () => ({ done: false, progress: "", continueInMs: 60_000, refused: { hadTurn: false } }) };
    await run(w, [walk, cooling], 60 * MIN);
    assert.ok(steps >= 86, `${steps} steps of 90`);
  }));
});
