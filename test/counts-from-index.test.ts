// The Scene counts of Studios, Performers and Tags from the Scene index, and their lists in order of
// them (docs/scene-index/spec.md; ticket #225): a number is what the row's page lists, whether Ether
// holds the Scenes or not, and the order takes any number of rows. Driven as StashFlow and Kodi do.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { upsertScenes } from "../src/catalogue/scene-writes.ts";
import { COUNTING_KEY } from "../src/directory/count.ts";
import { readTables } from "../src/directory/state.ts";
import { blobsOf } from "../src/directory/table.ts";
import { directoryTask } from "../src/directory/task.ts";
import { namesListed } from "../src/stash/directory.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { QUEUE } from "../src/work/chooser.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { stashGraphQL, thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import { TAG_IDS_KEY } from "../src/stash/tag-ids.ts";
import { writePair } from "../src/theporndb/performer-pair-store.ts";
import { rememberThePornDBNames } from "../src/theporndb/names.ts";
import { noteStudioTwin } from "../src/theporndb/stashdb-lists.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const studioId = (n: number) => uuid(100_000 + n);
const personId = (n: number) => uuid(200_000 + n);
const tagId = (n: number) => uuid(300_000 + n);
const three = (n: number) => String(n).padStart(3, "0");

const studioOf = (n: number, name = `Studio ${three(n)}`, parent: StashScene["studio"] = null) => ({ id: studioId(n), name, parent }) as StashScene["studio"];
const person = (n: number, gender = "FEMALE", name = `Person ${three(n)}`) =>
  ({ as: null, performer: { id: personId(n), name, disambiguation: null, gender, deleted: false, merged_into_id: null, aliases: [], birth_date: "1990-01-01" } }) as unknown as StashScene["performers"][number];
const tagOf = (n: number, name = `Tag ${three(n)}`) => ({ id: tagId(n), name });

let made = 0;
const scene = (over: Partial<StashScene> = {}): StashScene => {
  const n = ++made;
  return { ...FakeStashDB.scene(n, T0 - 400 * DAY), id: uuid(n), title: `Scene ${n}`, release_date: "2025-06-01", duration: 1800, ...over };
};
/** A Scene as the index has one Ether holds. */
const held = (s: StashScene) => ({ scene: s, fields: { ...sceneToItem(s, false, { keep: [], drop: [], list: [] }).fields, held: "yes" } });
const times = (n: number, over: () => Partial<StashScene>) => Array.from({ length: n }, () => scene(over()));

const FILLED = JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 1, total: 1, caughtUp: true } });

/** An install whose index holds all of StashDB's Scenes and whose Ether holds none. */
async function install(scenes: StashScene[], { settings = {}, filled = true }: { settings?: Record<string, unknown>; filled?: boolean } = {}) {
  const db = new FakeStashDB();
  db.scenes = scenes;
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  const set: Record<string, unknown> = { hintProviders: false, recentDays: 0, ...settings };
  (h as unknown as { settings: unknown }).settings = { get: () => set };
  const wire = stashdbFetch(db);
  const asked: string[] = [];
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    asked.push(/^query (\w+)/.exec((JSON.parse(request.body ?? "{}") as { query: string }).query)?.[1] ?? "");
    return wire(request);
  });
  await sceneIndex(h).put("stashdb", scenes);
  if (filled) await h.kv.put(INDEX_FILLING_KEY, FILLED);
  return { h, db, set, asked };
}
type World = { h: MemoryHost };

interface Row {
  id: string;
  name: string;
  scene_count: number;
}
const FIELDS = { studio: ["FindStudios", "findStudios", "studios", "studio_filter", "StudioFilterType"], performer: ["FindPerformers", "findPerformers", "performers", "performer_filter", "PerformerFilterType"], tag: ["FindTags", "findTags", "tags", "tag_filter", "TagFilterType"] } as const;
type Kind = keyof typeof FIELDS;
async function list(w: World, kind: Kind, filter: Record<string, unknown> = {}, criteria: Record<string, unknown> = {}, viewer = "12") {
  const [op, field, rows, arg, type] = FIELDS[kind];
  const query = `query ${op}($filter: FindFilterType, $${arg}: ${type}) { ${field}(filter: $filter, ${arg}: $${arg}) { count ${rows} { id name scene_count } } }`;
  const got = (await stashGraphQL(w, op, query, { filter: { page: 1, per_page: 40, ...filter }, [arg]: criteria }, viewer))[field] as Record<string, unknown>;
  return { count: got.count as number, rows: got[rows] as Row[] };
}
const numbers = async (w: World, kind: Kind, filter: Record<string, unknown> = {}, criteria: Record<string, unknown> = {}, viewer?: string) =>
  Object.fromEntries((await list(w, kind, filter, criteria, viewer)).rows.map((r) => [r.name, r.scene_count]));
/** The list scrolled as StashFlow does, to its first page that is not full. */
async function scroll(w: World, kind: Kind, filter: Record<string, unknown>, criteria: Record<string, unknown> = {}) {
  const rows: Row[] = [];
  for (let page = 1; page < 200; page++) {
    const got = await list(w, kind, { ...filter, page }, criteria);
    rows.push(...got.rows);
    if (got.rows.length < 40) return { rows, count: got.count };
    mock.timers.setTime(Date.now() + 1000);
  }
  throw new Error("the list never ends");
}
const MOST = { sort: "scenes_count", direction: "DESC" };
const FEWEST = { sort: "scenes_count", direction: "ASC" };
/** Background work's steps of the lists, until it has none to do: how many it counted. */
async function countAll(w: World) {
  let counted = 0;
  for (let steps = 0; (await directoryTask.wanted(w.h, Date.now())) !== null; steps++) {
    if ((await directoryTask.step(w.h, Date.now(), Date.now)).progress.startsWith("Counted")) counted++;
    if (steps > 60) throw new Error("they are never counted");
  }
  return counted;
}
/** Whether the numbers go down, or up, all the way. */
const inOrder = (rows: Row[], fewest: boolean) => rows.every((r, i) => i === 0 || (fewest ? rows[i - 1]!.scene_count <= r.scene_count : rows[i - 1]!.scene_count >= r.scene_count));

describe("a Scene count from the Scene index", () => {
  it("is of every Scene, held or not, and a Studio's of its sub-studios' too", withClock(T0, async () => {
    const network = studioOf(1, "Harbour");
    const w = await install([
      ...times(3, () => ({ studio: network, performers: [person(1)], tags: [tagOf(1)] })),
      ...times(4, () => ({ studio: studioOf(2, "Harbour Deep", { id: studioId(1), name: "Harbour" } as never), performers: [person(1), person(2)], tags: [tagOf(1), tagOf(2)] })),
    ]);
    assert.deepEqual(await numbers(w, "studio"), { Harbour: 7, "Harbour Deep": 4 });
    assert.deepEqual(await numbers(w, "performer"), { "Person 001": 7, "Person 002": 4 });
    assert.deepEqual(await numbers(w, "tag"), { "Tag 001": 7, "Tag 002": 4 });
    const one = (await stashGraphQL(w, "FindStudio", "query FindStudio($id: ID!) { findStudio(id: $id) { id scene_count } }", { id: studioId(1) })).findStudio as Row;
    assert.equal(one.scene_count, 7, "on its own page");
  }));

  it("leaves out what What to import does, a future date and a hidden Scene, and has a Scene the Viewer touched", withClock(T0, async () => {
    const studio = studioOf(1);
    const gone = scene({ studio, tags: [tagOf(2, "Unwanted")] });
    const hidden = scene({ studio });
    const w = await install([...times(3, () => ({ studio })), ...times(2, () => ({ studio, tags: [tagOf(2, "Unwanted")] })), gone, scene({ studio, release_date: "2027-03-01" }), hidden], { settings: { excludeTags: ["Unwanted"] } });
    assert.deepEqual(await numbers(w, "studio"), { "Studio 001": 4 });
    await stashGraphQL(w, "SceneAddPlay", "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", { id: gone.id });
    assert.deepEqual(await numbers(w, "studio"), { "Studio 001": 5 }, "touched");
    assert.deepEqual(await numbers(w, "studio", {}, {}, "13"), { "Studio 001": 4 }, "by one Viewer only");
    const item = sceneToItem(hidden, false, { keep: [], drop: [], list: [] });
    await sceneIndex(w.h).put("stashdb", [{ scene: hidden, fields: { ...item.fields, localFile: "no" } }]);
    restartInstanceForTest(w.h);
    assert.deepEqual(await numbers(w, "studio"), { "Studio 001": 4 }, "one hidden");
  }));

  it("has a ThePornDB twin's Scenes", withClock(T0, async () => {
    const w = await install(times(3, () => ({ studio: studioOf(1, "Harbour") })));
    const twin = `tpdb-${tpdbUuid(1, 1)}`;
    await rememberThePornDBNames(w.h, [["studio", twin, "Harbour!"]]);
    await noteStudioTwin(w.h.kv, studioId(1), twin);
    const theirs = Array.from({ length: 3 }, (_, i) => scene({ id: `tpdb-${tpdbUuid(i, 3)}`, studio: { id: twin, name: "Harbour!", parent: null } as never }));
    await sceneIndex(w.h).put("theporndb", [...theirs.slice(0, 2).map(held), theirs[2]!]);
    await countAll(w);
    // Without ThePornDB's key a Scene of its that Ether does not hold could not be shown, so it is not counted.
    assert.deepEqual(await numbers(w, "studio"), { Harbour: 5 });
    assert.deepEqual((await list(w, "studio", MOST)).rows.map((r) => [r.name, r.scene_count]), [["Harbour", 5]]);
  }));

  it("leaves out a Performer and a Tag of none, and keeps Kodi's page to those with Scenes", withClock(T0, async () => {
    const w = await install([...times(2, () => ({ studio: studioOf(1), performers: [person(1)], tags: [tagOf(1)] })), scene({ studio: studioOf(2), performers: [person(2)], tags: [tagOf(2, "Unwanted")] })], { settings: { excludeTags: ["Unwanted"] } });
    assert.deepEqual(await numbers(w, "performer"), { "Person 001": 2 });
    assert.deepEqual(await numbers(w, "tag"), { "Tag 001": 2 });
    assert.deepEqual(await numbers(w, "studio"), { "Studio 001": 2 });
    assert.deepEqual(await numbers(w, "studio", {}, { scene_count: { value: 0, modifier: "GREATER_THAN" } }), { "Studio 001": 2 });
  }));

  it("counts what the index has while its walks go on", withClock(T0, async () => {
    const w = await install(times(3, () => ({ studio: studioOf(1), performers: [person(1)] })), { filled: false });
    assert.deepEqual(await numbers(w, "studio"), { "Studio 001": 3 });
    await upsertScenes(w.h, [sceneToItem(scene(), false, { keep: [], drop: [], list: [] })]);
    await countAll(w);
    assert.equal((await readTables(w.h, "studio")).now?.counted, undefined, "none are counted before what is held is in");
  }));
});

/** `n` Studios, Performers and Tags, number `i` with `1 + i % 7` Scenes. */
const crowd = (n: number) => Array.from({ length: n }, (_, i) => i + 1).flatMap((i) => times(1 + (i % 7), () => ({ studio: studioOf(i), performers: [person(i, i % 3 === 0 ? "MALE" : "FEMALE")], tags: [tagOf(i)] })));

describe("a list by number of Scenes", () => {
  for (const kind of ["studio", "performer", "tag"] as const) {
    it(`has all of 700 ${kind}s both ways, each once`, withClock(T0, async () => {
      const w = await install(crowd(700));
      await countAll(w);
      for (const filter of [MOST, FEWEST]) {
        const { rows, count } = await scroll(w, kind, filter);
        assert.equal(count, 700);
        assert.equal(new Set(rows.map((r) => r.id)).size, 700);
        assert.ok(inOrder(rows, filter === FEWEST));
      }
    }));
  }

  it("reads each page of a scroll in one request of StashDB", withClock(T0, async () => {
    const w = await install(crowd(300));
    await countAll(w);
    for (let page = 1; page <= 6; page++) {
      w.asked.length = 0;
      await list(w, "studio", { ...MOST, page });
      assert.deepEqual(w.asked, ["Named"], `page ${page}`);
    }
  }));

  it("takes a search of more than 500, and a number of Scenes", withClock(T0, async () => {
    const w = await install(crowd(700));
    await countAll(w);
    const found = await scroll(w, "studio", { ...MOST, q: "studio" });
    assert.equal(found.rows.length, 700);
    assert.ok(inOrder(found.rows, false));
    const five = { scene_count: { value: 5, modifier: "GREATER_THAN" } };
    for (const q of [undefined, "studio"]) {
      const { rows, count } = await scroll(w, "studio", { ...FEWEST, ...(q ? { q } : {}) }, five);
      assert.equal(count, 200);
      assert.equal(rows.length, 200);
      assert.ok(rows.every((r) => r.scene_count > 5) && inOrder(rows, true));
    }
  }));

  it("takes a Performer's paired ids and a renamed Tag as one row", withClock(T0, async () => {
    const other = `tpdb-${tpdbUuid(5, 2)}`;
    const w = await install([
      ...times(2, () => ({ performers: [person(1)], tags: [tagOf(1, "New name")] })),
      ...times(3, () => ({ performers: [person(2)], tags: [tagOf(2)] })),
    ]);
    await writePair(w.h.kv, other, person(1).performer, T0);
    await sceneIndex(w.h).put("theporndb", Array.from({ length: 2 }, (_, i) => scene({ id: `tpdb-${tpdbUuid(i, 3)}`, performers: [{ as: null, performer: { ...person(1).performer, id: other } } as never], tags: [tagOf(1, "Old name")] })).map(held));
    await w.h.kv.put(TAG_IDS_KEY, JSON.stringify({ "New name": tagId(1), "Old name": [null, T0, tagId(1)] }));
    await countAll(w);
    assert.deepEqual((await list(w, "performer", MOST)).rows.map((r) => [r.name, r.scene_count]), [["Person 001", 4], ["Person 002", 3]]);
    assert.deepEqual((await list(w, "tag", MOST)).rows.map((r) => [r.name, r.scene_count]), [["New name", 4], ["Tag 002", 3]]);
  }));

  it("goes through every row for a search of more than can be read whole", withClock(T0, async () => {
    const w = await install([...Array.from({ length: 2100 }, (_, i) => scene({ tags: [tagOf(i + 1)] })), ...times(3, () => ({ tags: [tagOf(9999, "Tag best")] })), ...times(5, () => ({ tags: [tagOf(9998, "Other")] }))]);
    await countAll(w);
    const { rows } = await list(w, "tag", { ...MOST, q: "tag" });
    assert.deepEqual([rows.length, rows[0]!.name, rows[0]!.scene_count], [40, "Tag best", 3]);
    assert.ok(!rows.some((r) => r.name === "Other"));
  }));

  it("lists the genders shown alone", withClock(T0, async () => {
    const w = await install(crowd(300), { settings: { listGenders: ["MALE", "TRANSGENDER_MALE"] } });
    await countAll(w);
    const { rows } = await scroll(w, "performer", MOST);
    assert.equal(rows.length, 100);
    assert.ok(inOrder(rows, false));
  }));

  it("is one order through a scroll, though Scenes come in meanwhile", withClock(T0, async () => {
    const w = await install(crowd(100));
    await countAll(w);
    const first = await list(w, "tag", MOST);
    const more = times(20, () => ({ tags: [tagOf(700, "Newcomer")] }));
    mock.timers.setTime(Date.now() + 1000);
    w.db.scenes.push(...more);
    await sceneIndex(w.h).put("stashdb", more);
    mock.timers.setTime(Date.now() + 5 * 60_000);
    await countAll(w);
    const second = await list(w, "tag", { ...MOST, page: 2 });
    const third = await list(w, "tag", { ...MOST, page: 3 });
    assert.equal(new Set([...first.rows, ...second.rows, ...third.rows].map((r) => r.id)).size, 100);
    // A day after it was made the next one is.
    mock.timers.setTime(T0 + DAY + 60_000);
    assert.equal(await countAll(w), 1, "the one used");
    assert.equal((await list(w, "tag", MOST)).rows[0]!.name, "Newcomer");
  }));

  it("is one order through a scroll, though What to import changes meanwhile, and the new one through the next", withClock(T0, async () => {
    const w = await install(crowd(100));
    await countAll(w);
    const before = await scroll(w, "tag", MOST);
    mock.timers.setTime(Date.now() + 11 * 60_000);
    const first = await list(w, "tag", MOST);
    w.set.minMinutes = 1;
    restartInstanceForTest(w.h);
    // The rows in another order: the last Tag has the most Scenes now.
    const more = times(300, () => ({ tags: [{ id: before.rows.at(-1)!.id, name: before.rows.at(-1)!.name }] }));
    w.db.scenes.push(...more);
    await sceneIndex(w.h).put("stashdb", more);
    mock.timers.setTime(Date.now() + 20_000);
    assert.ok((await countAll(w)) >= 1);
    const rest = [await list(w, "tag", { ...MOST, page: 2 }), await list(w, "tag", { ...MOST, page: 3 })];
    assert.deepEqual([first, ...rest].flatMap((p) => p.rows.map((r) => r.id)), before.rows.map((r) => r.id));
    const next = await scroll(w, "tag", MOST);
    assert.equal(next.rows[0]!.id, before.rows.at(-1)!.id);
    assert.equal(new Set(next.rows.map((r) => r.id)).size, 100);
  }));

  it("is made a share of the values at a time, all of one state of the index", withClock(T0, async () => {
    const w = await install(crowd(100));
    // Each look at the clock takes 0.4 s, so a call has time for a few shares only.
    let now = Date.now();
    const clock = mock.method(Date, "now", () => (now += 400));
    let steps = 0;
    let isPut = false;
    try {
      while ((await directoryTask.wanted(w.h, now)) !== null) {
        await directoryTask.step(w.h, now, Date.now);
        steps++;
        if (!isPut && (await w.h.kv.get(COUNTING_KEY))?.includes('"kind":"studio"')) {
          isPut = true;
          await sceneIndex(w.h).put("stashdb", times(9, () => ({ studio: studioOf(1), tags: [tagOf(1), tagOf(700, "Newcomer")] })));
        }
        assert.ok(steps < 300, "it ends");
      }
    } finally {
      clock.mock.restore();
    }
    assert.ok(steps > 8, `${steps} steps`);
    assert.equal(await w.h.kv.get(COUNTING_KEY), null);
    const { rows, count } = await scroll(w, "studio", FEWEST);
    assert.deepEqual([count, new Set(rows.map((r) => r.id)).size], [100, 100]);
    assert.equal(rows.findIndex((r) => r.id === studioId(1)) < 40, true, "in its place of the state it was begun on");
  }));

  it("shows a row's own number, though its place is of when the order was made", withClock(T0, async () => {
    const w = await install([...times(3, () => ({ tags: [tagOf(1)] })), ...times(2, () => ({ tags: [tagOf(2)] }))]);
    await countAll(w);
    await sceneIndex(w.h).put("stashdb", times(4, () => ({ tags: [tagOf(2)] })));
    assert.deepEqual((await list(w, "tag", MOST)).rows.map((r) => [r.name, r.scene_count]), [["Tag 001", 3], ["Tag 002", 6]]);
  }));

  it("is not needed for an answer: before the first is made, Ether's own order stands", withClock(T0, async () => {
    const w = await install(crowd(100));
    for (const kind of ["studio", "performer", "tag"] as const) assert.equal((await list(w, kind, MOST)).rows.length, 40, kind);
    assert.equal((await readTables(w.h, "tag")).now, null, "and a request makes none");
  }));

  /** A few Scenes more, as the sync brings them in. */
  const oneMore = async (w: World) => sceneIndex(w.h).put("stashdb", times(1, () => ({ tags: [tagOf(1)] })));
  /** The orders made each hour for so many days, some Scenes coming in each hour. */
  const madeIn = async (w: World, days: number, each: (hour: number) => Promise<unknown> = async () => undefined) => {
    let orders = 0;
    for (let hour = 0; hour < days * 24; hour++) {
      mock.timers.setTime(Date.now() + 3_600_000);
      await each(hour);
      if (hour % 6 === 0) await oneMore(w);
      orders += await countAll(w);
    }
    return orders;
  };

  it("is made soon after an install, and not again while nobody sorts by it", withClock(T0, async () => {
    const w = await install(crowd(100));
    assert.equal(await countAll(w), 3);
    assert.equal(await madeIn(w, 10), 0);
    // The one there was answers the first use, and is then made again; the other two are not.
    assert.equal((await list(w, "tag", MOST)).rows.length, 40);
    mock.timers.setTime(Date.now() + 3_600_000);
    assert.equal(await countAll(w), 1);
  }));

  it("is made once a day while someone sorts by it, for a week after the last time", withClock(T0, async () => {
    const w = await install(crowd(100));
    await countAll(w);
    assert.equal(await madeIn(w, 3, async (hour) => hour % 2 === 0 && list(w, "tag", MOST)), 3, "used all day");
    assert.equal(await madeIn(w, 20), 6, "the days after");
  }));

  it("is not made again while the index stands still", withClock(T0, async () => {
    const w = await install(crowd(100));
    await countAll(w);
    for (let day = 0; day < 5; day++) {
      await list(w, "tag", MOST);
      mock.timers.setTime(Date.now() + DAY);
      assert.equal(await countAll(w), 0, `day ${day}`);
    }
  }));

  it("is made again while a walk goes on when the index has grown by half, and once the walk ends", withClock(T0, async () => {
    const w = await install(times(100, () => ({ tags: [tagOf(1)] })), { filled: false });
    const walk = (over: object) => w.h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: "c", tail: [], walked: 1, total: 9, ...over } }));
    await walk({});
    // The Performers and Studios as well, whom no list has yet: the index may have some nobody told of.
    assert.equal(await countAll(w), 3);
    const made: number[] = [];
    for (let at = 110; at <= 400; at += 10) {
      await sceneIndex(w.h).put("stashdb", times(10, () => ({ tags: [tagOf(1)] })));
      mock.timers.setTime(Date.now() + 20 * 60_000);
      if ((await countAll(w)) > 0) made.push(at);
    }
    assert.deepEqual(made, [150, 230, 350]);
    await walk({ cursor: null, caughtUp: true });
    assert.equal(await countAll(w), 3, "what came since the last");
    assert.equal(await countAll(w), 0);
  }));

  it("gives a search its names without being used by it", withClock(T0, async () => {
    const w = await install(crowd(100));
    await countAll(w);
    assert.equal((await namesListed(w.h, "tag")).length, 100);
    assert.equal(await madeIn(w, 21, () => namesListed(w.h, "tag")), 0);
  }));

  it("takes turns with a source's walk, after the sync and what a Viewer waits for", withClock(T0, async () => {
    const w = await install(crowd(100));
    assert.equal(await directoryTask.wanted(w.h, Date.now()), QUEUE);
  }));

  it("stops, and is still answered, when Ether keeps no blob", withClock(T0, async () => {
    const w = await install(crowd(50));
    w.h.cache!.put = () => {
      throw new Error("no room");
    };
    const step = await directoryTask.step(w.h, Date.now(), undefined);
    assert.deepEqual([step.done, "failed" in step && step.failed], [true, true]);
    assert.equal((await scroll(w, "tag", MOST)).rows.length, 50);
  }));

  it("is made again when Ether's cache lost it", withClock(T0, async () => {
    const w = await install(crowd(100));
    await countAll(w);
    await w.h.cache!.delete(blobsOf((await readTables(w.h, "tag")).now!.head)[0]!);
    restartInstanceForTest(w.h);
    assert.equal((await list(w, "tag", MOST)).rows.length, 40, "answered meanwhile");
    assert.equal(await countAll(w), 1);
    assert.equal((await list(w, "tag", MOST)).count, 100);

    // Long after, when no note tells of them: they are found in the index, and named by StashDB.
    for (const key of await w.h.kv.list("directory/new/")) await w.h.kv.delete(key);
    await w.h.cache!.delete(blobsOf((await readTables(w.h, "performer")).now!.head)[0]!);
    restartInstanceForTest(w.h);
    assert.equal((await list(w, "performer", MOST)).rows.length, 40, "StashDB's own list meanwhile");
    await countAll(w);
    const again = await list(w, "performer", MOST);
    assert.deepEqual([again.count, again.rows[0]!.scene_count, again.rows.every((r) => r.name.startsWith("Person"))], [100, 7, true]);
  }));

  it("takes what only StashDB can check, of more than 2,000 Performers too", withClock(T0, async () => {
    const w = await install(Array.from({ length: 2001 }, (_, i) => scene({ performers: [person(i + 1)] })));
    await countAll(w);
    const studios = { studios: { value: [studioId(1)], modifier: "INCLUDES" } };
    const { rows, count } = await list(w, "performer", MOST, studios);
    assert.deepEqual([rows.length, count], [40, 2001]);
  }));

  it("follows What to import on the next look", withClock(T0, async () => {
    const w = await install([...times(5, () => ({ tags: [tagOf(1), tagOf(2, "Unwanted")] })), ...times(3, () => ({ tags: [tagOf(3)] })), scene({ tags: [tagOf(1)] })]);
    await countAll(w);
    assert.deepEqual((await list(w, "tag", MOST)).rows.map((r) => r.scene_count), [6, 5, 3]);
    w.set.excludeTags = ["Unwanted"];
    mock.timers.setTime(Date.now() + 60_000);
    restartInstanceForTest(w.h);
    assert.ok((await countAll(w)) >= 1);
    assert.deepEqual((await list(w, "tag", MOST)).rows.map((r) => [r.name, r.scene_count]), [["Tag 003", 3], ["Tag 001", 1]]);
  }));
});

describe("a number and the list it opens", () => {
  it("are the same, whatever What to import, a touch, a date or a sub-studio does", withClock(T0, async () => {
    let seed = 7;
    const chance = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), Math.floor(seed / 65536) % n);
    const some = (of: number, one: number) => Array.from({ length: of }, (_, i) => i + 1).filter(() => chance(one) === 0);
    const scenes = Array.from({ length: 300 }, () => {
      const n = 1 + chance(6);
      return scene({
        release_date: chance(12) === 0 ? "2027-02-02" : `20${10 + chance(16)}-05-05`,
        studio: studioOf(n, undefined, n > 1 && n < 4 ? ({ id: studioId(1), name: "Studio 001" } as never) : null),
        performers: some(5, 3).map((p) => person(p, p % 2 ? "FEMALE" : "MALE")),
        tags: some(4, 2).map((t) => tagOf(t)),
      });
    });
    const w = await install(scenes, { settings: { excludeTags: ["Tag 004"], importFromYear: 2014 } });
    for (const s of scenes.slice(0, 25)) await stashGraphQL(w, "SceneAddPlay", "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", { id: s.id });
    let checked = 0;
    for (const [kind, criterion] of [["studio", "studios"], ["performer", "performers"], ["tag", "tags"]] as const) {
      for (const row of (await list(w, kind)).rows) {
        const query = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id } } }";
        const opened = (await stashGraphQL(w, "FindScenes", query, { filter: { page: 1, per_page: 40, sort: "date", direction: "DESC" }, scene_filter: { [criterion]: { value: [row.id], modifier: "INCLUDES" } } })).findScenes as { count: number };
        assert.equal(row.scene_count, opened.count, row.name);
        checked++;
      }
    }
    assert.ok(checked >= 14, `${checked} rows`);
  }));
});

describe("with ThePornDB alone", () => {
  const tpdb = (n: number, kind: number) => `tpdb-${tpdbUuid(n, kind)}`;
  async function alone() {
    const w = thePornDBInstall(new FakeThePornDB(() => Date.now()));
    w.tpdb.sites = [1, 2, 3].map((n) => ({ uuid: tpdbUuid(n, 1), id: n, parent_id: null, network_id: null, name: `Site ${n}`, short_name: `s${n}`, url: `https://s${n}.com`, logo: null }));
    w.tpdb.performers = [1, 2, 3].map((n) => ({ id: tpdbUuid(n, 2), _id: n, name: `Woman ${n}`, disambiguation: null, aliases: [], image: null, extras: { gender: "Female", birthday: null } }));
    w.tpdb.tags = [1, 2].map((n) => ({ id: n, uuid: tpdbUuid(n, 4), name: `Kind ${n}` }));
    const scenes = [1, 2, 2, 3, 3, 3].map((n, i) => scene({
      id: tpdb(i + 1, 3),
      studio: { id: tpdb(n, 1), name: `Site ${n}`, parent: null } as never,
      performers: [{ as: null, performer: { ...person(n, "FEMALE", `Woman ${n}`).performer, id: tpdb(n, 2) } } as never],
      tags: [{ id: tpdb(n === 3 ? 1 : 2, 4), name: `Kind ${n === 3 ? 1 : 2}` }],
    }));
    w.tpdb.scenes = [1, 2, 2, 3, 3, 3].map((n, i) => ({ ...tpdbScene(i + 1, "2025-06-01"), id: tpdbUuid(i + 1, 3), site: w.tpdb.sites[n - 1]!, performers: [w.tpdb.performers[n - 1]!], tags: [w.tpdb.tags[n === 3 ? 0 : 1]!] }) as (typeof w.tpdb.scenes)[number]);
    await sceneIndex(w.h).put("theporndb", scenes);
    await w.h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in" }));
    return w;
  }

  it("shows the counts", withClock(T0, async () => {
    const w = await alone();
    assert.deepEqual(await numbers(w, "studio"), { "Site 1": 1, "Site 2": 2, "Site 3": 3 });
    assert.deepEqual(await numbers(w, "performer"), { "Woman 1": 1, "Woman 2": 2, "Woman 3": 3 });
    assert.deepEqual(await numbers(w, "tag"), { "Kind 1": 3, "Kind 2": 3 });
  }));

  it("sorts by them both ways, the names nothing here gave asked of ThePornDB in one request", withClock(T0, async () => {
    const w = await alone();
    await rememberThePornDBNames(w.h, [["studio", tpdb(1, 1), "Site 1"], ["performer", tpdb(1, 2), "Woman 1"]]);
    await countAll(w);
    w.tpdb.received.length = 0;
    assert.deepEqual((await list(w, "studio", MOST)).rows.map((r) => r.name), ["Site 3", "Site 2", "Site 1"]);
    assert.equal(w.tpdb.received.length, 1, "the two sites of no name");
    assert.deepEqual((await list(w, "studio", FEWEST)).rows.map((r) => r.name), ["Site 1", "Site 2", "Site 3"]);
    assert.equal(w.tpdb.received.length, 1, "and remembered");
    w.tpdb.received.length = 0;
    assert.deepEqual((await list(w, "performer", MOST)).rows.map((r) => [r.name, r.scene_count]), [["Woman 3", 3], ["Woman 2", 2], ["Woman 1", 1]]);
    assert.deepEqual((await list(w, "tag", MOST)).rows.map((r) => [r.name, r.scene_count]), [["Kind 1", 3], ["Kind 2", 3]]);
    assert.deepEqual((await list(w, "studio", { ...MOST, q: "site 2" })).rows.map((r) => r.name), ["Site 2"]);
    assert.deepEqual((await list(w, "studio", MOST, { scene_count: { value: 1, modifier: "GREATER_THAN" } })).rows.map((r) => r.name), ["Site 3", "Site 2"]);
  }));
});
