// How the Scene index keeps its parts: a stop at any point leaves the last whole state, what left is
// deleted once no page can ask for it, and a Scene both sources have is settled whatever the order.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import type { KindBrowseQuery } from "../src/host.ts";
import { leftOutByAge } from "../src/catalogue/adults-only.ts";
import { base64Of } from "../src/index/bytes.ts";
import { toWriteAgain } from "../src/index/durable-index.ts";
import { rowOf } from "../src/index/row.ts";
import { MARK_KEPT_MS, sceneIndex, type IndexSource, type SceneIndex } from "../src/index/scene-index.ts";
import { DATES, NUMBERS, PEOPLE, TEXTS } from "../src/index/terms.ts";
import { leftOutOf, listedOf, twinsNotListed } from "../src/testing/twins.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { pause } from "../src/lookups/wait.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { chance, someMarks, sceneMaker } from "../src/testing/index-cases.ts";
import { MANIFEST } from "../src/testing/manifest.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const idle = pause.idle;
beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 1) });
  // Whoever waits for another's turn lets the clock run.
  pause.idle = async (ms) => mock.timers.tick(ms);
});
afterEach(() => {
  mock.timers.reset();
  pause.idle = idle;
});

const EVERY = { query: { sort: "released:desc" }, offset: 0, limit: 10_000 };
const listed = async (index: SceneIndex, heldOnly: IndexSource[] = []) => (await (await index.at()).page({ ...EVERY, heldOnly })).ids;
/** An index an earlier build wrote (`test/fixtures`), in a host's storage. */
const writtenBefore = async <More>(fixture: string) => {
  const old = JSON.parse(await readFile(new URL(`./fixtures/${fixture}`, import.meta.url), "utf8")) as { kv: Record<string, string>; blobs: string[] } & More;
  const host = new MemoryHost();
  for (const [key, value] of Object.entries(old.kv)) await host.kv.put(key, value);
  for (const bodyBase64 of old.blobs) await host.cache.put("", "part", { bodyBase64 }, { durable: true });
  return { host, old };
};
const tidied = async (index: SceneIndex) => {
  for (let steps = 0; await index.upkeep(); steps++) assert.ok(steps < 200, "upkeep comes to an end");
};

/** The host stops at its `at`th write (put or delete, of a record or a blob), before it or just after. */
function stopping(host: MemoryHost, at: number, after: boolean): { writes: () => number; mend: () => void } {
  let writes = 0;
  const undo: (() => void)[] = [];
  for (const [owner, name] of [[host.kv, "put"], [host.kv, "delete"], [host.cache, "put"], [host.cache, "delete"]] as unknown as [Record<string, (...a: unknown[]) => unknown>, string][]) {
    const real = owner[name]!;
    owner[name] = async (...args) => {
      writes++;
      if (writes > at || (writes === at && !after)) throw new Error("stopped");
      const done = await real.apply(owner, args);
      if (writes === at) throw new Error("stopped");
      return done;
    };
    undo.push(() => (owner[name] = real));
  }
  return { writes: () => writes, mend: () => undo.forEach((u) => u()) };
}

describe("the Scene index's parts", () => {
  /** An index with parts to merge, some of their rows gone or marked. */
  async function lived(): Promise<{ host: MemoryHost; index: SceneIndex; make: () => StashScene }> {
    const host = new MemoryHost();
    const index = sceneIndex(host);
    const make = sceneMaker(5);
    const c = chance(6);
    const all: StashScene[] = [];
    for (let i = 0; i < 34; i++) {
      const own = Array.from({ length: 6 }, make);
      all.push(...own);
      await index.put(i % 4 === 0 ? "held" : "stashdb", own);
      if (i % 5 === 4) await index.remove(c.some(all, 3).map((s) => s.id));
      if (i % 7 === 6) await index.mark(new Map(c.some(all, 4).map((s) => [s.id, someMarks(c)])));
    }
    return { host, index, make };
  }
  const steps: [name: string, step: (index: SceneIndex, more: StashScene[], had: string[]) => Promise<unknown>][] = [
    ["a put", (index, more, had) => index.put("theporndb", [...more, { ...more[0]!, id: had[0]! }])],
    ["a mark", (index, _, had) => index.mark(new Map(had.slice(0, 5).map((id) => [id, { availability: "yes", localFile: "yes" }])))],
    ["a removal", (index, _, had) => index.remove(had.slice(0, 5))],
    ["a merge", (index) => index.upkeep()],
    ["deleting what left", async (index) => {
      await tidied(index);
      mock.timers.tick(MARK_KEPT_MS + 10 * 60_000);
      await index.upkeep();
    }],
  ];
  for (const [name, step] of steps) {
    it(`leaves the last whole state when ${name} stops at any point`, async () => {
      let whole: string[][] | undefined;
      for (const after of [false, true]) {
        // Blobs are deleted one by one: a few of those stops will do.
        for (let at = 1; ; at += at < 12 ? 1 : 7) {
          const { host, index, make } = await lived();
          const more = [make(), make(), make()];
          const [had, marked] = [await listed(index), async (i: SceneIndex) => (await (await i.at()).page({ ...EVERY, query: { ...EVERY.query, facets: { availability: ["yes"] } } })).ids];
          const before = [had, await marked(index)];
          const stop = stopping(host, at, after);
          const failed = await step(index, more, had).then(() => false, () => true);
          stop.mend();
          restartInstanceForTest(host);
          const again = sceneIndex(host);
          const now = [await listed(again), await marked(again)];
          if (!failed) {
            assert.ok(at > 2, "it wrote");
            break;
          }
          // What the same change makes of an index that did not stop.
          whole ??= await lived().then(async (other) => {
            await step(other.index, more, had);
            return [await listed(other.index), await marked(other.index)];
          });
          assert.ok([JSON.stringify(before), JSON.stringify(whole)].includes(JSON.stringify(now)), `${name}, write ${at}, ${after ? "after" : "before"} it`);
          // Whoever comes next goes on from there, and nothing is left behind but a blob the stop itself left.
          await step(again, more, had);
          await tidied(again);
          mock.timers.tick(MARK_KEPT_MS + 10 * 60_000);
          await tidied(again);
          assert.deepEqual([await listed(again), await marked(again)], whole);
          const [{ files, bytes }, { bytes: named }] = [await host.cache.usage({ durable: true }), await again.status()];
          const lost = bytes - named - 8 * files;
          assert.ok(lost < 60_000, `${lost} bytes nobody names`);
        }
      }
    });
  }

  it("deletes what left once no page can ask for it", async () => {
    const { host, index } = await lived();
    const { mark } = await index.at();
    const had = await listed(index);
    await tidied(index);
    const kept = await index.status();
    assert.deepEqual((await (await index.at(mark)).page(EVERY)).ids, had);
    mock.timers.tick(MARK_KEPT_MS + 10 * 60_000);
    assert.notEqual((await index.at(mark)).mark, mark);
    await tidied(index);
    const { bytes } = await index.status();
    assert.ok(bytes < kept.bytes / 2, `${bytes} of ${kept.bytes}`);
    assert.equal((await host.cache.usage({ durable: true })).bytes, bytes + 8 * (await host.cache.usage({ durable: true })).files);
    assert.deepEqual(await listed(index), had);
  });

  it("takes what is put, marked and removed while a merge is under way", async () => {
    const { host, index, make } = await lived();
    const had = await listed(index);
    const fresh = make();
    // Between two blobs of the merge another request changes rows it has read.
    const put = host.cache.put.bind(host.cache);
    let once = true;
    host.cache.put = async (...args) => {
      if (once) {
        once = false;
        await index.put("stashdb", [fresh, { ...fresh, id: had[0]! }]);
        await index.remove([had[1]!, had[2]!]);
        await index.mark(new Map([[had[3]!, { availability: "yes", localFile: "yes" }]]));
      }
      return put(...args);
    };
    await index.upkeep();
    host.cache.put = put;
    const ids = await listed(index);
    assert.deepEqual([...ids].sort(), [...had.filter((id) => id !== had[1] && id !== had[2]), fresh.id].sort());
    const files = await (await index.at()).page({ ...EVERY, query: { facets: { localFile: ["yes"], availability: ["yes"], stashId: [had[3]!] } } });
    assert.deepEqual(files.ids, [had[3]]);
    await tidied(index);
    assert.deepEqual(await listed(index), ids);
  });

  it("lists a title several sources have as the rule says, whatever is put, marked, removed or merged", async () => {
    const host = new MemoryHost();
    const index = sceneIndex(host);
    const make = sceneMaker(91);
    const c = chance(92);
    const now = new Map<string, { scene: StashScene; marks: Record<string, unknown>; source: IndexSource }>();
    const marksNow = () => ({ ...someMarks(c), ...(c.odds(0.5) ? { held: "yes" } : {}) });
    const code = () => (c.odds(0.4) ? null : `${c.one(["ABC", "abc", "XYZ"])}-${c.one(["", "00"])}${100 + c.under(9)}`);
    const dates = ["2020-01-01", "2020-01-01", "2020-01-02", "2020-02-20", "2020-03-03", "2020-05-04", null];
    const stash = Array.from({ length: 60 }, () => ({ ...make(), title: c.one(["Red Door", "Night"]), release_date: c.one(dates), code: code() }));
    // Now and then a source gives its first Performer a birth date under 18 years before the Scene.
    const born = (birth: string | null, [first, ...more]: StashScene["performers"]) => [...(first ? [{ ...first, performer: { ...first.performer, birth_date: birth } }] : []), ...more.map((p) => ({ ...p, performer: { ...p.performer, birth_date: null } }))];
    let [paired, turned, barred, besides] = [0, 0, 0, 0];
    // What to import as the Owner may have it, asked of state after state: a Tag left out, a gender required, a shortest length and no Scene to come.
    const wants: KindBrowseQuery[] = [
      { excludeFacets: { tags: ["Massage"], localFile: ["no"], released: [`${Date.parse("2020-02-21") / 1000}..`] } },
      { facets: { genders: ["Female"] }, empty: { genders: false }, excludeFacets: { duration: ["..1800"], studio: ["Blue Lamp"], tags: ["Outdoor"] } },
    ];
    for (let round = 0; round < 200; round++) {
      const prefix = c.one(["", "", "tpdb-", "javs-"]);
      // Now and then its source gives it another date or code.
      const batch = c.some(stash, 5).map((s) => ({ ...s, id: `${prefix}${s.id.replace(/^(tpdb|javs)-/, "")}`, ...(c.odds(0.2) ? { release_date: c.one(dates) } : {}), ...(c.odds(0.2) ? { code: code() } : {}), performers: born(c.odds(0.04) ? "2004-06-01" : c.odds(0.5) ? "1990-01-01" : null, s.performers) }));
      const source = c.odds(0.3) ? "held" as const : ({ "": "stashdb", "tpdb-": "theporndb", "javs-": "javstash" } as const)[prefix]!;
      const marks = { ...(c.odds(0.3) ? marksNow() : {}), ...(source === "held" ? { held: "yes" } : {}) };
      await index.put(source, batch.map((scene) => ({ scene, fields: marks })));
      for (const scene of batch) now.set(scene.id, { scene, marks, source: source === "held" ? (now.get(scene.id)?.source ?? source) : source }); // a held Scene written again stays the walk's
      const ids = ["nobody", ...now.keys()];
      const [removed, marked] = [c.some(ids, 2), c.some(ids, 3)];
      await index.remove(removed);
      for (const id of removed) now.delete(id);
      const fields = { ...marksNow(), ...(marked.some((id) => now.get(id)?.source === "held") ? { held: "yes" } : {}) };
      await index.mark(new Map(marked.map((id) => [id, fields])));
      for (const id of marked) if (now.has(id)) now.set(id, { ...now.get(id)!, marks: fields });
      if (round % 3 === 0) await index.upkeep();
      const rows = [...now.values()].map(({ scene, marks: m }) => ({ ...rowOf({ scene, fields: m }), underAge: leftOutByAge(scene) }));
      const minors = leftOutOf(rows);
      const not = new Set([...twinsNotListed(rows).keys(), ...minors]);
      barred += rows.filter((r) => r.underAge).length;
      besides += minors.size;
      assert.deepEqual((await listed(index)).sort(), rows.map((r) => r.id).filter((id) => !not.has(id)).sort());
      paired += not.size;
      const view = await index.at();
      const every = rows.map((r) => r.id).filter((id) => !minors.has(id));
      assert.deepEqual((await view.page({ ...EVERY, everyRow: true })).ids.sort(), [...every].sort());
      const [leftOut, ownAge] = [await view.leftOutByAge(["nobody", ...rows.map((r) => r.id)]), new Set(rows.filter((r) => r.underAge).map((r) => r.id))];
      assert.deepEqual([...leftOut.keys()].sort(), [...minors].sort());
      for (const [id, said] of leftOut) assert.deepEqual(said, { held: rows.find((r) => r.id === id)!.fields.held === "yes", own: ownAge.has(id) });
      for (const heldOnly of [[], ["stashdb"], ["javstash"], ["stashdb", "javstash"]] as IndexSource[][]) {
        const [notNow, unheld] = [twinsNotListed(rows, heldOnly), new Set(rows.filter((r) => heldOnly.includes(now.get(r.id)!.source) && r.fields.held !== "yes").map((r) => r.id))];
        assert.deepEqual((await listed(index, heldOnly)).sort(), every.filter((id) => !notNow.has(id) && !unheld.has(id)).sort(), `${heldOnly} asked nothing`);
        assert.deepEqual(new Map([...(await view.listedAs(["nobody", ...rows.map((r) => r.id)], { heldOnly }))].sort()), new Map([...listedOf(rows, [{ passing: new Set(every), leftOut: new Set() }], heldOnly).as].sort()), `${heldOnly} asked nothing`);
      }
      const passing = async (query: KindBrowseQuery) => new Set((await view.page({ ...EVERY, query, everyRow: true })).ids);
      const touched = rows.map((r) => r.id).filter((_, i) => i % 11 === round % 11);
      for (const [at, want] of wants.entries()) {
        const any: KindBrowseQuery[] = [want, { facets: { localFile: ["yes"] } }, ...(at === 1 ? [{ facets: { stashId: touched } }] : [])];
        const { tags = [], studio = [] } = want.excludeFacets!;
        const names = await passing({ anyOf: [[{ field: "tags", values: tags }, { field: "studio", values: studio }]] });
        const each = await Promise.all(any.map(async (query, i) => ({ passing: await passing(query), leftOut: i === 0 ? names : new Set<string>() })));
        const sources = Object.fromEntries(["stashdb", "theporndb", "javstash", "held"].map((s) => [s, any]));
        for (const heldOnly of [[], ["javstash"]] as IndexSource[][]) {
          const { listed: wanted, as } = listedOf(rows, each, heldOnly);
          assert.deepEqual((await view.page({ ...EVERY, sources, heldOnly })).ids.sort(), [...wanted].sort(), `${at}, ${heldOnly} asked nothing`);
          assert.deepEqual(new Map([...(await view.listedAs(rows.map((r) => r.id), { sources, heldOnly }))].sort()), new Map([...as].sort()), `${at}, ${heldOnly} asked nothing`);
          turned += [...wanted].filter((id) => not.has(id)).length;
        }
      }
      assert.equal(Object.values((await index.status()).rows).reduce((a, b) => a + b), rows.length);
    }
    assert.ok(paired > 500 && turned > 200 && barred > 200 && besides > 2 * barred, `${paired}, ${turned}, ${barred}, ${besides}`);
  });

  it("finds each of its ids and no other, however they lie among a part's", async () => {
    const c = chance(9);
    const hex = (n: number) => Array.from({ length: n }, () => c.under(16).toString(16)).join("");
    const random = () => `${hex(8)}-${hex(4)}-7${hex(3)}-8${hex(3)}-${hex(12)}`;
    // Evenly spread as StashDB's are, in one run, and all but one at an end.
    const spreads = [random, () => `5b0c2b1e-0000-4000-8000-${hex(12)}`, () => `${c.odds(0.05) ? "f" : "0"}0${hex(6)}-0000-4000-8000-${hex(12)}`];
    const make = sceneMaker(7);
    for (const id of spreads) {
      const index = sceneIndex(new MemoryHost());
      const [had, others] = [Array.from({ length: 700 }, id), Array.from({ length: 300 }, id)];
      const ends = [...had].sort().filter((_, i, all) => i === 0 || i === all.length - 1);
      await index.put("stashdb", had.map((own) => ({ ...make(), id: own })));
      const view = await index.at();
      for (const asked of [had, others, [...had.slice(0, 40), ...others.slice(0, 40)], [had[3]!, others[3]!, had[3]!], ends]) {
        const own = new Set(had);
        assert.deepEqual([...(await view.known(asked)).keys()].sort(), [...new Set(asked.filter((a) => own.has(a)))].sort());
      }
    }
  });

  it("writes a blob's bytes as Ether reads them, whatever their number and place", () => {
    const bytes = Uint8Array.from({ length: 700 }, (_, i) => (i * 151 + (i >> 3)) & 255);
    for (const from of [0, 1, 2, 3]) for (const length of [0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 600, 601, 602]) {
      const own = bytes.subarray(from, from + length);
      assert.equal(base64Of(own), Buffer.from(own).toString("base64"), `${length} from ${from}`);
    }
  });

  it("knows each of the kind's fields for what it is", () => {
    const own = new Set(["sceneType", "unknownAgeGenders", "bornAfter", "youngestNoGender", "oldestNoGender", "held", "underAge"]);
    const fields = MANIFEST.ether.contributes.mediaKinds.find((k) => k.key === "scene")!.fields as { key: string; type: string }[];
    const typeOf = (key: string) => (DATES.has(key) ? "date" : NUMBERS.has(key) ? "int" : PEOPLE.has(key) ? "people" : TEXTS.has(key) ? "text" : "none");
    for (const { key, type } of fields) assert.equal(typeOf(key), ["int", "date", "people"].includes(type) ? type : "text", key);
    const known = new Set(fields.map((f) => f.key));
    for (const key of [...NUMBERS, ...TEXTS, ...PEOPLE]) assert.ok(known.has(key) || own.has(key), key);
  });

  it("reads one the release before JAVStash wrote, and takes JAVStash's Scenes among its own", async () => {
    const { host, old } = await writtenBefore<{ newestFirst: string[] }>("scene-index-2026-12-28.json");
    const index = sceneIndex(host);
    const had = old.newestFirst;
    assert.deepEqual(await listed(index), had);
    const named = async (ids: string[]) => (await (await index.at()).page({ ...EVERY, query: { ...EVERY.query, facets: { stashId: ids } } })).ids;
    for (const id of had) assert.deepEqual(await named([id]), [id]);

    // Two of its Scenes are of the newest day: more on that day, of each source.
    const make = sceneMaker(3);
    const made = ["javs-ffffffff-1111-4000-8000-000000000001", "tpdb-ffffffff-1111-4000-8000-000000000001", "00000000-1111-4000-8000-000000000001", "javs-00000000-1111-4000-8000-000000000001", `local-${"f".repeat(32)}`];
    for (const id of made) await index.put(id.startsWith("javs-") ? "javstash" : "held", [{ ...make(id), release_date: "2020-01-05", performers: [] }]);
    assert.deepEqual((await index.status()).rows, { stashdb: 0, theporndb: 0, held: had.length + 3, javstash: 2 });
    for (const tidy of [false, true]) {
      if (tidy) await tidied(index);
      assert.deepEqual(await listed(index), [...[...had.slice(0, 2), ...made].sort(), ...had.slice(2)]);
      for (const id of [...had, ...made]) assert.deepEqual(await named([id]), [id]);
    }
  });

  it("finds a Scene by the beginning of a run of Japanese, as the release before JAVStash wrote it, beside those put since", async () => {
    const { host } = await writtenBefore("scene-index-whole-runs-2026-12-28.json");
    const index = sceneIndex(host);
    const old = (n: number) => `2a2a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const since = "javs-2a2a0000-0000-4000-8000-000000000009";
    const found = async (query: string) => (await (await index.at()).page({ query: { query, sort: "released:asc" }, offset: 0, limit: 50 })).ids;
    for (const [q, ids] of [["静かな", [1, 2]], ["静かな海辺の", [1]], ["港の夜", [2]], ["屋外撮影", [3]], ["波止場", [4]], ["Scene", [3, 4, 5]]] as [string, number[]][]) assert.deepEqual(await found(q), ids.map(old), q);
    await index.put("javstash", [{ ...sceneMaker(4)(since), title: "とても静かな海辺の夜", tags: [{ name: "屋外撮影" }], release_date: "2020-01-09" }]);
    for (const tidy of [false, true]) {
      if (tidy) await tidied(index);
      for (const [q, ids] of [["静かな", [1, 2]], ["静かな海辺の", [1]], ["屋外撮影", [3]], ["夜", []]] as [string, number[]][]) assert.deepEqual(await found(q), [...ids.map(old), since], q);
    }
  });

  it("keeps a JAVStash Scene's id in as little room as a ThePornDB one's", async () => {
    const bytes = async (prefix: string) => {
      const [index, c] = [sceneIndex(new MemoryHost()), chance(12)];
      const hex = (n: number) => Array.from({ length: n }, () => c.under(16).toString(16)).join("");
      const make = sceneMaker(13);
      await index.put("held", Array.from({ length: 2_000 }, () => make(`${prefix}${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`)));
      return (await index.status()).bytes;
    };
    const [javstash, theporndb] = [await bytes("javs-"), await bytes("tpdb-")];
    assert.ok(javstash <= theporndb, `${javstash} beside ${theporndb}`);
  });
});

describe("the large parts written again for the changes to their rows", () => {
  /** What is written again, one after another: the changes to a part's rows are done with once it is. */
  const written = (parts: { n: number; gone: number; marked: number }[]): number => {
    for (let times = 0; ; times++) {
      const next = toWriteAgain(parts);
      if (!next) return times;
      assert.ok(times < 100, "it comes to an end");
      Object.assign(next, { n: next.n - next.gone, gone: 0, marked: 0 });
    }
  };

  it("are no more than it takes, though what said those changes is still there", () => {
    // Live, 2026-12-30: 2,900 of the rows of each of 35 parts, which was over the most there may be.
    assert.equal(written(Array.from({ length: 35 }, () => ({ n: 40_000, gone: 2_000, marked: 900 }))), 1);
  });

  it("are the one with a quarter of its rows gone, and one with none left, however few the changes", () => {
    const [crowded, empty, fine] = [{ n: 8_000, gone: 2_001, marked: 0 }, { n: 300, gone: 300, marked: 0 }, { n: 8_000, gone: 1_900, marked: 5_000 }];
    assert.deepEqual([toWriteAgain([fine, crowded]), toWriteAgain([fine, empty]), toWriteAgain([fine])], [crowded, empty, null]);
  });
});
