// A request that may read no more of the Scene index now (`src/index/units.ts`) leaves nothing half-done in the instance's memory: asked again, as often as
// it takes, it answers as one that read all it needed at once. Above all of what is left out for a Performer's age.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { leftOutByAge } from "../src/catalogue/adults-only.ts";
import type { Host, KindItemInput } from "../src/host.ts";
import { type IndexView, sceneIndex } from "../src/index/scene-index.ts";
import { withinUnits } from "../src/index/units.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { PageNotFoundYet } from "../src/stash/list-places.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { chance, queryFrom, sceneMaker } from "../src/testing/index-cases.ts";
import { anotherInstance } from "../src/testing/instances.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

/** Asks with so few units that it is stopped, and with a read more each time, as some answers are kept only whole, until it is answered. */
async function inSteps<T>(host: Host, units: number, of: (view: IndexView) => Promise<T>): Promise<{ answer: T; stops: number }> {
  for (let stops = 0; stops < 400; stops++) {
    try {
      return { answer: await withinUnits(host, { units: units + 20 * stops }, async () => of(await sceneIndex(host).at())), stops };
    } catch (caught) {
      if (!(caught instanceof PageNotFoundYet)) throw caught;
    }
  }
  throw new Error("it never ends");
}

describe("the Scene index read a few units at a time", () => {
  it("answers as it does when it is read at once", async (t) => {
    // No time passes, so that only reads are counted.
    t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 1) });
    const c = chance(11);
    const make = sceneMaker(5);
    const host = new MemoryHost();
    const scenes: StashScene[] = [];
    for (let part = 0; part < 12; part++) {
      const own = Array.from({ length: 30 }, () => ({ ...make(), ...(c.odds(0.3) ? { code: `QXZ-${100 + c.under(40)}` } : {}) }));
      scenes.push(...own);
      await sceneIndex(host).put(c.one(["stashdb", "theporndb", "javstash"] as const), own);
    }
    const items = scenes.map((s): KindItemInput => ({ id: s.id, level: "scene", title: s.title ?? "", fields: { tags: s.tags.map(({ name }) => name), studio: s.studio?.name ?? "", performers: s.performers.map(({ performer }) => performer.name) } }));
    const ids = scenes.map((s) => s.id);
    const leftOut = async (view: IndexView) => [...(await view.leftOutByAge(ids))].sort();
    const asks: ((view: IndexView) => Promise<unknown>)[] = [leftOut, async (view) => [...(await view.leftOutBeside(scenes))].sort(), (view) => view.heldLeftOut(), async (view) => [...(await view.known(ids))].sort()];
    for (let n = 0; n < 60; n++) {
      const query = queryFrom(c, items);
      const sources = c.odds(0.5) ? { stashdb: [], theporndb: [], javstash: [] } : undefined;
      asks.push((view) => view.page({ query, ...(sources ? { sources } : {}), offset: 0, limit: 50 }));
    }
    let stops = 0;
    for (const ask of asks) {
      restartInstanceForTest(host);
      const whole = await ask(await sceneIndex(host).at());
      restartInstanceForTest(host);
      const inParts = await inSteps(host, 20 * (1 + c.under(40)), ask);
      assert.deepEqual(inParts.answer, whole);
      // And what is in memory after it is right for others.
      assert.deepEqual(await leftOut(await sceneIndex(host).at()), await leftOut(await sceneIndex(anotherInstance(host)).at()));
      stops += inParts.stops;
    }
    assert.ok(stops > 200, `${stops} stops`);
  });

  it("takes no Scene for one that is not left out, when it is stopped as it reads what changed since the last ask", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 1) });
    for (let reads = 0, stopped = true; stopped; reads++) {
      const host = new MemoryHost();
      const make = sceneMaker(9);
      const scenes = Array.from({ length: 200 }, () => ({ ...make(), code: null }));
      await sceneIndex(host).put("stashdb", scenes);
      const barred = scenes.filter(leftOutByAge).map(({ id }) => id);
      const [looked, changed] = scenes.filter((s) => !leftOutByAge(s));
      const mine = anotherInstance(host);
      const leftOut = async () => [...(await (await sceneIndex(mine).at()).leftOutByAge([...barred, looked!.id])).keys()].sort();
      await (await sceneIndex(mine).at()).leftOutByAge([looked!.id]);
      await sceneIndex(anotherInstance(host)).put("stashdb", [{ ...changed!, title: "Anew" }]);
      stopped = await withinUnits(mine, { units: 20 * reads }, leftOut).then(() => false, (caught: unknown) => caught instanceof PageNotFoundYet);
      assert.deepEqual(await leftOut(), barred.sort(), `after ${reads} reads`);
      assert.ok(barred.length > 10 && reads < 1_000);
    }
  });
});
