// A title several Catalogue sources hold, in the Scene index (`src/index/twins.ts`): told by its product code and date, listed
// once, and found by what each source says of it (`src/index/carried.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { KindBrowseQuery } from "../src/host.ts";
import { sceneIndex, type IndexSource, type PageAsk, type SceneToIndex } from "../src/index/scene-index.ts";
import { rowOf } from "../src/index/row.ts";
import { leftOutByAge } from "../src/catalogue/adults-only.ts";
import { sourceOfId } from "../src/catalogue/scene-id.ts";
import { wordsIn } from "../src/browse/browse-match.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { chance, sceneMaker } from "../src/testing/index-cases.ts";
import { anotherInstance } from "../src/testing/instances.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { foundBy } from "../src/testing/twins.ts";

const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [J, S, T] = [`javs-${uuid(1)}`, uuid(2), `tpdb-${uuid(3)}`];
const person = (name: string) => ({ as: null, performer: { id: `${name}'s id`, name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [] } }) as unknown as StashScene["performers"][number];
const scene = (id: string, more: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(1, 0), id, title: `Title ${id}`, release_date: "2026-10-01", studio: { id: `s ${id}`, name: `Studio ${id}`, parent: null }, performers: [person(`Name ${id}`)], tags: [], code: "PIER-034", ...more,
});
const javstash = (more: Partial<StashScene> = {}) => scene(J, { title: "桟橋の夜", ...more });
const stashDb = (more: Partial<StashScene> = {}) => scene(S, { title: "Night at the pier", code: "pier00034", release_date: "2026-10-20", tags: [{ id: "t", name: "Harbour" }], ...more });
const thePornDb = (more: Partial<StashScene> = {}) => scene(T, { title: "The pier", code: "PIER-34", release_date: "2026-09-20", ...more });

const sourceOf = (given: SceneToIndex): IndexSource => ({ stashdb: "stashdb", theporndb: "held", javstash: "javstash", local: "held" } as const)[sourceOfId("scene" in given ? given.scene.id : given.id)];
function index(host = new MemoryHost()) {
  const kept = sceneIndex(host);
  const put = async (...scenes: SceneToIndex[]) => {
    for (const one of scenes) await kept.put(sourceOf(one), [one]);
  };
  const page = async (ask: Partial<PageAsk> = {}) => {
    const { ids, count } = await (await kept.at()).page({ query: { sort: "title" }, offset: 0, limit: 1000, ...ask });
    assert.equal(count, ids.length);
    return ids.sort();
  };
  const tidied = async () => {
    while (await kept.upkeep());
  };
  return { host, kept, put, page, tidied };
}
const orders = <X>(all: X[]): X[][] => (all.length < 2 ? [all] : all.flatMap((one, i) => orders([...all.slice(0, i), ...all.slice(i + 1)]).map((rest) => [one, ...rest])));
const at = (day: string) => String(Date.parse(day) / 1000);
const marked = (one: StashScene, fields: Record<string, unknown>) => ({ scene: one, fields });

describe("a title several sources hold", () => {
  it("is of the types any of them says, asked for and left out", async () => {
    for (const order of orders([stashDb(), marked(thePornDb(), { sceneType: "JAV" })])) {
      const { put, page } = index();
      for (const one of order) await put(one as SceneToIndex);
      assert.deepEqual(await page({ query: { facets: { tags: ["Type: JAV"] } } }), [S]);
      assert.deepEqual(await page({ query: { excludeFacets: { tags: ["Type: JAV"] } } }), []);
      assert.deepEqual(await page({ query: { excludeFacets: { tags: ["Type: Movie"] } } }), [S]);
    }
  });

  it("is listed once: JAVStash's, else StashDB's, else ThePornDB's, whichever came first and whichever goes", async () => {
    for (const order of orders([javstash(), stashDb(), thePornDb()])) {
      const { kept, put, page, tidied } = index();
      const seen: string[] = [];
      for (const one of order) {
        await put(one);
        seen.push(one.id);
        assert.deepEqual(await page(), [[J, S, T].find((id) => seen.includes(id))], `${seen}`);
      }
      await tidied();
      assert.deepEqual(await page(), [J]);
      for (const going of orders([J, S])[order[0]!.id === J ? 0 : 1]!) {
        await kept.remove([going]);
        seen.splice(seen.indexOf(going), 1);
        assert.deepEqual(await page(), [[J, S, T].find((id) => seen.includes(id))]);
      }
    }
  });

  it("is one however the three are told to be: ThePornDB's by its title and Performer, StashDB's by its code", async () => {
    const same = { title: "Night at the pier", studio: { id: "s", name: "Blue Lamp", parent: null }, performers: [person("Anna Stone")], release_date: "2026-10-20" };
    for (const [ofStashDb, ofThePornDb] of [["PIER-034", null], [null, "PIER-034"]]) {
      for (const order of orders([javstash(), stashDb({ ...same, code: ofStashDb! }), thePornDb({ ...same, code: ofThePornDb! })])) {
        const { kept, put, page } = index();
        await put(...order);
        assert.deepEqual(await page(), [J]);
        assert.deepEqual(await page({ heldOnly: ["javstash"] }), [S]);
        await kept.remove([ofStashDb ? T : S]);
        assert.deepEqual(await page(), [J]);
      }
    }
  });

  it("is two with another code, a site's ending, dates more than 62 days apart, no date or no code", async () => {
    const apart: [Partial<StashScene>, Partial<StashScene>][] = [
      [{}, { code: "PIER-035" }], [{ code: "101416_405-10mu" }, { code: "101416_405" }], [{ release_date: "2026-08-19" }, { release_date: "2026-10-21" }], [{}, { release_date: null }], [{ code: null }, { code: null }], [{ code: "12345" }, { code: "12345" }],
    ];
    for (const [ofJavStash, ofStashDb] of apart) {
      const { put, page } = index();
      await put(javstash(ofJavStash), stashDb(ofStashDb));
      assert.deepEqual(await page(), [S, J], JSON.stringify([ofJavStash, ofStashDb]));
    }
    const { put, page } = index();
    await put(javstash({ release_date: "2026-08-20" }), stashDb({ release_date: "2026-10-21" }));
    assert.deepEqual(await page(), [J], "62 days");
  });

  it("is told by no code that two of one source have within those dates, until one of them goes or changes", async () => {
    const other = (more = {}) => scene(uuid(4), { code: "PIER-034", release_date: "2026-11-01", ...more });
    for (const order of orders([javstash(), stashDb(), other()])) {
      const { kept, put, page } = index();
      await put(...order);
      assert.deepEqual(await page(), [S, uuid(4), J]);
      await put(other({ code: "PIER-036" }));
      assert.deepEqual(await page(), [uuid(4), J]);
      await put(other());
      assert.deepEqual(await page(), [S, uuid(4), J]);
      await put(other({ release_date: "2027-11-01" }));
      assert.deepEqual(await page(), [uuid(4), J]);
      await put(other());
      await kept.remove([S]);
      assert.deepEqual(await page(), [J]);
    }
  });

  it("is told anew when its code or date changes at its source", async () => {
    const { put, page } = index();
    await put(javstash({ code: "PIER-099" }), stashDb());
    assert.deepEqual(await page(), [S, J]);
    for (const [change, listed] of [[javstash(), [J]], [javstash({ release_date: "2024-01-01" }), [S, J]], [javstash(), [J]], [stashDb({ code: null }), [S, J]], [stashDb(), [J]]] as const) {
      await put(change);
      assert.deepEqual(await page(), listed);
    }
  });

  it("is listed beside itself while one is Available or has a Local file, and as another source's while its own is asked nothing", async () => {
    const { kept, put, page } = index();
    await put(javstash(), stashDb());
    for (const has of [{ availability: "yes" }, { availability: "no", localFile: "yes" }]) {
      await kept.mark(new Map([[S, { held: "yes", ...has }]]));
      assert.deepEqual(await page(), [S, J]);
      await kept.mark(new Map([[S, { held: "yes", availability: "no" }]]));
      assert.deepEqual(await page(), [J]);
    }
    assert.deepEqual([await page({ heldOnly: ["javstash"] }), await page({ heldOnly: ["stashdb"] }), await page({ heldOnly: ["stashdb", "javstash"] })], [[S], [J], [S]]);
    await kept.mark(new Map([[J, { held: "yes", availability: "no" }]]));
    assert.deepEqual([await page({ heldOnly: ["javstash"] }), await page({ heldOnly: ["stashdb", "javstash"] })], [[J], [J]]);
  });

  it("is settled of what two requests put at once", async () => {
    const { host, page } = index();
    await Promise.all([javstash(), stashDb(), thePornDb()].map((one) => sceneIndex(anotherInstance(host)).put(sourceOf(one), [one])));
    assert.deepEqual(await page(), [J]);
  });

  it("is named by any of its ids: which are one, and which is listed", async () => {
    const { kept, put } = index();
    await put(javstash(), stashDb(), thePornDb(), scene(uuid(9), { code: "PIER-900" }));
    const as = async (ids: string[], heldOnly?: IndexSource[]) => [...(await (await kept.at()).listedAs(ids, heldOnly && { heldOnly }))].sort();
    assert.deepEqual(await as([S, T, J, uuid(9), "nobody"]), [[S, J], [T, J]]);
    assert.deepEqual(await as([T, S], ["javstash"]), [[T, S]]);
    await kept.mark(new Map([[S, { availability: "yes" }]]));
    assert.deepEqual(await as([S, T]), [[T, J]]);
  });
});

describe("a title with a Performer under 18 in one source's row (ADR-0013)", () => {
  // ThePornDB's is StashDB's by its day, title, Studio and Performer, and StashDB's is JAVStash's by its code: no two others are told of each other.
  const same = { title: "Night at the pier", studio: { id: "s", name: "Blue Lamp", parent: null }, release_date: "2026-10-20" };
  const who = (name: string, birth_date: string | null) => ({ performers: [{ ...person(name), performer: { ...person(name).performer, birth_date } }] });
  /** The three; the Performer is under 18 by `from` alone. */
  const three = (from: string | null) => [
    javstash(who("Name J", from === J ? "2010-01-01" : null)),
    stashDb({ ...same, ...who("Anna Stone", from === S ? "2010-01-01" : null) }),
    thePornDb({ ...same, code: null, ...who("Anna Stone", from === T ? "2010-01-01" : null) }),
  ];
  const TAG = { id: "t", name: "Harbour" };

  it("is in no list whichever says it and comes first, held, Available or named, and is listed again once none says it", async () => {
    for (const from of [J, S, T]) {
      for (const order of orders(three(from))) {
        const { kept, put, page, tidied } = index();
        await put(...order, scene(uuid(9), { code: "PIER-900", tags: [TAG] }));
        const none = async () => {
          for (const ask of [{}, { query: { query: "pier" } }, { query: { facets: { stashId: [J, S, T, uuid(9)] } } }, { everyRow: true }, { heldOnly: ["javstash"] as IndexSource[] }, { heldOnly: ["stashdb", "javstash", "theporndb"] as IndexSource[] }]) {
            assert.deepEqual((await page(ask)).filter((id) => id !== uuid(9)), [], `${from} of ${order.map((s) => s.id)}, asked ${JSON.stringify(ask)}`);
          }
          const view = await kept.at();
          assert.deepEqual([...(await view.leftOutByAge([J, S, T, uuid(9)]))].map(([id, { own }]) => [id, own]).sort(), [J, S, T].map((id) => [id, id === from]).sort());
          assert.deepEqual([...(await view.listedAs([J, S, T]))], []);
        };
        await none();
        await kept.mark(new Map([J, S, T].map((id) => [id, { held: "yes", availability: "yes" }])));
        await none();
        await tidied();
        await none();
        await put(...three(null));
        assert.equal((await page({ everyRow: true })).length, 4);
        await put(three(from)[[J, S, T].indexOf(from)]!);
        await none();
        await kept.remove([from]);
        assert.equal((await page({ everyRow: true })).length, 3, "gone from its source");
      }
    }
  });

  it("is not brought back by What to import, which lists StashDB's of a title whose JAVStash one it leaves out", async () => {
    for (const from of [null, J, S, T]) {
      const { kept, put, page } = index();
      const [ofJavStash, ...others] = three(from);
      await put({ ...ofJavStash!, tags: [TAG] }, ...others);
      const view = await kept.at();
      for (const leavesOut of [{ excludeFacets: { tags: ["Harbour"] } }, { facets: { duration: ["99999.."] } }]) {
        const asked = { sources: { javstash: [leavesOut], stashdb: [{}], theporndb: [{}], held: [{}] } };
        assert.deepEqual([await page(asked), [...(await view.listedAs([J, T], asked))].sort()], from === null ? [[S], [[J, S], [T, S]]] : [[], []], `${from}, ${JSON.stringify(leavesOut)}`);
      }
    }
  });

  it("is told of a Scene before it is in the index, by its code or by all there is to a title", async () => {
    const beside = async (inIndex: StashScene[], scenes: StashScene[]) => {
      const { kept, put } = index();
      await put(...inIndex);
      return [...(await (await kept.at()).leftOutBeside(scenes))].sort();
    };
    const [ofJavStash, ofStashDb, ofThePornDb] = three(J);
    assert.deepEqual(await beside([ofJavStash!], [ofStashDb!, ofThePornDb!]), [S, T], "ThePornDB's through StashDB's, which comes with it");
    assert.deepEqual(await beside([ofJavStash!, ofStashDb!], [ofThePornDb!]), [T]);
    assert.deepEqual(await beside([], three(T)), [S, J]);
    assert.deepEqual(await beside(three(J), three(null)), [], "as its source gives it now");
  });

  it("leaves another Studio's with its product code alone in the same source, and takes it in another", async () => {
    const minor = who("Name A", "2010-01-01");
    const of = (n: number, more: Partial<StashScene>) => scene(uuid(n), { code: "EP-10", release_date: "2026-10-10", studio: { id: `s${n}`, name: `Studio ${n}`, parent: null }, ...more });
    const bad = of(11, minor);
    const sister = of(12, { studio: bad.studio });
    const unnamed = of(13, { studio: null });
    const others = [of(14, {}), of(15, { release_date: "2026-11-01" })];
    const elsewhere = scene(J, { code: "EP-10", release_date: "2026-10-10" });
    for (const order of [[bad, sister, unnamed, ...others, elsewhere], [elsewhere, ...others, unnamed, sister, bad]]) {
      const { put, page, tidied } = index();
      await put(...order);
      const want = others.map((s) => s.id);
      const listed = async () => (await page({ everyRow: true }));
      assert.deepEqual(await listed(), want);
      await tidied();
      assert.deepEqual(await listed(), want);
      // Told of them as one is written, too.
      await put(others[0]!);
      assert.deepEqual(await listed(), want);
      await put({ ...bad, studio: null });
      assert.deepEqual(await listed(), [], "of no Studio, it may be any of them");
    }
  });

  it("takes another Studio's with its product code in JAVStash, whose codes are one title's each", async () => {
    const of = (n: number, more: Partial<StashScene> = {}) => scene(`javs-${uuid(n)}`, { code: "QXZV-718", release_date: "2026-10-10", studio: { id: `s${n}`, name: `Studio ${n}`, parent: null }, ...more });
    const [bad, relabelled] = [of(11, who("Name A", "2010-01-01")), of(12)];
    for (const order of [[bad, relabelled], [relabelled, bad]]) {
      const { put, page, tidied } = index();
      for (const one of order) await put(one);
      assert.deepEqual(await page({ everyRow: true }), []);
      await tidied();
      assert.deepEqual(await page({ everyRow: true }), []);
    }
  });

  it("takes every row with its key where it cannot be told which are one", async () => {
    const other = scene(uuid(4), { release_date: "2026-11-01" });
    const { put, page } = index();
    await put(javstash(who("Name J", "2010-01-01")), stashDb(), other, scene(uuid(5), { release_date: "2027-11-01" }));
    assert.deepEqual(await page(), [uuid(5)], "a year later it is another");
  });
});

describe("a title found by what another source says of it", () => {
  const ways = (ask: Partial<PageAsk>[], page: (ask: Partial<PageAsk>) => Promise<string[]>) => Promise.all(ask.map(page));

  it("is listed as JAVStash's for a word, Performer, Studio or Tag of StashDB's, and counted so", async () => {
    const { kept, put, page, tidied } = index();
    await put(stashDb(), javstash({ tags: [{ id: "t", name: "Harbour" }, { id: "u", name: "Boats" }] }));
    for (const _ of [1, 2]) {
      const asked: KindBrowseQuery[] = [{ query: "night pier" }, { query: "桟橋" }, { query: "桟橋 night" }, { facets: { performers: [`Name ${S}`] } }, { facets: { performerIds: [`Name ${S}'s id`] } }, { facets: { studio: [`Studio ${S}`] } }, { facets: { tags: ["Harbour"] } }, { allFacets: { tags: ["Boats"], performers: [`Name ${S}`] } }, { anyOf: [[{ field: "studio", values: [`Studio ${S}`] }, { field: "tags", values: ["Nothing"] }]] }];
      assert.deepEqual(await ways(asked.map((query) => ({ query })), page), asked.map(() => [J]));
      // As a search asks that is read for names, beside What to import.
      assert.deepEqual(await page({ query: {}, sources: { stashdb: asked, javstash: asked } }), [J]);
      const groups = [[{ field: "performerIds", values: [`Name ${S}'s id`] }], [{ field: "tags", values: ["Harbour"] }], [{ field: "studio", values: [`Studio ${S}`, `Studio ${J}`] }], [{ field: "tags", values: ["Nothing"] }]];
      assert.deepEqual(await (await kept.at()).counts(groups, { query: {} }), [1, 1, 1, 0]);
      assert.deepEqual(await (await kept.at()).counts(groups, { query: { excludeFacets: { tags: ["Boats"] } } }), [0, 0, 0, 0]);
      const { values } = await (await kept.at()).values("performerIds", { query: {} });
      assert.deepEqual(values.sort(), [`Name ${S}'s id`, `Name ${J}'s id`].sort());
      await tidied();
    }
    // Its own date is what it is listed by.
    assert.deepEqual(await ways([{ query: { query: "night", facets: { released: [at("2026-10-01")] } } }, { query: { query: "night", facets: { released: [at("2026-10-20")] } } }], page), [[J], []]);
    await put(stashDb({ title: "Morning", code: "PIER-035" }));
    assert.deepEqual(await ways([{ query: { query: "night" } }, { query: { query: "morning" } }], page), [[], [S]]);
  });

  it("is the Scene itself where a list names it: one watched stays StashDB's, and once in the list", async () => {
    const { put, page } = index();
    await put(stashDb(), javstash(), thePornDb());
    const named = (...ids: string[]) => ({ query: { facets: { stashId: ids } } });
    assert.deepEqual(await ways([named(S), named(J), named(S, J), named(S, T), named(S, uuid(8))], page), [[S], [J], [J], [S], [S]]);
    const without = (...ids: string[]) => ({ query: { excludeFacets: { stashId: ids } } });
    assert.deepEqual(await ways([without(S), without(J), without(uuid(8))], page), [[], [], [J]], "no list has it twice");
  });

  it("answers random queries as the rows say", async () => {
    const c = chance(304);
    const make = sceneMaker(305);
    const { kept, put, page } = index();
    const rows = new Map<string, ReturnType<typeof rowOf> & { underAge: boolean }>();
    const words = ["red", "door", "massage", "night", "anna", "stone", "lee", "part"];
    let carried = 0;
    for (let round = 0; round < 25; round++) {
      const batch = Array.from({ length: 25 }, () => {
        const one = make();
        const own = { ...one, id: `${c.one(["", "tpdb-", "javs-"])}${one.id.replace(/^(tpdb|javs|local)-/, "")}`, code: `ABC-${100 + c.under(60)}` };
        return marked(own, c.odds(0.2) ? { held: "yes", availability: c.one(["yes", "no"]) } : {});
      });
      await put(...batch);
      for (const one of batch) rows.set(one.scene.id, { ...rowOf(one), underAge: leftOutByAge(one.scene) });
      if (c.odds(0.3)) for (const id of c.some([...rows.keys()], 5)) await kept.remove([id]).then(() => rows.delete(id));
      if (round % 4 === 0) await kept.upkeep();
      const found = foundBy([...rows.values()]);
      const has = (row: ReturnType<typeof rowOf>, field: string, value: string) => [row.fields[field] ?? []].flat().some((v) => (typeof v === "string" ? v : (v as { name: string }).name).toLowerCase() === value.toLowerCase());
      for (let i = 0; i < 12; i++) {
        const { fields } = c.one([...rows.values()]);
        const some = (field: string): string => {
          const v = c.one([fields[field] ?? "Nobody"].flat()) as string | { name: string } | undefined;
          return v === undefined ? "Nobody" : typeof v === "string" ? v : v.name;
        };
        const [tags, studio, id, word, from] = [some("tags"), some("studio"), some("performerIds"), c.one(words), c.one([0, 0, 1.3e9])];
        const which = c.under(5);
        const query = { facets: { ...(which === 0 ? { tags: [tags] } : which === 1 ? { studio: [studio] } : which === 2 ? { performerIds: [id] } : {}), ...(from ? { released: [`${from}..`] } : {}) }, ...(which > 2 ? { query: word } : {}) };
        const passes = (row: ReturnType<typeof rowOf>) => (which === 0 ? has(row, "tags", tags) : which === 1 ? has(row, "studio", studio) : which === 2 ? has(row, "performerIds", id) : wordsIn([row.title, ...(row.also ?? []), ...["studio", "tags", "performers"].flatMap((f) => [row.fields[f] ?? []].flat().map((v) => (typeof v === "string" ? v : (v as { name: string }).name)))].join("\n")).some((w) => w.startsWith(word)));
        const want = [...found].filter(([row, by]) => (!from || row.released >= from) && by.some(passes));
        carried += want.filter(([row]) => !passes(row)).length;
        assert.deepEqual(await page({ query }), want.map(([row]) => row.id).sort(), JSON.stringify(query));
        if (which < 3) {
          const [field, value] = [["tags", tags], ["studio", studio], ["performerIds", id]][which]! as [string, string];
          assert.deepEqual(await (await kept.at()).counts([[{ field, values: [value] }]], { query: from ? { facets: { released: [`${from}..`] } } : {} }), [want.length]);
        }
      }
    }
    assert.ok(carried > 100, `${carried}`);
  });
});
