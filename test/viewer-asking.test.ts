// Background work makes way for an app in use (`src/work/viewer-asking.ts`): it holds one of the three
// lanes an app's requests go through, for as long as its step takes.

import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

import { stashRoute } from "../src/stash/routes.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { workStep } from "../src/work/job.ts";
import { FIRST, UPKEEP, type Level } from "../src/work/chooser.ts";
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
