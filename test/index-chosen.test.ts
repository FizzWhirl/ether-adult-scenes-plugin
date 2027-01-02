// Which row of a title a list has when What to import leaves some out (`src/index/chosen.ts`), as a new instance finds it: from what
// another found and stored (`src/index/kept-chosen.ts`), brought up to date.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { before, describe, it } from "node:test";

import type { Host } from "../src/host.ts";
import { questionOf } from "../src/index/chosen.ts";
import { sceneIndex, type IndexAsk, type IndexSource } from "../src/index/scene-index.ts";
import { withinUnits } from "../src/index/units.ts";
import { blobRef } from "../src/stash/images.ts";
import { PageNotFoundYet } from "../src/stash/list-places.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { seeded } from "../src/testing/index-cases.ts";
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

describe("what one instance after another goes on from", () => {
  const J = (n: number) => `javs-${uuid(n)}`, S = uuid, T = (n: number) => `tpdb-${uuid(n)}`;
  const person = { as: null, performer: { id: "p", name: "Anna Stone", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [] } } as unknown as StashScene["performers"][number];
  const FILL = 600;
  const PLAYED = { held: "yes", availability: "yes" };
  /** As `listOn`, and all that can be played. */
  const ASK = ((any) => ({ sources: { stashdb: any, theporndb: any, held: any, javstash: any }, heldOnly: [] }))([...listOn().sources!.stashdb!, { facets: { availability: ["yes"] } }]);
  /** An index with enough such titles that what is found is stored, all of numbers from 1000 on. */
  async function stored(): Promise<MemoryHost> {
    const host = new MemoryHost();
    const all = Array.from({ length: FILL }, (_, k) => titles(1_000 + k * 3 + 2, {}));
    await sceneIndex(host).put("javstash", all.map((t) => ({ ...t.javstash, tags: [HARBOUR] })));
    await sceneIndex(host).put("stashdb", all.map((t) => t.stashdb));
    return host;
  }
  const row = (id: string, more: Partial<StashScene>): StashScene => ({ ...FakeStashDB.scene(1, 0), id, title: "Night at the pier", code: null, studio: { id: "s", name: "Blue Lamp", parent: null }, performers: [person], tags: [], release_date: day(-9), ...more });
  const agree = async (host: MemoryHost, what: string) => {
    const found = await listed(instance(host).host, ASK);
    assert.deepEqual(found, await listed(instance(host, true).host, ASK), what);
    return found;
  };

  it("lists a title by its marks once its code pairs nothing any more", async () => {
    const host = await stored();
    await sceneIndex(host).put("javstash", [row(J(5), { code: "QUAY-505", tags: [HARBOUR] })]);
    await sceneIndex(host).put("stashdb", [row(S(5), { code: "QUAY-505" })]);
    await sceneIndex(host).put("theporndb", [row(T(5), { tags: [HARBOUR] })]);
    assert.ok(!(await agree(host, "one title")).includes(S(5)));
    await sceneIndex(host).put("javstash", [row(J(6), { code: "QUAY-505", tags: [HARBOUR], title: "Another" })]);
    assert.ok((await agree(host, "two with the code")).includes(S(5)));
  });

  it("lists another row once the one that could be played goes", async () => {
    const host = await stored();
    await sceneIndex(host).put("javstash", [row(J(5), { code: "QUAY-505", release_date: day(9) })]);
    await sceneIndex(host).put("stashdb", [row(S(5), { code: "QUAY-505" })]);
    await sceneIndex(host).put("held", [{ scene: row(T(5), { code: "QUAY-505", tags: [HARBOUR] }), fields: PLAYED }]);
    await agree(host, "with it");
    await sceneIndex(host).remove([T(5)]);
    assert.ok((await agree(host, "without it")).includes(S(5)));
  });

  /** Stops new instances, each with more reads than the one before, until one leaves what it found. */
  async function leftUnfinished(host: MemoryHost): Promise<void> {
    for (let units = 400; !(await sceneIndex(host).unfinished()); units += 20) {
      assert.ok(units < 20_000, "one leaves it unfinished");
      const { host: own } = instance(host);
      await withinUnits(own, { units }, () => listed(own, ASK)).catch((caught) => assert.ok(caught instanceof PageNotFoundYet, String(caught)));
    }
  }

  it("goes on from where one that was stopped had got to", async (t) => {
    // No time passes, so that only reads are counted.
    t.mock.timers.enable({ apis: ["Date"], now: TODAY * 1000 });
    const host = await stored();
    await leftUnfinished(host);
    await agree(host, "after one that was stopped");
  });

  it("is finished by upkeep where a list was left unfinished", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: TODAY * 1000 });
    const host = await stored();
    await leftUnfinished(host);
    const own = instance(host).host;
    while (await sceneIndex(own).upkeep());
    assert.equal(await sceneIndex(host).unfinished(), false);
    await agree(host, "after upkeep");
  });

  it("is finished by upkeep where a list's time was over, which has all its units and goes into every title at once", async (t) => {
    const host = await stored();
    const start = TODAY * 1000;
    t.mock.timers.enable({ apis: ["Date"], now: start });
    for (let most = 20; !(await sceneIndex(host).unfinished()); most++) {
      assert.ok(most < 1_000, "one leaves it unfinished");
      t.mock.timers.setTime(start);
      const { host: own } = instance(host);
      // A millisecond a read.
      const { read } = own.cache!;
      own.cache!.read = (...args) => (t.mock.timers.setTime(Date.now() + 1), read(...args));
      await withinUnits(own, { units: Infinity, until: start + most }, () => listed(own, ASK)).catch((caught) => assert.ok(caught instanceof PageNotFoundYet, String(caught)));
    }
    while (await sceneIndex(instance(host).host).upkeep());
    assert.equal(await sceneIndex(host).unfinished(), false);
    await agree(host, "after upkeep");
  });

  it("is found anew by upkeep for what 2.0.0 kept by the Scenes a Viewer touched, before anyone asks", async () => {
    const host = await stored();
    const any = [...ASK.sources.stashdb, { facets: { stashId: [S(1_002)] } }];
    const ask = { sources: { stashdb: any, theporndb: any, held: any, javstash: any } };
    const ref = (await host.cache.put("adult-scenes", "chosen.json", { body: JSON.stringify({ ask, rev: 1, parts: [], titles: [] }) })) as unknown;
    const name = createHash("sha256").update(`1/${questionOf(ask).key}`).digest("hex").slice(0, 32);
    await host.kv.put("scene-index/chosen", JSON.stringify({ [name]: { ref: blobRef(ref as Parameters<typeof blobRef>[0]), asked: Date.now(), parts: [] } }));
    assert.equal(await sceneIndex(host).unfinished(), true);
    while (await sceneIndex(instance(host).host).upkeep());
    assert.equal(await sceneIndex(host).unfinished(), false);
    const noted = JSON.parse((await host.kv.get("scene-index/chosen")) as string) as Record<string, { rev?: number }>;
    assert.deepEqual([Object.keys(noted).length, noted[name]], [1, undefined]);
    await agree(host, "a list that is asked then");
  });

  it("is no work for upkeep any more where Ether's cache dropped it, or nobody asks for it", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: TODAY * 1000 });
    const host = await stored();
    await leftUnfinished(host);
    t.mock.timers.setTime((TODAY + 15 * DAY) * 1000);
    assert.equal(await sceneIndex(host).unfinished(), false, "two weeks on");
    t.mock.timers.setTime(TODAY * 1000);
    assert.equal(await sceneIndex(host).unfinished(), true);
    const own = instance(host, true).host;
    while (await sceneIndex(own).upkeep());
    assert.equal(await sceneIndex(host).unfinished(), false, "dropped");
  });

  it("is got further with, ask by ask, for an earlier state of the index than the one asked before", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: TODAY * 1000 });
    const host = await stored();
    const { mark } = await sceneIndex(host).at();
    const then = await listed(instance(host, true).host, ASK);
    await sceneIndex(host).put("stashdb", [row(S(5), { code: null })]);
    const own = instance(host, true).host;
    assert.equal((await listed(own, ASK)).length, then.length + 1);
    const page = async () => (await sceneIndex(own).at(mark)).page({ ...ASK, query: {}, offset: 0, limit: 10_000 });
    for (let asks = 1; ; asks++) {
      assert.ok(asks < 30, "it ends");
      const found = await withinUnits(own, { units: 80 }, page).catch((caught) => assert.ok(caught instanceof PageNotFoundYet, String(caught)));
      if (!found) continue;
      assert.ok(asks > 1, "one ask is not enough");
      return assert.deepEqual(found.ids.sort(), then);
    }
  });

  it("is the same for lists that name Scenes besides, as those a Viewer touched, and those go by what they ask", async () => {
    const random = seeded(20_270_102);
    const pick = <X>(of: readonly X[]): X => of[Math.floor(random() * of.length)]!;
    const host = await stored();
    // The same Scenes, asked for by a Tag, which is no name.
    const touched = new Set<string>();
    const besides = (query: NonNullable<NonNullable<IndexAsk["sources"]>["stashdb"]>[number]) => {
      const any = [...ASK.sources.stashdb, query];
      return { sources: { stashdb: any, theporndb: any, held: any, javstash: any }, heldOnly: [] };
    };
    for (let turn = 0; turn < 120; turn++) {
      const n = 1 + Math.floor(random() * 6);
      const [id, source] = pick([[J(n), "javstash"], [S(n), "stashdb"], [T(n), "theporndb"]] as const);
      if (random() < 0.8) {
        const isTouched = random() < 0.5;
        if (isTouched) touched.add(id);
        else touched.delete(id);
        const tags = [...(random() < 0.5 ? [HARBOUR] : []), ...(isTouched ? [{ id: "u", name: "Touched" }] : [])];
        await sceneIndex(host).put(source, [{ scene: row(id, { code: random() < 0.75 ? `QUAY-${501 + (n % 4)}` : null, title: `Night ${n % 4}`, tags, release_date: day(pick([-9, -9, 9])) }), fields: random() < 0.3 ? PLAYED : {} }]);
      } else {
        touched.delete(id);
        await sceneIndex(host).remove([id]);
      }
      if (touched.size === 0) continue;
      const named = await listed(instance(host).host, besides({ facets: { stashId: [...touched] } }));
      assert.deepEqual(named, await listed(instance(host, true).host, besides({ facets: { tags: ["Touched"] } })), `turn ${turn}`);
    }
    // One answer is kept for all that name some, and one for the Tag's.
    assert.equal(Object.keys(JSON.parse((await host.kv.get("scene-index/chosen")) as string)).length, 2);
  });

  it("is what one that works it all out finds, whatever is put, marked, taken out or merged", async () => {
    const random = seeded(20_261_230);
    const pick = <X>(of: readonly X[]): X => of[Math.floor(random() * of.length)]!;
    const host = await stored();
    await agree(host, "at first");
    for (let turn = 0; turn < 150; turn++) {
      const n = 1 + Math.floor(random() * 6);
      const [id, source] = pick([[J(n), "javstash"], [S(n), "stashdb"], [T(n), "theporndb"]] as const);
      const what = pick(["put", "put", "put", "mark", "remove", "merge"] as const);
      if (what === "put") {
        const scene = row(id, { code: random() < 0.75 ? `QUAY-${501 + (n % 4)}` : null, title: `Night ${n % 4}`, tags: random() < 0.35 ? [HARBOUR] : [], release_date: day(pick([-9, -9, 9])) });
        await sceneIndex(host).put(source, [{ scene, fields: random() < 0.3 ? PLAYED : {} }]);
      } else if (what === "mark") await sceneIndex(host).mark(new Map([[id, random() < 0.5 ? PLAYED : {}]]));
      else if (what === "remove") await sceneIndex(host).remove([id]);
      else if (turn % 5 === 0) while (await sceneIndex(instance(host).host).upkeep());
      await agree(host, `turn ${turn}: ${what} ${id}`);
      // A list of some days, by an instance that looks at those alone, and by one that has gone into every title.
      const days = { facets: { released: [`${TODAY + pick([-12, -9, -5]) * DAY}..`] } };
      const every = instance(host).host;
      await listed(every, ASK);
      assert.deepEqual(await listed(instance(host, true).host, ASK, days), await listed(every, ASK, days), `turn ${turn}: some days`);
    }
  });
});
