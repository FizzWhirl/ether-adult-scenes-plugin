// A Scene's link, id or hash typed as a search (#251): the search finds that one Scene, whether Ether
// or the Scene index has it or not. Driven as an app does: StashFlow's and Kodi's requests, both
// sources answering over the host's HTTP.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { thePornDbId } from "../src/catalogue/scene-id.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { STASH_GRAPHQL, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { thePornDBIndexFilled } from "../src/testing/work.ts";
import { indexThePornDBScenes } from "../src/theporndb/index-walk.ts";
import { sceneFromThePornDB } from "../src/theporndb/source.ts";
import type { TpdbScene } from "../src/theporndb/client.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OSHASH = "0123456789abcdef";
const PHASH = "fedcba9876543210";

const ours = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - n * DAY), id: uuid(n), title: `Harbour ${n}`, release_date: dayOf(T0 - n * DAY), tags: [], studio: { id: uuid(9001), name: "Harbour Pictures", parent: null }, ...over,
});
const theirs = (n: number, over: Partial<TpdbScene> = {}): TpdbScene => ({ ...tpdbScene(n, dayOf(T0 - n * DAY), T0 - 40 * DAY), title: `Pier ${n}`, ...over });

interface World {
  stashdb?: StashScene[];
  theporndb?: TpdbScene[];
  jav?: TpdbScene[];
  /** Those of StashDB's the walk put in the index (none). */
  indexed?: StashScene[];
  settings?: Record<string, unknown>;
}

/** An install with both keys, its walks over, and Ether holding nothing. */
async function install({ stashdb = [], theporndb = [], jav = [], indexed = [], settings = {} }: World) {
  const db = new FakeStashDB();
  db.scenes = stashdb;
  const tpdb = new FakeThePornDB(() => Date.now());
  Object.assign(tpdb, { scenes: theporndb, jav });
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 0, ...settings }) };
  const wire = stashdbFetch(db);
  const w = { h, db, tpdb, stashdbDown: false, sent: 0, held: () => h.storedItems(KIND).map((i) => i.id) };
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    w.sent++;
    if (/theporndb\.net/.test(request.url)) return tpdb.fetch(request);
    if (w.stashdbDown) throw new Error("connection refused");
    return wire(request);
  });
  await sceneIndex(h).put("stashdb", indexed);
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 1, total: 1, caughtUp: true } }));
  await thePornDBIndexFilled(h);
  return w;
}
type Install = Awaited<ReturnType<typeof install>>;

const SCENES = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }";
type Found = { count: number; scenes: { id: string; title: string }[] };
const search = async (w: Install, q: string, page = 1) => (await stashGraphQL(w, "FindScenes", SCENES, { filter: { q, page, per_page: 40, sort: "date", direction: "DESC" }, scene_filter: {} })).findScenes as Found;
const titles = async (w: Install, q: string) => {
  const found = await search(w, q);
  assert.equal(found.count, found.scenes.length);
  return found.scenes.map((s) => s.title);
};

describe("a Scene's link, id or hash as the search", () => {
  it("finds a StashDB Scene by its link or id, and keeps it, though neither Ether nor the index has it", withClock(T0, async () => {
    for (const q of [`https://stashdb.org/scenes/${uuid(3)}`, ` stashdb.org/scenes/${uuid(3).toUpperCase()}/edit?x=1#top `, uuid(3)]) {
      const w = await install({ stashdb: [ours(1), ours(3)], indexed: [ours(1)] });
      assert.deepEqual(await titles(w, q), ["Harbour 3"], q);
      assert.deepEqual(w.held(), [uuid(3)]);
      assert.deepEqual((await search(w, q, 2)).scenes, [], "one page is all there is");
    }
  }));

  it("shows one Ether holds without asking a source, and fetches one the index lists", withClock(T0, async () => {
    const w = await install({ stashdb: [ours(1), ours(2)], indexed: [ours(1), ours(2)] });
    assert.deepEqual(await titles(w, uuid(1)), ["Harbour 1"]);
    const { sent } = w;
    assert.deepEqual(await titles(w, uuid(1)), ["Harbour 1"]);
    assert.equal(w.sent, sent);
  }));

  it("finds a ThePornDB Scene by its web page, its API's link, its own id or the plugin's", withClock(T0, async () => {
    for (const q of ["https://theporndb.net/scenes/pier-7", `https://api.theporndb.net/scenes/${tpdbUuid(7)}`, tpdbUuid(7), thePornDbId(tpdbUuid(7))]) {
      const w = await install({ stashdb: [ours(1)], theporndb: [theirs(7), theirs(8)] });
      w.tpdb.slugs.set("pier-7", tpdbUuid(7));
      assert.deepEqual(await titles(w, q), ["Pier 7"], q);
      assert.deepEqual(w.held(), [thePornDbId(tpdbUuid(7))]);
    }
  }));

  it("finds a JAV title by its link while the Owner lists those", withClock(T0, async () => {
    const jav = [theirs(9, { title: "PIER-009", type: "JAV" })];
    const q = `https://theporndb.net/jav/${tpdbUuid(9)}`;
    assert.deepEqual(await titles(await install({ jav, settings: { jav: true } }), q), ["PIER-009"]);
    assert.deepEqual(await titles(await install({ jav }), q), []);
  }));

  it("finds the Scene with an OSHASH or a PHASH: StashDB's, else ThePornDB's", withClock(T0, async () => {
    const hashed = ours(4, { fingerprints: [{ hash: OSHASH, algorithm: "OSHASH", duration: 600 }] } as Partial<StashScene>);
    assert.deepEqual(await titles(await install({ stashdb: [ours(1), hashed] }), OSHASH.toUpperCase()), ["Harbour 4"]);
    const tagged = theirs(5, { hashes: [{ hash: PHASH, type: "PHASH", duration: 600 }] } as unknown as Partial<TpdbScene>);
    assert.deepEqual(await titles(await install({ stashdb: [ours(1)], theporndb: [theirs(2), tagged] }), PHASH), ["Pier 5"]);
  }));

  it("shows StashDB's Scene for a link to the same one on ThePornDB, whether the index has them or not", withClock(T0, async () => {
    const wren = { id: tpdbUuid(7, 2), _id: 7, name: "Wren Alder", disambiguation: null, aliases: [], extras: { gender: "Female" } };
    const site = { uuid: tpdbUuid(21, 1), id: 21, parent_id: null, network_id: null, name: "Harbour Pictures", url: "https://harbourpictures.com" };
    const theirOwn = theirs(5, { title: "Harbour 5", site, performers: [{ id: tpdbUuid(50, 3), _id: 50, name: wren.name, parent: wren }] });
    const ofStashDB = ours(5, { performers: [{ as: null, performer: { ...FakeStashDB.scene(5, T0).performers[0]?.performer, id: uuid(8001), name: wren.name, gender: "FEMALE" } }] } as unknown as Partial<StashScene>);
    for (const indexed of [false, true]) {
      const w = await install({ stashdb: [ofStashDB], theporndb: [theirOwn], indexed: indexed ? [ofStashDB] : [] });
      Object.assign(w.tpdb, { performers: [wren], sites: [site] });
      if (indexed) await indexThePornDBScenes(w.h, [sceneFromThePornDB(theirOwn)], T0);
      assert.deepEqual((await search(w, `https://theporndb.net/scenes/${tpdbUuid(5)}`)).scenes.map((s) => s.id), [uuid(5)], `indexed: ${indexed}`);
    }
  }));

  it("lists nothing for one no source has, and does not read the words", withClock(T0, async () => {
    const w = await install({ stashdb: [ours(1)], indexed: [ours(1)] });
    assert.deepEqual(await titles(w, uuid(77)), []);
    assert.deepEqual(await titles(w, "https://theporndb.net/scenes/harbour-1"), []);
  }));

  it("keeps to What to import", withClock(T0, async () => {
    const short = ours(6, { duration: 60 });
    for (const indexed of [[], [short]]) assert.deepEqual(await titles(await install({ stashdb: [short], indexed, settings: { minMinutes: 10 } }), uuid(6)), []);
  }));

  it("is not found yet while its source does not answer, and found once it does", withClock(T0, async () => {
    const w = await install({ stashdb: [ours(3)] });
    w.stashdbDown = true;
    const reply = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "12" }, body: JSON.stringify({ operationName: "FindScenes", query: SCENES, variables: { filter: { q: uuid(3), per_page: 40 }, scene_filter: {} } }) }, w.h);
    assert.ok((reply.body as unknown as { errors?: unknown[] }).errors, "an app takes an empty page for the answer");
    w.stashdbDown = false;
    assert.deepEqual(await titles(w, uuid(3)), ["Harbour 3"]);
  }));
});
