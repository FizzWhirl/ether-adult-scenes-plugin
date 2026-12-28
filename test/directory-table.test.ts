// The table the lists of Performers, Studios and Tags are read of (docs/scene-index/spec.md, "The lists"): rows put in and taken anew, found by name, id and words, stored and read back.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { besideOf } from "../src/directory/beside.ts";
import { changesTo, type Facts, named, ownNames, performerFacts } from "../src/directory/facts.ts";
import { Listed, type Ask } from "../src/directory/find.ts";
import { startOf, Table } from "../src/directory/table.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fact = (n: number, name: string, over: Partial<Facts> = {}): Facts => ({ id: uuid(n), name, seen: true, ...over });
const put = (table: Table, facts: Facts[]) => table.with(changesTo("performer", table, facts), table.head.at + 1);
const namesOf = (table: Table) => Array.from({ length: table.rows }, (_, row) => table.named(row).name);
const stored = async (h: MemoryHost, table: Table) => new Table(h, await table.stored(async () => undefined));
const listed = (h: MemoryHost, table: Table) => new Listed(h, "performer", { key: String(Math.random()), table, added: new Table(h), replaced: new Set() });
function found(h: MemoryHost, table: Table, ask: Ask): string[] {
  const list = listed(h, table);
  const { count, rows } = list.find(ask, ask);
  const all = rows(0, count);
  assert.equal(all.length, count);
  return all.map((row) => list.named(row).name);
}

describe("the table of the lists", () => {
  it("keeps rows in order of name through every change, and reads the same once stored", async () => {
    const h = new MemoryHost({ sources: {} });
    let table = put(new Table(h), [fact(3, "Cara"), fact(1, "anna"), fact(2, "Élodie Roux", { also: ["Zed"] }), fact(4, "Bea", { born: "1990-02-03" })]);
    table = await stored(h, table);
    assert.deepEqual(namesOf(table), ["anna", "Bea", "Cara", "Élodie Roux"]);
    // One renamed moves; others come between, first and last.
    table = await stored(h, put(table, [fact(4, "Zoe"), fact(5, "Abby"), fact(6, "Zuri"), fact(7, "愛"), fact(8, "Cleo")]));
    assert.deepEqual(namesOf(table), ["Abby", "anna", "Cara", "Cleo", "Élodie Roux", "Zoe", "Zuri", "愛"]);
    const zoe = table.rowOf(uuid(4));
    assert.deepEqual(table.named(zoe), { name: "Zoe", also: ["Bea"], note: "" }, "a name before stays one of theirs");
    assert.equal(table.column("born")[zoe], 19900203);
    assert.deepEqual(table.named(table.rowOf(uuid(2))).also, ["Zed"]);
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => table.idOf(table.rowOf(uuid(n)))), [1, 2, 3, 4, 5, 6, 7, 8].map(uuid));
    assert.deepEqual(table.rowsNamed("愛").map((row) => table.idOf(row)), [uuid(7)]);
  });

  it("keeps the one row there is in other letters", async () => {
    const h = new MemoryHost({ sources: {} });
    assert.deepEqual(namesOf(await stored(h, put(new Table(h), [fact(1, "森野")]))), ["森野"]);
  });

  it("takes nothing told again for news, and a whole record's word on other names", () => {
    const h = new MemoryHost({ sources: {} });
    const facts = [fact(1, "Anna", { also: ["Ann", "Nan"], words: { gender: "FEMALE" }, links: ["https://www.example.com/anna"] })];
    const table = put(new Table(h), facts);
    assert.deepEqual(changesTo("performer", table, facts), []);
    assert.deepEqual(changesTo("performer", table, [fact(1, "Anna")]), [], "a Scene that tells less");
    const [change] = changesTo("performer", table, [{ id: uuid(1), name: "Anna", also: ["Nan"], whole: true }]);
    assert.deepEqual(change!.draft.also, ["Nan"]);
  });

  it("keeps the Latin name the web addresses told through what tells of none, in either language", () => {
    const h = new MemoryHost({ sources: {} });
    const id = `javs-${uuid(1)}`;
    const aliases = ["Ai Kitamori", "Mio Suzuhara"];
    const told = (over: object) => performerFacts({ id, name: "鈴原澪", aliases, ...over });
    const urls = [{ url: "https://names.example/suzuhara-mio" }];
    const latinIn = (table: Table) => ownNames(table.draftOf(0)).latin;
    for (const by of ["latin", "javstash"] as const) {
      const empty = new Table(h, startOf(new Table(h).head, by));
      const byNames = put(empty, [told({})]);
      assert.equal(latinIn(byNames), "Ai Kitamori");
      const table = put(byNames, [told({ urls })]);
      assert.deepEqual([latinIn(table), namesOf(table)], ["Mio Suzuhara", [by === "latin" ? "Mio Suzuhara" : "鈴原澪"]]);
      assert.deepEqual(changesTo("performer", table, [told({}), { id, name: "鈴原澪" }]), [], "nothing new");
      assert.equal(latinIn(put(table, [told({ gender: "FEMALE" })])), "Mio Suzuhara", "of what is new, not the name");
      assert.equal(latinIn(put(table, [told({ name: "北森愛", aliases: ["Ai Kitamori"] })])), "Ai Kitamori", "one they took since");
      assert.equal(latinIn(put(table, [told({ urls: [] })])), "Ai Kitamori", "their addresses were taken off");
    }
  });

  it("takes nothing told again for news of one that shows another's name, and has its Latin name again after", () => {
    const h = new MemoryHost({ sources: {} });
    const id = `javs-${uuid(1)}`;
    const told = performerFacts({ id, name: "鈴原澪", aliases: ["Ai Kitamori", "Mio Suzuhara"], urls: [{ url: "https://names.example/suzuhara-mio" }] });
    const table = put(new Table(h, startOf(new Table(h).head, "javstash")), [told]);
    const lent = table.with([{ draft: named(table.draftOf(0), "javstash", "海"), row: 0 }], table.head.at + 1);
    assert.deepEqual(namesOf(lent), ["海"]);
    assert.deepEqual(changesTo("performer", lent, [told]), []);
    assert.deepEqual(changesTo("performer", lent, [{ id, name: "鈴原澪" }]), []);
    assert.equal(named(lent.draftOf(0), "latin").name, "Mio Suzuhara");
    assert.deepEqual(named(lent.draftOf(0), "javstash").name, "鈴原澪");
  });

  it("settles on one name where JAVStash took the only Latin one away", () => {
    const h = new MemoryHost({ sources: {} });
    const id = `javs-${uuid(1)}`;
    const urls = [{ url: "https://names.example/suzuhara-mio" }];
    const table = put(new Table(h), [performerFacts({ id, name: "鈴原澪", aliases: ["Mio Suzuhara"], urls })]);
    const without = performerFacts({ id, name: "鈴原澪", aliases: [], urls });
    const after = put(table, [without]);
    assert.deepEqual([namesOf(after), after.named(0).also], [["鈴原澪"], ["Mio Suzuhara"]], "found by it still");
    for (const facts of [{ id, name: "鈴原澪", seen: true as const }, performerFacts({ id, name: "鈴原澪", aliases: ["Mio Suzuhara"] }), without]) assert.deepEqual(changesTo("performer", after, [{ ...facts }]).filter((c) => c.draft.name !== "鈴原澪"), []);
    assert.deepEqual(changesTo("performer", after, [{ id, name: "鈴原澪" }, without]), []);
    assert.deepEqual(namesOf(put(after, [performerFacts({ id, name: "鈴原澪", aliases: ["Mio Suzuhara"], urls })])), ["Mio Suzuhara"], "given back");
  });

  it("shares the files of columns that are not anew", async () => {
    const h = new MemoryHost({ sources: {} });
    const table = await stored(h, put(new Table(h), [fact(1, "Anna"), fact(2, "Bea")]));
    const next = await stored(h, table.withColumns({ scenes: Uint32Array.of(5, 9) }, 9));
    assert.equal(next.head.files.text, table.head.files.text);
    assert.notDeepEqual(next.head.files.scenes, table.head.files.scenes);
    assert.deepEqual([...next.column("scenes")], [5, 9]);
  });

  it("is the same whether put together at once or a few at a time", async () => {
    const h = new MemoryHost({ sources: {} });
    const letters = ["Ann", "Bé", "Cy", "愛子", "Dee", "Øya", "eve", "Fay"];
    const facts = Array.from({ length: 300 }, (_, i) => fact(i, `${letters[(i * 7) % 8]} ${letters[(i * 5) % 8]} ${(i * 37) % 300}`, { also: i % 3 ? [`Other ${i}`] : [], links: i % 4 ? [`https://example.com/${i}`] : [] }));
    const whole = put(new Table(h), facts);
    let parts = new Table(h);
    for (let i = 0; i < 300; i += 23) parts = await stored(h, put(parts, [...facts.slice(i, i + 23), ...facts.slice(Math.max(0, i - 5), i)]));
    const rowOf = (t: Table, n: number) => { const { values, ...rest } = t.draftOf(t.rowOf(uuid(n))); const { no: _, ...others } = values; return { ...rest, values: others }; };
    for (let i = 0; i < 300; i++) assert.deepEqual(rowOf(parts, i), rowOf(whole, i));
    assert.deepEqual(namesOf(parts), namesOf(whole));
  });
});

describe("a list of the table", () => {
  const h = new MemoryHost({ sources: {} });
  const facts = [
    fact(1, "Mia Lane", { born: "1991-01-01", words: { gender: "FEMALE" } }), fact(2, "Anna Mia", { born: "1985" }), fact(3, "Miami Joe", { words: { gender: "MALE" } }),
    fact(4, "Mia"), fact(5, "Rosa", { also: ["Mia Rosa", "佐藤 愛"] }), fact(6, "Zoë"), fact(7, "Hidden", {}),
  ];
  let table = put(new Table(h), facts);
  const counts: Record<string, number> = { "Mia Lane": 5, "Anna Mia": 90, "Miami Joe": 7, Mia: 2, Rosa: 60, "Zoë": 1, Hidden: 0 };
  table = table.withColumns({ scenes: Uint32Array.from(namesOf(table).map((n) => counts[n]!)) }, 5);

  it("has a search's whole names first, then those that begin with it, then parts, each by Scenes", () => {
    assert.deepEqual(found(h, table, { words: "mia" }), ["Mia", "Rosa", "Miami Joe", "Mia Lane", "Anna Mia"]);
    assert.deepEqual(found(h, table, { words: "mia", sort: "scenes" }), ["Anna Mia", "Rosa", "Miami Joe", "Mia Lane", "Mia"]);
    assert.deepEqual(found(h, table, { words: "lane mia" }), ["Mia Lane"]);
    assert.deepEqual(found(h, table, { words: "佐藤" }), ["Rosa"]);
    assert.deepEqual(found(h, table, { words: "zoe" }), ["Zoë"]);
    assert.deepEqual(found(h, table, { words: "ZOË" }), ["Zoë"]);
    assert.deepEqual(found(h, table, { named: [{ words: "mia", first: true }] }), ["Anna Mia", "Miami Joe", "Mia Lane", "Mia"], "its first name alone");
    assert.deepEqual(found(h, table, { words: "hidden" }), [], "with no Scene listed");
    assert.deepEqual([found(h, table, { words: "m" }), found(h, table, { words: "z" }), found(h, table, { words: "x" })], [["Miami Joe", "Mia Lane", "Mia"], ["Zoë"], []], "a letter: the names shown that begin with it");
  });

  it("puts what is not known last in every sort, either way", () => {
    assert.deepEqual(found(h, table, { sort: "born" }).slice(0, 2), ["Mia Lane", "Anna Mia"]);
    assert.deepEqual(found(h, table, { sort: "born", ascending: true }).slice(0, 2), ["Anna Mia", "Mia Lane"]);
    assert.deepEqual(found(h, table, { sort: "name", ascending: true }), ["Anna Mia", "Mia", "Mia Lane", "Miami Joe", "Rosa", "Zoë"]);
    assert.deepEqual(found(h, table, { sort: "name" }), ["Zoë", "Rosa", "Miami Joe", "Mia Lane", "Mia", "Anna Mia"]);
    assert.deepEqual(found(h, table, { sort: "scenes", ascending: true }), ["Zoë", "Mia", "Mia Lane", "Miami Joe", "Rosa", "Anna Mia"]);
  });

  it("filters by words and numbers, and has the rated before all others", () => {
    assert.deepEqual(found(h, table, { worded: { gender: (w) => w === "FEMALE" } }), ["Mia Lane"]);
    assert.deepEqual(found(h, table, { numbers: { born: (n) => n > 0 && n < 19900000 } }), ["Anna Mia"]);
    assert.deepEqual(found(h, table, { numbers: { scenes: (n) => n > 50 } }), ["Anna Mia", "Rosa"]);
    assert.deepEqual(found(h, table, { first: [uuid(4), uuid(1)] }).slice(0, 3), ["Mia", "Mia Lane", "Anna Mia"]);
    assert.deepEqual(found(h, table, { of: [uuid(4), uuid(1), uuid(99)] }), ["Mia Lane", "Mia"]);
  });

  it("is the same however many of its rows are beside the table yet", () => {
    const words = ["Ann", "Bé", "Cy", "愛子", "Dee", "Øya", "eve", "Fay"];
    const all = Array.from({ length: 240 }, (_, i) => fact(i, `${words[(i * 7) % 8]} ${words[(i * 5) % 8]} ${(i * 37) % 240}`, {
      also: i % 3 ? [`${words[(i * 3) % 8]} x${i}`] : [], ...(i % 5 ? { born: `19${60 + (i % 40)}-0${1 + (i % 9)}-11` } : {}), words: i % 4 ? { gender: i % 3 ? "FEMALE" : "MALE" } : {},
    }));
    const scenesOf = (t: Table) => t.withColumns({ scenes: Uint32Array.from({ length: t.rows }, (_, row) => { const n = Number(t.idOf(row).slice(-12)); return n % 11 === 0 ? 0 : n % 17; }) }, 5);
    const whole = scenesOf(put(new Table(h), all));
    assert.equal(new Set(found(h, whole, { words: "nn", of: all.map((f) => f.id) })).size, all.filter((f) => [f.name, ...(f.also ?? [])].some((name) => name.includes("nn"))).length, "each once, those with no Scene too");
    const asks: Ask[] = [];
    for (const narrowed of [{}, { words: "ann" }, { words: "a" }, { words: "x1" }, { words: "愛" }, { words: "dee cy" }, { worded: { gender: (w: string | null) => w === "FEMALE" } }, { numbers: { born: (n: number) => n > 19800000 } }, { numbers: { scenes: (n: number) => n > 4 } }, { first: [uuid(3), uuid(200)] }, { of: [uuid(3), uuid(200), uuid(11)] }, { words: "nn", of: Array.from({ length: 240 }, (_, i) => uuid(i)) }, { among: Array.from({ length: 60 }, (_, i) => uuid(i * 4)) }] as Ask[])
      for (const sorted of [{}, ...(["scenes", "name", "born"] as const).flatMap((sort) => [{ sort }, { sort, ascending: true }])]) asks.push({ ...narrowed, ...sorted });
    // Some known before and told again with more; the others new.
    for (const known of [0, 1, 100, 239]) {
      const base = scenesOf(put(new Table(h), all.slice(0, known).map((f, i) => (i % 6 ? f : fact(i, f.name)))));
      const none = { key: "none", table: base, added: new Table(h, startOf(base.head, "latin")), replaced: new Set<number>() };
      const changes = besideOf("performer", none, all.filter((_, i) => i >= known || i % 6 === 0));
      const added = scenesOf(none.added.with(changes.map(({ draft }) => ({ draft, row: -1 })), 0));
      const replaced = new Set(changes.flatMap(({ row }) => (row === -1 ? [] : [row])));
      assert.ok(added.rows > 0 && (known < 7 || replaced.size > 0));
      const split = new Listed(h, "performer", { key: `split ${known}`, table: base, added, replaced });
      const entire = listed(h, whole);
      const idsOf = (list: Listed, ask: Ask) => { const { count, rows } = list.find(ask, ask); return rows(0, count).map((row) => list.idOf(row)); };
      for (const ask of asks) {
        const wanted = idsOf(entire, ask);
        assert.deepEqual(idsOf(split, ask), wanted, `${known} known: ${JSON.stringify(ask)}`);
      }
      assert.deepEqual(idsOf(split, { sort: "random", seed: 3 }).sort(), idsOf(entire, { sort: "name" }).sort());
      const scrolled = split.find("paged", { sort: "random", seed: 3 });
      assert.deepEqual(Array.from({ length: Math.ceil(scrolled.count / 7) }, (_, page) => scrolled.rows(page * 7, 7)).flat(), scrolled.rows(0, scrolled.count), "a page at a time");
      const merged = listed(h, scenesOf(base.merged(added, 9)));
      for (const ask of asks) assert.deepEqual(idsOf(merged, ask), idsOf(entire, ask), `${known} known, put in the table: ${JSON.stringify(ask)}`);
    }
  });

  it("has a random order that is the same for the same number and another for another", () => {
    const [one, again, other] = [7, 7, 8].map((seed) => found(h, table, { sort: "random", seed }));
    assert.deepEqual(one, again);
    assert.notDeepEqual(one, other);
    assert.deepEqual([...one!].sort(), [...other!].sort());
    // One left out moves nobody else.
    const no = table.column("no")[table.rowOf(uuid(1))]!;
    assert.deepEqual(found(h, table, { sort: "random", seed: 7, but: [no] }), one!.filter((name) => name !== "Mia Lane"));
    assert.deepEqual(found(h, table, { but: [no] }), ["Anna Mia", "Rosa", "Miami Joe", "Mia", "Zoë"]);
  });
});
