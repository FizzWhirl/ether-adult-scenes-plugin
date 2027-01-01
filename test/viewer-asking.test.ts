// Background work makes way for an app in use (`src/work/viewer-asking.ts`): it holds one of the three
// lanes an app's requests go through, for as long as its step takes.

import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

import { stashRoute } from "../src/stash/routes.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { handle } from "../src/plugin.ts";
import { SCREEN_SOURCES } from "../src/vela/screen.ts";
import { ASKED_KEY, notePlayWaitedFor } from "../src/work/viewer-asking.ts";
import { workStep } from "../src/work/job.ts";
import { FIRST, QUEUE, UPKEEP, type Level } from "../src/work/chooser.ts";
import type { Task } from "../src/work/task.ts";

const T = Date.parse("2027-01-01T10:00:00Z");
const ask = (host: MemoryHost) => stashRoute(host, { method: "POST", path: "/graphql", headers: {}, body: { operationName: "GetVersion", query: "query GetVersion { version { version } }" } });

describe("Background work while an app is in use", () => {
  beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: T });
  });

  /** The job's calls for `seconds`, the app asking every second while `inUse`: when each step was made. */
  async function work(host: MemoryHost, seconds: number, inUse: boolean, level: Level = UPKEEP, more: Partial<Task> = {}, stepMs = 0, eachSecond = async () => {}, beside: Task[] = []): Promise<number[]> {
    const steps: number[] = [];
    const task = { id: "t", name: "T", periodMs: 1, wanted: async () => level, step: async () => (steps.push((Date.now() - T) / 1000), mock.timers.tick(stepMs), { done: false, progress: "on" }), ...more } as unknown as Task;
    let continuation: unknown;
    let due = Date.now();
    for (const end = Date.now() + seconds * 1000; Date.now() < end; mock.timers.tick(1000)) {
      if (inUse) await ask(host);
      await eachSecond();
      if (Date.now() < due) continue;
      const reply = await workStep(host, continuation === undefined ? {} : { continuation }, Date.now, [task, ...beside]);
      assert.equal(reply.done, false);
      // Ether keeps it as JSON between calls.
      continuation = JSON.parse(JSON.stringify(reply.continuation));
      due = Date.now() + Math.max(1000, reply.continueInMs ?? 0);
    }
    return steps;
  }

  it("goes on at its own speed while nobody asks", async () => {
    assert.equal((await work(new MemoryHost(), 10, false)).length, 10);
  });

  it("makes a step every 30 seconds while somebody browses, and its own speed 30 seconds after", async () => {
    const host = new MemoryHost();
    assert.deepEqual(await work(host, 100, true), [30, 61, 92]);
    mock.timers.tick(30_000);
    assert.equal((await work(host, 5, false)).length, 5);
  });

  it("makes long steps the more rarely", async () => {
    const steps = await work(new MemoryHost(), 800, true, UPKEEP, {}, 20_000);
    const between = steps.slice(2).map((at, i) => at - steps[i + 1]!);
    assert.ok(between.length > 1 && between.every((s) => s >= 180), `${between}`);
  });

  it("goes on at once with what a Viewer waits for, and not with an import at the same level", async () => {
    assert.equal((await work(new MemoryHost(), 10, true, FIRST, { forViewers: true })).length, 10);
    assert.equal((await work(new MemoryHost(), 10, true, FIRST)).length, 0);
  });

  it("makes no step while a Play is searched for, a Viewer's own work included, 3 minutes at most", async () => {
    const host = new MemoryHost();
    const [first] = await work(host, 400, false, FIRST, { forViewers: true }, 0, () => notePlayWaitedFor(host, "scene", Date.now()));
    assert.ok(first! >= 170 && first! <= 200, `${first}`);
  });

  it("makes no step for 3 minutes of a Play either after it stood back for long", async () => {
    const host = new MemoryHost();
    const from = Date.now() + 300_000;
    const steps = await work(host, 560, true, UPKEEP, {}, 60_000, async () => void (Date.now() >= from && (await notePlayWaitedFor(host, "s", Date.now()))));
    assert.ok(steps.some((at) => at < 300) && steps.every((at) => at < 300 || at >= 480), `${steps}`);
  });

  it("gives other work its turn beside what a Viewer waits for, step after step", async () => {
    const host = new MemoryHost();
    const others: number[] = [];
    const other = { id: "other", name: "O", periodMs: 1, wanted: async () => UPKEEP, step: async () => (others.push((Date.now() - T) / 1000), { done: false, progress: "on" }) } as unknown as Task;
    await work(host, 120, true, FIRST, { forViewers: true, step: async () => ({ done: false, progress: "on", continueInMs: 3_000 }) } as Partial<Task>, 0, undefined, [other]);
    assert.ok(others.length >= 3, `${others}`);
  });

  it("is not held up by what StashFlow notes of a Play on its own every half minute", async () => {
    const host = new MemoryHost();
    await stashRoute(host, { method: "POST", path: "/graphql", headers: {}, body: { operationName: "SceneSaveActivity", query: "mutation SceneSaveActivity { sceneSaveActivity(id: \"1\", resume_time: 1) }" } }).catch(() => undefined);
    assert.equal(await host.kv.get(ASKED_KEY), null);
  });

  it("leaves short steps their time beside long ones", async () => {
    const host = new MemoryHost();
    const made: Record<string, number> = { long: 0, short: 0 };
    const task = (id: string, ms: number, level: Level) => ({ id, name: id, periodMs: 60_000, wanted: async () => level, step: async () => (made[id]!++, mock.timers.tick(ms), { done: false, progress: "on" }) }) as unknown as Task;
    const tasks = [task("long", 12_000, UPKEEP), task("short", 1000, QUEUE)];
    let continuation: unknown;
    for (const end = Date.now() + 30 * 60_000; Date.now() < end; ) {
      await ask(host);
      const reply = await workStep(host, continuation === undefined ? {} : { continuation }, Date.now, tasks);
      continuation = JSON.parse(JSON.stringify(reply.continuation));
      mock.timers.tick(Math.max(100, reply.continueInMs ?? 0));
    }
    assert.ok(made.short! >= 4 * made.long!, JSON.stringify(made));
  });

  it("makes way for Vela, where it asks the plugin, and not for Ether's own calls", async () => {
    const noted = async (method: string, path: string) => {
      const host = new MemoryHost();
      await handle({ method, path, body: {} }, host).catch(() => undefined);
      return (await host.kv.get(ASKED_KEY)) !== null;
    };
    for (const path of ["/ether/v1/kinds/scene/search", "/ether/v1/kinds/scene/expand", `${SCREEN_SOURCES}views`]) assert.equal(await noted("POST", path), true, path);
    for (const path of ["/ether/health", "/ether/view/status"]) assert.equal(await noted("GET", path), false, path);
  });

  it("writes little for it, and answers when it cannot be written", async () => {
    const host = new MemoryHost();
    const put = host.kv.put.bind(host.kv);
    let notes = 0;
    host.kv.put = (key: string, value: string) => {
      if (key !== "work/viewer-asked") return put(key, value);
      notes++;
      throw new Error("disk full");
    };
    for (let i = 0; i < 20; i++, mock.timers.tick(500)) assert.equal((await ask(host)).status, 200);
    assert.equal(notes, 2);
  });
});
