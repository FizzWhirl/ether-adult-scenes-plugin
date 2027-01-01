// Background work makes way for an app in use (`src/work/viewer-asking.ts`): it holds one of the three
// lanes an app's requests go through, for as long as its step takes.

import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

import { stashRoute } from "../src/stash/routes.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { handle } from "../src/plugin.ts";
import { SCREEN_SOURCES } from "../src/vela/screen.ts";
import { ASKED_KEY } from "../src/work/viewer-asking.ts";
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
  async function work(host: MemoryHost, seconds: number, inUse: boolean, level: Level = UPKEEP): Promise<number[]> {
    const steps: number[] = [];
    const task = { id: "t", name: "T", periodMs: 1, wanted: async () => level, step: async () => (steps.push((Date.now() - T) / 1000), { done: false, progress: "on" }) } as unknown as Task;
    let continuation: unknown;
    let due = Date.now();
    for (const end = Date.now() + seconds * 1000; Date.now() < end; mock.timers.tick(1000)) {
      if (inUse) await ask(host);
      if (Date.now() < due) continue;
      const reply = await workStep(host, continuation === undefined ? {} : { continuation }, Date.now, [task]);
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

  it("makes a step every 15 seconds while somebody browses, and its own speed 10 seconds after", async () => {
    const host = new MemoryHost();
    assert.deepEqual(await work(host, 50, true), [15, 31, 47]);
    mock.timers.tick(10_000);
    assert.equal((await work(host, 5, false)).length, 5);
  });

  it("goes on at once with what a Viewer opened or looks at", async () => {
    assert.equal((await work(new MemoryHost(), 10, true, FIRST)).length, 10);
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
    assert.ok(made.short! > 5 * made.long!, JSON.stringify(made));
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
