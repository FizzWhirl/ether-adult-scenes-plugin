// How the lists of Performers, Studios and Tags stay true between two counts (docs/scene-index/spec.md, "The lists"): who is new, linked, Merged,
// left without a table, or of a source that is asked no more.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { tell } from "../src/directory/collect.ts";
import { Listed } from "../src/directory/find.ts";
import { keepNotes, readTables, rowsFor } from "../src/directory/state.ts";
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
type Install = JavStashInstall & { stashdb: FakeStashDB };
/** An install whose lists are made and counted. */
async function installed({ stashdb: scenes, javstash, theporndb }: Sources): Promise<Install> {
  const stashdb = new FakeStashDB();
  stashdb.scenes = scenes ?? [];
  const w = javStashInstall(javstash ?? [], { ...(scenes ? { stashdb } : {}), ...(theporndb ? { theporndb: Object.assign(new FakeThePornDB(() => Date.now()), theporndb) } : {}) });
  if (!javstash) w.h.secrets.delete(JAVSTASH_KEY_SECRET);
  await w.work();
  mock.timers.setTime(Date.now() + 2 * 60_000);
  restartInstanceForTest(w.h);
  return Object.assign(w, { stashdb });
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

  it("a page of a hundred of JAVStash's one request, whichever page is opened first", withClock(T0, async () => {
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
