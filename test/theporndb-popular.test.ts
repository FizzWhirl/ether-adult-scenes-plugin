// Popular on ThePornDB (`src/theporndb/popular.ts`): its Scenes of the last weeks by how many people have a file, in the Trending
// Group, alone and beside StashDB's and JAVStash's trending Scenes. Driven as Ether drives the plugin, over the sites' fakes;
// ThePornDB's answers a 429 to more requests than it takes.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { queueTrending, TRENDING_PREWARM } from "../src/playback/prewarm.ts";
import { readQueue } from "../src/playback/prewarm-queue.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, isThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { thePornDBIndexFilled, workIdle } from "../src/testing/work.ts";
import type { TpdbScene, TpdbSite } from "../src/theporndb/client.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";

const T0 = Date.parse("2026-12-28T10:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The day so many days before T0's. */
const ago = (days: number) => new Date(T0 - days * DAY).toISOString().slice(0, 10);
/** A day is read at 8 days old, and in the list until it is 21. */
const [NEWEST, OLDEST] = [8, 21];

const site = (id: number, name: string, under: TpdbSite | null = null): TpdbSite => ({ uuid: tpdbUuid(id, 1), id, name, url: null, parent_id: under?.id ?? null, network_id: under?.id ?? null, ...(under ? { parent: under, network: under } : {}) });
const studio = site(1, "Harbour Studio");
const clips = site(2, "ClipPier");
const creator = site(3, "ClipPier: Ada", clips);

/** Files, each by those who submitted it: `[[1, 2], [3]]` is two files, three people. */
const files = (...by: number[][]) => by.flatMap((users, i) => ["oshash", "phash"].map((type) => ({ hash: `${type}${i}`, type, duration: 1800, submissions: users.length, users })));
/** So many people, one file. */
const people = (n: number) => files(Array.from({ length: n }, (_, i) => i + 1));
const scene = (n: number, date: string, hashes: TpdbScene["hashes"] = [], more: Partial<TpdbScene> = {}): TpdbScene => ({ ...tpdbScene(n, date, T0 - 60 * DAY), title: `Quay ${n}`, site: studio, duration: 1800, hashes, ...more });
/** `count` Scenes of a day nobody has a file of, from number `from` on. */
const nobodys = (count: number, from: number, date: string) => Array.from({ length: count }, (_, i) => scene(from + i, date));

const LAMP = { id: "5b0c2b1e-0000-4000-8000-0000000000bb", name: "Harbour Studio", parent: null };
const stashId = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ours = (n: number): StashScene => ({ ...FakeStashDB.scene(n, T0 - 400 * DAY), id: stashId(n), title: `Lamp ${n}`, release_date: ago(n - 500), duration: 1800 }) as StashScene;

/** The Scenes 501 to 503 are StashDB's trending ones, and 601 to 603 JAVStash's. */
async function install(scenes: TpdbScene[], { keys = ["theporndb"], settings = {}, newIndex = false, stashScenes = [501, 502, 503].map(ours) }: { keys?: string[]; settings?: Record<string, unknown>; newIndex?: boolean; stashScenes?: StashScene[] } = {}) {
  const tpdb = new FakeThePornDB(() => Date.now());
  Object.assign(tpdb, { scenes, sites: [studio, clips, creator] });
  const db = new FakeStashDB();
  db.scenes = stashScenes;
  const jav = new FakeJavStash([601, 602, 603].map((n) => ({ ...ours(n), title: `Pier ${n}`, release_date: ago(n - 600) })));
  for (const [of, list] of [[db, [501, 502, 503]], [jav.db, [601, 602, 603]]] as const) Object.assign(of, { trending: async () => list.flatMap((n) => of.scenes.find((s) => s.id === stashId(n)) ?? []) });
  const h = new MemoryHost({ sources: {} });
  const KEYS: Record<string, [string, string]> = { theporndb: [THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN], stashdb: [API_KEY_SECRET, "key"], javstash: [JAVSTASH_KEY_SECRET, FakeJavStash.KEY] };
  const set: Record<string, unknown> = { recentDays: 0, theporndbRecentDays: 0, prepareAhead: false, ...settings };
  (h as unknown as { settings: unknown }).settings = { get: () => set };
  const wire = stashdbFetch(db);
  (h as unknown as { http: unknown }).http = httpOf((r: HostFetchRequest) => (isThePornDB(r.url) ? tpdb.fetch(r) : jav.owns(r) ? jav.fetch(r) : wire(r)));
  await sceneIndex(h).put("stashdb", stashScenes);
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 3, total: 3, caughtUp: true }, upkept: { at: Date.now(), rows: 0 } }));
  if (!newIndex) await thePornDBIndexFilled(h, { platforms: [clips] });
  const w = {
    h, tpdb, db, settings: set,
    save: (source: string) => void h.secrets.set(...KEYS[source]!),
    remove: (source: string) => void h.secrets.delete(KEYS[source]![0]),
    work: (calls?: number) => runBackgroundWork(w, calls),
    later: (ms: number) => mock.timers.setTime(Date.now() + ms),
  };
  keys.forEach(w.save);
  return w;
}
type Install = Awaited<ReturnType<typeof install>>;

/** Background work for this long, begun again each quarter of an hour as its schedule does. */
async function work(w: Install, ms: number, calls?: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await w.work(calls);
    if (!(await workIdle(w.h))) continue;
    w.later(15 * 60_000);
  }
}

/** A list's Scenes by number: ThePornDB's as they are, the others' from 500 on. */
const number = (id: string) => (id.startsWith("tpdb-") ? parseInt(id.slice(-12), 16) : Number(id.slice(-12)));
async function find(w: Install, filter: Record<string, unknown>, scene_filter: Record<string, unknown> = {}): Promise<number[]> {
  const query = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id } } }";
  return ((await stashGraphQL(w, "FindScenes", query, { filter: { page: 1, per_page: 40, ...filter }, scene_filter })).findScenes as { scenes: { id: string }[] }).scenes.map((s) => number(s.id));
}
const inGroup = (w: Install) => find(w, {}, { groups: { value: ["trending"], modifier: "INCLUDES", depth: 0 } });
const byWord = (w: Install) => find(w, { q: "trending" });
async function group(w: Install): Promise<{ name: string; synopsis: string; scene_count: number } | undefined> {
  const { groups } = (await stashGraphQL(w, "FindGroups", "query FindGroups($filter: FindFilterType) { findGroups(filter: $filter) { count groups { id name synopsis scene_count } } }", { filter: {} })).findGroups as { groups: { id: string; name: string; synopsis: string; scene_count: number }[] };
  return groups.find((g) => g.id === "trending");
}
async function savedFilter(w: Install): Promise<string | undefined> {
  const list = (await stashGraphQL(w, "FindSavedFiltersByMode", "query FindSavedFiltersByMode($mode: FilterMode) { findSavedFilters(mode: $mode) { id name } }", { mode: "SCENES" })).findSavedFilters as { id: string; name: string }[];
  return list.find((f) => f.id === "trending")?.name;
}

/** The pages of single days asked of ThePornDB, "day/page", and when. */
const pagesAsked = (w: Install) =>
  w.tpdb.received.flatMap((r, i) => {
    const { pathname, searchParams: q } = new URL(r.url);
    return pathname === "/scenes" && q.has("date") && !q.has("date_operation") ? [{ page: `${q.get("date")}/${q.get("page")}`, at: w.tpdb.receivedAt[i]! }] : [];
  });
const each = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const FEW = [scene(1, ago(8), people(2)), scene(2, ago(9), people(5)), scene(3, ago(10), people(3)), scene(4, ago(8))];

describe("Popular on ThePornDB, in the Trending Group", () => {
  it("is by people, then by files, then the newest, of the days 8 to 21 days old", withClock(T0, async () => {
    const w = await install([
      scene(1, ago(9), files([1], [2])),
      scene(2, ago(15), files([1, 2, 3], [3, 4], [1])),
      scene(3, ago(8), files([1, 2])),
      scene(4, ago(12), files([1, 2])),
      scene(5, ago(8), files([1], [1], [1])),
      scene(6, ago(8)),
      scene(7, ago(NEWEST - 1), people(9)),
      scene(8, ago(OLDEST + 1), people(9)),
      scene(9, ago(OLDEST), people(7)),
    ]);
    await w.work();
    // Two people by two files come before two by one; one person with three files is one person.
    assert.deepEqual(await inGroup(w), [9, 2, 1, 3, 4, 5]);
  }));

  it("is there with ThePornDB alone, and says what it is", withClock(T0, async () => {
    const w = await install(FEW);
    await w.work();
    assert.deepEqual([await inGroup(w), await byWord(w), await find(w, { sort: "trending" })], [[2, 3, 1], [2, 3, 1], [2, 3, 1]]);
    const { name, synopsis, scene_count } = (await group(w))!;
    assert.deepEqual([name, synopsis, scene_count], ["Popular on ThePornDB", "The Scenes that most people on ThePornDB have a file of, counted about a week after each came out.", 3]);
    assert.equal(await savedFilter(w), "Popular on ThePornDB");
  }));

  it("takes turns with the others' trending Scenes, with any set of keys", withClock(T0, async () => {
    const cases: [string[], number[], string][] = [
      [["theporndb", "stashdb"], [501, 2, 502, 3, 503, 1], "StashDB"],
      [["theporndb", "javstash"], [601, 2, 602, 3, 603, 1], "JAVStash"],
      [["theporndb", "stashdb", "javstash"], [501, 601, 2, 502, 602, 3, 503, 603, 1], "StashDB and JAVStash"],
    ];
    for (const [keys, want, names] of cases) {
      const w = await install(FEW, { keys });
      await work(w, HOUR);
      assert.deepEqual([await inGroup(w), await byWord(w)], [want, want], names);
      const { name, synopsis } = (await group(w))!;
      assert.deepEqual([name, await savedFilter(w)], ["Trending", "Trending"]);
      assert.equal(synopsis, `What is trending on ${names} this week, most trending first, in turn with the Scenes that most people on ThePornDB have a file of.`);
    }
  }));

  it("leaves with the token or the card, and is there again with it, nothing asked anew", withClock(T0, async () => {
    const w = await install(FEW, { keys: ["theporndb", "stashdb"] });
    await work(w, HOUR);
    const asked = pagesAsked(w).length;
    const without = async () => assert.deepEqual([await inGroup(w), (await group(w))!.name], [[501, 502, 503], "Trending on StashDB"]);
    w.remove("theporndb");
    await work(w, HOUR);
    await without();
    w.save("theporndb");
    assert.deepEqual(await inGroup(w), [501, 2, 502, 3, 503, 1]);
    w.settings["integration.theporndb.enabled"] = false;
    await work(w, HOUR);
    await without();
    w.settings["integration.theporndb.enabled"] = true;
    await work(w, HOUR);
    assert.deepEqual(await inGroup(w), [501, 2, 502, 3, 503, 1]);
    assert.equal(pagesAsked(w).length, asked);
    w.remove("theporndb");
    w.remove("stashdb");
    assert.equal(await group(w), undefined);
  }));

  it("has no creator's Scene, and none that What to import leaves out", withClock(T0, async () => {
    const outdoors = { id: 71, uuid: tpdbUuid(71, 4), name: "Outdoors" };
    const ada = { id: tpdbUuid(1000, 3), _id: 1000, name: "Ada Lane" };
    const w = await install([...FEW, scene(11, ago(8), people(9), { site: creator }), scene(12, ago(8), people(9), { site: site(4, "Ada Lane"), performers: [ada] }), scene(13, ago(8), people(9), { tags: [outdoors] })], { settings: { excludeTags: ["Outdoors"] } });
    await w.work();
    assert.deepEqual(await inGroup(w), [2, 3, 1]);
    w.settings.excludeTags = [];
    assert.deepEqual(await inGroup(w), [13, 2, 3, 1], "at once, when it is let in");
  }));

  it("tells of one with a Performer under 18, nobody having a file of it, for the same title of another source", withClock(T0, async () => {
    const guest = { id: tpdbUuid(1001, 3), _id: 1001, name: "Guest", parent: { id: tpdbUuid(1001, 2), _id: 1001, name: "Guest", disambiguation: null, aliases: [], extras: { gender: "Female", birthday: "2015-01-01" } } } as TpdbScene["performers"][number];
    const w = await install([...FEW, scene(14, ago(9), [], { performers: [guest] }), scene(15, ago(9), people(9), { performers: [guest] })]);
    await w.work();
    assert.deepEqual(await inGroup(w), [2, 3, 1]);
    assert.deepEqual([...(await (await sceneIndex(w.h).at()).leftOutByAge([1, 14, 15].map((n) => `tpdb-${tpdbUuid(n)}`))).keys()].sort(), [14, 15].map((n) => `tpdb-${tpdbUuid(n)}`));
  }));

  const both = scene(21, ago(9), people(8), { title: "Late Ferry", performers: [{ id: tpdbUuid(1000, 3), _id: 1000, name: "Ada Lane" }] });
  const twin = { ...ours(504), title: "Late Ferry", release_date: ago(9), studio: LAMP, performers: [{ as: null, performer: { id: "sp-ada", name: "Ada Lane", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [] } }] } as StashScene;

  it("lists one Merged into StashDB's as that Scene", withClock(T0, async () => {
    const w = await install([...FEW, both], { stashScenes: [twin] });
    await w.work();
    assert.deepEqual(await inGroup(w), [21, 2, 3, 1]);
    w.save("stashdb");
    await work(w, 2 * DAY);
    const found = (await stashGraphQL(w, "FindScene", "query FindScene($id: ID) { findScene(id: $id) { id } }", { id: `tpdb-${both.id}` })).findScene as { id: string };
    assert.equal(number(found.id), 504, "it is Merged");
    assert.deepEqual(await inGroup(w), [504, 2, 3, 1]);
    w.remove("stashdb");
    assert.deepEqual(await inGroup(w), [504, 2, 3, 1]);
  }));

  it("lists a Scene StashDB has too as StashDB's, in its place, and once", withClock(T0, async () => {
    const w = await install([...FEW, both], { keys: ["theporndb", "stashdb"], stashScenes: [...[501, 502, 503].map(ours), twin] });
    await work(w, HOUR);
    assert.deepEqual(await inGroup(w), [501, 504, 502, 2, 503, 3, 1]);
    w.later(60_000);
    await w.work();
    w.remove("stashdb");
    assert.deepEqual(await inGroup(w), [504, 2, 3, 1], "one Ether holds by now, with StashDB not asked");
    const unseen = await install([...FEW, both], { keys: ["theporndb", "stashdb"], stashScenes: [twin] });
    await work(unseen, HOUR);
    unseen.remove("stashdb");
    assert.deepEqual(await inGroup(unseen), [21, 2, 3, 1], "ThePornDB's own when Ether does not");
  }));
});

describe("The days counted", () => {
  /** Three pages a day, the last of a day with its one Scene somebody has. */
  const days = (from: number, to: number) => each(from, to).flatMap((d) => [...nobodys(60, d * 100, ago(d)), scene(d * 100 + 60, ago(d), people(30 - d))]);

  it("are read once each: fourteen on first use, the newest first, then one a day", withClock(T0, async () => {
    const w = await install(days(1, OLDEST));
    await w.work();
    assert.deepEqual(pagesAsked(w).map((p) => p.page), each(NEWEST, OLDEST).flatMap((d) => [1, 2, 3].map((p) => `${ago(d)}/${p}`)));
    assert.deepEqual(await inGroup(w), each(NEWEST, OLDEST).map((d) => d * 100 + 60));
    for (const next of [7, 6]) {
      const { length } = pagesAsked(w);
      // More people since: a day keeps the count it had.
      w.tpdb.scenes.find((s) => s._id === 2060)!.hashes = people(99);
      await work(w, DAY);
      assert.deepEqual(pagesAsked(w).slice(length).map((p) => p.page), [1, 2, 3].map((p) => `${ago(next)}/${p}`));
      assert.deepEqual(await inGroup(w), each(next, next + 13).map((d) => d * 100 + 60), "the oldest day leaves as one comes");
    }
    assert.equal(w.tpdb.tooMany, 0);
  }));

  it("go on where they were after a restart", withClock(T0, async () => {
    const w = await install(days(NEWEST, OLDEST));
    while (pagesAsked(w).length < 5) await w.work(1);
    restartInstanceForTest(w.h);
    await w.work();
    const asked = pagesAsked(w).map((p) => p.page);
    assert.equal(new Set(asked).size, asked.length, "no page twice");
    assert.deepEqual(await inGroup(w), each(NEWEST, OLDEST).map((d) => d * 100 + 60));
  }));

  it("go on past a page ThePornDB fails on, which is asked for again a day later", withClock(T0, async () => {
    const w = await install([...nobodys(24, 1, ago(8)), scene(25, ago(8), people(2)), scene(26, ago(8), people(6)), ...nobodys(24, 27, ago(8)), scene(51, ago(8), people(3)), scene(52, ago(9), people(4))]);
    w.tpdb.broken = (url) => (url.pathname === "/scenes" && url.searchParams.get("date") === ago(8) && url.searchParams.get("page") === "2" ? 500 : null);
    await work(w, HOUR);
    assert.deepEqual(await inGroup(w), [52, 51, 25]);
    w.tpdb.broken = null;
    await work(w, DAY + HOUR);
    assert.deepEqual(await inGroup(w), [26, 52, 51, 25]);
  }));

  it("go on past a day ThePornDB fails on whole, and past an outage", withClock(T0, async () => {
    const w = await install(FEW);
    w.tpdb.broken = (url) => (url.searchParams.get("date") === ago(9) ? 500 : null);
    await work(w, HOUR);
    assert.deepEqual(await inGroup(w), [3, 1]);
    w.tpdb.broken = null;
    await work(w, DAY + HOUR);
    assert.deepEqual(await inGroup(w), [2, 3, 1]);
    const down = await install(FEW);
    down.tpdb.down = "connection refused";
    await work(down, HOUR);
    assert.deepEqual(await inGroup(down), []);
    down.tpdb.down = null;
    await work(down, HOUR);
    assert.deepEqual(await inGroup(down), [2, 3, 1]);
  }));

  it("wait while ThePornDB rests or refuses the token, the list as it was", withClock(T0, async () => {
    const w = await install([...FEW, scene(5, ago(7), people(9))]);
    await w.work();
    assert.deepEqual(await inGroup(w), [2, 3, 1]);
    w.later(DAY);
    w.tpdb.refuseAll = true;
    await work(w, HOUR);
    assert.ok(pagesAsked(w).filter((p) => p.at > T0 + DAY).length <= 8, "it rests longer each time");
    assert.deepEqual(await inGroup(w), [2, 3, 1]);
    w.tpdb.refuseAll = false;
    await work(w, 2 * HOUR);
    assert.deepEqual(await inGroup(w), [5, 2, 3, 1]);
    await w.work();
    w.h.secrets.set(THEPORNDB_KEY_SECRET, "wrong");
    w.later(DAY);
    const { length } = w.tpdb.received;
    await work(w, HOUR);
    assert.ok(w.tpdb.received.length - length <= 8);
    assert.deepEqual(await inGroup(w), [5, 2, 3, 1]);
  }));
});

describe("A new install", () => {
  /** So many lists that the walk goes on for hours, a request each. */
  const manySites = (w: Install) => void (w.tpdb.sites = [studio, ...each(100, 6_099).map((n) => site(n, `Quay ${n}`))]);
  const month = () => each(0, 30).flatMap((d) => [...nobodys(30, d * 100, ago(d)), scene(d * 100 + 60, ago(d), d < 4 ? [] : people(40 - d))]);

  it("counts the days as its import reads them, with no request more", withClock(T0, async () => {
    const w = await install(month(), { newIndex: true, settings: { theporndbRecentDays: 30 } });
    manySites(w);
    let first: string[] = [];
    while (first.length === 0) {
      await w.work(5);
      if ((await inGroup(w)).length > 0) first = pagesAsked(w).map((p) => p.page);
    }
    assert.equal(first.at(-1)! >= `${ago(NEWEST + 2)}/1`, true, `there once the first of its days is read: ${first.at(-1)}`);
    await work(w, HOUR, 20);
    const asked = pagesAsked(w).map((p) => p.page).sort();
    assert.deepEqual(asked, each(1, 30).flatMap((d) => [1, 2].map((p) => `${ago(d)}/${p}`)).sort());
    assert.deepEqual(await inGroup(w), each(NEWEST, OLDEST).map((d) => d * 100 + 60));
  }));

  it("asks itself for the days that the import does not", withClock(T0, async () => {
    const w = await install(month(), { newIndex: true, settings: { theporndbRecentDays: 10 } });
    manySites(w);
    await work(w, 4 * HOUR, 20);
    const asked = pagesAsked(w).map((p) => p.page);
    assert.equal(new Set(asked).size, asked.length);
    const listed = await inGroup(w);
    assert.ok(listed.length >= 5, `three of the import's, and one an hour: ${listed}`);
    assert.deepEqual(listed, each(NEWEST, NEWEST + listed.length - 1).map((d) => d * 100 + 60));
  }));

  it("leaves the walk most of ThePornDB's turns: a day an hour while that goes on", withClock(T0, async () => {
    const w = await install(month(), { newIndex: true });
    manySites(w);
    await work(w, 2.5 * HOUR, 20);
    const [mine, all] = [pagesAsked(w).length, w.tpdb.received.length];
    assert.ok(mine >= 4 && mine <= 6, `two or three days of two pages: ${mine}`);
    assert.ok(all >= 2_000, `the walk goes on: ${all}`);
    assert.deepEqual((await inGroup(w)).slice(0, 2), [860, 960]);
  }));
});

describe("While a day is read", () => {
  it("a Viewer's search goes at once", withClock(T0, async () => {
    const w = await install([...nobodys(2_000, 1_000, ago(8)), { ...scene(1, ago(300)), title: "Night Ferry" }], { newIndex: true });
    while (pagesAsked(w).length < 5) await w.work(1);
    const asked = Date.now();
    assert.deepEqual(await find(w, { q: "Night Ferry" }), [1]);
    assert.ok(Date.now() - asked <= 6_000, `${Date.now() - asked} ms`);
    await w.work(50);
    assert.equal(w.tpdb.tooMany, 0);
  }));

  it("ThePornDB's changes are read as they fall due", withClock(T0, async () => {
    const w = await install(nobodys(6_000, 1_000, ago(8)));
    await thePornDBIndexFilled(w.h, { platforms: [clips], changedFrom: T0 - 50 * 60_000 });
    const changes = () => w.tpdb.received.flatMap((r, i) => (new URL(r.url).pathname === "/changes/scenes" ? [w.tpdb.receivedAt[i]!] : []));
    await w.work();
    const after = pagesAsked(w).filter((p) => p.at > changes()[0]!).length;
    assert.ok(after >= 20, `the day was being read: ${after}`);
    assert.ok(changes()[0]! - T0 <= 11.5 * 60_000, `due after 10 minutes: ${(changes()[0]! - T0) / 60_000}`);
    assert.equal(w.tpdb.tooMany, 0);
  }));
});

describe("What is Prepared ahead", () => {
  it("is still ten a day in all", withClock(T0, async () => {
    const many = each(1, 30).map((n) => scene(n, ago(8), people(40 - n)));
    for (const [keys, want] of [[["theporndb"], each(1, 10)], [["theporndb", "stashdb"], [501, 1, 502, 2, 503, 3, 4, 5, 6, 7]]] as const) {
      const w = await install(many, { keys: [...keys] });
      await work(w, HOUR);
      assert.equal(await queueTrending(w.h, Date.now()), TRENDING_PREWARM);
      assert.deepEqual((await readQueue(w.h.kv)).ids.map(number), want);
    }
  }));
});
