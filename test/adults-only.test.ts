// A Scene with a Performer recorded as under 18 on its date is in no list, search or count, whatever its
// source and whatever brings it, and leaves Ether (`catalogue/adults-only.ts`, ADR-0013). Driven as an app
// and Ether do: a Viewer's requests, Background work, both sources answering over the host's HTTP.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { indexStep } from "../src/catalogue/index-task.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { askForImport } from "../src/catalogue/job.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { localLibraryPage } from "../src/local/page.ts";
import { localScanStep } from "../src/local/scan.ts";
import { prepare } from "../src/playback/prepare.ts";
import { resolve } from "../src/playback/resolve.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET, stashdbFor } from "../src/stashdb/key.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import type { FakeFile } from "../src/testing/fake-folders.ts";
import { FakeStashDB, iso, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, isThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { listedInEveryOrder } from "../src/testing/scene-library.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { thePornDBIndexFilled } from "../src/testing/work.ts";
import type { TpdbPerformer, TpdbScene, TpdbSite } from "../src/theporndb/client.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";
import { heldItems } from "../src/vela/held.ts";

const T0 = Date.parse("2026-12-28T10:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DATE = "2026-12-20";
/** Eighteen on `DATE`, that very day, and the day after. */
const EIGHTEEN = "2008-12-20";
const SEVENTEEN = "2008-12-21";
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const tpdbId = (n: number) => `tpdb-${tpdbUuid(n)}`;
const HARBOUR = { id: uuid(9001), name: "Harbour Pictures", parent: null };

/** StashDB's Scene `n`, of `DATE`, its Performers by their birth dates (null: unknown) and gender. */
const ours = (n: number, title: string, births: (string | null)[], more: Partial<StashScene> = {}, gender: string | null = "FEMALE"): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 400 * DAY), id: uuid(n), title, release_date: DATE, duration: 1800, tags: [], studio: HARBOUR,
  performers: births.map((birth_date, i) => ({ as: null, performer: { id: uuid(5000 + n * 10 + i), name: `Person ${n}-${i}`, disambiguation: null, gender, deleted: false, merged_into_id: null, aliases: [], birth_date } })) as StashScene["performers"],
  ...more,
});
const born = (scene: StashScene, birth: string, updated: number): StashScene => ({ ...scene, updated: iso(updated), performers: scene.performers.map((p) => ({ ...p, performer: { ...p.performer, birth_date: birth } })) });

const site: TpdbSite = { uuid: tpdbUuid(30, 1), id: 30, parent_id: null, network_id: null, name: "Pier Films", url: "https://pierfilms.example" };
const person = (n: number, birthday: string | null): TpdbPerformer => ({ id: tpdbUuid(n, 2), _id: n, name: `Guest ${n}`, disambiguation: null, aliases: [], extras: { gender: "Female", birthday, birthday_type: null, links: [] } });
const theirs = (n: number, title: string, who: TpdbPerformer, more: Partial<TpdbScene> = {}): TpdbScene => ({
  ...tpdbScene(n, DATE, T0 - 40 * DAY), title, site, duration: 1800, performers: [{ id: tpdbUuid(1000 + n, 3), _id: 1000 + n, name: who.name, parent: who }], ...more,
});

interface World {
  stashdb?: StashScene[];
  theporndb?: TpdbScene[];
  people?: TpdbPerformer[];
  /** Those of StashDB's the walk put in the index before this rule. */
  indexed?: StashScene[];
  /** Items written before this rule. */
  held?: StashScene[];
  settings?: Record<string, unknown>;
  /** The sources' walks into the index have not begun. */
  filling?: true;
}

async function install({ stashdb = [], theporndb = [], people = [], indexed = [], held = [], settings = {}, filling }: World) {
  const db = new FakeStashDB();
  db.scenes = stashdb;
  const tpdb = new FakeThePornDB(() => Date.now());
  Object.assign(tpdb, { scenes: theporndb, performers: people, sites: [site] });
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  if (theporndb.length > 0) h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, packFavourites: false, recentDays: 0, theporndbRecentDays: 0, ...settings }) };
  const wire = stashdbFetch(db);
  (h as unknown as { http: unknown }).http = httpOf((request: HostFetchRequest) => (isThePornDB(request.url) ? tpdb.fetch(request) : wire(request)));
  if (indexed.length > 0) await sceneIndex(h).put("stashdb", indexed);
  if (held.length > 0) {
    await h.kinds.upsert(KIND, held.map((s) => sceneToItem(s, true)));
    await sceneIndex(h).put("stashdb", held.map((scene) => ({ scene, fields: { availability: "yes", held: "yes" } })));
  }
  if (!filling) {
    await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 1, total: 1, caughtUp: true } }));
    await thePornDBIndexFilled(h, { changedFrom: T0 });
  }
  return { h, db, tpdb, held: () => h.storedItems(KIND).map((i) => i.title).sort() };
}
type Install = Awaited<ReturnType<typeof install>>;

const SCENES = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }";
/** The titles a list shows, which its count agrees with. */
async function listed(w: { h: MemoryHost }, filter: Record<string, unknown> = {}, scene_filter: Record<string, unknown> = {}): Promise<string[]> {
  const found = (await stashGraphQL(w, "FindScenes", SCENES, { filter: { page: 1, per_page: 40, sort: "title", ...filter }, scene_filter })).findScenes as { count: number; scenes: { title: string }[] };
  assert.equal(found.count, found.scenes.length);
  return found.scenes.map((s) => s.title).sort();
}
const opened = async (w: { h: MemoryHost }, id: string) => (await stashGraphQL(w, "FindScene", "query FindScene($id: ID) { findScene(id: $id) { id title } }", { id })).findScene as { title: string } | null;

/** The sync's or the import's steps from `at` until it ends. */
async function sync({ h, db }: Install, at: number): Promise<void> {
  let t = at;
  for (let i = 0; i < 400; i++) {
    const step = await catalogueStep(h, { stashdb: db, now: () => iso((t += 1000)) });
    if (step.done || step.continueInMs === undefined) return;
  }
  throw new Error("did not finish");
}

describe("a Performer under 18 on the Scene's date", () => {
  // Rows as they were written before the rule: an item says nothing of a birth after the Scene, a row does.
  const allowed = [
    ours(1, "Eighteen that day", [EIGHTEEN]),
    ours(2, "No birth date", [null]),
    ours(3, "No date", [SEVENTEEN], { release_date: null }),
    ours(4, "Eighteen some day of the year", ["2008"]),
    ours(5, "Year alone", ["2002-05-05"], { release_date: "2020" }),
    ours(6, "Nobody named", []),
  ];
  const barred = [
    ours(11, "Seventeen", [SEVENTEEN]),
    ours(12, "Seventeen beside another", ["1990-01-01", SEVENTEEN]),
    ours(13, "Seventeen, a man", [SEVENTEEN], {}, "MALE"),
    ours(14, "Seventeen, no gender", [SEVENTEEN], {}, null),
    ours(15, "Born that day", [DATE]),
  ];

  it("is in no list, in any order, whoever the lists show and whatever else is asked", async () => {
    const scenes = [...allowed, ...barred];
    const want = allowed.map((s) => s.title!);
    const history = { rated: Object.fromEntries(scenes.map((s) => [s.id, 80])), played: scenes.map((s) => s.id) };
    await listedInEveryOrder({ list: [], scenes, want });
    // An item says the age of a Performer of no gender only where the lists show everyone; the row of a source's Scene always does.
    for (const list of [["FEMALE"], ["MALE"]]) await listedInEveryOrder({ list, scenes: scenes.filter((s) => !s.title!.endsWith("no gender")), want });
    const played = { play_count: { value: 0, modifier: "GREATER_THAN" } };
    await listedInEveryOrder({ list: [], scenes, want, history, filter: played });
    await listedInEveryOrder({ list: [], scenes, want: [allowed[0]!.title!], local: { matched: [allowed[0]!.title!, barred[0]!.title!] }, filter: { local_matched: true } });
    await listedInEveryOrder({ list: [], scenes, want: ["Eighteen some day of the year", "Eighteen that day"], q: "Eighteen" });
  });

  it("is in no list from rows StashDB's walk wrote before the rule, a birth after the Scene's date included", withClock(T0, async () => {
    const after = ours(16, "Born after it", ["2027-01-01"]);
    const w = await install({ stashdb: [...allowed, ...barred, after], indexed: [...allowed, ...barred, after] });
    assert.deepEqual(await listed(w), allowed.map((s) => s.title).sort());
    assert.deepEqual(w.held().filter((t) => !allowed.some((s) => s.title === t)), [], "and none was fetched");
  }));
});

describe("what a source gives", () => {
  const good = ours(1, "Harbour One", [EIGHTEEN]);
  const bad = ours(2, "Harbour Two", [SEVENTEEN]);

  it("leaves it out of an import, and of the syncs after it", withClock(T0, async () => {
    const w = await install({ stashdb: [good, bad], settings: { recentDays: 30 } });
    await askForImport(w.h);
    await sync(w, T0);
    assert.deepEqual(w.held(), ["Harbour One"]);
    w.db.scenes = [...w.db.scenes, ...[ours(3, "Harbour Three", [SEVENTEEN]), ours(4, "Harbour Four", [EIGHTEEN])].map((s) => ({ ...s, created: iso(T0 + HOUR), updated: iso(T0 + HOUR) }))];
    await sync(w, T0 + 2 * HOUR);
    assert.deepEqual(w.held(), ["Harbour Four", "Harbour One"]);
    assert.deepEqual(await listed(w), ["Harbour Four", "Harbour One"]);
  }));

  it("takes one out when a birth date is corrected there, and brings it back when that is corrected again", withClock(T0, async () => {
    const w = await install({ stashdb: [good], settings: { recentDays: 30 } });
    await askForImport(w.h);
    await sync(w, T0);
    const performer = good.performers[0]!.performer.id;
    // An edit of the Performer alone: StashDB does not say their Scenes changed.
    const edited = (id: string, at: number) => ({ id, operation: "MODIFY", closed: iso(at), target: { id: performer }, merge_sources: [], details: { birthdate: "changed" } });
    w.db.scenes = [{ ...born(good, SEVENTEEN, 0), updated: good.updated }];
    w.db.editsBy["performer-renames"] = [edited("e1", T0 + HOUR)] as never;
    await sync(w, T0 + 2 * HOUR);
    assert.deepEqual([w.held(), await listed(w)], [[], []]);
    w.db.scenes = [good];
    w.db.editsBy["performer-renames"].unshift(edited("e2", T0 + 3 * HOUR) as never);
    await sync(w, T0 + 4 * HOUR);
    assert.deepEqual(await listed(w), ["Harbour One"]);
  }));

  it("reads on past it in the walk that fills the Scene index", withClock(T0, async () => {
    // More than a page of them together, first and between.
    const many = Array.from({ length: 450 }, (_, i) => ours(100 + i, `Harbour ${i}`, [i < 120 || i % 3 === 0 ? SEVENTEEN : EIGHTEEN]));
    const w = await install({ stashdb: many, filling: true });
    w.db.tooLargeOver = 100;
    await askForImport(w.h);
    for (let i = 0, now = T0; i < 500; i++) if ((await indexStep(w.h, (now += 1000), { stashdb: w.db })).done) break;
    const want = many.filter((s) => s.performers[0]!.performer.birth_date === EIGHTEEN).length;
    const found = (await stashGraphQL(w, "FindScenes", SCENES, { filter: { page: 1, per_page: 1 }, scene_filter: {} })).findScenes as { count: number };
    assert.equal(found.count, want);
    assert.equal((await sceneIndex(w.h).status()).rows.stashdb, many.length, "each read once");
  }));

  it("never shows it in a live search while the index fills, from either source", withClock(T0, async () => {
    const w = await install({
      stashdb: [good, bad], filling: true,
      theporndb: [theirs(21, "Harbour Pier One", person(1, "1990-01-01")), theirs(22, "Harbour Pier Two", person(2, SEVENTEEN))],
    });
    assert.deepEqual(await listed(w, { q: "Harbour" }), ["Harbour One", "Harbour Pier One"]);
    assert.deepEqual(w.held(), ["Harbour One", "Harbour Pier One"]);
  }));

  it("does not find it by id, link or hash", withClock(T0, async () => {
    const [OSHASH, PHASH] = ["0123456789abcdef", "fedcba9876543210"];
    const w = await install({
      stashdb: [good, { ...bad, fingerprints: [{ hash: OSHASH, algorithm: "OSHASH", duration: 1800, submissions: 2, reports: 0 }] as StashScene["fingerprints"] }],
      theporndb: [theirs(22, "Pier Two", person(2, SEVENTEEN), { hashes: [{ hash: PHASH, type: "PHASH", duration: 1800 }] } as Partial<TpdbScene>)],
      indexed: [good],
    });
    const asked = [uuid(2), `https://stashdb.org/scenes/${uuid(2)}`, OSHASH, tpdbUuid(22), tpdbId(22), `https://api.theporndb.net/scenes/${tpdbUuid(22)}`, PHASH];
    for (const q of asked) assert.deepEqual(await listed(w, { q }), [], q);
    for (const id of [uuid(2), tpdbId(22)]) assert.equal(await opened(w, id), null, id);
    assert.deepEqual(await listed(w, { q: uuid(1) }), ["Harbour One"]);
    assert.deepEqual(w.held(), ["Harbour One"]);
  }));

  it("leaves it out of a Favourite's history, on either source", withClock(T0, async () => {
    const guest = person(1, "1990-01-01");
    const w = await install({ stashdb: [good, bad, ours(3, "Harbour Three", [null])], theporndb: [theirs(21, "Pier One", guest), theirs(22, "Pier Two", person(2, SEVENTEEN))], people: [guest] });
    await askForImport(w.h);
    const favourite = "mutation UpdateStudioFavorite($id: ID!, $favorite: Boolean!) { studioUpdate(input: { id: $id, favorite: $favorite }) { id favorite } }";
    for (const id of [HARBOUR.id, `tpdb-${site.uuid}`]) await stashGraphQL(w, "UpdateStudioFavorite", favourite, { id, favorite: true });
    await runBackgroundWork(w);
    assert.deepEqual(w.held(), ["Harbour One", "Harbour Three", "Pier One"]);
  }));

  it("does not show ThePornDB's copy, without the birth date, of one StashDB says it of", withClock(T0, async () => {
    const on = { id: uuid(9002), name: "Pier Films", parent: null };
    const guest = person(1, null);
    const copy = ours(2, "Pier Night", [SEVENTEEN], { studio: on });
    copy.performers[0]!.performer.name = guest.name;
    const w = await install({ stashdb: [copy], indexed: [copy], theporndb: [theirs(21, "Pier Night", guest)], people: [guest] });
    w.db.details.studio = () => ({ urls: [{ url: "https://pierfilms.example/" }] });
    assert.deepEqual(await listed(w, { q: tpdbUuid(21) }), []);
    assert.deepEqual(w.held(), []);
  }));

  it("takes ThePornDB's out when a birthday is corrected there", withClock(T0, async () => {
    const guest = person(1, "1990-01-01");
    const w = await install({ theporndb: [theirs(21, "Pier One", guest)], people: [guest] });
    assert.deepEqual(await listed(w, { q: tpdbUuid(21) }), ["Pier One"]);
    await runBackgroundWork(w);
    assert.deepEqual(w.held(), ["Pier One"]);
    // The Performer alone changes: ThePornDB does not say their Scenes did.
    guest.extras!.birthday = SEVENTEEN;
    Object.assign(guest, { last_updated: new Date(Date.now() + HOUR).toISOString() });
    mock.timers.setTime(Date.now() + 2 * HOUR);
    await runBackgroundWork(w);
    assert.deepEqual([w.held(), await listed(w)], [[], []]);
  }));
});

describe("one held in Ether since before the rule", () => {
  const good = ours(1, "Harbour One", [EIGHTEEN]);
  const bad = ours(2, "Harbour Two", [SEVENTEEN]);
  const after = ours(3, "Harbour Three", ["2027-01-01"]);

  it("is not found, opened or played, though a Viewer played it, and leaves at the next Background work", withClock(T0, async () => {
    const w = await install({ stashdb: [good, bad, after], held: [good, bad, after] });
    await w.h.kv.put("watch/12/5", JSON.stringify(Object.fromEntries([good, bad, after].map((s) => [s.id, { plays: 1, playedAt: T0 - HOUR, rating: 80 }]))));
    assert.deepEqual(await listed(w), ["Harbour One"]);
    assert.deepEqual(await listed(w, {}, { play_count: { value: 0, modifier: "GREATER_THAN" } }), ["Harbour One"]);
    assert.equal((await opened(w, good.id))?.title, "Harbour One");
    assert.deepEqual((await heldItems(w.h, [good.id, bad.id, after.id])).map((i) => i.title), ["Harbour One"], "nor by Ether's own apps");
    for (const scene of [bad, after]) {
      assert.equal(await opened(w, scene.id), null, scene.title!);
      const item = w.h.storedItems(KIND).find((i) => i.id === scene.id) as KindItemInput;
      assert.deepEqual(await resolve(w.h, { item }), { sources: [], reasons: ["The plugin does not have this Scene."] });
      assert.deepEqual(await prepare(w.h, { item }), { done: true, progress: "The plugin does not have this Scene." });
    }
    await runBackgroundWork(w);
    assert.deepEqual(w.held(), ["Harbour One"]);
    assert.deepEqual(await listed(w), ["Harbour One"]);
  }));
});

describe("a Local file of one", () => {
  const ROOT = "/Volumes/media/scenes";
  const MD5 = "9e107d9d372bb6826bd81d3542a419d6";
  const file: FakeFile = { size: 1_500_000_000, mtime: 1_732_000_000, md5: MD5, oshash: "a1b2c3d4e5f60718", phash: "f0e1d2c3b4a59687", video: { durationSec: 1800, width: 1920, height: 1080 } };

  it("is shown nowhere, as that Scene or as a Local Scene", async () => {
    const h = new MemoryHost({ folders: { [ROOT]: { "Harbour Two.mp4": file } } });
    (h as unknown as Record<string, unknown>).settings = { get: () => ({}) };
    const db = new FakeStashDB();
    db.scenes = [ours(2, "Harbour Two", [SEVENTEEN], { fingerprints: [{ hash: file.oshash, algorithm: "OSHASH", duration: 1800, submissions: 2, reports: 0 }] as StashScene["fingerprints"] })];
    (h as unknown as { http: unknown }).http = httpOf(stashdbFetch(db));
    await sceneIndex(h).put("stashdb", db.scenes);
    for (let i = 0; i < 2000; i++) if ((await localScanStep(h, { stashdb: stashdbFor(h, "key") })).done) break;
    assert.deepEqual(h.storedItems(KIND), []);
    assert.deepEqual(await listed({ h }), []);
    const page = await localLibraryPage(h, {});
    assert.deepEqual(page.data.matched, []);
  });
});
