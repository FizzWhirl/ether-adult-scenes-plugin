// How the lists of Performers, Studios and Tags stay true between two counts (docs/scene-index/spec.md, "The lists"): who is new, linked, Merged,
// left without a table, or of a source that is asked no more.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import type { HostFetchRequest, HostFetchResponse } from "../src/host.ts";
import { sourceOfId } from "../src/catalogue/scene-id.ts";
import { tell } from "../src/directory/collect.ts";
import { Listed } from "../src/directory/find.ts";
import { keepBeside, keepNotes, notesOf, readNotes, readTables, rowsFor } from "../src/directory/state.ts";
import { blobsOf, Table } from "../src/directory/table.ts";
import { directoryTask } from "../src/directory/task.ts";
import type { Facts } from "../src/directory/facts.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { credit, DAY, HOUR, javs, type JavStashInstall, javStashInstall, maker, T0, tag, theirs } from "../src/testing/javstash-install.ts";
import { listPage, namesIn } from "../src/testing/lists.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbPerformer, TpdbSite } from "../src/theporndb/client.ts";

const id = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
type Credit = StashScene["performers"][number];
const by = (n: number, name: string, over: object = {}): Credit =>
  ({ as: null, performer: { id: id(n), name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: null, ...over } }) as never;
/** StashDB's Scene `n`. */
const onStashDb = (n: number, performers: Credit[], studio = "Harbour", tags = ["Quay"]): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 5 * DAY), title: `Pier ${n}`, release_date: `2026-12-${String(1 + (n % 20)).padStart(2, "0")}`, performers,
  studio: { id: id(100_000 + studio.length), name: studio, parent: null }, tags: tags.map((name) => ({ id: id(200_000 + name.length), name })),
});
/** So many of StashDB's, each with a Performer of its own: an index that is no longer begun with. */
const many = (n: number) => Array.from({ length: n }, (_, i) => onStashDb(300 + i, [by(300 + i, `Filler ${i}`)]));
const theirPerson = (n: number, name: string): TpdbPerformer => ({ id: tpdbUuid(n, 2), _id: n, name, disambiguation: null, aliases: [], extras: { gender: "Male", birthday: "1985-01-01", birthday_type: null, links: {} } });
const site = (n: number, name: string): TpdbSite => ({ uuid: tpdbUuid(n, 1), id: n, parent_id: null, network_id: null, name, url: null });
const from = (n: number, of: TpdbPerformer, at: TpdbSite) => ({ ...tpdbScene(n, "2026-12-10"), site: at, performers: [{ id: tpdbUuid(of._id + 1000, 3), _id: of._id + 1000, name: of.name, parent: of }], tags: [] });

interface Sources {
  stashdb?: StashScene[];
  javstash?: Parameters<typeof javStashInstall>[0];
  theporndb?: Pick<FakeThePornDB, "performers" | "sites" | "scenes">;
}
type Install = JavStashInstall & { stashdb: FakeStashDB; theporndb: FakeThePornDB };
/** An install whose lists are made and counted. */
async function installed({ stashdb: scenes, javstash, theporndb }: Sources): Promise<Install> {
  const stashdb = new FakeStashDB();
  stashdb.scenes = scenes ?? [];
  const theirs = Object.assign(new FakeThePornDB(() => Date.now()), theporndb);
  const w = javStashInstall(javstash ?? [], { ...(scenes ? { stashdb } : {}), ...(theporndb ? { theporndb: theirs } : {}) });
  if (!javstash) w.h.secrets.delete(JAVSTASH_KEY_SECRET);
  await w.work();
  mock.timers.setTime(Date.now() + 2 * 60_000);
  restartInstanceForTest(w.h);
  return Object.assign(w, { stashdb, theporndb: theirs });
}
const after = async (w: Install, ms: number) => {
  mock.timers.setTime(Date.now() + ms);
  await w.work();
};
/** All there is to do for the lists now. */
async function workAll(h: MemoryHost): Promise<void> {
  while ((await directoryTask.wanted(h, Date.now())) !== null) await directoryTask.step(h, Date.now(), null);
}
const rowsOf = async (w: Install, q: string) => (await listPage(w, "performer", { q })).rows.map((r) => [r.name, r.scene_count]);
/** How many Scenes a Performer's page lists. */
const onPage = async (w: Install, performer: string): Promise<number> =>
  ((await stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id } } }",
    { filter: { page: 1, per_page: 40 }, scene_filter: { performers: { value: [performer], modifier: "INCLUDES" } } })).findScenes as { count: number }).count;

describe("who came to the lists since their table was made", () => {
  it("stays in them though a list was read as their Scene went into the index", withClock(T0, async () => {
    const w = await installed({ stashdb: many(30) });
    const put = w.h.cache.put.bind(w.h.cache);
    let read = false;
    w.h.cache.put = (async (...given: Parameters<typeof put>) => {
      if (!read && given[1] === "scene-index") {
        read = true;
        await listPage(w, "performer", { q: "Bea" });
      }
      return put(...given);
    }) as typeof put;
    w.stashdb.scenes.push(onStashDb(40, [by(2, "Bea")]));
    await after(w, 2 * HOUR);
    assert.ok(read);
    for (let i = 0; i < 4; i++) {
      assert.deepEqual(await rowsOf(w, "Bea"), [["Bea", 1]], `look ${i}`);
      await after(w, 5 * HOUR);
    }
  }));

  it("stays in them though they were counted as their Scene went into the index, and leaves them when it has none a day later", withClock(T0, async () => {
    const h = new MemoryHost({ sources: {} });
    const count = async () => new Listed(h, "performer", await rowsFor(h, "performer")).find("all", {}).count;
    await keepNotes(h, "performer", [{ id: id(1), name: "Bea", seen: true }]);
    await workAll(h);
    assert.ok((await readTables(h, "performer")).now?.counted, "counted");
    assert.equal(await count(), 1);
    mock.timers.setTime(Date.now() + 25 * HOUR);
    // The Owner lists other Scenes: they are counted again.
    Object.assign(h, { settings: { get: () => ({ excludeTags: ["Unwanted"] }) } });
    await workAll(h);
    assert.equal(await count(), 0);
  }));

  for (const has of [true, false]) {
    it(`counts for the one of StashDB their source links them to, who has ${has ? "a Scene" : "none"}`, withClock(T0, async () => {
      const w = await installed({ stashdb: [...(has ? [onStashDb(1, [by(1, "Mara One")])] : []), ...many(60)], javstash: [theirs(1, { performers: [credit(7, "空")] })] });
      // As one starred before is known.
      if (!has) await tell(w.h, "performer", [{ id: id(1), name: "Mara One" }]);
      const at = new Date(Date.now() + HOUR).toISOString();
      w.db.scenes.push(theirs(2, { created: at, updated: at, performers: [credit(5, "真良", { birth_date: null, aliases: ["Mara J"], urls: [{ url: `https://stashdb.org/performers/${id(1)}` }] } as never)] }));
      await after(w, 2 * HOUR);
      const wanted = [["Mara One", has ? 2 : 1]];
      assert.deepEqual(await rowsOf(w, "Mara"), wanted);
      assert.equal(await onPage(w, id(1)), wanted[0]![1], "as many as their page lists");
      for (let i = 0; i < 3; i++) {
        await after(w, 13 * HOUR);
        assert.deepEqual(await rowsOf(w, "Mara"), wanted, `after ${13 * (i + 1)} hours`);
      }
    }));
  }

  it("is still in them once put in the table, where only the other of a pair has a Scene", withClock(T0, async () => {
    const h = new MemoryHost({ sources: {} });
    const names = async () => {
      const listed = new Listed(h, "performer", await rowsFor(h, "performer"));
      return listed.find("all", { sort: "name", ascending: true }).rows(0, 9).map((row) => listed.named(row).name);
    };
    const step = async () => {
      mock.timers.setTime(Date.now() + DAY);
      await directoryTask.step(h, Date.now(), null);
    };
    await keepNotes(h, "performer", [{ id: id(1), name: "Mara One", born: "1990-01-01" }, { id: javs(1), name: "桜", also: ["Mara One"], born: "1990-01-01" }, { id: id(2), name: "Other", seen: true }]);
    await step();
    assert.deepEqual(await names(), ["Other"]);
    await keepNotes(h, "performer", [{ id: javs(1), name: "桜", seen: true }]);
    assert.deepEqual(await names(), ["Mara One", "Other"]);
    await step();
    assert.deepEqual(await names(), ["Mara One", "Other"]);
  }));

  it("is shown as whom StashDB merged them into, with whoever was shown as them", withClock(T0, async () => {
    const w = await installed({ stashdb: [onStashDb(1, [by(1, "Mara One")]), onStashDb(2, [by(2, "Mara Two")]), ...many(40)], javstash: [theirs(1, { performers: [credit(1, "桜", { aliases: ["Mara One"], urls: [{ url: `https://stashdb.org/performers/${id(1)}` }] } as never)] })] });
    assert.deepEqual((await rowsOf(w, "Mara")).sort(), [["Mara One", 2], ["Mara Two", 1]]);
    for (const scene of w.stashdb.scenes.slice(0, 2)) scene.performers = [by(2, "Mara Two", { aliases: ["Mara One"] })];
    w.stashdb.editsBy["performer-merges"].unshift({ id: "e1", closed: new Date().toISOString(), target: { id: id(2) }, merge_sources: [{ id: id(1) }], details: null } as never);
    for (let i = 0; i < 4; i++) {
      await after(w, 6 * HOUR);
      assert.deepEqual(await rowsOf(w, "Mara"), [["Mara Two", 3]], `after ${6 * (i + 1)} hours`);
    }
    assert.deepEqual([await onPage(w, id(2)), await onPage(w, id(1))], [3, 3]);
  }));

  it("is one with a Studio or Tag of the name that another source has, whoever's is shown", withClock(T0, async () => {
    // Many others, so that one more is not put in the table at once.
    const others = many(60).map((scene, i) => ({ ...scene, studio: { id: id(700 + i), name: `Studio ${i}`, parent: null }, tags: [{ id: id(800 + i), name: `Tag ${i}` }] }));
    const w = await installed({ stashdb: others, javstash: [theirs(1, { performers: [credit(1, "桜")], studio: maker(61, "Pier House"), tags: [tag(71, "Lantern")] })] });
    await after(w, 25 * HOUR);
    const at = new Date().toISOString();
    w.stashdb.scenes.push({ ...onStashDb(9, [by(9, "Mara")], "Pier House", ["Lantern"]), created: at, updated: at });
    await after(w, 2 * HOUR);
    const [studio, tagged] = [await listPage(w, "studio", { q: "Pier House" }), await listPage(w, "tag", { q: "Lantern" })];
    assert.deepEqual(studio.rows.map((r) => [r.id, r.scene_count]), [[id(100_010), 2]]);
    assert.deepEqual(tagged.rows.map((r) => [r.id, r.scene_count]), [[id(200_007), 2]]);
  }));
});

/** All orders of these. */
const orders = <T>(all: T[]): T[][] => (all.length < 2 ? [all] : all.flatMap((one) => orders(all.filter((other) => other !== one)).map((rest) => [one, ...rest])));
/** Numbers below `n`, the same for the same seed. */
const randomBy = (seed: number) => (n: number) => {
  seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
  return (seed >>> 8) % n;
};

describe("one that three sources have, whichever tells of it first", () => {
  const SOURCES = ["stashdb", "javstash", "theporndb"] as const;
  const idAt = { stashdb: id, javstash: javs, theporndb: (n: number) => `tpdb-${id(n)}` };

  for (const kind of ["studio", "tag", "performer"] as const) {
    it(`is one ${kind}, and each source's in the tables once`, withClock(T0, async () => {
      for (let seed = 1; seed <= 120; seed++) {
        const random = randomBy(seed);
        const h = new MemoryHost({ sources: {} });
        const left = [1, 2, 3].flatMap((n) => SOURCES.map((source) => ({ n, source })));
        const told: typeof left = [];
        while (left.length > 0) {
          const some = Array.from({ length: Math.min(left.length, 1 + random(3)) }, () => left.splice(random(left.length), 1)[0]!);
          // Another that is told of again.
          if (told.length > 0 && random(3) === 0) some.push(told[random(told.length)]!);
          told.push(...some);
          await keepNotes(h, kind, some.map(({ n, source }): Facts => ({ id: idAt[source](n), name: `Name ${n}`, seen: true, ...(kind === "performer" && source !== "stashdb" ? { is: id(n) } : {}) })));
          if (random(3) === 0) restartInstanceForTest(h);
          if (random(4) === 0) {
            for (let step = 0; (await directoryTask.wanted(h, Date.now())) !== null; step++) {
              const { failed, progress } = await directoryTask.step(h, Date.now(), null);
              assert.ok(!failed && step < 20, `seed ${seed}: ${progress}`);
            }
          }
          const rows = await rowsFor(h, kind);
          const its = [...Array.from({ length: rows.table.rows }, (_, row) => row).filter((row) => !rows.replaced.has(row)).map((row) => rows.table.idOf(row)), ...Array.from({ length: rows.added.rows }, (_, row) => rows.added.idOf(row))];
          assert.deepEqual(its.sort(), [...new Set(told.map(({ n, source }) => idAt[source](n)))].sort(), `seed ${seed}`);
          const listed = new Listed(h, kind, rows);
          const shown = listed.find("all", { sort: "name", ascending: true }).rows(0, 40).map((row) => listed.idOf(row));
          const wanted = [1, 2, 3].flatMap((n) => SOURCES.filter((source) => told.some((one) => one.n === n && one.source === source)).slice(0, 1).map((source) => idAt[source](n)));
          // Performers are linked by who is told of last, not by their name.
          if (kind !== "performer") assert.deepEqual(shown.sort(), wanted.sort(), `seed ${seed}`);
          else assert.ok(wanted.every((one) => sourceOfId(one) !== "stashdb" || shown.includes(one)) && new Set(shown).size === shown.length, `seed ${seed}`);
        }
      }
    }));
  }

  it("are two where the sources' links do not agree on whom of one name another source has", withClock(T0, async () => {
    const h = new MemoryHost({ sources: {} });
    const theirs = idAt.theporndb(9);
    const tell = async (...facts: Facts[]) => {
      await keepNotes(h, "performer", facts);
      mock.timers.setTime(Date.now() + 25 * HOUR);
      await workAll(h);
    };
    await tell(
      { id: id(1), name: "Ann Vale", born: "1990-01-01", links: [`https://theporndb.net/performers/${id(9)}`], is: theirs, asked: true, seen: true },
      { id: id(2), name: "Ann Vale", born: "1985-05-05", seen: true },
    );
    await tell({ id: theirs, name: "Ann Vale", links: [`https://stashdb.org/performers/${id(2)}`], is: id(2), seen: true });
    const { table } = await rowsFor(h, "performer");
    const shownAs = (one: string) => table.idOf(table.shownFor(table.rowOf(one)));
    assert.deepEqual([shownAs(id(1)), shownAs(id(2)), shownAs(theirs)], [id(1), id(2), id(2)]);
  }));

  for (const together of [false, true]) {
    it(`counts the Scenes of all three, told of ${together ? "together" : "one after another"}`, withClock(T0, async () => {
      const others = many(90).map((scene, i) => ({ ...scene, studio: { id: id(700 + i), name: `Studio ${i}`, parent: null }, tags: [{ id: id(800 + i), name: `Label ${i}` }] }));
      const theo = theirPerson(3, "Theo");
      const w = await installed({ stashdb: others, javstash: [theirs(1, { performers: [credit(1, "桜")], studio: maker(60, "Kaze"), tags: [tag(70, "Wind")] })], theporndb: { performers: [theo], sites: [site(30, "Mole")], scenes: [from(1, theo, site(30, "Mole"))] } });
      const all = orders([...SOURCES]);
      for (let turn = 0; turn < 3; turn++) {
        const at = new Date().toISOString();
        for (const [i, order] of all.entries()) {
          const [studio, tagged, n] = [`Pier ${"ABCDEF"[i]}`, `Quay ${"ABCDEF"[i]}`, 40 + i];
          for (const source of together ? order : [order[turn]!]) {
            if (together && turn > 0) continue;
            if (source === "stashdb") w.stashdb.scenes.push({ ...onStashDb(n, [by(n, `Mara ${n}`)]), studio: { id: id(500 + i), name: studio, parent: null }, tags: [{ id: id(600 + i), name: tagged }], created: at, updated: at });
            else if (source === "javstash") w.db.scenes.push(theirs(n, { created: at, updated: at, performers: [credit(1, "桜")], studio: maker(500 + i, studio), tags: [tag(600 + i, tagged)] }));
            else w.theporndb.scenes.push({ ...from(n, theo, site(n, studio)), tags: [{ id: 600 + i, uuid: tpdbUuid(600 + i, 4), name: tagged }], created: at, last_updated: at } as never);
          }
        }
        await after(w, HOUR);
        if (turn === 2) for (let day = 0; day < 3; day++) await after(w, 25 * HOUR);
      }
      for (const [kind, q] of [["studio", "Pier"], ["tag", "Quay"]] as const) {
        const { rows } = await listPage(w, kind, { q });
        assert.deepEqual(rows.map((r) => [r.name, r.scene_count]).sort(), [..."ABCDEF"].map((letter) => [`${q} ${letter}`, 3]));
      }
    }));
  }
});

describe("rows that cannot be put in the lists", () => {
  it("are given up beside the table, and whom the index has is found anew", withClock(T0, async () => {
    const w = await installed({ stashdb: many(90) });
    const at = new Date().toISOString();
    w.stashdb.scenes.push({ ...onStashDb(40, [by(2, "Bea")]), created: at, updated: at });
    await after(w, 2 * HOUR);
    assert.ok((await rowsFor(w.h, "performer")).added.rows > 0);
    // One of the large table's rows twice in the small one.
    const { table, added } = await rowsFor(w.h, "performer");
    const twice = () => {
      const draft = table.draftOf(7);
      draft.values.over = 8;
      return { draft, row: -1 };
    };
    await keepBeside(w.h, "performer", added.with([twice(), twice()], Date.now()), await notesOf(w.h, "performer"), 0);
    restartInstanceForTest(w.h);
    for (let day = 0; day < 3; day++) await after(w, 25 * HOUR);
    assert.equal(await directoryTask.wanted(w.h, Date.now()), null);
    const rows = await rowsFor(w.h, "performer");
    assert.deepEqual([rows.table.rows, rows.added.rows, table.rows], [91, 0, 90]);
    assert.deepEqual([(await listPage(w, "performer")).count, await rowsOf(w, "Bea")], [91, [["Bea", 1]]]);
  }));

  it("do not take the lists from an app that reads them", withClock(T0, async () => {
    const w = await installed({ stashdb: many(30) });
    await w.h.kv.put(`directory/new/performer/${Date.now().toString(36)}000-1-bad`, JSON.stringify([{ id: 5, name: "Bea" }]));
    assert.equal((await listPage(w, "performer")).count, 30);
    await after(w, HOUR);
    assert.deepEqual([(await listPage(w, "performer")).count, await directoryTask.wanted(w.h, Date.now())], [30, null]);
  }));
});

describe("a table Ether lost a file of", () => {
  it("does not keep the page of a Performer, a Studio or a Tag from opening", withClock(T0, async () => {
    for (const [kind, one] of [["Performer", id(301)], ["Studio", id(100_007)], ["Tag", id(200_004)]] as const) {
      const w = await installed({ stashdb: many(40) });
      const { now } = await readTables(w.h, kind.toLowerCase() as "performer");
      for (const ref of blobsOf(now!.head)) await w.h.cache.delete(ref);
      restartInstanceForTest(w.h);
      const field = `find${kind}`;
      const opened = (await stashGraphQL(w, `Find${kind}`, `query Find${kind}($id: ID!) { ${field}(id: $id) { id scene_count } }`, { id: one }))[field] as { scene_count: number };
      assert.equal(opened.scene_count, kind === "Performer" ? 1 : 40);
    }
  }));
});

describe("the lists of an install whose index was there before them", () => {
  it("have everybody the index has, with their names and as they open", withClock(T0, async () => {
    const [theo, mole] = [theirPerson(3, "Theo Mole"), site(31, "Mole Films")];
    const w = await installed({ stashdb: many(130), theporndb: { performers: [theo], sites: [mole], scenes: [from(2, theo, mole)] } });
    for (const key of [...(await w.h.kv.list("directory/")), ...(await w.h.kv.list("theporndb/names/"))]) await w.h.kv.delete(key);
    restartInstanceForTest(w.h);
    await w.work(60);
    await after(w, HOUR);
    await after(w, HOUR);
    assert.deepEqual([(await listPage(w, "performer")).count, await rowsOf(w, "Theo")], [131, [["Theo Mole", 1]]]);
    const [studio] = (await listPage(w, "studio", { q: "Mole" })).rows;
    assert.deepEqual([studio!.name, studio!.id], ["Mole Films", `tpdb-${mole.uuid}`]);
    const opened = (await stashGraphQL(w, "FindStudio", "query FindStudio($id: ID!) { findStudio(id: $id) { id name scene_count } }", { id: studio!.id })).findStudio as { scene_count: number } | null;
    assert.equal(opened?.scene_count, 1);
  }));

  for (const failing of [null, "stashdb.org", "javstash.org", "theporndb.net"]) {
    it(`have within minutes whom ${failing ? `the other sources have while ${failing} fails` : "all three sources have"}, each asked of once`, withClock(T0, async () => {
      const [people, mole] = [Array.from({ length: 120 }, (_, i) => theirPerson(10 + i, `Theo ${i}`)), site(31, "Mole Films")];
      const w = await installed({
        stashdb: many(120), javstash: Array.from({ length: 120 }, (_, i) => theirs(i + 1, { performers: [credit(1000 + i, `Person ${i}`, { birth_date: null })] })),
        theporndb: { performers: people, sites: [mole], scenes: people.map((person, i) => from(10 + i, person, mole)) },
      });
      for (const key of [...(await w.h.kv.list("directory/")), ...(await w.h.kv.list("theporndb/names/"))]) await w.h.kv.delete(key);
      restartInstanceForTest(w.h);
      const http = (w.h as unknown as { http: { fetch(request: HostFetchRequest): Promise<HostFetchResponse> } }).http;
      const real = http.fetch.bind(http);
      const asked: Record<string, number> = {};
      http.fetch = async (request) => {
        const site = new URL(request.url).host;
        if (String(request.body).includes("PerformersById")) asked[site] = (asked[site] ?? 0) + 1;
        return failing && site.endsWith(failing) ? { status: 500, headers: {}, body: "{}" } : real(request);
      };
      const until = Date.now() + 5 * 60_000;
      await w.workUntil(() => Date.now() >= until);
      const listed: Record<string, number> = { "Filler": 0, "Person": 0, "Theo": 0 };
      for (const name of Object.keys(listed)) listed[name] = (await listPage(w, "performer", { q: name })).count;
      assert.deepEqual(listed, { Filler: failing === "stashdb.org" ? 0 : 120, Person: failing === "javstash.org" ? 0 : 120, Theo: failing === "theporndb.net" ? 0 : 120 });
      const [studio] = (await listPage(w, "studio", { q: "Mole" })).rows;
      assert.equal(studio!.id, failing === "theporndb.net" ? "Mole Films" : `tpdb-${mole.uuid}`);
      for (const [site, times] of Object.entries(asked)) assert.ok(times <= 3, `${site} asked ${times} times for 120 of 50 a request`);
    }));
  }
});

describe("asking the sources of whom the lists have", () => {
  /** An index of StashDB's and JAVStash's from before the lists, who is in it counted, and how often each was asked of Performers since. */
  const unnamed = async (n: number) => {
    const w = await installed({ stashdb: many(n), javstash: Array.from({ length: n }, (_, i) => theirs(i + 1, { performers: [credit(1000 + i, `Person ${i}`, { birth_date: null })] })) });
    for (const key of await w.h.kv.list("directory/")) await w.h.kv.delete(key);
    restartInstanceForTest(w.h);
    while (((await readTables(w.h, "performer")).now?.asks ?? 0) === 0) await directoryTask.step(w.h, Date.now(), null);
    const http = (w.h as unknown as { http: { fetch(request: HostFetchRequest): Promise<HostFetchResponse> } }).http;
    const real = http.fetch.bind(http);
    const asked: { site: string; at: number }[] = [];
    http.fetch = async (request) => {
      if (String(request.body).includes("PerformersById")) asked.push({ site: new URL(request.url).host, at: Date.now() });
      return real(request);
    };
    return Object.assign(w, { asked, stepUntil: (until: () => boolean) => stepsUntil(w.h, until) });
  };
  /** Steps the lists' work alone, so many times at most, until this; how many times it was. `between`: before each. */
  const stepsUntil = async (h: MemoryHost, until: () => boolean, between: (i: number) => void = () => undefined): Promise<number> => {
    let i = 0;
    for (; i < 400 && !until(); i++) {
      between(i);
      mock.timers.setTime(Date.now() + Math.max(100, (await directoryTask.step(h, Date.now(), null)).continueInMs ?? 60_000));
    }
    return i;
  };
  /** As a source's record is while its walk goes on. */
  const walksOn = async (h: MemoryHost, source: "stashdb" | "javstash") => {
    const key = source === "stashdb" ? "scene-index/filled" : "javstash/index/state";
    const whole = (await h.kv.get(key))!;
    const state = JSON.parse(whole) as Record<string, object>;
    const { caughtUp, ...walking } = (source === "stashdb" ? state.stashdb! : state) as { caughtUp?: true };
    assert.ok(caughtUp);
    await h.kv.put(key, JSON.stringify(source === "stashdb" ? { ...state, stashdb: walking } : walking));
    return () => h.kv.put(key, whole);
  };

  it("asks a source whose walk goes on now and then, another at once with time for the walk between, and all at their pace once it is over", withClock(T0, async () => {
    const w = await unnamed(400);
    const itIsOver = await walksOn(w.h, "javstash");
    const begun = Date.now();
    await w.stepUntil(() => Date.now() >= begun + 60_000);
    const at = (site: string) => w.asked.filter((one) => one.site === site).map((one) => one.at);
    const between = (times: number[]) => Math.min(...times.slice(1).map((time, i) => time - times[i]!));
    const [own, others] = [at("javstash.org"), at("stashdb.org")];
    assert.ok(own.length >= 3 && between(own) >= 10_000, `JAVStash asked ${own.length} times in a minute, ${between(own)} ms apart`);
    assert.ok(others.length === 8 && others.at(-1)! - begun < 30_000 && between(others) >= 1_000, `StashDB asked ${others.length} times in ${others.at(-1)! - begun} ms, ${between(others)} ms apart`);
    await itIsOver();
    const over = Date.now();
    await w.stepUntil(() => at("javstash.org").length === 8);
    assert.ok(Date.now() - over < 30_000, `${Date.now() - over} ms for the rest`);
    assert.equal((await listPage(w, "performer", { q: "Person" })).count, 400);
  }));

  it("asks a source whose walk goes on no more often where each call is on another instance", withClock(T0, async () => {
    const w = await unnamed(400);
    await walksOn(w.h, "javstash");
    const begun = Date.now();
    await stepsUntil(w.h, () => Date.now() >= begun + 60_000, () => restartInstanceForTest(w.h));
    const own = w.asked.filter((one) => one.site === "javstash.org");
    assert.ok(own.length >= 3 && own.length <= 6, `asked ${own.length} times in a minute`);
  }));

  // A name that several sources have is asked of the first of them, whichever has a turn at the moment: what the others say of it ends the asking.
  const NAMES = 350;
  const each = <T,>(of: (i: number) => T): T[] => Array.from({ length: NAMES }, (_, i) => of(i));
  for (const [kind, first, walks] of [["tag", "stashdb", true], ["studio", "stashdb", true], ["tag", "stashdb", false], ["studio", "javstash", false], ["studio", "javstash", true]] as const) {
    it(`has the other names of every ${kind} ${first} has too${walks ? ", while its Scenes come in" : ""}`, withClock(T0, async () => {
      const named = (i: number) => `${kind === "tag" ? "Lantern" : "Pier House"} ${i}`;
      const w = await installed({
        stashdb: first === "stashdb" ? each((i) => ({ ...onStashDb(i + 1, []), ...(kind === "tag" ? { tags: [{ id: id(5000 + i), name: named(i) }] } : { studio: { id: id(5000 + i), name: named(i), parent: null } as never }) })) : many(3),
        javstash: each((i) => theirs(i + 1, kind === "tag" ? { tags: [tag(5000 + i, named(i))] } : { studio: maker(5000 + i, named(i)) })),
        ...(first === "javstash" ? { theporndb: { performers: [theirPerson(1, "Theo")], sites: each((i) => site(100 + i, named(i))), scenes: each((i) => from(100 + i, theirPerson(1, "Theo"), site(100 + i, named(i)))) } } : {}),
      });
      for (const key of await w.h.kv.list("directory/")) await w.h.kv.delete(key);
      restartInstanceForTest(w.h);
      const db = first === "stashdb" ? w.stashdb : w.db;
      for (const method of ["tagsNamed", "studiosNamed"] as const) {
        const real = db[method].bind(db);
        db[method] = (async (names: string[]) => (await real(names)).map((one) => one && { ...one, aliases: [`Also ${one.name}`] })) as never;
      }
      if (walks) await walksOn(w.h, first);
      const begun = Date.now();
      const steps = await stepsUntil(w.h, () => Date.now() >= begun + 10 * 60_000);
      assert.equal((await listPage(w, kind, { q: "Also" })).count, NAMES);
      assert.ok(steps < 200, `${steps} steps in ten minutes`);
    }));
  }

  it("reads each note once", withClock(T0, async () => {
    const w = await unnamed(400);
    const get = w.h.kv.get.bind(w.h.kv);
    const reads = new Map<string, number>();
    w.h.kv.get = async (key) => {
      if (key.startsWith("directory/new/performer/")) reads.set(key, (reads.get(key) ?? 0) + 1);
      return get(key);
    };
    await w.stepUntil(() => w.asked.length === 4);
    assert.ok(reads.size > 0);
    assert.equal(Math.max(...reads.values()), 1);
  }));

  it("reads each file of the tables once however many steps it takes, and notes each answer once", withClock(T0, async () => {
    const w = await unnamed(220);
    const { cache } = w.h;
    const open = cache.open.bind(cache);
    const reads = new Map<string, number>();
    cache.open = (async (...given: Parameters<typeof open>) => {
      reads.set(String(given[0]), (reads.get(String(given[0])) ?? 0) + 1);
      return open(...given);
    }) as typeof open;
    const noted: Facts[] = [];
    const keep = w.h.kv.put.bind(w.h.kv);
    w.h.kv.put = async (key, value) => {
      if (key.startsWith("directory/new/performer/")) noted.push(...(JSON.parse(value) as Facts[]));
      return keep(key, value);
    };
    const files = blobsOf((await readTables(w.h, "performer")).now!.head);
    await w.stepUntil(() => w.asked.length === 10);
    assert.equal(w.asked.length, 10, "220 of each source, 50 a request");
    for (const file of files) assert.ok((reads.get(String(file)) ?? 0) <= 1, `${file} read ${reads.get(String(file))} times`);
    assert.equal(noted.length, 440);
    assert.equal(new Set(noted.map((one) => one.id)).size, 440);
  }));

  it("makes the ids of those it asks for alone, of many there are to ask for", withClock(T0, async () => {
    // Making each one's id took Ether's engine half a second for 26,222, eight times a step.
    const w = await unnamed(900);
    await w.stepUntil(() => w.asked.length === 2);
    const made = mock.method(Table.prototype, "idOf");
    await w.stepUntil(() => w.asked.length === 4).finally(() => made.mock.restore());
    assert.ok(made.mock.callCount() < 900, `${made.mock.callCount()} ids made for two requests of 50, of 1,800 to ask for`);
  }));
});

describe("what the lists cost", () => {
  it("a first import writes little more than they come to", withClock(T0, async () => {
    const h = new MemoryHost({ sources: {} });
    const put = h.cache.put.bind(h.cache);
    let written = 0;
    h.cache.put = (async (...given: Parameters<typeof put>) => {
      const body = given[2] as { body?: string; bodyBase64?: string };
      written += body.body?.length ?? (body.bodyBase64!.length * 3) / 4;
      return put(...given);
    }) as typeof put;
    const PEOPLE = 60_000;
    const tellOf = async (i: number) => {
      const facts: Facts[] = Array.from({ length: 500 }, (_, j) => ({ id: (Math.imul(i + j + 1, 0x9e3779b1) >>> 0).toString(16).padStart(8, "0") + id(1).slice(8), name: `Name ${((i + j) * 31) % PEOPLE}`, seen: true }));
      await keepNotes(h, "performer", facts);
    };
    for (let i = 0; i < PEOPLE - 12_000; i += 500) {
      await tellOf(i);
      await workAll(h);
    }
    // Many at once, as Background work was late: a step takes some of them.
    for (let i = PEOPLE - 12_000; i < PEOPLE; i += 500) await tellOf(i);
    assert.match((await directoryTask.step(h, Date.now(), null)).progress!, /beside the list/);
    assert.equal(new Listed(h, "performer", await rowsFor(h, "performer")).find("all", {}).count, PEOPLE, "with those still to be put in");
    await workAll(h);
    const listed = new Listed(h, "performer", await rowsFor(h, "performer"));
    assert.equal(listed.find("all", {}).count, PEOPLE);
    const size = Object.values(listed.rows.table.head.files).reduce((n, f) => n + f.size, 0);
    assert.ok(written < 14 * size, `${(written / size).toFixed(1)} times as much`);
  }));

  it("a page of Scenes nothing of them, on an instance that has just begun", withClock(T0, async () => {
    const w = await installed({ stashdb: many(60) });
    const list = w.h.kv.list.bind(w.h.kv);
    let read = 0;
    w.h.kv.list = ((prefix: string) => {
      if (prefix.startsWith("directory/new/")) read++;
      return list(prefix);
    }) as typeof list;
    await stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { count scenes { id title } } }", { filter: { page: 1, per_page: 40, sort: "date", direction: "DESC" } });
    assert.equal(read, 0);
  }));

  it("a page of Scenes somebody waits for no look at the lists where the index has them as they are, and a note of who is new once they are kept", withClock(T0, async () => {
    const scenes = Array.from({ length: 60 }, (_, i) => theirs(i + 1, { performers: [credit(1000 + i, `Person ${i}`)] }));
    const w = await installed({ javstash: scenes });
    const get = w.h.kv.get.bind(w.h.kv);
    let looks = 0;
    w.h.kv.get = (key: string) => {
      if (key === "directory/performer") looks++;
      return get(key);
    };
    const before = await notesOf(w.h, "performer");
    const page = (n: number) => stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { count scenes { id title } } }", { filter: { page: n, per_page: 20, sort: "date", direction: "DESC" } });
    await page(1);
    assert.deepEqual([w.held().length, looks], [20, 0]);
    // Since the walk one has come to be credited.
    w.db.scenes = w.db.scenes.map((s, i) => (i === 23 ? { ...s, performers: [...s.performers, credit(2000, "Robin Vale")] } : s));
    await page(2);
    mock.timers.setTime(Date.now() + 1_000);
    await w.work();
    const news = (await notesOf(w.h, "performer")).filter((key) => !before.includes(key));
    assert.deepEqual((await readNotes(w.h, news)).map((facts) => facts.name), ["Robin Vale"]);
    assert.deepEqual(await rowsOf(w, "Robin Vale"), [["Robin Vale", 1]]);
  }));

  it("an instance that has just begun no look at what was told a while ago", withClock(T0, async () => {
    const w = await installed({ javstash: Array.from({ length: 100 }, (_, i) => theirs(i + 1, { performers: Array.from({ length: 10 }, (_, k) => credit(1000 + 10 * i + k, `Person ${10 * i + k}`)) })) });
    const facts = (from: number, n: number): Facts[] => Array.from({ length: n }, (_, i) => ({ id: javs(3000 + from + i), name: `Told ${from + i}`, seen: true }));
    await keepNotes(w.h, "performer", facts(0, 20));
    const isInTable = async () => {
      const { now } = await readTables(w.h, "performer");
      const within = new Set([...(now!.notes ?? []), ...(now!.beside?.notes ?? [])]);
      return (await notesOf(w.h, "performer")).every((key) => within.has(key));
    };
    await after(w, 15 * 60_000);
    assert.equal(await isInTable(), false, "a few are soon read");
    await keepNotes(w.h, "performer", facts(20, 40));
    await workAll(w.h);
    assert.equal(await isInTable(), false, "more may come");
    await after(w, 15 * 60_000);
    assert.equal(await isInTable(), true);
    // While somebody browses on there is always one just told.
    await keepNotes(w.h, "performer", facts(60, 50));
    await after(w, 8 * 60_000);
    await keepNotes(w.h, "performer", facts(110, 5));
    await after(w, 4 * 60_000);
    assert.equal(await isInTable(), true, "nor does it wait for them to be done");
  }));

  it("a page of JAVStash's one request, whichever page is opened first", withClock(T0, async () => {
    const w = await installed({ javstash: Array.from({ length: 130 }, (_, i) => theirs(i + 1, { performers: [credit(1000 + i, `Person ${String(i).padStart(3, "0")}`, { birth_date: null })] })) });
    for (const page of [3, 1]) {
      const { length } = w.at;
      const { rows } = await listPage(w, "performer", { sort: "name", page, per_page: 40 });
      assert.deepEqual([rows.length, w.at.length - length], [40, 1], `page ${page}`);
    }
  }));
});

describe("a source that is asked no more", () => {
  it("has nobody in the lists from the next look on, however many it had", withClock(T0, async () => {
    const people = Array.from({ length: 2_000 }, (_, i) => theirPerson(10 + i, `Theo ${i}`));
    const mole = site(31, "Mole Films");
    const w = await installed({ stashdb: many(5), theporndb: { performers: people, sites: [mole], scenes: people.map((p, i) => from(10 + i, p, mole)) } });
    assert.equal((await listPage(w, "performer")).count, 2_005);
    w.settings["integration.theporndb.enabled"] = false;
    const put = w.h.kv.put.bind(w.h.kv);
    let looks = 0;
    w.h.kv.put = ((key: string, value: string) => {
      if (key.startsWith("directory/")) looks++;
      return put(key, value);
    }) as typeof put;
    for (const [filter, wanted] of [[{}, 5], [{ sort: "name", direction: "DESC" }, 5], [{ q: "Theo" }, 0]] as const) {
      const page = await listPage(w, "performer", filter);
      assert.deepEqual([page.count, namesIn(page).filter((name) => name.startsWith("Theo"))], [wanted, []], JSON.stringify(filter));
      // Each time rows are left out it is noted: the 2,000 are not gone through some hundreds at a time.
      assert.ok(looks <= 4, `${looks} looks`);
      looks = 0;
    }
  }));
});
