// Whose English title and Tags a JAVStash Scene is shown with, and where that puts it in a list by title (`src/index/shown-titles.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sourceOfId } from "../src/catalogue/scene-id.ts";
import { sceneIndex, type PageAsk } from "../src/index/scene-index.ts";
import { sortTitle } from "../src/index/sort-title.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { seeded } from "../src/testing/index-cases.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [J, S, T] = [`javs-${uuid(1)}`, uuid(2), `tpdb-${uuid(3)}`];
const named = (...names: string[]) => names.map((name) => ({ id: name, name }));
const scene = (id: string, more: Partial<StashScene> = {}): StashScene => ({ ...FakeStashDB.scene(1, 0), id, title: `Title ${id}`, release_date: "2026-10-01", studio: { id: `s ${id}`, name: `Studio ${id}`, parent: null }, performers: [], tags: [], code: "PIER-034", ...more });
const javstash = (more: Partial<StashScene> = {}) => scene(J, { title: "桟橋の夜", tags: named("夜"), ...more });
const stashDb = (more: Partial<StashScene> = {}) => scene(S, { title: "Night at the Pier", tags: named("Harbour", "Night"), ...more });
const thePornDb = (more: Partial<StashScene> = {}) => scene(T, { title: "The Pier", tags: named("Boat"), ...more });

function index() {
  const kept = sceneIndex(new MemoryHost());
  const put = async (...scenes: StashScene[]) => {
    for (const source of ["stashdb", "theporndb", "javstash"] as const) {
      const own = scenes.filter((s) => sourceOfId(s.id) === source);
      if (own.length > 0) await kept.put(source, own);
    }
  };
  const page = async (ask: Partial<PageAsk> = {}) => (await (await kept.at()).page({ query: { sort: "title" }, offset: 0, limit: 5000, ...ask })).ids;
  const english = async (id = J) => (await (await kept.at()).english([id, uuid(77)])).get(id);
  const from = async () => {
    const own = await english();
    return [own?.title?.id, own?.tags?.id];
  };
  return { kept, put, page, english, from };
}

describe("whose English title and Tags a JAVStash Scene is shown with", () => {
  it("StashDB's, else ThePornDB's, each by itself, and nobody's of a title nobody has in English", async () => {
    const cases: [StashScene[], (string | undefined)[]][] = [
      [[stashDb(), thePornDb()], [S, S]],
      [[stashDb({ title: "桟橋の夜 Night" }), thePornDb()], [T, S]],
      [[stashDb({ tags: [] }), thePornDb()], [S, T]],
      [[thePornDb()], [T, T]],
      [[stashDb({ title: "Sanbashi no Yoru" })], [S, S]],
      [[stashDb({ title: "PIER-034" })], [undefined, S]],
      [[stashDb({ title: "pier00034", tags: [] })], [undefined, undefined]],
      [[stashDb({ title: null }), thePornDb({ title: "PIER-034: The Pier" })], [T, S]],
      [[stashDb({ title: "Pier 2" })], [S, S]],
      [[stashDb({ title: "034", tags: [] })], [undefined, undefined]],
      [[stashDb({ code: "PIER-035" }), thePornDb({ release_date: "2020-01-01" })], [undefined, undefined]],
      [[], [undefined, undefined]],
    ];
    for (const [others, whose] of cases) {
      for (const order of [[...others, javstash()], [javstash(), ...others]]) {
        const { put, from } = index();
        for (const one of order) await put(one);
        assert.deepEqual(await from(), whose, JSON.stringify(others.map((s) => [s.title, s.code])));
      }
    }
  });

  it("is told by a mark that changes with those records and with nothing else, and of no other source's Scene", async () => {
    const { kept, put, english } = index();
    await put(javstash(), stashDb(), thePornDb());
    const first = await english();
    assert.deepEqual({ ...first, mark: "" }, { mark: "", title: { id: S, key: "night at the pier" }, tags: { id: S, count: 2 } });
    assert.equal(await english(S), undefined);
    await put(javstash({ title: "夜の桟橋" }), thePornDb({ title: "A Pier" }));
    await kept.mark(new Map([[S, { held: "yes" }]]));
    assert.deepEqual(await english(), first);
    const marks = new Set([first!.mark]);
    for (const next of [{ title: "Night at a Pier" }, { tags: named("Harbour", "Day") }, { title: null, code: "PIER-34" }]) {
      await put(stashDb(next));
      marks.add((await english())!.mark);
    }
    await kept.remove([S]);
    marks.add((await english())!.mark);
    assert.equal(marks.size, 5);
    await kept.remove([T]);
    assert.equal(await english(), undefined);
  });
});

describe("a list by title", () => {
  it("has each JAVStash Scene where the title shown stands, or by its own when that is asked, through any page, filter and change", async () => {
    const any = seeded(330);
    const words = ["night", "pier", "The boat", "A lamp", "Émile", "桟橋", "夜 2", "Boat 10", "boat 9", "PIER"];
    const title = () => Array.from({ length: 1 + Math.floor(any() * 3) }, () => words[Math.floor(any() * words.length)]!).join(" ");
    const { kept, put, page } = index();
    const shown = new Map<string, { own: string; title: string; tags: string[]; hidden?: true }>();
    const put_ = async (from: number, to: number) => {
      const all: StashScene[] = [];
      for (let n = from; n < to; n++) {
        const [j, s, t] = [`javs-${uuid(n)}`, uuid(100_000 + n), `tpdb-${uuid(200_000 + n)}`];
        const code = `ABC-${String(n).padStart(4, "0")}`;
        const [of, by, third] = [any() < 0.7, any() < 0.5, any() < 0.3];
        const make = (id: string) => scene(id, { title: title(), code, release_date: `2026-0${1 + (n % 9)}-11`, tags: named(any() < 0.1 ? "Rare" : "Common") });
        const own = [...(of ? [make(j)] : []), ...(by ? [make(s)] : []), ...(third ? [make(t)] : [])];
        all.push(...own);
        const first = own[0];
        const other = of ? own.slice(1).find((o) => !/[桟夜]/.test(o.title!) && /[a-z]/i.test(o.title!)) : undefined;
        if (first) shown.set(first.id, { own: first.title!, title: (other ?? first).title!, tags: own.flatMap((o) => o.tags.map((g) => g.name)) });
      }
      await put(...all);
    };
    const check = async () => {
      for (const own of [false, true]) {
        for (const tag of [undefined, "Rare"]) {
          for (const desc of [false, true]) {
            const key = (id: string) => sortTitle(own ? shown.get(id)!.own : shown.get(id)!.title);
            const wanted = [...shown.keys()].filter((id) => !tag || shown.get(id)!.tags.includes(tag)).sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * (desc ? -1 : 1) || (a < b ? -1 : 1));
            const ask = { query: { sort: desc ? "title:desc" : "title", ...(tag ? { facets: { tags: [tag] } } : {}) }, ownTitles: own };
            assert.deepEqual(await page(ask), wanted, JSON.stringify(ask));
            for (const [offset, limit] of [[0, 1], [0, 25], [25, 25], [317, 40], [wanted.length - 10, 25]] as const) assert.deepEqual(await page({ ...ask, offset, limit }), wanted.slice(offset, offset + limit), JSON.stringify([ask, offset]));
          }
        }
      }
    };
    await put_(1, 900);
    await put_(900, 1500);
    await check();
    await put_(400, 480);
    for (let n = 400; n < 480; n++) for (const id of [`javs-${uuid(n)}`, uuid(100_000 + n), `tpdb-${uuid(200_000 + n)}`]) shown.delete(id);
    await kept.remove(Array.from({ length: 80 }, (_, i) => [`javs-${uuid(400 + i)}`, uuid(100_400 + i), `tpdb-${uuid(200_400 + i)}`]).flat());
    await check();
    while (await kept.upkeep());
    await check();
  });
});
