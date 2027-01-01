// The rows left out for a Performer's age or a barred Tag, as a new instance has them: from what another worked out and stored
// (`src/index/kept-under-age.ts`). Whatever becomes of that, the same Scenes are left out.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { leftOutByAge } from "../src/catalogue/adults-only.ts";
import { blobText } from "../src/ascii-json.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { LIBRARY_KEY } from "../src/stash/images.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { sceneMaker } from "../src/testing/index-cases.ts";
import { anotherInstance } from "../src/testing/instances.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const KEY = "scene-index/under-age";
const PARTS = 20;
type Stored = Record<string, [n: number, rows: string]>;

describe("the rows left out by age, in a new instance", () => {
  let host: MemoryHost;
  let scenes: StashScene[];
  const make = sceneMaker(9);
  const put = async (count: number, more: Partial<StashScene> = {}) => {
    const own = Array.from({ length: count }, () => ({ ...make(), code: null, ...more }));
    scenes.push(...own);
    await sceneIndex(anotherInstance(host)).put("stashdb", own);
  };
  const upkeep = async () => {
    const index = sceneIndex(anotherInstance(host));
    for (let steps = 0; await index.upkeep(); steps++) assert.ok(steps < 50, "upkeep comes to an end");
  };
  /** Asks a new instance for a page, and then for every Scene: those of the rule's own saying are in no list. Answers how many reads the page took. */
  const reads = async (what: string): Promise<number> => {
    const own = anotherInstance(host);
    let count = 0;
    const { read } = own.cache!;
    Object.assign(own.cache!, { read: (...args: Parameters<typeof read>) => (count++, read(...args)) });
    const view = await sceneIndex(own).at();
    await view.page({ query: {}, offset: 0, limit: 12 });
    const made = count;
    const { ids } = await view.page({ query: {}, offset: 0, limit: 10_000 });
    const barred = new Set(scenes.filter(leftOutByAge).map((s) => s.id));
    assert.ok(barred.size > 5);
    assert.deepEqual(ids.filter((id) => barred.has(id)), [], what);
    assert.deepEqual([...(await view.leftOutByAge(scenes.map((s) => s.id)))].filter(([, { own: itself }]) => itself).map(([id]) => id).sort(), [...barred].sort(), what);
    return made;
  };
  const stored = async (): Promise<Stored> => JSON.parse(blobText(await host.cache.open((JSON.parse((await host.kv.get(KEY))!) as { ref: string }).ref))) as Stored;
  /** Puts another blob in its place. */
  const store = async (to: Stored) => {
    const { ref } = (await host.cache.put(LIBRARY_KEY, "under-age.json", { body: JSON.stringify(to) })) as { ref: string };
    await host.kv.put(KEY, JSON.stringify({ ...(JSON.parse((await host.kv.get(KEY))!) as object), ref }));
  };
  beforeEach(async () => {
    host = new MemoryHost();
    scenes = [];
    for (let i = 0; i < PARTS; i++) await put(40);
  });

  it("are had with a few reads once upkeep stored them, which writes them no more often than it must", async () => {
    const before = await reads("none stored");
    await upkeep();
    const after = await reads("stored");
    assert.ok(after < before / 2, `${before} reads before, ${after} after`);
    const noted = await host.kv.get(KEY);
    await put(40);
    await upkeep();
    assert.equal(await host.kv.get(KEY), noted);
    await reads("with a part since");
    // The first of these are merged with those before into one small part, and the others are as many as are worth a write.
    for (const parts of [12, 16]) {
      for (let i = 0; i < parts; i++) await put(3);
      await upkeep();
    }
    assert.notEqual(await host.kv.get(KEY), noted);
    await reads("stored again");
  });

  it("are worked out when Ether's cache dropped them, and stored again", async () => {
    await upkeep();
    const before = await reads("stored");
    host.evictCache();
    assert.ok((await reads("dropped")) > before);
    await upkeep();
    assert.equal(await reads("stored again"), before);
  });

  it("are worked out of a part that what is stored lacks, or has otherwise than it can be", async () => {
    await upkeep();
    const good = await stored();
    const whose = Object.keys(good);
    const before = await reads("stored");
    const [n] = good[whose[0]!]!;
    const numbers = (...rows: number[]) => Buffer.from(new Uint16Array(rows).buffer).toString("base64");
    for (const [what, entry] of [["lacking", undefined], ["of another part", [n + 1, ""]], ["past its end", [n, numbers(1, n)]], ["out of order", [n, numbers(4, 2)]], ["cut short", [n, "AQ=="]]] as const) {
      const bad = { ...good } as Record<string, unknown>;
      for (const part of whose) entry ? (bad[part] = entry) : delete bad[part];
      await store(bad as Stored);
      assert.ok((await reads(what)) > before, what);
    }
  });

  it("are worked out when they were stored by another rule", async () => {
    await upkeep();
    await store(Object.fromEntries(Object.entries(await stored()).map(([part, [n]]) => [part, [n, ""]])));
    await host.kv.put(KEY, JSON.stringify({ ...(JSON.parse((await host.kv.get(KEY))!) as object), rule: "another" }));
    await reads("by another rule");
  });
});
