// Which row of a title a list has when What to import leaves some out (`src/index/chosen.ts`), as a new instance finds it: from what
// another found and stored (`src/index/kept-chosen.ts`), brought up to date.

import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

import type { Host } from "../src/host.ts";
import { sceneIndex, type IndexAsk, type IndexSource } from "../src/index/scene-index.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { anotherInstance } from "../src/testing/instances.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const DAY = 86_400;
const TODAY = Date.parse("2026-12-01") / 1000;
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const day = (n: number) => new Date((TODAY + n * DAY) * 1000).toISOString().slice(0, 10);
const HARBOUR = { id: "t", name: "Harbour" };

/** Title `n` as each source has it: every third is Harbour's by JAVStash, every fourth by StashDB; JAVStash's comes out up to 6 days later, some after today. */
const titles = (n: number, more: Partial<StashScene> = {}): Record<"javstash" | "stashdb", StashScene> => {
  const of = (id: string, tagged: boolean, released: string): StashScene => ({ ...FakeStashDB.scene(1, 0), id, title: `Title ${n}`, code: `PIER-${1_000 + n}`, studio: null, performers: [], tags: tagged ? [HARBOUR] : [], release_date: released, ...more });
  return { javstash: of(`javs-${uuid(n)}`, n % 3 === 0, day((n % 40) - 33 + (n % 7))), stashdb: of(uuid(n), n % 4 === 0, day((n % 40) - 33)) };
};
/** A Viewer's list on a day after today: neither Harbour's nor those still to come. */
const listOn = (after = 0): Omit<IndexAsk, "query"> => {
  const any = [{ excludeFacets: { tags: ["Harbour"], released: [`${TODAY + (after + 1) * DAY}..`] } }];
  return { sources: { stashdb: any, theporndb: any, held: any, javstash: any }, heldOnly: [] };
};

/** A new instance over the storage, and the reads it makes of the index; `alone`: it finds nothing another stored. */
function instance(host: MemoryHost, alone = false): { host: Host; reads: () => number } {
  const own = anotherInstance(host);
  let reads = 0;
  const { read, open } = own.cache!;
  Object.assign(own.cache!, {
    read: (...args: Parameters<typeof read>) => (reads++, read(...args)),
    open: (ref: string) => {
      if (alone) throw new Error("no such blob");
      return open(ref);
    },
  });
  return { host: own, reads: () => reads };
}
async function listed(host: Host, ask: Omit<IndexAsk, "query">, query: IndexAsk["query"] = {}): Promise<string[]> {
  const { ids, count } = await (await sceneIndex(host).at()).page({ ...ask, query, offset: 0, limit: 10_000 });
  assert.equal(count, ids.length);
  return ids.sort();
}

describe("the titles What to import lists by another row, in a new instance", () => {
  const MANY = 1_200;
  let host: MemoryHost;
  const put = async (from: number, to: number, more: Partial<StashScene> = {}) => {
    const all = Array.from({ length: to - from }, (_, k) => titles(from + k, more));
    for (const source of ["javstash", "stashdb"] as const satisfies IndexSource[]) await sceneIndex(host).put(source, all.map((t) => t[source]));
  };
  /** The list as a new instance has it, which is as one that works it all out does; and how many reads each made. */
  const same = async (what: string, ask = listOn()) => {
    const [one, whole] = [instance(host), instance(host, true)];
    const found = await listed(one.host, ask);
    assert.deepEqual(found, await listed(whole.host, ask), what);
    return { found, reads: one.reads(), whole: whole.reads() };
  };
  before(async () => {
    host = new MemoryHost();
    await put(0, MANY);
    await listed(instance(host).host, listOn());
  });

  it("goes on from what another found, through a new day and through changes", async () => {
    const { found, reads, whole } = await same("as stored");
    assert.ok(reads < whole, `${reads} reads, and ${whole} without it`);
    // As the rule has it: neither row Harbour's, and one of them out.
    const want = Array.from({ length: MANY }, (_, n) => n).filter((n) => n % 3 !== 0 && n % 4 !== 0 && (n % 40) - 33 <= 0);
    assert.deepEqual(found, want.map((n) => ((n % 40) - 33 + (n % 7) <= 0 ? `javs-${uuid(n)}` : uuid(n))).sort());

    const later = (await same("three days later", listOn(3))).found;
    assert.notDeepEqual(later, found);
    assert.notDeepEqual((await same("the day before", listOn(-1))).found, found);

    await put(MANY, MANY + 60);
    await put(30, 60, { tags: [HARBOUR] });
    await sceneIndex(host).remove(Array.from({ length: 40 }, (_, n) => `javs-${uuid(n * 5 + 1)}`));
    await sceneIndex(host).mark(new Map([[uuid(77), { held: "yes", availability: "yes" }]]));
    assert.notDeepEqual((await same("changed")).found, found);
  });

  it("does without when Ether's cache dropped it", async () => {
    const found = await listed(instance(host).host, listOn());
    host.evictCache();
    assert.deepEqual(await listed(instance(host).host, listOn()), found);
    const { reads, whole } = await same("stored again");
    assert.ok(reads < whole, `${reads} reads, and ${whole} without it`);
  });

  it("is worked out again by upkeep after a merge, so that no list waits for it", async () => {
    const ask = listOn();
    const upkeep = async () => {
      const own = instance(host).host;
      while (await sceneIndex(own).upkeep());
    };
    await put(0, MANY, { tags: [] });
    for (let n = 0; n < 40; n++) await put(MANY + 100 + n, MANY + 101 + n);
    await upkeep();
    const { reads, whole } = await same("merged", ask);
    assert.ok(reads < whole, `${reads} reads, and ${whole} without it`);
    // Nothing is left to do, and nothing is written.
    const before = JSON.stringify(await host.kv.get("scene-index/chosen"));
    await upkeep();
    assert.equal(JSON.stringify(await host.kv.get("scene-index/chosen")), before);
  });

  it("is asked of the Scenes a question names alone", async () => {
    const ask = listOn();
    const whole = new Set(await listed(instance(host, true).host, ask));
    const named = Array.from({ length: 30 }, (_, n) => `javs-${uuid(n + 200)}`);
    const one = instance(host, true);
    const query = { facets: { stashId: named } };
    assert.deepEqual(await listed(one.host, ask, query), named.filter((id) => whole.has(id)));
    const stashDbs = named.map((id) => id.slice(5));
    // StashDB's named by itself is that Scene, unless a Tag leaves its title out.
    const own = await listed(instance(host, true).host, ask, { facets: { stashId: stashDbs } });
    const every = instance(host, true);
    await listed(every.host, ask);
    assert.ok(one.reads() < every.reads(), `${one.reads()} reads, and ${every.reads()} for the whole list`);
    assert.ok(own.length > 0 && own.every((id) => stashDbs.includes(id)));
  });
});
