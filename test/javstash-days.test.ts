// JAVStash's recent days imported into Ether and kept in step (docs/javstash/spec.md, "Kept in step"), with JAVStash alone or
// beside StashDB and ThePornDB: from the set-up steps on, driven as Ether drives the plugin. JAVStash's fake fails the test when a rule of
// JAVStash's is broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { PREPARE_JOB } from "../src/playback/resolve.ts";
import { LocalFileStore } from "../src/local/store.ts";
import { ADAPTER_PREFIX, handle } from "../src/plugin.ts";
import type { StashDB, StashScene } from "../src/stashdb/client.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB, iso } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { credit, DAY, HOUR, ids, javs, type JavStashInstall, javStashInstall, list, maker, many, T0, tag, theirs, upTo, uuid } from "../src/testing/javstash-install.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbSite } from "../src/theporndb/client.ts";

const START = "/ether/action/start-import";
const STEP = "/ether/v1/setup/start";
const KEYS = "/ether/v1/setup/catalogue";
const CARD_TEST = "/ether/v1/setup/javstash";
const TEST = "/ether/test";
const later = (ms: number) => mock.timers.setTime(Date.now() + ms);
const sorted = (all: string[]) => [...all].sort();

/** Two months of JAVStash's Scenes, one a day; its days to import as installed, 30: the first 29 are within them. */
const months = (over: Parameters<typeof javStashInstall>[1] = {}) => javStashInstall(many(60), { ...over, settings: { javstashRecentDays: 30, ...over.settings } });
const WITHIN = upTo(29);

/** Start importing pressed in set-up, and Background work run until it has nothing to do. */
async function imported(w: JavStashInstall): Promise<JavStashInstall> {
  assert.equal((await w.post(START)).ok, true);
  await w.runNow();
  await w.work();
  return w;
}
const reasons = async (w: JavStashInstall) => (await w.status()).attention.map((r) => r.key);
const health = async (w: JavStashInstall) => ((await handle({ method: "GET", path: "/ether/health" }, w.h)).body as unknown as { reason: string }).reason;
/** JAVStash changes a Scene now. */
const change = (w: JavStashInstall, n: number, over: Partial<StashScene>) => void (w.db.scenes = w.db.scenes.map((s) => (s.id === uuid(n) ? { ...s, ...over, updated: iso(Date.now()) } : s)));
/** An hour goes by, and what is due then is done. */
const hour = async (w: JavStashInstall) => {
  later(HOUR);
  await w.work();
};

/** StashDB with 40 Scenes, one a day. */
const stashdb = () => {
  const db = new FakeStashDB();
  db.scenes = Array.from({ length: 40 }, (_, i) => ({ ...FakeStashDB.scene(i + 1, T0 - 3000 * DAY), id: `5a5a0000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, title: `Meadow ${i + 1}`, release_date: iso(T0 - (i + 1) * DAY).slice(0, 10) }));
  return db;
};
const theporndb = () => {
  const tpdb = new FakeThePornDB(() => Date.now());
  const site = { uuid: tpdbUuid(1, 1), id: 1, name: "Meadow Films", parent: null, network: null, network_id: 1 } as unknown as TpdbSite;
  tpdb.sites = [site];
  tpdb.scenes = [1, 2].map((n) => ({ ...tpdbScene(n, iso(T0 - n * DAY).slice(0, 10)), title: `Low Tide ${n}`, site }));
  return tpdb;
};
const heldOf = (w: JavStashInstall, prefix: string) => w.held().filter((id) => id.startsWith(prefix));

describe("JAVStash alone, from set-up", () => {
  it("accepts the key, waits for the button, then imports its recent days, lists every Scene and Plays one", withClock(T0, async () => {
    const w = months();
    assert.deepEqual(await w.post(KEYS), { ok: true, detail: "JAVStash accepted the key. Continue to the next step." });
    await w.work();
    assert.deepEqual(w.held(), [], "nothing is imported before the button is pressed");
    assert.equal((await list(w)).count, 60, "the lists have all of it already");
    const before = w.held().length;
    assert.deepEqual(await w.post(STEP), { ok: false, detail: "Press Start importing." });
    const setup = (await w.status()).setup;
    assert.deepEqual(setup.slice(0, 2).map((r) => r.value), ["Done", "Optional. Choose what to import in the plugin's settings. Then press Start importing."]);
    const pressed = await w.post(START);
    assert.equal(pressed.detail, "The first Scenes show within a minute, and new ones are added each hour. Carry on with the next steps.");
    assert.deepEqual(await w.post(STEP), { ok: false, detail: "The import from JAVStash starts within 15 minutes." });
    await w.runNow();
    assert.deepEqual(await w.post(STEP), { ok: true, detail: "The newest Scenes are imported. New ones are added every hour." });
    assert.ok(WITHIN.every((id) => w.held().includes(id)));
    assert.ok(w.held().length <= Math.max(before, 40), "and no older one but those a list has shown");
    assert.deepEqual((await w.status()).setup.slice(0, 3).map((r) => r.value), ["Done", "Done", "Done"]);

    const indexed = [{ title: "PierPictures 26 12 27 Wren Alder Harbour Night XXX 1080p MP4-WRB", infoHash: "ab".repeat(20), seeders: 10, indexer: "x", cached: true }];
    (w.h as unknown as { sources: unknown }).sources = { resolve: (q: { kind: string }) => ({ candidates: q.kind === "indexer_search" ? indexed : [] }) };
    w.db.scenes = w.db.scenes.map((s) => (s.id === uuid(1) ? { ...s, title: "Harbour Night", studio: maker(900, "Pier Pictures"), performers: [credit(700, "Wren Alder")], updated: iso(Date.now()) } : s));
    await hour(w);
    const item = w.item(javs(1));
    const resolve = async () => (await w.post("/ether/v1/kinds/scene/resolve", JSON.stringify({ libraryKey: "pk-x-scene", item }))) as { job?: string; sources?: { release: { infoHash: string } }[] };
    assert.equal((await resolve()).job, PREPARE_JOB);
    await w.post(PREPARE_JOB, { libraryKey: "pk-x-scene", item });
    assert.equal((await resolve()).sources?.[0]?.release.infoHash, "ab".repeat(20));
  }));

  it("says on Status and by Test how its sync stands", withClock(T0, async () => {
    const w = await imported(months());
    assert.match((await w.statusSays("javstash-last"))!, /ago|just now/i);
    assert.match((await w.statusSays("javstash-next"))!, /^Due in .*; it syncs every hour$/);
    assert.equal(await w.statusSays("last"), undefined, "no row of a source it never had");
    assert.deepEqual(await reasons(w), []);
    const { message } = (await w.post(TEST)) as { message: string };
    assert.match(message, /JAVStash accepted the key\./);
    assert.doesNotMatch(message, /StashDB(?!.*JAVStash)|ThePornDB/);
  }));

  it("imports none with its days at 0, and says so, but keeps the lists in step", withClock(T0, async () => {
    const w = javStashInstall(many(60));
    const { detail } = await w.post(START);
    assert.equal(detail, "JAVStash's days to import is 0, so its newest Scenes are not imported into Ether. Lists show them all the same.");
    await w.runNow();
    await w.work();
    assert.deepEqual(w.held(), []);
    assert.equal((await list(w)).count, 60);
  }));

  it("leaves out what What to import leaves out", withClock(T0, async () => {
    const w = months({ settings: { excludeTags: ["Outdoors"] } });
    w.db.scenes = w.db.scenes.map((s, i) => (i % 2 ? s : { ...s, tags: [tag(800, "Outdoors")] }));
    await imported(w);
    assert.deepEqual(sorted(w.held()), sorted(WITHIN.filter((_, i) => i % 2)));
  }));

  it("goes on after a restart half way from the page it was at", withClock(T0, async () => {
    const w = javStashInstall(Array.from({ length: 1_300 }, (_, i) => theirs(i + 1, { release_date: iso(T0 - (i % 20) * DAY).slice(0, 10) })), { settings: { javstashRecentDays: 30 } });
    await w.post(START);
    await w.workUntil(() => w.held().length > 0);
    assert.ok(w.held().length < 1_300);
    assert.match(String((await w.post(STEP)).detail), /^Importing: \d+ of 1,300 Scenes so far\.$/);
    restartInstanceForTest(w.h);
    const { length } = w.db.askedByDate;
    await w.workUntil(() => w.held().length === 1_300);
    assert.ok(!w.db.askedByDate.slice(length).some(([page], i) => page === 1 && w.db.daysAsked[length + i] !== undefined), "the days are not read from their first page again");
  }));
});

describe("JAVStash beside the others", () => {
  for (const [what, more] of [
    ["StashDB", () => ({ stashdb: stashdb() })],
    ["ThePornDB", () => ({ theporndb: theporndb() })],
    ["StashDB and ThePornDB", () => ({ stashdb: stashdb(), theporndb: theporndb() })],
  ] as const) {
    it(`${what}: one press imports the days of each`, withClock(T0, async () => {
      const given = more() as Parameters<typeof javStashInstall>[1] & object;
      const w = await imported(months({ ...given, settings: { recentDays: 10, theporndbRecentDays: 5 } }));
      assert.deepEqual(sorted(heldOf(w, "javs-")), sorted(WITHIN));
      assert.equal(heldOf(w, "5a5a").length, given.stashdb ? 9 : 0, "StashDB's own days");
      assert.equal(heldOf(w, "tpdb-").length, given.theporndb ? 2 : 0, "ThePornDB's own days");
      assert.deepEqual(await reasons(w), []);
      assert.match((await w.statusSays("javstash-last"))!, /ago|just now/i);
      assert.equal((await list(w, { per_page: 1 })).count, 60 + (given.stashdb ? 40 : 0) + (given.theporndb ? 2 : 0));
    }));
  }

  it("a key added to an install that runs: its lists fill, its import waits for the button", withClock(T0, async () => {
    const w = months({ stashdb: stashdb(), settings: { recentDays: 10 } });
    w.h.secrets.delete(JAVSTASH_KEY_SECRET);
    await imported(w);
    const held = sorted(w.held());
    assert.equal(w.at.length, 0);
    w.h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
    for (let i = 0; i < 3; i++) await hour(w);
    assert.deepEqual(sorted(w.held()), held, "nothing of JAVStash is imported");
    assert.equal((await w.rows()).javstash, 60);
    assert.match(await health(w), /JAVStash's newest Scenes are not imported yet\. Press Start importing in the plugin's setup, on its Overview tab\./);
    assert.equal(await w.statusSays("javstash-next"), "Waits for Start importing");
    await imported(w);
    assert.deepEqual(sorted(heldOf(w, "javs-")), sorted(WITHIN));
    assert.equal(heldOf(w, "5a5a").length, 9);
    assert.equal(await health(w), "");
  }));

  it("a key removed keeps what is held, and once it is back brings in what changed meanwhile", withClock(T0, async () => {
    const w = await imported(months({ stashdb: stashdb() }));
    w.h.secrets.delete(JAVSTASH_KEY_SECRET);
    change(w, 3, { title: "Another name" });
    const { length } = w.at;
    for (let i = 0; i < 3; i++) await hour(w);
    assert.equal(w.at.length, length);
    assert.deepEqual(sorted(heldOf(w, "javs-")), sorted(WITHIN));
    w.h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
    await hour(w);
    assert.equal(w.item(javs(3))?.title, "Another name");
    assert.equal(w.db.daysAsked.filter((d) => d !== undefined).length, 1, "the days are not read again");
  }));

  it("its card off: nothing is asked of it, and StashDB goes on", withClock(T0, async () => {
    const w = months({ stashdb: stashdb(), settings: { recentDays: 10, "integration.javstash.enabled": false } });
    await imported(w);
    assert.deepEqual([w.at.length, heldOf(w, "javs-").length, heldOf(w, "5a5a").length], [0, 0, 9]);
    assert.equal(await w.statusSays("javstash-next"), "Off: JAVStash is turned off on JAVStash's card on Ether's Integrations page");
    assert.deepEqual(await w.post(STEP), { ok: true, detail: "The newest Scenes are imported. New ones are added every hour." });
    delete w.settings["integration.javstash.enabled"];
    await imported(w);
    assert.deepEqual(sorted(heldOf(w, "javs-")), sorted(WITHIN));
  }));
});

describe("JAVStash's Scenes in Ether, kept in step", () => {
  it("each hour takes in what is new or changed, once for the lists and Ether alike", withClock(T0, async () => {
    const w = await imported(months());
    change(w, 3, { title: "Another name" });
    change(w, 50, { title: "An old one renamed" });
    w.db.scenes = [theirs(61, { release_date: "2026-12-28", created: iso(Date.now()), updated: iso(Date.now()) }), ...w.db.scenes];
    const asked = w.site.asked.length;
    later(HOUR);
    await w.work();
    assert.equal(w.item(javs(3))?.title, "Another name");
    assert.ok(w.held().includes(javs(61)));
    assert.ok(!w.held().includes(javs(50)), "one outside the days is in the lists alone");
    assert.deepEqual(ids(await list(w, { q: "An old one renamed" })), [javs(50)]);
    const lists = w.site.asked.slice(asked).filter(({ variables }) => (variables.input as { sort?: string } | undefined)?.sort === "UPDATED_AT");
    assert.equal(lists.length, 1, "the list of what changed is read once");
  }));

  it("takes in many changed at once, and in the quiet hours after them reads and writes none again", withClock(T0, async () => {
    const w = await imported(months());
    for (let n = 1; n <= 20; n++) change(w, n, { title: `Renamed ${n}` });
    await hour(w);
    assert.equal(w.item(javs(20))?.title, "Renamed 20");
    const kinds = w.h.kinds!;
    const upsert = kinds.upsert.bind(kinds);
    let written = 0;
    kinds.upsert = (kind, items) => {
      written += items.length;
      return upsert(kind, items);
    };
    for (let i = 0; i < 3; i++) await hour(w);
    assert.equal(written, 0);
    change(w, 7, { title: "Renamed again" });
    await hour(w);
    assert.equal(w.item(javs(7))?.title, "Renamed again");
    assert.equal(written, 1);
  }));

  it("follows deletions, Merges and renames of its Studios, Performers and Tags", withClock(T0, async () => {
    const w = months();
    w.db.scenes = w.db.scenes.map((s) => ({ ...s, studio: maker(900, "Pier Pictures"), performers: [credit(700, "Wren Alder")], tags: [tag(800, "Outdoors")] }));
    await imported(w);
    w.db.scenes = w.db.scenes.filter((s) => s.id !== uuid(5)).map((s) => ({ ...s, studio: maker(900, "Quay Films"), performers: [credit(701, "Ivy Marsh")], tags: [tag(800, "By the sea")] }));
    w.edit("scene-destroys", uuid(5));
    w.edit("studio-renames", uuid(900), { name: "Quay Films" });
    w.edit("performer-merges", uuid(701), null, [uuid(700)]);
    w.edit("tag-renames", uuid(800), { name: "By the sea" });
    await hour(w);
    assert.ok(!w.held().includes(javs(5)));
    const said = JSON.stringify(w.item(javs(1)));
    for (const now of ["Quay Films", "Ivy Marsh", "By the sea"]) assert.ok(said.includes(now), now);
    for (const gone of ["Pier Pictures", "Wren Alder", "Outdoors"]) assert.ok(!said.includes(gone), gone);
  }));

  it("keeps the Local file of a Scene deleted there as a Local Scene with its details", withClock(T0, async () => {
    const w = await imported(months());
    const md5 = "9e107d9d372bb6826bd81d3542a419d6";
    await new LocalFileStore(w.h.kv).put({ root: "/media", path: "a.mp4", size: 1, md5, state: "identified", sceneId: javs(4), seenAt: T0 });
    w.db.scenes = w.db.scenes.map((s) => (s.id === uuid(4) ? { ...s, title: "Harbour Night", deleted: true } : s));
    w.edit("scene-destroys", uuid(4));
    await hour(w);
    assert.ok(!w.held().includes(javs(4)));
    assert.equal(w.item(`local-${md5}`)?.title, "Harbour Night");
    assert.deepEqual((await reasons(w)).filter((r) => r.startsWith("javstash")), []);
  }));

  it("lets an untouched Scene leave once its date is past the days, and keeps a Touched one", withClock(T0, async () => {
    const w = months({ settings: { javstashRecentDays: 5, keepUntouchedDays: 1 } });
    await imported(w);
    assert.deepEqual(sorted(w.held()), sorted(upTo(4)));
    await stashGraphQL(w, "SceneUpdate", "mutation SceneUpdate($id: ID!, $rating100: Int) { sceneUpdate(input: { id: $id, rating100: $rating100 }) { id } }", { id: javs(3), rating100: 80 });
    for (let day = 0; day < 8; day++) {
      later(DAY);
      await w.work();
    }
    assert.deepEqual(w.held(), [javs(3)]);
  }));

  it("brings in the whole history of a Favourite maker and Performer, and none once it is no longer one", withClock(T0, async () => {
    const w = months();
    w.db.scenes = [...many(150).map((s) => ({ ...s, studio: maker(900, "Pier Pictures", { id: uuid(901), name: "Pier Group" }) })), ...many(20, 200).map((s) => ({ ...s, performers: [credit(700, "Wren Alder")] })), ...many(20, 300)];
    await imported(w);
    const star = (kind: "Studio" | "Performer", id: string, favorite = true) =>
      stashGraphQL(w, `Update${kind}Favorite`, `mutation Update${kind}Favorite($id: ID!, $favorite: Boolean!) { ${kind.toLowerCase()}Update(input: { id: $id, favorite: $favorite }) { id } }`, { id, favorite });
    await star("Performer", javs(700));
    await star("Studio", javs(901));
    await w.work();
    assert.deepEqual(sorted(w.held()), sorted([...upTo(150), ...upTo(20, 200)]));
    assert.ok(w.at.every((ms, i) => i < 27 || ms - w.at[i - 27]! >= 57_000), "at Background work's share of JAVStash's minute");
    w.db.scenes = [...w.db.scenes, ...many(5, 400).map((s) => ({ ...s, performers: [credit(702, "Ivy Marsh")] }))];
    await star("Performer", javs(702));
    await star("Performer", javs(702), false);
    await w.work();
    assert.ok(!w.held().includes(javs(400)));
  }));
});

describe("a title with a Performer under 18 on its date (ADR-0013)", () => {
  /** The Performer of Scene `n`, born on this day. */
  const cast = (n: number, birth_date: string | null) => [credit(700 + n, `Person ${n}`, { birth_date })];
  const MINOR = "2010-01-01";
  const ADULT = "1990-01-01";
  /** StashDB's Scene `n` of the title JAVStash has as Scene `n`, by its code. */
  const theirsToo = (n: number, birth_date: string | null): StashScene => ({ ...theirs(n), id: `5a5a0000-0000-4000-8000-${String(n).padStart(12, "0")}`, title: `Meadow ${n}`, code: `pier00${String(n).padStart(3, "0")}`, performers: cast(n, birth_date) });
  const corrected = (w: JavStashInstall, n: number, birth_date: string) => {
    w.db.scenes = w.db.scenes.map((s) => (s.id === uuid(n) ? { ...s, performers: cast(n, birth_date) } : s));
    w.edit("performer-renames", uuid(700 + n), { birthdate: birth_date });
  };
  /** The ids written into Ether from now on. */
  const written = (w: JavStashInstall): Set<string> => {
    const seen = new Set<string>();
    const kinds = w.h.kinds!;
    const upsert = kinds.upsert.bind(kinds);
    kinds.upsert = (kind, items) => {
      for (const { id } of items) seen.add(id);
      return upsert(kind, items);
    };
    return seen;
  };
  const without = (all: string[], ...gone: number[]) => sorted(all.filter((id) => !gone.map(javs).includes(id)));

  it("is not among the imported days, and leaves or comes back by the hour its birth date is corrected", withClock(T0, async () => {
    const w = months();
    w.db.scenes = w.db.scenes.map((s, i) => ({ ...s, performers: cast(i + 1, i === 2 ? MINOR : i === 3 ? null : ADULT) }));
    await imported(w);
    assert.deepEqual(sorted(w.held()), without(WITHIN, 3));
    assert.equal((await list(w)).count, 59);
    corrected(w, 5, MINOR);
    corrected(w, 3, ADULT);
    await hour(w);
    // The list has shown older ones.
    assert.deepEqual(sorted(w.held().filter((id) => WITHIN.includes(id))), without(WITHIN, 5));
    assert.deepEqual(ids(await list(w, { q: "PIER-005" })), []);
    assert.deepEqual(ids(await list(w, { q: "PIER-003" })), [javs(3)]);
  }));

  it("is imported from neither source while the other alone has the birth date, and what is held of it leaves", withClock(T0, async () => {
    const db = new FakeStashDB();
    db.scenes = [theirsToo(1, MINOR), theirsToo(2, null), theirsToo(3, null)];
    const w = months({ stashdb: db, settings: { recentDays: 30 } });
    w.db.scenes = w.db.scenes.map((s, i) => ({ ...s, performers: cast(i + 1, i === 1 ? MINOR : null) }));
    await imported(w);
    const ofStashDb = () => heldOf(w, "5a5a").map((id) => Number(id.slice(-3)));
    assert.deepEqual([sorted(heldOf(w, "javs-")), ofStashDb()], [without(WITHIN, 1, 2), [3]]);
    corrected(w, 3, MINOR);
    await hour(w);
    assert.deepEqual([sorted(heldOf(w, "javs-")), ofStashDb()], [without(WITHIN, 1, 2, 3), []]);
    for (const n of [1, 2, 3]) assert.deepEqual(ids(await list(w, { q: `PIER-00${n}` })), []);
    const into = written(w);
    change(w, 1, { title: "Another name" });
    change(w, 4, { title: "Another name too" });
    await hour(w);
    assert.deepEqual([...into], [javs(4)], "a change of its own does not bring it in");
  }));

  it("does not come on the day it was kept back for, by a birth date known before or since", withClock(T0, async () => {
    const w = await imported(months());
    const tomorrow = iso(T0 + DAY).slice(0, 10);
    w.db.scenes = [...[61, 62, 63, 64].map((n) => theirs(n, { release_date: tomorrow, performers: cast(n, n === 61 ? MINOR : null), created: iso(Date.now()), updated: iso(Date.now()) })), ...w.db.scenes];
    await hour(w);
    const keptBack = async () => Object.keys(JSON.parse((await w.h.kv.get("javstash/upcoming")) ?? "{}")).sort();
    assert.deepEqual(await keptBack(), upTo(3, 62), "one known to be left out is not kept at all");
    corrected(w, 62, MINOR);
    await hour(w);
    assert.deepEqual(await keptBack(), upTo(2, 63));
    // Only another source's row says it of this one, whose own copy waits as it was.
    await sceneIndex(w.h).put("stashdb", [{ ...theirsToo(63, MINOR), release_date: tomorrow }]);
    const into = written(w);
    later(DAY);
    await w.work();
    assert.deepEqual([...into].filter((id) => upTo(4, 61).includes(id)), [javs(64)]);
    assert.deepEqual(w.held().filter((id) => upTo(4, 61).includes(id)), [javs(64)]);
    assert.deepEqual(await keptBack(), []);
  }));

  it("is in no Favourite's history, and one held since before leaves as the history is read", withClock(T0, async () => {
    const w = months();
    const wren = credit(700, "Wren Alder", { birth_date: ADULT });
    w.db.scenes = [...w.db.scenes, ...many(4, 200).map((s, i) => ({ ...s, performers: [wren, ...cast(200 + i, i === 1 ? MINOR : null)] }))];
    await imported(w);
    // Seen in a list, and so held.
    await list(w, { q: "PIER-203" });
    await w.work();
    assert.ok(w.held().includes(javs(203)));
    w.db.scenes = w.db.scenes.map((s) => (s.id === uuid(203) ? { ...s, performers: [wren, ...cast(203, MINOR)] } : s));
    await stashGraphQL(w, "UpdatePerformerFavorite", "mutation UpdatePerformerFavorite($id: ID!, $favorite: Boolean!) { performerUpdate(input: { id: $id, favorite: $favorite }) { id } }", { id: javs(700), favorite: true });
    await w.work();
    assert.deepEqual(sorted(w.held().filter((id) => upTo(4, 200).includes(id))), [javs(200), javs(202)]);
    assert.deepEqual(ids(await list(w, { q: "PIER-203" })), []);
  }));
});

describe("JAVStash's Scenes dated ahead", () => {
  it("are kept as their dates, and asked for by id in one request on the day", withClock(T0, async () => {
    const w = months();
    const dated = (days: number) => iso(T0 + days * DAY).slice(0, 10);
    w.db.scenes = [...[61, 62, 63].map((n) => theirs(n, { release_date: dated(n === 63 ? 2 : 1), created: iso(T0), updated: iso(T0 - DAY) })), ...w.db.scenes];
    await imported(w);
    const byId = () => w.site.asked.filter((a) => a.query.startsWith("query ScenesById(")).map((a) => Object.values(a.variables).sort());
    const kept = async () => JSON.parse((await w.h.kv.get("javstash/upcoming")) ?? "{}") as unknown;
    const before = byId().length;
    assert.deepEqual(await kept(), { [javs(61)]: { release_date: dated(1) }, [javs(62)]: { release_date: dated(1) }, [javs(63)]: { release_date: dated(2) } });
    await hour(w);
    assert.deepEqual(byId().slice(before), [], "none is due");
    later(DAY);
    await w.work();
    await hour(w);
    assert.deepEqual(byId().slice(before), [[uuid(61), uuid(62)]]);
    assert.deepEqual([w.held().includes(javs(61)), w.held().includes(javs(62)), w.held().includes(javs(63))], [true, true, false]);
    assert.deepEqual(await kept(), { [javs(63)]: { release_date: dated(2) } });
  }));
});

describe("JAVStash not answering the sync", () => {
  it("a rejected key stops it, is said, and an accepted one sets it going", withClock(T0, async () => {
    const w = months({ stashdb: stashdb() });
    w.instead.answer = () => ({ status: 401, headers: {}, body: "" });
    await w.post(START);
    await w.runNow();
    await w.work();
    assert.deepEqual(heldOf(w, "javs-"), []);
    assert.match(await health(w), /JAVStash rejected the API key; correct it on JAVStash's card on Ether's Integrations page, or press Test connection there to ask again\./);
    assert.equal(await w.statusSays("javstash-next"), "Waits for an API key JAVStash accepts");
    delete w.instead.answer;
    assert.equal((await w.post(CARD_TEST)).ok, true);
    const accepted = Date.now();
    await w.workUntil(() => heldOf(w, "javs-").length > 0);
    assert.ok(Date.now() - accepted < 5 * 60_000, "not after the pause of a failed sync");
    await w.work();
    assert.deepEqual(sorted(heldOf(w, "javs-")), sorted(WITHIN));
    assert.doesNotMatch(await health(w), /JAVStash rejected/);
  }));

  it("rests as long as it says, StashDB's sync going on, and says a sync failed when it stays away", withClock(T0, async () => {
    const w = await imported(months({ stashdb: stashdb(), settings: { recentDays: 10 } }));
    w.instead.answer = () => ({ status: 429, headers: { "Retry-After": "1800" }, body: "" });
    const { length } = w.at;
    later(HOUR);
    await w.workUntil(() => w.at.length > length);
    const rested = w.at.at(-1)!;
    delete w.instead.answer;
    await w.workUntil(() => w.at.length > length + 1);
    assert.ok(w.at[length + 1]! - rested >= 1_800_000, `${w.at[length + 1]! - rested}`);
    w.site.down = true;
    for (let i = 0; i < 4; i++) await hour(w);
    assert.match(await health(w), /JAVStash/);
    assert.doesNotMatch(await health(w), /StashDB/);
    w.site.down = false;
    for (let i = 0; i < 2; i++) await hour(w);
    assert.equal(await health(w), "");
  }));
});

describe("what it costs JAVStash", () => {
  it("the first import of 30 days, 150 Scenes a day: 9 requests; then 8 an hour, and two a day more", withClock(T0, async () => {
    const w = javStashInstall(Array.from({ length: 4_500 }, (_, i) => theirs(i + 1, { release_date: iso(T0 - (i % 30) * DAY).slice(0, 10) })), { settings: { javstashRecentDays: 30 } });
    (w.db as StashDB).trending = async (most) => w.db.scenes.slice(0, most);
    await w.work();
    const walked = w.site.asked.length;
    await w.post(START);
    await w.runNow();
    assert.equal(w.h.storedItems(KIND).length, 4_500);
    const first = w.site.asked.slice(walked);
    assert.equal(first.length, 9);
    await w.work();
    later(HOUR);
    await w.work();
    const from = w.site.asked.length;
    for (let i = 0; i < 24; i++) await hour(w);
    const day = w.site.asked.slice(from);
    const trending = day.filter(({ variables }) => (variables.input as { sort?: string } | undefined)?.sort === "TRENDING");
    const byId = day.filter(({ variables }) => variables.input === undefined);
    assert.deepEqual([day.length, trending.length, byId.length], [194, 1, 1], "the trending Scenes, and those of them to be prepared ahead");
  }));
});
