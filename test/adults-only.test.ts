// A Scene with a Performer recorded as under 18 on its date is in no list, search or count, whatever its
// source and whatever brings it, and leaves Ether, and so does one with a Tag that says so (`catalogue/adults-only.ts`, ADR-0013). Driven as an app
// and Ether do: a Viewer's requests, Background work, both sources answering over the host's HTTP.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { itemLeftOutByAge } from "../src/catalogue/adults-only.ts";
import { importOptions } from "../src/catalogue/import-options.ts";
import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { indexStep } from "../src/catalogue/index-task.ts";
import { indexWalked } from "../src/catalogue/index-writes.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { NO_FILTERS } from "../src/catalogue/filters.ts";
import { askForImport } from "../src/catalogue/job.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { localSceneId } from "../src/catalogue/scene-id.ts";
import { upsertScenes } from "../src/catalogue/scene-writes.ts";
import { writeScenes } from "../src/catalogue/write-scenes.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { JAVSTASH_KEY_SECRET, javStashNow } from "../src/javstash/key.ts";
import { CATALOGUE_KINDS } from "../src/local/edit.ts";
import { localLibraryPage } from "../src/local/page.ts";
import { editorOptions } from "../src/local/pickers.ts";
import { localSceneItem } from "../src/local/scenes.ts";
import { localScanStep } from "../src/local/scan.ts";
import { prepare } from "../src/playback/prepare.ts";
import { fetchById } from "../src/lookups/by-id.ts";
import { resolve } from "../src/playback/resolve.ts";
import type { StashDB, StashScene } from "../src/stashdb/client.ts";
import { stashRoute } from "../src/stash/routes.ts";
import { API_KEY_SECRET, stashdbFor } from "../src/stashdb/key.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import type { FakeFile } from "../src/testing/fake-folders.ts";
import { FakeStashDB, iso, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, isThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { listedInEveryOrder } from "../src/testing/scene-library.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { thePornDBIndexFilled } from "../src/testing/work.ts";
import type { TpdbPerformer, TpdbScene, TpdbSite } from "../src/theporndb/client.ts";
import { indexThePornDBScenes, noteIfCreatorsOwn, pageAgain } from "../src/theporndb/index-walk.ts";
import { THEPORNDB_KEY_SECRET, thePornDBFor } from "../src/theporndb/key.ts";
import { noteMergedInto } from "../src/theporndb/merged.ts";
import { writePair } from "../src/theporndb/performer-pair-store.ts";
import { graphScenes, scenesFromGraph } from "../src/theporndb/scenes-by-id.ts";
import { thePornDBSceneIn, thePornDBSourceFor } from "../src/theporndb/source.ts";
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
  /** JAVStash's, by the ids it has them by; with its key saved. */
  javstash?: StashScene[];
  /** Those of StashDB's the walk put in the index before this rule. */
  indexed?: StashScene[];
  /** Items written before this rule. */
  held?: StashScene[];
  settings?: Record<string, unknown>;
  /** The sources' walks into the index have not begun. */
  filling?: true;
}

async function install({ stashdb = [], theporndb = [], people = [], javstash, indexed = [], held = [], settings = {}, filling }: World) {
  const db = new FakeStashDB();
  db.scenes = stashdb;
  const tpdb = new FakeThePornDB(() => Date.now());
  Object.assign(tpdb, { scenes: theporndb, performers: people, sites: [site] });
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  if (theporndb.length > 0) h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
  (h as unknown as { settings: unknown }).settings = { get: () => ({ packFavourites: false, recentDays: 0, theporndbRecentDays: 0, ...settings }) };
  const wire = stashdbFetch(db);
  const javs = new FakeJavStash(javstash ?? []);
  if (javstash) h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
  (h as unknown as { http: unknown }).http = httpOf((request: HostFetchRequest) => (javs.owns(request) ? javs.fetch(request) : isThePornDB(request.url) ? tpdb.fetch(request) : wire(request)));
  if (indexed.length > 0) await sceneIndex(h).put("stashdb", indexed);
  if (held.length > 0) {
    await h.kinds.upsert(KIND, held.map((s) => sceneToItem(s, true)));
    await sceneIndex(h).put("stashdb", held.map((scene) => ({ scene, fields: { availability: "yes", held: "yes" } })));
  }
  if (!filling) {
    await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 1, total: 1, caughtUp: true } }));
    await thePornDBIndexFilled(h, { changedFrom: T0 });
  }
  return { h, db, tpdb, javs, held: () => h.storedItems(KIND).map((i) => i.title).sort() };
}
type Install = Awaited<ReturnType<typeof install>>;
/** ThePornDB's Scenes put in the index as its walk puts them. */
async function walked({ h, tpdb }: Install): Promise<void> {
  const client = thePornDBFor(h, FakeThePornDB.TOKEN);
  for (const s of tpdb.scenes) {
    mock.timers.setTime(Date.now() + 5_000);
    await indexThePornDBScenes(h, [(await thePornDBSceneIn(client, "scenes", s.id))!], Date.now());
  }
}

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
    ours(4, "Eighteen all that year", ["2001"], { release_date: "2020-01-02" }),
    ours(5, "Eighteen before the Scene's year", ["2001-12-31"], { release_date: "2020" }),
    ours(6, "Nobody named", []),
  ];
  const barred = [
    ours(11, "Seventeen", [SEVENTEEN]),
    ours(12, "Seventeen beside another", ["1990-01-01", SEVENTEEN]),
    ours(13, "Seventeen, a man", [SEVENTEEN], {}, "MALE"),
    ours(14, "Seventeen, no gender", [SEVENTEEN], {}, null),
    ours(15, "Born that day", [DATE]),
  ];
  // Where only a year or a month is known, or two dates of the Scene are, whoever may have been under 18 was.
  const inDoubt = [
    ours(21, "Eighteen some day of the year", ["2002"], { release_date: "2020-01-02" }),
    ours(22, "Eighteen some day of the month", ["2008-12"]),
    ours(23, "Year alone", ["2002-05-05"], { release_date: "2020" }),
    ours(24, "Seventeen as it was made", ["2008-12-15"], { production_date: "2026-12-10" }),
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
    await listedInEveryOrder({ list: [], scenes, want: allowed.map((s) => s.title!).filter((t) => t.startsWith("Eighteen")), q: "Eighteen" });
  });

  it("is in no list from rows StashDB's walk wrote before the rule, a birth after the Scene's date included", withClock(T0, async () => {
    const after = ours(16, "Born after it", ["2027-01-01"]);
    const w = await install({ stashdb: [...allowed, ...barred, after], indexed: [...allowed, ...barred, after] });
    assert.deepEqual(await listed(w), allowed.map((s) => s.title).sort());
    assert.deepEqual(w.held().filter((t) => !allowed.some((s) => s.title === t)), [], "and none was fetched");
  }));

  it("counts as under 18 wherever the dates known leave it open", withClock(T0, async () => {
    const w = await install({ stashdb: [...allowed, ...inDoubt], indexed: [...allowed, ...inDoubt] });
    const want = allowed.map((s) => s.title).sort();
    assert.deepEqual(await listed(w), want);
    for (const scene of inDoubt) {
      assert.deepEqual(await listed(w, { q: scene.id }), [], scene.title!);
      assert.equal(await opened(w, scene.id), null, scene.title!);
    }
    assert.deepEqual(w.held(), want);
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

  it("opens one again as soon as it is listed, once a birth date is corrected there", withClock(T0, async () => {
    const [early, later] = [ours(1, "Pier One", [SEVENTEEN]), ours(2, "Pier Two", [SEVENTEEN], { release_date: "2026-12-25" })];
    later.performers = early.performers;
    const w = await install({ stashdb: [early, later], indexed: [early], held: [later] });
    let birth_date = SEVENTEEN;
    w.db.details.performer = () => ({ birth_date });
    assert.deepEqual([await listed(w), (await opened(w, later.id))?.title], [["Pier Two"], "Pier Two"]);
    birth_date = "1990-01-01";
    w.db.scenes = [early, later].map((s) => born(s, birth_date, T0));
    await indexWalked(w.h, "stashdb", w.db.scenes);
    assert.deepEqual([await listed(w), (await opened(w, early.id))?.title], [["Pier One", "Pier Two"], "Pier One"]);
  }));

  it("does not show one whose Performer's birth date StashDB has changed, before the sync comes to that", withClock(T0, async () => {
    const w = await install({ stashdb: [good], held: [good] });
    const asked = "query FindScene($id: ID) { findScene(id: $id) { id title performers { id birthdate } } }";
    w.db.scenes = [born(good, SEVENTEEN, T0)];
    (w.db.details as Record<string, unknown>).performer = () => ({ birth_date: SEVENTEEN });
    assert.deepEqual(await listed(w), ["Harbour One"]);
    assert.equal((await stashGraphQL(w, "FindScene", asked, { id: good.id })).findScene, null);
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

  it("takes ThePornDB's that only the index has out too, before anybody looks", withClock(T0, async () => {
    const guest = person(1, "1990-01-01");
    const w = await install({ theporndb: [theirs(21, "Pier One", guest, { date: "2026-10-01" })], people: [guest] });
    // Another of theirs is kept, so that ThePornDB's changes of them are followed.
    w.tpdb.scenes.push(theirs(22, "Pier Two", guest));
    await walked(w);
    await listed(w, { q: tpdbUuid(22) });
    await runBackgroundWork(w);
    guest.extras!.birthday = SEVENTEEN;
    Object.assign(guest, { last_updated: new Date(Date.now() + HOUR).toISOString() });
    mock.timers.setTime(Date.now() + 2 * HOUR);
    await runBackgroundWork(w);
    assert.deepEqual([w.held(), await listed(w)], [[], []]);
  }));
});

describe("a birthday only the site itself has of its Performer", () => {
  /** ThePornDB's shared record of them has none, and so GraphQL gives none. */
  const bySite = (n: number, title: string, birthday: string | null, more: Partial<TpdbScene> = {}): TpdbScene => {
    const scene = theirs(n, title, person(n, null), more);
    (scene.performers[0] as { extra?: unknown }).extra = { gender: "Female", birthday };
    return scene;
  };
  const changedAt = (at: number) => iso(at).replace(/\.\d{3}Z$/, ".000000Z");
  /** Scenes asked of REST by themselves. */
  const askedAlone = (w: Install) => w.tpdb.received.map((r) => new URL(r.url).pathname).filter((p) => /^\/scenes\/[0-9a-f-]{36}$/.test(p)).map((p) => p.slice(8));

  it("leaves its Scene out still when ThePornDB lists that as changed", withClock(T0, async () => {
    const scene = bySite(21, "Pier One", SEVENTEEN);
    const w = await install({ theporndb: [scene, bySite(22, "Pier Two", null)] });
    assert.deepEqual([await listed(w, { q: tpdbUuid(21) }), await listed(w, { q: tpdbUuid(22) })], [[], ["Pier Two"]]);
    for (const s of w.tpdb.scenes) s.last_updated = changedAt(T0 + HOUR);
    mock.timers.setTime(T0 + 2 * DAY);
    await runBackgroundWork(w);
    assert.deepEqual([await listed(w), w.held()], [["Pier Two"], ["Pier Two"]]);
    assert.equal(await opened(w, tpdbId(21)), null);
  }));

  it("leaves out one that comes first among the changed Scenes, which is asked for by itself", withClock(T0, async () => {
    const w = await install({ theporndb: [], people: [] });
    w.h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
    const at = { created: changedAt(T0 + HOUR), last_updated: changedAt(T0 + HOUR) };
    w.tpdb.scenes = [bySite(21, "Pier One", SEVENTEEN, at), bySite(22, "Pier Two", null, at), theirs(23, "Pier Three", person(3, "1990-01-01"), at)];
    mock.timers.setTime(T0 + 2 * DAY);
    await runBackgroundWork(w);
    assert.deepEqual(await listed(w), ["Pier Three", "Pier Two"]);
    assert.deepEqual(askedAlone(w).sort(), [tpdbUuid(21), tpdbUuid(22)], "not the one whose Performer has a birth date");
  }));

  it("still leaves its Scene out when that is asked for by id", withClock(T0, async () => {
    const w = await install({ theporndb: [bySite(21, "Pier One", SEVENTEEN)] });
    await walked(w);
    assert.equal((await fetchById(w.h, [tpdbId(21)], Date.now() + 5_000)).get(tpdbId(21)), null);
  }));

  it("takes a held one out as it is opened", withClock(T0, async () => {
    const scene = bySite(21, "Pier One", null);
    const w = await install({ theporndb: [scene] });
    assert.deepEqual(await listed(w, { q: tpdbUuid(21) }), ["Pier One"]);
    (scene.performers[0] as { extra: { birthday: string } }).extra.birthday = SEVENTEEN;
    mock.timers.setTime(T0 + 2 * DAY);
    const asked = "query FindScene($id: ID) { findScene(id: $id) { id title performers { id birthdate } } }";
    assert.equal((await stashGraphQL(w, "FindScene", asked, { id: tpdbId(21) })).findScene, null);
    assert.deepEqual([w.held(), await listed(w)], [[], []]);
  }));
});

describe("a Scene both sources have", () => {
  const on = { id: uuid(9002), name: "Pier Films", parent: null };
  const guest = person(1, SEVENTEEN);
  const copy = ours(2, "Pier Night", [null], { studio: on });
  copy.performers[0]!.performer.name = guest.name;

  it("is out from StashDB too when ThePornDB alone has the birth date, and so is its item", withClock(T0, async () => {
    const w = await install({ stashdb: [copy], held: [copy], theporndb: [theirs(21, "Pier Night", guest)], people: [guest] });
    w.db.details.studio = () => ({ urls: [{ url: "https://pierfilms.example/" }] });
    assert.deepEqual(await listed(w), ["Pier Night"], "until ThePornDB's is read");
    await walked(w);
    assert.deepEqual(await listed(w), []);
    assert.equal(await opened(w, copy.id), null);
    const item = w.h.storedItems(KIND)[0]!;
    assert.deepEqual(await resolve(w.h, { item }), { sources: [], reasons: ["The plugin does not have this Scene."] });
    await runBackgroundWork(w);
    assert.deepEqual([w.held(), await listed(w), await listed(w, { q: copy.id })], [[], [], []]);
    assert.deepEqual(w.held(), [], "nor written again");
  }));
});

// `catalogue/leave-by-age.ts` lists them. The same title of the other source is listed until then, and has no birth date.
describe("each way a source's answer comes, whatever becomes of its Scene after", () => {
  const OSHASH = "0123456789abcdef";
  const guest = person(1, SEVENTEEN);
  const isBarred = async (w: Install, id: string) => (await (await sceneIndex(w.h).at()).leftOutByAge([id])).size > 0;
  const gone = async (w: Install, id: string, title: string) => {
    assert.ok(await isBarred(w, id), "before anybody looks");
    assert.deepEqual([await listed(w, { q: title }), await opened(w, id)], [[], null]);
    await runBackgroundWork(w);
    assert.deepEqual([w.held(), await listed(w)], [[], []]);
  };

  interface Becomes { list?: "jav" | "movies"; more?: Partial<TpdbScene>; studio?: string; merged?: true }
  /** What becomes of ThePornDB's Scene 21, beside StashDB's 2. */
  const BECOMES = {
    "that gets a row": {},
    "Merged into StashDB's, its Performer under another name": { merged: true, more: { title: "Pier Evening", performers: [{ id: tpdbUuid(1021, 3), _id: 1021, name: "Guest One", parent: { ...guest, name: "Guest One" } }] } },
    "that is a creator's own": { studio: guest.name },
    "that is a JAV title": { list: "jav", more: { type: "JAV", external_id: "pier-201", title: "Pier Evening" } },
    "that is a movie": { list: "movies", more: { type: "Movie" } },
  } satisfies Record<string, Becomes>;
  const beside = async ({ list, more = {}, studio = site.name, merged }: Becomes) => {
    const copy = ours(2, "Pier Night", [null], { code: list ? "PIER-201" : null, studio: { id: uuid(9002), name: studio, parent: null } });
    copy.performers[0]!.performer.name = guest.name;
    const scene = theirs(21, "Pier Night", guest, { site: { ...site, name: studio }, hashes: [{ hash: OSHASH, type: "OSHASH", duration: 1800 }] as TpdbScene["hashes"], ...more });
    const w = await install({ stashdb: [copy], held: [copy], theporndb: [scene], people: [guest] });
    w.db.details.studio = () => ({ urls: [{ url: "https://pierfilms.example/" }] });
    Object.assign(w.tpdb, { scenes: [], sites: [{ ...site, name: studio }], [list ?? "scenes"]: [scene] });
    if (merged) await noteMergedInto(w.h, tpdbId(21), copy.id);
    assert.deepEqual(await listed(w), ["Pier Night"]);
    const client = thePornDBFor(w.h, FakeThePornDB.TOKEN);
    return { w, client, source: thePornDBSourceFor(w.h, client), scene };
  };
  const byId = ({ client }: Beside, list: "scenes" | "jav" | "movies" = "scenes") => thePornDBSceneIn(client, list, tpdbUuid(21));
  type Beside = Awaited<ReturnType<typeof beside>>;
  const WAYS: Record<string, (b: Beside) => Promise<unknown>> = {
    "by its id": (b) => byId(b),
    "by its number": ({ source }) => source.sceneByNumber!(21),
    "by a hash": ({ source }) => source.scenesByHashes([[{ hash: OSHASH, algorithm: "OSHASH" }]]),
    "by a search": ({ source }) => source.search("Pier", 25),
    "in GraphQL": async ({ w, client }) => scenesFromGraph(w.h, (await graphScenes(client, [tpdbUuid(21)])).found),
    "on a page of the walk of its sites asked for again": ({ w, client }) => pageAgain(w.h, client, { list: "cu", page: 1 }, Date.now()),
    "on the first page of a site under nobody": ({ w, client }) => noteIfCreatorsOwn(w.h, client, 30),
    "among the changes": async ({ w, scene }) => {
      scene.last_updated = iso(T0 + HOUR).replace(/\.\d{3}Z$/, ".000000Z");
      mock.timers.setTime(T0 + 2 * DAY);
      await runBackgroundWork(w);
    },
  };
  for (const what of ["that gets a row", "Merged into StashDB's, its Performer under another name", "that is a creator's own"] as const) {
    for (const [how, ask] of Object.entries(WAYS)) {
      it(`ThePornDB's ${what}, ${how}`, withClock(T0, async () => {
        const b = await beside(BECOMES[what]);
        await ask(b);
        await gone(b.w, uuid(2), "Pier Night");
      }));
    }
  }
  for (const what of ["that is a JAV title", "that is a movie"] as const) {
    it(`ThePornDB's ${what}, by its id`, withClock(T0, async () => {
      const b = await beside(BECOMES[what]);
      await byId(b, BECOMES[what].list);
      await gone(b.w, uuid(2), "Pier Night");
    }));
  }

  const BOX: Record<string, (db: StashDB, scene: StashScene) => Promise<unknown>> = {
    scenesByUpdated: (db) => db.scenesByUpdated(1, 25),
    scenesByDate: (db) => db.scenesByDate(1, 25),
    scenesByCreated: (db, s) => db.scenesByCreated(1, 25, { by: "performers", ids: [s.performers[0]!.performer.id] }),
    trending: (db) => db.trending!(25),
    scenesOn: (db, s) => db.scenesOn!(DATE, [s.performers[0]!.performer.id], 25),
    studioScenesNear: (db) => db.studioScenesNear!(DATE, [HARBOUR.id], 25),
    studioScenesOn: (db) => db.studioScenesOn!([{ studioId: HARBOUR.id, date: DATE }]),
    searchScenes: (db) => db.searchScenes("Pier", 25),
    scenesByCode: (db) => db.scenesByCode!(["PIER-201"], []),
    scenesById: (db, s) => db.scenesById!([s.id]),
    scenesByFingerprints: (db) => db.scenesByFingerprints([[{ hash: OSHASH, algorithm: "OSHASH" }]]),
    scene: (db, s) => db.scene(s.id),
  };
  for (const [method, ask] of Object.entries(BOX)) {
    it(`a stash-box's, by ${method}`, withClock(T0, async () => {
      const says = ours(201, "Pier Night", [SEVENTEEN], { code: "PIER-201", fingerprints: [{ hash: OSHASH, algorithm: "OSHASH", duration: 1800, submissions: 2, reports: 0 }] as StashScene["fingerprints"] });
      const w = await install({ stashdb: [says] });
      Object.assign(w.db, { trending: async () => [says] });
      const theirsId = `javs-${uuid(301)}`;
      await indexWalked(w.h, "javstash", [{ ...ours(301, "Pier Night in Japan", [null], { code: "PIER-201" }), id: theirsId }]);
      assert.ok(!(await isBarred(w, theirsId)));
      await ask(stashdbFor(w.h, "key"), says);
      await gone(w, theirsId, "Pier Night in Japan");
    }));
  }
  it("JAVStash's, under the plugin's ids", withClock(T0, async () => {
    const copy = ours(2, "Pier Night", [null], { code: "PIER-201" });
    const w = await install({ stashdb: [copy], held: [copy], javstash: [ours(201, "Pier Night in Japan", [SEVENTEEN], { code: "PIER-201" })] });
    const [found] = await javStashNow(w.h, FakeJavStash.KEY).scenesByCode!(["PIER-201"], []);
    assert.equal(found!.id, `javs-${uuid(201)}`);
    await gone(w, copy.id, "Pier Night");
  }));

  it("ThePornDB's Merged into StashDB's under other names, StashDB's in the index alone, whichever comes first", withClock(T0, async () => {
    const becomes: Becomes = BECOMES["Merged into StashDB's, its Performer under another name"];
    for (const first of [true, false]) {
      const copy = ours(2, "Pier Night", [null], { studio: { id: uuid(9002), name: site.name, parent: null } });
      const w = await install({ stashdb: [copy], indexed: first ? [copy] : [], theporndb: [theirs(21, "Pier Evening", guest, becomes.more)], people: [guest] });
      await noteMergedInto(w.h, tpdbId(21), copy.id);
      await walked(w);
      if (!first) {
        await indexWalked(w.h, "stashdb", [copy]);
        await walked(w);
      }
      await gone(w, copy.id, "Pier Night");
    }
  }));

  it("not from a Scene its source has deleted, which leaves the lists itself", withClock(T0, async () => {
    for (const code of ["PIER-201", null]) {
      const who = person(1, null).name;
      const [live, twin] = [2, 1].map((n) => {
        const scene = ours(n, "Pier Night", [n === 2 ? null : SEVENTEEN], { code });
        scene.performers[0]!.performer.name = who;
        return scene;
      }) as [StashScene, StashScene];
      const deleted = { ...twin, deleted: true };
      const w = await install({ stashdb: [live, deleted], indexed: [{ ...twin, performers: [] }], held: [live] });
      const client = stashdbFor(w.h, "key");
      for (const ask of [() => client.scenesById!([live.id, deleted.id]), () => client.scene(deleted.id)]) {
        const answer = (await ask())!;
        assert.ok([answer].flat().some((s) => s!.underAge), "never shown itself");
        assert.deepEqual([await listed(w), await isBarred(w, live.id)], [["Pier Night"], false]);
      }
      await writeScenes(w.h, (await client.scenesById!([live.id, deleted.id])).flatMap((s) => s ?? []), { filters: NO_FILTERS });
      await runBackgroundWork(w);
      assert.deepEqual([await listed(w), w.held()], [["Pier Night"], ["Pier Night"]]);
    }
  }));

  it("brings the title back once the source says otherwise", withClock(T0, async () => {
    for (const what of ["Merged into StashDB's, its Performer under another name", "that is a creator's own", "that is a JAV title"] as const) {
      const becomes: Becomes = BECOMES[what];
      const b = await beside(becomes);
      const read = async () => indexThePornDBScenes(b.w.h, [(await byId(b, becomes.list))!], Date.now());
      await read();
      assert.deepEqual(await listed(b.w), [], what);
      const credited = b.scene.performers[0]!;
      b.scene.performers = [{ ...credited, parent: { ...credited.parent!, extras: { ...guest.extras, birthday: "1990-01-01" } } as TpdbPerformer }];
      mock.timers.setTime(Date.now() + HOUR);
      await read();
      assert.ok(!(await isBarred(b.w, uuid(2))), what);
    }
  }));
});

describe("ThePornDB's Performers", () => {
  const changedPerson = (who: TpdbPerformer, birthday: string) => {
    who.extras!.birthday = birthday;
    Object.assign(who, { last_updated: new Date(Date.now() + HOUR).toISOString() });
    mock.timers.setTime(Date.now() + 2 * HOUR);
  };
  /** The pages of Performers' Scene lists asked for. */
  const histories = (w: Install) => w.tpdb.received.filter((r) => new URL(r.url).searchParams.has("performer_id")).length;

  it("have their Scenes back when a birthday is corrected to an adult one", withClock(T0, async () => {
    const guest = person(1, SEVENTEEN);
    const w = await install({ theporndb: [theirs(21, "Pier One", guest), theirs(22, "Pier Two", person(2, "1990-01-01"))], people: [guest] });
    await walked(w);
    assert.deepEqual(await listed(w), ["Pier Two"]);
    await runBackgroundWork(w);
    changedPerson(guest, "1990-01-01");
    await runBackgroundWork(w);
    assert.deepEqual(await listed(w), ["Pier One", "Pier Two"]);
  }));

  it("have those left out whose row another source's copy hides, or that were Merged, whatever else they are in", withClock(T0, async () => {
    for (const merged of [false, true]) {
      for (const date of ["2026-12-19", "2026-12-25"]) {
        const guest = person(1, null);
        const copy = ours(2, "Pier Night", [null], { studio: { id: uuid(9002), name: "Pier Films", parent: null } });
        copy.performers[0]!.performer.name = guest.name;
        // They are 18 on 21 December.
        const w = await install({ stashdb: [copy], indexed: [copy], theporndb: [theirs(21, "Pier Night", guest), theirs(22, "Pier Two", guest, { date })], people: [guest] });
        w.db.details.studio = () => ({ urls: [{ url: "https://pierfilms.example/" }] });
        if (merged) await noteMergedInto(w.h, tpdbId(21), copy.id);
        await walked(w);
        await listed(w, { q: tpdbUuid(22) });
        await runBackgroundWork(w);
        assert.deepEqual(await listed(w), ["Pier Night", "Pier Two"]);
        changedPerson(guest, SEVENTEEN);
        await runBackgroundWork(w);
        assert.deepEqual(await listed(w), date > SEVENTEEN.replace("2008", "2026") ? ["Pier Two"] : [], `${merged ? "Merged" : "hidden"}, ${date}`);
      }
    }
  }));

  it("have them asked for once for a birthday, and not for another Performer's of the same name", withClock(T0, async () => {
    const [guest, other] = [person(1, "1990-01-01"), person(2, "1970-01-01")];
    other.name = guest.name;
    const gone = theirs(23, "Pier Three", guest);
    const w = await install({ theporndb: [theirs(21, "Pier One", guest), theirs(22, "Pier Two", other, { date: "2000-01-01" }), gone], people: [guest, other] });
    await walked(w);
    assert.deepEqual(await listed(w), ["Pier One", "Pier Three", "Pier Two"]);
    await runBackgroundWork(w);
    // ThePornDB has one of theirs no more, and has not said so yet.
    w.tpdb.scenes = w.tpdb.scenes.filter((s) => s !== gone);
    w.tpdb.received.length = 0;
    // Under 18 in the other's Scene of 2000, and in none of their own.
    changedPerson(guest, "1991-01-01");
    await runBackgroundWork(w);
    assert.equal(histories(w), 0);
    changedPerson(guest, SEVENTEEN);
    await runBackgroundWork(w);
    assert.ok(histories(w) > 0);
    assert.ok(!w.held().includes("Pier One"));
    for (let i = 0; i < 3; i++) {
      w.tpdb.received.length = 0;
      changedPerson(guest, SEVENTEEN);
      await runBackgroundWork(w);
      assert.equal(histories(w), 0, "a change of theirs that is not to the birthday");
    }
  }));

  it("found to be StashDB's, whose birth date shows it, have their Scenes hidden for good", withClock(T0, async () => {
    const guest = person(1, null);
    const w = await install({ theporndb: [theirs(21, "Pier One", guest)], people: [guest] });
    await walked(w);
    const theirsId = `tpdb-${guest.id}`;
    await writePair(w.h.kv, theirsId, { id: uuid(7001), name: "Guest 1", gender: "FEMALE", birth_date: SEVENTEEN } as never, T0);
    const ask = { filter: { page: 1, per_page: 40, sort: "title" }, scene_filter: {} };
    assert.deepEqual(((await stashGraphQL(w, "FindScenes", SCENES, ask)).findScenes as { scenes: unknown[] }).scenes, [], "the look that finds it out");
    w.tpdb.received.length = 0;
    assert.deepEqual([await listed(w), w.held()], [[], []]);
    assert.equal(w.tpdb.received.length, 0, "not asked for again at every look");
  }));
});

describe("JAVStash's Scenes", () => {
  const javsId = (n: number) => `javs-${uuid(n)}`;
  /** JAVStash's Scene `n`, with product code PIER-`n`. */
  const jav = (n: number, title: string, births: (string | null)[], more: Partial<StashScene> = {}): StashScene => ours(n, title, births, { code: `PIER-${n}`, ...more });
  const good = jav(101, "Pier One", [EIGHTEEN]);
  const unknown = jav(102, "Pier Two", [null, null]);
  const bad = jav(103, "Pier Three", [EIGHTEEN, SEVENTEEN]);
  const doubted = jav(104, "Pier Four", ["2008"]);
  const madeBefore = jav(105, "Pier Five", [EIGHTEEN], { production_date: "2026-12-01" });
  const barred = [bad, doubted, madeBefore];
  /** JAVStash's walk and the changes it reads each hour. */
  const read = async (w: Install, later = 0) => {
    mock.timers.setTime(Date.now() + later);
    await runBackgroundWork(w);
  };

  it("are read into the index whole, and listed but for these", withClock(T0, async () => {
    // Most of a page of them together, first and between.
    const many = Array.from({ length: 1_100 }, (_, i) => jav(1000 + i, `Harbour ${i}`, [i < 600 || i % 3 === 0 ? SEVENTEEN : EIGHTEEN], { code: `HARB-${i}` }));
    const all = [...many, good, unknown, ...barred];
    const w = await install({ javstash: all });
    await read(w);
    assert.equal((await sceneIndex(w.h).status()).rows.javstash, all.length, "each read once");
    const count = async (filter: Record<string, unknown> = {}) => ((await stashGraphQL(w, "FindScenes", SCENES, { filter: { page: 1, per_page: 1, ...filter }, scene_filter: {} })).findScenes as { count: number }).count;
    assert.equal(await count(), 2 + many.filter((s) => s.performers[0]!.performer.birth_date === EIGHTEEN).length);
    assert.deepEqual(await listed(w, { q: "Pier" }), ["Pier One", "Pier Two"], "one with no birth date known stays");
    const pages: string[] = [];
    for (let page = 1; page <= 9; page++) {
      const { scenes } = (await stashGraphQL(w, "FindScenes", SCENES, { filter: { page, per_page: 40, sort: "title" }, scene_filter: {} })).findScenes as { scenes: { title: string }[] };
      assert.equal(scenes.length, page === 9 ? 335 - 8 * 40 : 40, `page ${page} is full`);
      pages.push(...scenes.map((s) => s.title));
    }
    assert.equal(new Set(pages).size, 335);
    await read(w);
    assert.deepEqual(w.held().filter((t) => t!.startsWith("Pier")), ["Pier One", "Pier Two"], "once Background work kept what was shown");
  }));

  it("are found by no id, link, code or word, before the walk has come to them and after", withClock(T0, async () => {
    for (const walkedTo of [false, true]) {
      const w = await install({ javstash: [good, ...barred] });
      if (walkedTo) await read(w);
      for (const s of barred) {
        for (const q of [s.id, javsId(Number(s.id.slice(-3))), `https://javstash.org/scenes/${s.id}`, s.code!, s.title!]) assert.deepEqual(await listed(w, { q }), [], q);
        assert.equal(await opened(w, `javs-${s.id}`), null, s.title!);
      }
      assert.equal((await opened(w, `javs-${good.id}`))?.title ?? "not held", walkedTo ? "Pier One" : "not held");
      assert.deepEqual(await listed(w, { q: `https://javstash.org/scenes/${good.id}` }), ["Pier One"]);
      assert.deepEqual(w.held(), ["Pier One"]);
    }
  }));

  it("are not among the trending ones", withClock(T0, async () => {
    const w = await install({ javstash: [good, unknown, ...barred] });
    Object.assign(w.javs.db, { trending: async () => [bad, good, doubted, unknown] });
    await read(w);
    assert.deepEqual(await listed(w, { q: "trending" }), ["Pier One", "Pier Two"]);
    const { findGroups } = await stashGraphQL(w, "FindGroups", "query FindGroups { findGroups { count groups { id scene_count } } }", {}) as { findGroups: { groups: { id: string; scene_count: number }[] } };
    assert.equal(findGroups.groups.find((g) => g.id === "trending")?.scene_count, 2);
  }));

  it("leave at once when a birth date is corrected there, and come back when it is corrected again", withClock(T0, async () => {
    const w = await install({ javstash: [good, unknown] });
    await read(w);
    assert.deepEqual(await listed(w), ["Pier One", "Pier Two"]);
    const item = w.h.storedItems(KIND).find((i) => i.title === "Pier One") as KindItemInput;
    const edited = (id: string, ago: number) => ({ id, operation: "MODIFY", closed: iso(Date.now() + 2 * HOUR - ago), target: { id: good.performers[0]!.performer.id }, merge_sources: [], details: { birthdate: "changed" } });
    w.javs.db.scenes = [{ ...born(good, SEVENTEEN, 0), updated: good.updated }, unknown];
    w.javs.db.editsBy["performer-renames"] = [edited("e1", HOUR)] as never;
    await read(w, 2 * HOUR);
    assert.deepEqual([w.held(), await listed(w)], [["Pier Two"], ["Pier Two"]]);
    assert.equal(await opened(w, item.id), null);
    assert.deepEqual(await resolve(w.h, { item }), { sources: [], reasons: ["The plugin does not have this Scene."] });
    assert.deepEqual(await prepare(w.h, { item }), { done: true, progress: "The plugin does not have this Scene." });
    w.javs.db.scenes = [good, unknown];
    w.javs.db.editsBy["performer-renames"].unshift(edited("e2", HOUR) as never);
    await read(w, 2 * HOUR);
    assert.deepEqual(await listed(w), ["Pier One", "Pier Two"]);
  }));

  it("do not show one whose Performer's birth date has changed there, before that is read", withClock(T0, async () => {
    const w = await install({ javstash: [good] });
    await read(w);
    assert.deepEqual(await listed(w), ["Pier One"]);
    w.javs.db.scenes = [born(good, SEVENTEEN, T0)];
    (w.javs.db.details as Record<string, unknown>).performer = () => ({ birth_date: SEVENTEEN });
    const asked = "query FindScene($id: ID) { findScene(id: $id) { id title performers { id birthdate } } }";
    assert.equal((await stashGraphQL(w, "FindScene", asked, { id: `javs-${good.id}` })).findScene, null);
  }));

  describe("of a title StashDB and ThePornDB have too", () => {
    const on = { id: uuid(9002), name: "Pier Films", parent: null };
    /** The title at each source, by the birth date each gives. ThePornDB's is StashDB's by its Performer, and StashDB's is JAVStash's by its code. */
    const title = (births: { javstash?: string; stashdb?: string; theporndb?: string }) => {
      const guest = person(1, births.theporndb ?? null);
      const ofStashDb = ours(2, "Pier Night", [births.stashdb ?? null], { studio: on, code: "PIER-201" });
      ofStashDb.performers[0]!.performer.name = guest.name;
      return { stashdb: [ofStashDb], javstash: [jav(201, "Pier Night in Japan", [births.javstash ?? null], { release_date: "2026-12-01" })], theporndb: [theirs(21, "Pier Night", guest)], people: [guest] };
    };

    for (const says of ["javstash", "stashdb", "theporndb"] as const) {
      it(`leave with them when ${says} alone has the birth date, whatever is held`, withClock(T0, async () => {
        const known = title({ [says]: SEVENTEEN });
        const w = await install({ ...title({}), held: title({}).stashdb });
        // As the sources had it first: two are held, and StashDB's is listed too as it is Available.
        await read(w);
        await walked(w);
        assert.deepEqual(await listed(w), ["Pier Night", "Pier Night"], "JAVStash's by StashDB's title");
        const items = [uuid(2), `javs-${uuid(201)}`].map((id) => w.h.storedItems(KIND).find((i) => i.id === id) as KindItemInput);
        Object.assign(w.db, { scenes: known.stashdb });
        Object.assign(w.tpdb, { scenes: known.theporndb, performers: known.people });
        w.javs.db.scenes = known.javstash;
        // One source is read again.
        if (says === "theporndb") await walked(w);
        else await indexWalked(w.h, says, says === "stashdb" ? known.stashdb : known.javstash.map((s) => ({ ...s, id: `javs-${s.id}` })));
        for (const filter of [{}, { q: "Pier" }, { q: "PIER-201" }]) assert.deepEqual(await listed(w, filter), []);
        for (const item of items) {
          assert.equal(await opened(w, item.id), null, item.title);
          assert.deepEqual(await resolve(w.h, { item }), { sources: [], reasons: ["The plugin does not have this Scene."] });
          assert.deepEqual(await prepare(w.h, { item }), { done: true, progress: "The plugin does not have this Scene." });
        }
        assert.deepEqual((await heldItems(w.h, items.map((i) => i.id))), []);
        await runBackgroundWork(w);
        assert.deepEqual([w.held(), await listed(w)], [[], []]);
        for (const id of [uuid(2), `javs-${uuid(201)}`, tpdbId(21)]) assert.deepEqual([await listed(w, { q: id }), w.held()], [[], []], `${id}, looked up again`);
      }));
    }

    it("are not brought back by What to import that leaves JAVStash's out", withClock(T0, async () => {
      for (const births of [{}, { javstash: SEVENTEEN }]) {
        const { stashdb, javstash } = title(births);
        const w = await install({ stashdb, indexed: stashdb, javstash: javstash.map((s) => ({ ...s, duration: 600 })), settings: { minMinutes: 20 } });
        await read(w);
        assert.deepEqual(await listed(w), births.javstash ? [] : ["Pier Night"]);
      }
    }));

    it("keep a JAV title of ThePornDB out that no walk reads, and are kept out by one", withClock(T0, async () => {
      const guest = person(1, null);
      const minor = person(2, SEVENTEEN);
      const entry = (n: number, code: string, who: TpdbPerformer) => theirs(n, `${code}: Pier Morning`, who, { external_id: code.toLowerCase(), type: "JAV" } as Partial<TpdbScene>);
      const w = await install({ javstash: [jav(301, "Pier Morning", [SEVENTEEN], { release_date: DATE }), jav(302, "Pier Evening", [null], { release_date: DATE })], people: [guest, minor], settings: { jav: true } });
      w.h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
      w.tpdb.scenes = [];
      w.tpdb.jav = [entry(41, "PIER-301", guest), entry(42, "PIER-302", minor)];
      await read(w);
      assert.deepEqual(await listed(w), ["Pier Evening"]);
      for (const n of [41, 42]) assert.deepEqual([n, await listed(w, { q: tpdbUuid(n) })], [n, []]);
      assert.deepEqual(w.held().filter((t) => t !== "Pier Evening"), [], "ThePornDB's was never held");
      assert.deepEqual(await listed(w), [], "and JAVStash's is out, as ThePornDB says it");
    }));

    it("are left out by one that is refused as a Release's or a sync's is written", withClock(T0, async () => {
      const w = await install({ javstash: [jav(302, "Pier Evening", [null], { release_date: DATE })] });
      await read(w);
      assert.deepEqual(await listed(w), ["Pier Evening"]);
      const refused = { ...jav(42, "Pier Evening", [SEVENTEEN], { release_date: DATE, code: "pier00302" }), id: tpdbId(42) };
      assert.deepEqual(await writeScenes(w.h, [refused], { filters: NO_FILTERS }), []);
      assert.deepEqual(await listed(w), []);
      await read(w);
      assert.deepEqual(w.held(), []);
    }));
  });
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

describe("one said to be so after a Viewer has seen it, while Ether still holds it", () => {
  const many = Array.from({ length: 20 }, (_, i) => ours(100 + i, `Harbour ${String(i).padStart(2, "0")}`, [null], { code: `HARB-${100 + i}` }));
  const it7 = many[7]!;
  /** The other source's copy, whose Performer has a birth date. */
  const copy = { ...it7, id: `javs-${uuid(207)}`, performers: ours(107, "", [SEVENTEEN]).performers };
  const page = async (w: Install, n: number) => ((await stashGraphQL(w, "FindScenes", SCENES, { filter: { page: n, per_page: 5, sort: "title", direction: "ASC" }, scene_filter: {} })).findScenes as { scenes: { title: string }[] }).scenes.map((s) => s.title);

  it("is not on the next page of a scroll begun before", withClock(T0, async () => {
    for (const held of [true, false]) {
      for (const says of ["itself", "its copy"]) {
        const w = await install({ stashdb: many, ...(held ? { held: many } : { indexed: many }) });
        await page(w, 1);
        if (says === "its copy") await sceneIndex(w.h).put("javstash", [copy]);
        else {
          w.db.scenes = many.map((s) => (s === it7 ? { ...it7, performers: copy.performers } : s));
          await indexWalked(w.h, "stashdb", [{ ...it7, performers: copy.performers }]);
        }
        const second = await page(w, 2);
        assert.ok(second.includes("Harbour 06") && !second.includes("Harbour 07"), `${held ? "held" : "not held"}, by ${says}: ${second}`);
      }
    }
  }));

  it("gives an app no picture and no file, whichever way it asks", withClock(T0, async () => {
    const local = localSceneId("0123456789abcdef0123456789abcdef");
    const w = await install({ stashdb: many, held: many });
    const ask = async (path: string, query: Record<string, string> = {}) => (await stashRoute(w.h, { method: "GET", path, headers: {}, query } as never)).status;
    const ways = (id: string): [string, Record<string, string>?][] => [[`/scene/${id}/stream`], [`/scene/${id}/stream.video`], [`/scene/${id}/stream.m3u8`], [`/scene/${id}/screenshot`, { v: "1" }], [`/scene/${id}/screenshot`, { i: "1" }], [`/scene/${id}/screenshot`, { c: "abcdef01" }]];
    assert.equal(await ask(`/scene/${it7.id}/stream`), 200);
    await sceneIndex(w.h).put("javstash", [copy]);
    await upsertScenes(w.h, [{ ...localSceneItem({ root: "/media", path: "HARB-107.mp4", size: 1, mtime: 1, md5: local.slice(6), state: "unmatched", sceneId: local, seenAt: T0 }), id: local }]);
    for (const id of [it7.id, copy.id, local]) for (const [path, query] of ways(id)) assert.equal(await ask(path, query), 404, `${path} ${JSON.stringify(query)}`);
    assert.equal(await ask(`/scene/${many[8]!.id}/stream`), 200);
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

describe("a Tag that leaves its Scene out", () => {
  const BARRED = ["Loli", "SHOTA", " shota ", "ロリ", "ショタ"];
  const NEAR = ["Lolita", "Lolicon", "Loli Pop", "ロリ系", "ゴスロリ", "Shotacon"];
  const ALL = [...BARRED, ...NEAR, "LoLi", "Outdoor"];
  const tagId = (name: string) => uuid(8000 + ALL.indexOf(name));
  const tags = (...names: string[]) => names.map((name) => ({ id: tagId(name), name }));
  /** Of adults, for the Tag alone to say it. */
  const tagged = (n: number, title: string, ...names: string[]) => ours(n, title, ["1990-01-01"], { tags: tags(...names) });
  const guest = person(1, null);
  const theirTags = (...names: string[]) => names.map((name, i) => ({ id: 70 + i, uuid: tpdbUuid(70 + i, 4), name })) as TpdbScene["tags"];
  /** A row as it was written before a Tag left a Scene out: it holds the Tag, and no mark for it. */
  const asBefore = ({ tags: own, ...scene }: StashScene, more: Record<string, unknown> = {}) => ({ scene: { ...scene, tags: [] }, fields: { tags: own.map((t) => t.name), ...more } });
  const later = async (w: Install, ms = 2 * HOUR) => {
    mock.timers.setTime(Date.now() + ms);
    await runBackgroundWork(w);
  };
  const tagList = async (w: Install, filter: Record<string, unknown> = {}, tag_filter: Record<string, unknown> = {}) =>
    ((await stashGraphQL(w, "FindTags", "query FindTags($filter: FindFilterType, $tag_filter: TagFilterType) { findTags(filter: $filter, tag_filter: $tag_filter) { count tags { id name } } }", { filter: { page: 1, per_page: 40, sort: "name", ...filter }, tag_filter })).findTags as { tags: { name: string }[] }).tags.map((t) => t.name).sort();
  const tagOpened = async (w: Install, id: string) => (await stashGraphQL(w, "FindTag", "query FindTag($id: ID!) { findTag(id: $id) { id name } }", { id })).findTag;

  it("does so by its whole name alone, in every order, and no other name does", async () => {
    const barred = BARRED.map((name, i) => tagged(100 + i, `Barred ${i}`, "Outdoor", name));
    const kept = NEAR.map((name, i) => tagged(200 + i, `Near ${i}`, "Outdoor", name));
    const [named, studio] = [tagged(300, "Loli"), { ...tagged(301, "Shota at sea"), studio: { ...HARBOUR, name: "Loli" }, details: "Loli, shota" }];
    named.performers = ["Loli", "Shota", "Loli Pop", "Lolita"].map((name, i) => ({ as: null, performer: { ...named.performers[0]!.performer, id: uuid(6000 + i), name } }));
    const want = [...kept, named, studio];
    await listedInEveryOrder({ list: [], scenes: [...barred, ...want], want: want.map((s) => s.title!) });
    await listedInEveryOrder({ list: [], scenes: [...barred, ...want], want: kept.map((s) => s.title!), filter: { tags: { value: ["Outdoor"], modifier: "INCLUDES" } } });
  });

  it("does so from each source's import and walk, and by id", withClock(T0, async () => {
    const w = await install({
      stashdb: [tagged(1, "Harbour One", "Lolita"), tagged(2, "Harbour Two", "Loli")],
      javstash: [ours(101, "Pier One", [null], { code: "PIER-101", tags: tags("ロリ系") }), ours(102, "Pier Two", [null], { code: "PIER-102", tags: tags("ロリ") })],
      theporndb: [theirs(21, "Quay One", guest, { tags: theirTags("Lolita") }), theirs(22, "Quay Two", guest, { tags: theirTags("shota") })],
      people: [guest], settings: { recentDays: 30, theporndbRecentDays: 30, javstashRecentDays: 30 },
    });
    await askForImport(w.h);
    await later(w);
    await walked(w);
    const want = ["Harbour One", "Pier One", "Quay One"];
    assert.deepEqual(await listed(w), want);
    await later(w, 60_000);
    assert.deepEqual(w.held(), want);
    for (const [id, link] of [[uuid(2), "stashdb.org"], [`javs-${uuid(102)}`, "javstash.org"], [tpdbId(22), "api.theporndb.net"]] as const) {
      for (const q of [id, `https://${link}/scenes/${id.replace(/^(javs|tpdb)-/, "")}`]) assert.deepEqual(await listed(w, { q }), [], q);
      assert.equal(await opened(w, id), null, id);
    }
    assert.deepEqual(w.held(), want);
    assert.equal((await w.h.kv.list("theporndb/minors/")).length, 0, "and no Performer is taken for the reason");
  }));

  it("does so for the same title on another source", withClock(T0, async () => {
    const on = { id: uuid(9002), name: "Pier Films", parent: null };
    const says = { stashdb: "Loli", javstash: "ショタ", theporndb: "shota" };
    for (const source of ["stashdb", "javstash", "theporndb"] as const) {
      const by = (own: string) => (own === source ? tags(says[source]) : []);
      const ofStashDb = ours(2, "Pier Night", [null], { studio: on, code: "PIER-201", tags: by("stashdb") });
      ofStashDb.performers[0]!.performer.name = guest.name;
      const w = await install({
        stashdb: [ofStashDb], indexed: [ofStashDb], people: [guest],
        javstash: [ours(201, "Pier Night in Japan", [null], { code: "PIER-201", release_date: "2026-12-01", tags: by("javstash") })],
        theporndb: [theirs(21, "Pier Night", guest, { tags: source === "theporndb" ? theirTags(says.theporndb) : [] })],
      });
      await later(w, 0);
      await walked(w);
      assert.deepEqual(await listed(w), [], source);
      for (const id of [uuid(2), `javs-${uuid(201)}`, tpdbId(21)]) assert.equal(await opened(w, id), null, `${source}: ${id}`);
      await later(w);
      assert.deepEqual([w.held(), await listed(w)], [[], []], source);
    }
  }));

  it("does so in rows and items written before it did, the same title's on another source too", withClock(T0, async () => {
    const [good, bad, copied] = [tagged(1, "Harbour One", "Outdoor"), tagged(2, "Harbour Two", "Outdoor", "LoLi"), tagged(3, "Harbour Three", "ロリ")];
    copied.code = "PIER-203";
    const copy = ours(203, "Pier Three", [null], { code: "PIER-203" });
    const w = await install({ stashdb: [good, bad, copied], javstash: [copy] });
    await w.h.kinds.upsert(KIND, [good, bad].map((s) => sceneToItem(s, true)));
    await sceneIndex(w.h).put("stashdb", [good, bad].map((s) => asBefore(s, { availability: "yes", held: "yes" })));
    await sceneIndex(w.h).put("javstash", [{ ...copy, id: `javs-${copy.id}` }]);
    await sceneIndex(w.h).put("stashdb", [asBefore(copied)]);
    const ids = [good, bad, copied].map((s) => s.id);
    const copyId = `javs-${copy.id}`;
    const leftOut = async () => [...(await (await sceneIndex(w.h).at()).leftOutByAge([...ids, copyId])).keys()].sort();
    assert.deepEqual(await leftOut(), [bad.id, copied.id], "its copy's row says nothing until the titles are settled");
    assert.equal(await opened(w, bad.id), null);
    const item = w.h.storedItems(KIND).find((i) => i.id === bad.id) as KindItemInput;
    assert.deepEqual(await resolve(w.h, { item }), { sources: [], reasons: ["The plugin does not have this Scene."] });
    assert.deepEqual((await heldItems(w.h, [good.id, bad.id])).map((i) => i.title), ["Harbour One"]);
    await indexStep(w.h, Date.now());
    assert.deepEqual(await leftOut(), [bad.id, copied.id, copyId]);
    await later(w);
    assert.deepEqual([await listed(w), w.held()], [["Harbour One"], ["Harbour One"]]);
  }));

  it("does so for the titles of more rows than are settled at once", withClock(T0, async () => {
    const many = Array.from({ length: 1_100 }, (_, i) => ({ ...tagged(1000 + i, `Harbour ${i}`, "Loli"), code: `HARB-${1000 + i}` }));
    const w = await install({ stashdb: [] });
    const copyId = (n: number) => `javs-${uuid(n)}`;
    const index = sceneIndex(w.h);
    await index.put("javstash", many.map((s, i) => ({ ...s, id: copyId(5000 + i), tags: [] })));
    await index.put("stashdb", many.map((s) => asBefore(s)));
    const leftOut = async () => (await (await index.at()).leftOutByAge(many.map((_, i) => copyId(5000 + i)))).size;
    const next = await index.settleTagged("");
    assert.deepEqual([next, await leftOut()], [many[999]!.id, 1_000]);
    assert.deepEqual([await index.settleTagged(next!), await leftOut()], [null, 1_100]);
    const { mark } = await index.at();
    await index.settleTagged("");
    assert.equal((await index.at()).mark, mark, "nothing is written where they are settled");
  }));

  it("does so in an item whose English Tags are another record's, whichever are shown", () => {
    const item = (shown: string[], english: Record<string, unknown>) => ({ fields: { tags: shown }, hints: { stash: { english } } });
    assert.ok(itemLeftOutByAge(item(["屋外"], { tags: ["Loli"], own: { title: "", tags: ["屋外"] } })));
    assert.ok(itemLeftOutByAge(item(["Outdoor"], { tags: ["Outdoor"], own: { title: "", tags: ["ロリ"] } })));
    assert.ok(!itemLeftOutByAge(item(["Outdoor"], { tags: ["Lolita"], own: { title: "", tags: ["ロリ系"] } })));
  });

  it("no longer does once its source takes it off, whatever is known of its Performers", withClock(T0, async () => {
    const stashdb = [ours(1, "Harbour One", [null], { tags: tags("Loli") })];
    const javstash = [ours(101, "Pier One", [null], { code: "PIER-101", tags: tags("ロリ") })];
    const w = await install({ stashdb, javstash, theporndb: [theirs(21, "Quay One", guest, { tags: theirTags("Loli") }), theirs(22, "Quay Two", guest)], people: [guest] });
    await sceneIndex(w.h).put("stashdb", stashdb);
    await walked(w);
    await later(w);
    assert.deepEqual(await listed(w), ["Quay Two"]);
    const now = Date.now() + HOUR;
    w.db.scenes = stashdb.map((s) => ({ ...s, tags: tags("Outdoor"), updated: iso(now) }));
    w.javs.db.scenes = javstash.map((s) => ({ ...s, tags: [], updated: iso(now) }));
    w.tpdb.scenes = w.tpdb.scenes.map((s) => (s.title === "Quay One" ? { ...s, tags: [], last_updated: new Date(now).toISOString() } : s)) as TpdbScene[];
    await later(w);
    assert.deepEqual(await listed(w), ["Harbour One", "Pier One", "Quay One", "Quay Two"]);
  }));

  it("does so for a Local Scene, which Ether keeps", withClock(T0, async () => {
    const w = await install({ stashdb: [] });
    const local = (n: number, tag: string) => {
      const id = localSceneId(String(n).repeat(32));
      return localSceneItem({ root: "/media", path: `${n}.mp4`, size: 1, mtime: 1, md5: id.slice(6), state: "unmatched", sceneId: id, seenAt: T0 }, { title: `Home ${n}`, tags: [{ id: `t-${n}`, name: tag }], performers: [], guessed: [] } as never);
    };
    await upsertScenes(w.h, [local(1, "Outdoor"), local(2, "Loli")]);
    assert.deepEqual(await listed(w), ["Home 1"]);
    await later(w);
    assert.deepEqual([await listed(w), w.held()], [["Home 1"], ["Home 1", "Home 2"]]);
  }));

  it("does not get in the way of a search for a Performer of that name", withClock(T0, async () => {
    const named = tagged(1, "Harbour One");
    named.performers[0]!.performer.name = "Loli Pop";
    const scenes = [named, tagged(2, "Harbour Two", "Loli")];
    const w = await install({ stashdb: scenes, indexed: scenes });
    for (const q of ["Loli Pop", "loli"]) assert.deepEqual(await listed(w, { q }), ["Harbour One"], q);
  }));

  it("is itself in no list of Tags, and opens nowhere", withClock(T0, async () => {
    const scenes = [tagged(1, "Harbour One", "Outdoor", "Lolita"), tagged(2, "Harbour Two", "Outdoor", "Loli")];
    // Before any Scene is read the list is the source's own; after, the index's.
    for (const isRead of [false, true]) {
      const w = await install({ stashdb: scenes, ...(isRead ? { indexed: scenes } : { filling: true }) });
      if (isRead) await later(w);
      for (const filter of [{}, { q: "lol" }, { sort: "random_1" }]) {
        const names = await tagList(w, filter);
        assert.ok(names.includes("Lolita") && !names.includes("Loli"), `${isRead}, ${JSON.stringify(filter)}: ${names}`);
      }
      for (const id of [tagId("Loli"), "Loli"]) assert.equal(await tagOpened(w, id), null, id);
      const favourite = "mutation UpdateTagFavorite($id: ID!, $favorite: Boolean!) { tagUpdate(input: { id: $id, favorite: $favorite }) { id favorite } }";
      for (const name of ["Loli", "Lolita"]) await stashGraphQL(w, "UpdateTagFavorite", favourite, { id: tagId(name), favorite: true });
      assert.deepEqual(await tagList(w, {}, { favorite: true }), ["Lolita"], "a Viewer's stars of before");
      const db = w.db as unknown as StashDB;
      assert.deepEqual((await importOptions(w.h, "excludeTags", "loli", db, null))?.map((o) => o.value), ["Lolita"]);
      assert.deepEqual((await editorOptions(w.h, CATALOGUE_KINDS.tag.field, "loli"))?.map((o) => o.label), ["Lolita"]);
    }
  }));
});
