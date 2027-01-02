// The Scene index filled and kept in step (#228; docs/scene-index/spec.md, "Filling it"): what is
// held in Ether, StashDB's walk, and the sync after it. Driven as Ether drives it, a step a call, over
// the StashDB fake, whose list moves under the walk as StashDB's does.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { readFilters } from "../src/catalogue/filters.ts";
import { markedHeld } from "../src/catalogue/index-held.ts";
import { noteCall } from "../src/call-kind.ts";
import { INDEX_FILLING_KEY, noteMissed, readIndexFilling } from "../src/catalogue/index-filling.ts";
import { stashDbToAsk } from "../src/catalogue/source-asked.ts";
import { ENABLED_SETTING } from "../src/catalogue/integration.ts";
import { indexStep, sceneIndexTask } from "../src/catalogue/index-task.ts";
import { DISK_FULL, KEPT_FOR_OTHERS, NO_ROOM, whyNotSaved } from "../src/catalogue/index-keeping.ts";
import { askForImport, syncWanted } from "../src/catalogue/job.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { keepStashDbScenes } from "../src/catalogue/keep-stashdb.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { HELD } from "../src/index/marks.ts";
import { indexStashDbScenes } from "../src/catalogue/index-writes.ts";
import { deleteScenes, upsertScenes } from "../src/catalogue/scene-writes.ts";
import { rewriteHeld, writeScene } from "../src/catalogue/write-scenes.ts";
import type { KindBrowseQuery } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { localSceneItem } from "../src/local/scenes.ts";
import { LocalFileStore, type LocalFileRecord } from "../src/local/store.ts";
import { statusPage } from "../src/status/page.ts";
import { StashDBError, type StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { stashDbKeyRemoved } from "../src/theporndb/key-removed.ts";
import { FakeStashDB, iso } from "../src/testing/fake-stashdb.ts";
import { anotherInstance } from "../src/testing/instances.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { withClock } from "../src/testing/theporndb-install.ts";
import { arriveSlowly } from "../src/testing/slow-pages.ts";
import { QUEUE, UPKEEP } from "../src/work/chooser.ts";
import { WORK_JOB, workSchedule } from "../src/work/job.ts";
import { panelTitles } from "./status-helpers.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Whose turn it is to change the index (`index/part-list.ts`). */
const WRITING = "scene-index/writing";
const GRAPHQL = "/ether/v1/frontend/stash/graphql";
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const localId = `local-${"a".repeat(32)}`;

/** Scene `n`, released `n` days before T0. */
const scene = (n: number, more: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 4000 * DAY), id: uuid(n), release_date: new Date(T0 - n * DAY).toISOString().slice(0, 10), duration: 1800, ...more,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => scene(i + 1));
const ids = (scenes: StashScene[]) => scenes.map((s) => s.id);
const credit = (id: string, gender: string, name = `Person ${id}`) =>
  ({ as: null, performer: { id, name, disambiguation: null, gender, deleted: false, merged_into_id: null, aliases: [], birth_date: "1990-01-01" } }) as unknown as StashScene["performers"][number];

/** An install with a StashDB of these Scenes, of which Ether takes pages of `pageMost` at most. */
function install(scenes: StashScene[], { settings = { recentDays: 5 }, pageMost, pressed = true }: { settings?: Record<string, unknown>; pageMost?: number; pressed?: boolean } = {}) {
  const db = new FakeStashDB();
  db.scenes = scenes;
  db.tooLargeOver = pageMost;
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  (h as unknown as { settings: unknown }).settings = { get: () => settings };
  if (pressed) void askForImport(h);
  let now = T0;
  const step = () => indexStep(h, (now += 1000), { stashdb: db });
  const ended = async <S extends { done?: boolean }>(once: () => Promise<S>, until = () => false): Promise<S> => {
    for (let i = 0; i < 500; i++) {
      const s = await once();
      if (s.done || until()) return s;
    }
    throw new Error("never ended");
  };
  return {
    db, h, step,
    /** The index's task until its run ends, or `until`. */
    fill: (until?: () => boolean) => ended(step, until),
    sync: () => ended(() => catalogueStep(h, { stashdb: db, now: () => iso((now += 1000)) })),
    list: async (query: KindBrowseQuery = {}) => (await (await sceneIndex(h).at()).page({ query: { sort: "released:desc", ...query }, offset: 0, limit: 5000 })).ids,
    /** Files the index has in Ether's storage: a small part is one. */
    files: () => (h.cache.usage({ durable: true }) as { files: number }).files,
    rows: async () => (await sceneIndex(h).status()).rows,
    statusSays: async () => (await statusPage(h, now)).data.catalogue.find((r) => r.key === "index")?.value,
    panels: async () => panelTitles((await statusPage(h, now)).spec),
    settings,
    now: () => now,
    later: (ms: number) => void (now += ms),
    /** StashDB closes this edit now. */
    edit: (stream: keyof FakeStashDB["editsBy"], id: string, details: unknown = null) => void db.editsBy[stream].unshift({ id: `e${now}`, closed: iso(now), target: { id }, merge_sources: [], details } as never),
    held: () => h.storedItems(KIND).map((i) => i.id).sort(),
  };
}

type Installed = ReturnType<typeof install>;

describe("StashDB's walk into the Scene index", () => {
  it("reads every Scene, newest first, and writes none to Ether", async () => {
    const t = install(many(420), { pageMost: 100 });
    await t.fill(() => t.db.askedByDate.some(([page]) => page === 2));
    const part = await t.list();
    assert.ok(part.length > 50 && part.length < 420);
    assert.deepEqual(part, ids(many(part.length)), "the newest first");
    assert.match((await t.statusSays())!, /^StashDB: \d+ of 420 Scenes, \d+ to go\. Lists and their counts grow as it fills$/);
    await t.fill();
    assert.deepEqual(await t.list(), ids(many(420)));
    assert.deepEqual(t.held(), []);
  });

  it("is on Status from the moment a key is saved, before an import is asked for", async () => {
    const t = install(many(420), { pageMost: 100, pressed: false });
    const says = async () => ((await t.panels()).includes("$t:statusCataloguePanel") ? t.statusSays() : undefined);
    assert.equal(await says(), "StashDB: starts soon. Lists and their counts grow as it fills");
    assert.deepEqual(await workSchedule(t.h, t.now()), { job: WORK_JOB }, "and it does, at Background work's next call");
    await t.fill(() => t.db.askedByDate.some(([page]) => page === 2));
    assert.match((await says())!, /^StashDB: \d+ of 420 Scenes/);
  });

  for (const [what, stop, why] of [
    ["its key is removed", (t: Installed) => void t.h.secrets.delete(API_KEY_SECRET), "Waits for a StashDB API key on StashDB's card on Ether's Integrations page"],
    ["its card is off", (t: Installed) => void (t.settings[ENABLED_SETTING] = false), "Waits: StashDB is turned off on StashDB's card on Ether's Integrations page"],
  ] as const) {
    it(`says on Status that it waits while ${what}, and not that lists grow`, async () => {
      const t = install(many(420), { pageMost: 100 });
      await t.fill(() => t.db.askedByDate.some(([page]) => page === 2));
      stop(t);
      const says = (await t.statusSays())!;
      assert.match(says, /^StashDB: \d+ of 420 Scenes, \d+ to go\. Waits/);
      assert.ok(says.endsWith(`to go. ${why}`), says);
    });
  }

  it("says on Status when the sync goes on after StashDB asks for a longer wait", async () => {
    const t = install(many(5));
    const says = async () => (await statusPage(t.h, t.now())).data.attention.find((r) => r.key === "sync-failed")?.value;
    for (const [retryInMs, when] of [[HOUR, "within the hour"], [60_000, "within 15 minutes"]] as const) {
      t.db.scenesByDate = async () => { throw new StashDBError("unreachable", "StashDB answered HTTP 429", 429, retryInMs); };
      const { continueInMs } = await catalogueStep(t.h, { stashdb: t.db, now: () => iso(t.now()) });
      assert.ok(continueInMs! >= retryInMs);
      assert.match((await says())!, new RegExp(`tried again ${when}`));
    }
  });

  it("makes of what it asks the row the whole Scene gives, so neither writes the other's again", async () => {
    const { scenes } = JSON.parse(await readFile(new URL("./fixtures/catalogue-items/stashdb-scenes-2026-11-21.json", import.meta.url), "utf8")) as { scenes: StashScene[] };
    const lengths = [{ duration: 1500, submissions: 3, reports: 0 }] as unknown as StashScene["fingerprints"];
    const all = [...scenes, { ...scenes[0]!, id: uuid(1), duration: null, fingerprints: lengths }, { ...scenes[1]!, id: uuid(2), title: "Bell\u0007 Tower", duration: null, fingerprints: [] }];
    const h = new MemoryHost({ sources: {} });
    const db = new FakeStashDB();
    db.scenes = all;
    const put = h.cache.put.bind(h.cache);
    let stored = 0;
    h.cache.put = async (...args) => (stored++, put(...args));
    await indexStashDbScenes(h, all);
    assert.ok(stored > 0);
    stored = 0;
    const { scenes: rows } = await db.rowsByDate(1, 1000);
    assert.equal(rows.length, all.length);
    await indexStashDbScenes(h, rows);
    assert.equal(stored, 0);
  });

  it("begins with the key saved, and what it reads is kept in step, though Ether is given no Scene before Start importing", async () => {
    const t = install(many(20), { pressed: false });
    assert.equal(await syncWanted(t.h, t.now()), false, "nothing to sync yet");
    await t.fill();
    assert.equal(await syncWanted(t.h, t.now()), true, "what changed since the walk began is owed");
    t.db.scenes = [{ ...scene(21), id: uuid(500), release_date: iso(T0).slice(0, 10), created: iso(t.now()), updated: iso(t.now()) }, ...t.db.scenes];
    await t.sync();
    assert.deepEqual([(await t.list())[0], t.held()], [uuid(500), []]);
    await askForImport(t.h);
    await t.sync();
    assert.deepEqual(t.held(), [uuid(1), uuid(2), uuid(3), uuid(4), uuid(500)], "then the days to import");
  });

  it("leaves nothing behind that says StashDB's Scenes are held, when its key is removed before Start importing", async () => {
    const t = install(many(20), { pressed: false });
    await t.fill();
    await t.sync();
    t.h.secrets.delete(API_KEY_SECRET);
    assert.equal(await stashDbKeyRemoved(t.h), false, "so ThePornDB's imports go on");
  });

  it("misses no Scene when others are deleted, dated anew or added under it", async () => {
    const t = install(many(700), { pageMost: 100 });
    await t.sync(); // the Catalogue's first import
    let n = 0;
    t.db.afterPage = () => {
      n++;
      const id = uuid(n * 3);
      if (n % 3 === 0) {
        t.db.scenes = t.db.scenes.filter((s) => s.id !== id);
        t.edit("scene-destroys", id);
      } else if (n % 3 === 1) t.db.scenes = t.db.scenes.map((s) => (s.id === id ? { ...s, release_date: "2001-01-01", updated: iso(t.now()) } : s));
      else t.db.scenes.push(scene(0, { id: uuid(10_000 + n), created: iso(t.now()), updated: iso(t.now()) }));
    };
    await t.fill();
    t.db.afterPage = undefined;
    assert.ok(n > 6, "the list moved");
    const read = new Set(await t.list());
    assert.deepEqual(ids(t.db.scenes.filter((s) => !read.has(s.id) && s.created < iso(T0))), [], "none skipped");
    assert.equal(await stashDbToAsk(t.h), true);
    await t.sync();
    assert.deepEqual((await t.list()).sort(), ids(t.db.scenes).sort(), "and what changed brought in");
    assert.equal(await stashDbToAsk(t.h), false);
  });

  it("begins again, once, when the list moved further than a page begins early", async () => {
    const t = install(many(600), { pageMost: 100 });
    await t.fill(() => t.db.askedByDate.some(([page]) => page === 3));
    t.db.scenes = t.db.scenes.slice(80);
    await t.fill();
    const read = new Set(await t.list());
    assert.deepEqual(ids(t.db.scenes.filter((s) => !read.has(s.id))), []);
    assert.equal((await readIndexFilling(t.h)).stashdb?.again, true);
  });

  it("asks for smaller pages while they arrive too late, and for its own size again after", withClock(T0, async () => {
    const t = install(many(9000));
    arriveSlowly(t.db, 20);
    const sizes = () => t.db.askedByDate.map(([, size]) => size);
    await t.fill(() => t.db.askedByDate.length === 1);
    assert.match((await t.statusSays())!, /^StashDB: 0 Scenes so far\. StashDB's answers arrive slowly, so it is asked for fewer Scenes at a time\. Lists/);
    await t.fill(() => sizes().length === 3);
    assert.equal(sizes()[1], 1500);
    arriveSlowly(t.db, 1);
    await t.fill();
    assert.ok(sizes().at(-1)! > 2400, String(sizes()));
    assert.equal((await t.rows()).stashdb, 9000);
    assert.equal(await t.statusSays(), "All 9,000 StashDB Scenes, but for changes the next sync brings in");
  }));

  it("resumes after a restart, an outage and a removed key, from where it was", async () => {
    const t = install(many(400), { pageMost: 100 });
    await t.fill(() => t.db.askedByDate.some(([page]) => page === 2));
    restartInstanceForTest(t.h);
    t.db.scenesByDate = async () => { throw new StashDBError("unreachable", "no answer"); };
    assert.equal((await t.fill()).failed, true);
    assert.match((await t.statusSays())!, /to go\. StashDB did not answer; it is asked again every 15 minutes$/);
    t.db.scenesByDate = async () => { throw new StashDBError("unreachable", "StashDB answered HTTP 429", 429, HOUR); };
    await t.fill();
    assert.match((await t.statusSays())!, /to go\. StashDB asked for a longer wait; it is asked again within the hour$/);
    delete (t.db as { scenesByDate?: unknown }).scenesByDate;
    t.h.secrets.delete(API_KEY_SECRET);
    await t.fill();
    assert.notEqual(await sceneIndexTask.wanted(t.h, t.now()), QUEUE);
    t.h.secrets.set(API_KEY_SECRET, "key");
    assert.equal(await sceneIndexTask.wanted(t.h, t.now()), QUEUE);
    const asked = t.db.askedByDate.length;
    await t.fill();
    assert.ok(t.db.askedByDate.slice(asked).every(([page]) => page > 1), "not from the top");
    assert.equal((await t.list()).length, 400);
    assert.equal(await t.statusSays(), "All 400 StashDB Scenes, but for changes the next sync brings in");
  });

  it("stops at its share of the durable quota, and goes on when there is room", async () => {
    const t = install(many(10));
    const quota = t.h.durableQuotaBytes;
    t.h.durableQuotaBytes = KEPT_FOR_OTHERS;
    await t.fill();
    assert.deepEqual(await t.list(), []);
    assert.match((await t.statusSays())!, /no room for more/);
    assert.notEqual(await sceneIndexTask.wanted(t.h, t.now()), QUEUE);
    assert.equal(await stashDbToAsk(t.h), true);
    t.h.durableQuotaBytes = quota;
    assert.equal(await sceneIndexTask.wanted(t.h, t.now()), QUEUE);
    await t.fill();
    assert.equal((await t.list()).length, 10);
  });

  it("tells a disk that is nearly full from storage that is used up, and goes on from where it was", async () => {
    const t = install([]);
    t.h.diskFull = true;
    await upsertScenes(t.h, [localSceneItem({ sceneId: localId, path: "/v/a.mp4", seenAt: T0 } as unknown as LocalFileRecord)]);
    assert.match((await sceneIndexTask.step(t.h, t.now(), undefined)).progress, /carries on from here: The disk Ether keeps its data on is nearly full/);
    assert.equal(await whyNotSaved(t.h, new Error("plugins: storage quota exceeded")), DISK_FULL);
    assert.equal(await whyNotSaved(t.h, new Error("host call timed out")), null);
    assert.equal(await t.statusSays(), `StashDB: not started. ${DISK_FULL}`);
    t.h.diskFull = false;
    await t.step();
    assert.doesNotMatch((await t.statusSays())!, /disk/);
    t.h.durableQuotaBytes = 0;
    assert.equal(await whyNotSaved(t.h, new Error("plugins: storage quota exceeded")), NO_ROOM);
  });

  it("goes after everything that is due, and tidies the index once an hour when done", async () => {
    const t = install(many(3));
    await upsertScenes(t.h, [localSceneItem({ sceneId: localId, path: "/v/a.mp4", seenAt: T0 } as unknown as LocalFileRecord)]);
    assert.equal(await sceneIndexTask.wanted(t.h, T0), UPKEEP, "what is held first");
    await t.step();
    assert.equal(await sceneIndexTask.wanted(t.h, T0), QUEUE);
    await t.fill();
    await t.fill();
    assert.equal(await sceneIndexTask.wanted(t.h, t.now()), null);
    t.later(HOUR);
    assert.equal(await sceneIndexTask.wanted(t.h, t.now()), UPKEEP);
  });
});

describe("the sync keeps the Scene index in step", () => {
  it("is owed as soon as the walk ends, and then StashDB is asked for no list", async () => {
    const t = install(many(8));
    await t.sync();
    assert.equal(await syncWanted(t.h, t.now()), false);
    await t.fill();
    assert.equal(await syncWanted(t.h, t.now()), true);
    await t.sync();
    assert.equal(await syncWanted(t.h, t.now()), false);
    assert.equal(await stashDbToAsk(t.h), false);
    assert.equal(await t.statusSays(), "All 8 StashDB Scenes");
  });

  it("brings in a change, a new Scene, a rename and a deletion of Scenes outside the days to import", async () => {
    const t = install([...many(8), scene(50, { performers: [credit("p1", "FEMALE")] })]);
    await t.sync();
    await t.fill();
    await t.sync();
    t.later(HOUR);
    t.db.scenes = t.db.scenes.filter((s) => s.id !== uuid(8));
    t.db.scenes = t.db.scenes.map((s) => (s.id === uuid(7) ? { ...s, title: "Now this", updated: iso(t.now()) } : s.id === uuid(50) ? { ...s, performers: [credit("p1", "FEMALE", "New Name")] } : s));
    t.db.scenes.push(scene(60, { created: iso(t.now()), updated: iso(t.now()) }));
    t.edit("scene-destroys", uuid(8));
    t.edit("performer-renames", "p1", { name: "New Name" });
    await t.sync();
    const all = await t.list();
    assert.ok(!all.includes(uuid(8)), "deleted");
    assert.ok(all.includes(uuid(60)), "new");
    assert.deepEqual(await t.list({ query: "now this" }), [uuid(7)]);
    assert.deepEqual(await t.list({ facets: { performers: ["New Name"] } }), [uuid(50)]);
    assert.ok(!t.held().some((id) => id === uuid(50) || id === uuid(60)), "nothing outside the days is written to Ether");
  });

  it("brings in what changed since the walk began, though the Catalogue is synced past it, with no days to import", async () => {
    const t = install(many(8), { settings: { recentDays: 0 } });
    await t.sync();
    await t.fill();
    t.later(HOUR);
    t.db.scenes = t.db.scenes.map((s) => (s.id === uuid(3) ? { ...s, title: "Changed early", updated: iso(t.now()) } : s));
    t.later(5 * DAY);
    const state = JSON.parse((await t.h.kv.get("catalogue/state")) as string);
    await t.h.kv.put("catalogue/state", JSON.stringify({ ...state, scenesSince: iso(t.now()), editsSince: iso(t.now()), lastFinished: iso(t.now()) }));
    assert.equal(await syncWanted(t.h, t.now()), true);
    await t.sync();
    assert.deepEqual(await t.list({ query: "changed early" }), [uuid(3)]);
    assert.deepEqual(t.held(), []);
  });
});

describe("the Scenes held in Ether, in the Scene index", () => {
  const local = () => localSceneItem({ sceneId: localId, path: "/v/Red Night.mp4", seenAt: T0, probe: { durationSec: 90 } } as unknown as LocalFileRecord);
  const ofThePornDB = (n: number): StashScene => scene(n, { id: `tpdb-${uuid(n)}` });
  const movie = { id: `tpdb-${uuid(1)}`, level: "scene", playable: true, title: "A movie", fields: { stashId: `tpdb-${uuid(1)}`, sceneType: "Movie" } };

  it("are put in once on an install whose index is empty, whatever they are", async () => {
    const t = install([]);
    t.h.secrets.delete(API_KEY_SECRET);
    await t.h.kinds!.upsert(KIND, [local(), movie]);
    await t.fill();
    assert.deepEqual((await t.list()).sort(), [localId, movie.id]);
    assert.deepEqual(await t.rows(), { stashdb: 0, theporndb: 0, held: 2, javstash: 0 });
    assert.equal(await stashDbToAsk(t.h), false, "with no StashDB to walk");
  });

  it("come and go with their items, and StashDB's stay", async () => {
    const t = install([]);
    const filters = await readFilters(t.h);
    await upsertScenes(t.h, [local()]);
    await writeScene(t.h, ofThePornDB(1), { filters });
    await keepStashDbScenes(t.h, [scene(2)], filters, T0);
    assert.deepEqual(await t.rows(), { stashdb: 1, theporndb: 0, held: 2, javstash: 0 });
    await deleteScenes(t.h, [localId, ofThePornDB(1).id, uuid(2)]);
    assert.deepEqual(await t.list(), [uuid(2)]);
  });

  it("keep their marks through a change of Available, a removal and the walk", async () => {
    const mine = scene(2, { performers: [credit("a", "FEMALE"), credit("b", "MALE")] });
    const t = install([mine, scene(3)]);
    const marked = (key: string, value = "yes") => t.list({ facets: { [key]: [value] } });
    await writeScene(t.h, mine, { filters: await readFilters(t.h), local: new Set([mine.id]) });
    assert.deepEqual(await marked("localFile"), [mine.id]);
    await rewriteHeld(t.h, mine.id, { available: "yes", local: false });
    assert.deepEqual(await marked("localFile"), []);
    assert.deepEqual(await marked("availability"), [mine.id]);
    const featuringMen = await (await sceneIndex(t.h).at()).page({ query: { facets: { featured: ["Person b"] } }, listed: ["FEMALE"], offset: 0, limit: 9 });
    assert.equal(featuringMen.count, 0, "its looks still by gender, as its Scene gave them");
    await deleteScenes(t.h, [mine.id]);
    assert.deepEqual(await marked("availability"), []);
    await new LocalFileStore(t.h.kv).put({ root: "/v", path: "a.mp4", size: 1, state: "identified", sceneId: mine.id, seenAt: T0 });
    await t.fill();
    assert.deepEqual(await marked("localFile"), [mine.id], "the walk asks the plugin's stores");
    assert.deepEqual(await marked("availability"), [mine.id]);
    assert.deepEqual(await marked("availability", "no"), [uuid(3)]);
  });

  it("marks a page of many Scenes from the stores, reading only the keys they have", async () => {
    const t = install(many(300));
    await new LocalFileStore(t.h.kv).put({ root: "/v", path: "a.mp4", size: 1, state: "identified", sceneId: uuid(7), seenAt: T0 });
    const get = t.h.kv.get.bind(t.h.kv);
    let reads = 0;
    t.h.kv.get = (key) => (reads++, get(key));
    await indexStashDbScenes(t.h, many(300));
    assert.deepEqual(await t.list({ facets: { localFile: ["yes"] } }), [uuid(7)]);
    assert.equal((await t.list({ facets: { availability: ["no"] } })).length, 299);
    assert.ok(reads < 40, `${reads} reads`);
  });

  it("are told from the Scenes StashDB alone has, through the walk, a sync, a change of Available and a removal", async () => {
    const t = install(many(12));
    const marked = async () => [...(await markedHeld(t.h, [...ids(many(12)), localId]))].sort();
    await t.sync();
    // Held before the index was, one of them put in by a sync as StashDB has it.
    await upsertScenes(t.h, [local()]);
    const lost = scene(1);
    await sceneIndex(t.h).remove([localId, ...ids(many(12))]);
    await sceneIndex(t.h).put("stashdb", [lost]);
    assert.deepEqual(await marked(), []);
    await t.fill();
    assert.deepEqual(await marked(), t.held(), "the walk's rows say it too");
    assert.ok(t.held().length > 3 && t.held().length < 12);
    t.db.scenes = t.db.scenes.map((s) => (s.id === uuid(2) || s.id === uuid(11) ? { ...s, title: "Now this", updated: iso(t.now()) } : s));
    t.later(HOUR);
    await t.sync();
    await rewriteHeld(t.h, uuid(3), { available: "yes" });
    await keepStashDbScenes(t.h, [scene(12)], (await readFilters(t.h)), T0);
    await deleteScenes(t.h, [uuid(1)]);
    assert.deepEqual(await marked(), t.held());
    assert.ok(!t.held().includes(uuid(1)) && t.held().includes(uuid(12)));
  });

  it("are put right by the task when the index missed their write", async () => {
    const t = install([]);
    await t.fill();
    await t.h.kinds!.upsert(KIND, [local()]);
    // Two requests at once, each of an instance of its own; of the second's Scenes Ether kept none.
    await Promise.all([[localId], [`tpdb-${uuid(9)}`]].map((ids) => noteMissed(anotherInstance(t.h), ids)));
    assert.equal(await sceneIndexTask.wanted(t.h, t.now()), UPKEEP);
    await t.fill();
    assert.deepEqual(await t.list(), [localId]);
    assert.deepEqual((t.h.kv.list("scene-index/") as string[]).filter((k) => k.includes("missed")), []);
  });

  it("are put in by the task when a request could not wait for others changing the index", withClock(T0, async () => {
    const t = install([]);
    await t.fill();
    const filters = await readFilters(t.h);
    await writeScene(t.h, ofThePornDB(1), { filters });
    await t.h.kv.put(WRITING, JSON.stringify({ token: "a walk's page", until: Date.now() + 20_000 }));
    const from = Date.now();
    noteCall(t.h, GRAPHQL);
    await writeScene(t.h, ofThePornDB(2), { filters });
    await rewriteHeld(t.h, ofThePornDB(1).id, { available: "yes", local: false });
    assert.ok(Date.now() - from <= 2_100, `waited ${Date.now() - from} ms for both`);
    assert.deepEqual(await t.list(), [ofThePornDB(1).id]);
    noteCall(t.h, WORK_JOB);
    await t.fill();
    assert.deepEqual(await t.list(), [ofThePornDB(1).id, ofThePornDB(2).id]);
    assert.deepEqual(await t.list({ facets: { availability: ["yes"] } }), [ofThePornDB(1).id]);
  }));

  it("are put in by a Viewer's requests without tidying the index, which its task does soon after", async () => {
    const t = install([]);
    await t.fill();
    await t.fill();
    assert.equal(await sceneIndexTask.wanted(t.h, t.now()), null);
    const filters = await readFilters(t.h);
    const tidying: string[] = [];
    const viewers = anotherInstance(t.h, (call, key) => void (call === "put" && key === "scene-index/upkeep" && tidying.push(key)));
    noteCall(viewers, GRAPHQL);
    for (let n = 1; n <= 90; n++) await writeScene(viewers, ofThePornDB(n), { filters });
    assert.deepEqual(tidying, []);
    assert.equal((await t.list()).length, 90);
    assert.equal(t.files(), 90);
    assert.equal(await sceneIndexTask.wanted(t.h, t.now()), UPKEEP, "within the hour of its last upkeep");
    await t.fill();
    assert.equal(await sceneIndexTask.wanted(t.h, t.now()), null);
    assert.equal((await t.list()).length, 90);
  });

  it("leave the index at 1,000 small parts at most while no Background work runs, and are all put in once it does", async () => {
    const t = install([]);
    await t.fill();
    const viewers = anotherInstance(t.h);
    noteCall(viewers, GRAPHQL);
    for (let n = 1; n <= 998; n++) await sceneIndex(viewers).put("held", [{ scene: ofThePornDB(n), fields: { ...HELD } }]);
    const filters = await readFilters(t.h);
    for (let n = 1001; n <= 1004; n++) await writeScene(viewers, ofThePornDB(n), { filters });
    assert.equal(t.files(), 1000);
    assert.equal((await t.list()).length, 1000);
    await t.fill();
    assert.equal((await t.list()).length, 1002);
  });

  it("keep what a Play or a page said of them while a page of the walk was on its way", async () => {
    const t = install([]);
    const filters = await readFilters(t.h);
    const other = anotherInstance(t.h);
    await writeScene(t.h, scene(3), { filters, available: new Set([uuid(3)]) });
    await writeScene(t.h, scene(4), { filters });
    let between = false;
    // The walk has read the plugin's stores, and is about to change the index.
    const walk = anotherInstance(t.h, async (call, key) => {
      if (between || call !== "put" || key !== WRITING) return;
      between = true;
      await writeScene(other, scene(1), { filters, available: new Set([uuid(1)]) });
      await rewriteHeld(other, uuid(3), { available: "no", local: false });
      await deleteScenes(other, [uuid(4)]);
    });
    await indexStashDbScenes(walk, many(5));
    assert.ok(between);
    assert.deepEqual(await t.list({ facets: { availability: ["yes"] } }), [uuid(1)]);
    assert.deepEqual([...(await markedHeld(t.h, ids(many(5))))].sort(), [uuid(1), uuid(3)]);
    assert.equal((await t.list()).length, 5);
  });

  it("are put in again, and StashDB walked again, when a file of the index is gone from Ether's storage", async () => {
    const t = install(many(12));
    await t.sync();
    await t.fill();
    await t.sync();
    assert.equal(await stashDbToAsk(t.h), false);
    const held = t.held();
    assert.ok(held.length > 0);
    // One file, as a disk loses it.
    await t.h.cache.delete([...(t.h as unknown as { durable: Map<string, unknown> }).durable.keys()].at(-1)!);
    restartInstanceForTest(t.h);
    assert.deepEqual(await t.list(), [], "no list is an error");
    assert.equal(await stashDbToAsk(t.h), true, "and StashDB is asked beside the index");
    await t.fill();
    assert.deepEqual(await t.list(), ids(many(12)));
    assert.deepEqual([...(await markedHeld(t.h, ids(many(12))))].sort(), held);
    await t.sync();
    assert.equal(await stashDbToAsk(t.h), false);
  });

  it("are put in again when the index is gone from Ether's storage", async () => {
    const t = install(many(4));
    await t.fill();
    await t.fill();
    await sceneIndex(t.h).remove(ids(many(4)));
    t.later(HOUR);
    await t.fill();
    assert.equal((await t.list()).length, 4);
    assert.equal((await readIndexFilling(t.h)).held, "in", INDEX_FILLING_KEY);
  });
});
