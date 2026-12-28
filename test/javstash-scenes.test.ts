// JAVStash as a third Catalogue source (docs/javstash/spec.md, "Ids and the source"): its Scenes, Studios, Performers
// and Tags are `javs-<uuid>` here and bare UUIDs there. One looked up by id or link opens, is shown and Plays as
// any other. Driven as Ether drives the plugin; JAVStash is a fake that fails the test when its rules are broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { noteLate } from "../src/catalogue/late-scenes.ts";
import { lateScenesTask } from "../src/catalogue/late-task.ts";
import { VR_TAGS } from "../src/catalogue/vr.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { JAVSTASH_GAP_MS } from "../src/javstash/client.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { editLocalScene } from "../src/local/edit.ts";
import { settle } from "../src/playback/availability.ts";
import { packFavouritesWanted } from "../src/playback/pack-favourites.ts";
import { PREPARE_JOB } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { handle, VR_ADAPTER_PREFIX } from "../src/plugin.ts";
import { removalTask } from "../src/rolling-window/removal.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { STASH_GRAPHQL, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";

const T0 = Date.parse("2026-12-28T10:00:00Z");
const uuid = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const javs = (n: number) => `javs-${uuid(n)}`;
const VIEWER = { "X-Ether-Viewer": "12" };

const maker = { id: uuid(900), name: "Pier Pictures", aliases: [], parent: { id: uuid(901), name: "Pier Group", aliases: [] } };
const wren = { as: null, performer: { id: uuid(700), name: "Wren Alder", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: ["Alder"], images: [{ url: `https://javstash.org/images/${uuid(70)}` }], birth_date: null } };
const theirs = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 86_400_000), id: uuid(n), title: `Harbour Night ${n}`, code: `PIER-00${n}`, details: "By the water.", release_date: "2026-12-10", duration: 1800,
  studio: maker, performers: [wren], tags: [{ id: uuid(800), name: "Outdoors" }, { id: uuid(801), name: [...VR_TAGS][0]! }],
  images: [{ url: `https://javstash.org/images/${uuid(60)}`, width: 800, height: 538 }], ...over,
}) as unknown as StashScene;

interface World {
  javstash?: StashScene[];
  stashdb?: StashScene[] | null;
  theporndb?: boolean;
  settings?: Record<string, unknown>;
}

/** An install with a JAVStash key; StashDB's too with `stashdb`, ThePornDB's with `theporndb`. Ether holds nothing. */
function install({ javstash = [theirs(1), theirs(2)], stashdb = null, theporndb = false, settings = {} }: World = {}) {
  const site = new FakeJavStash(javstash);
  const db = new FakeStashDB();
  db.scenes = stashdb ?? [];
  const tpdb = new FakeThePornDB(() => Date.now());
  const h = new MemoryHost({ sources: {} });
  h.origin = "https://ether.example";
  h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
  if (stashdb) h.secrets.set(API_KEY_SECRET, "key");
  if (theporndb) h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
  const own: Record<string, unknown> = { hintProviders: false, recentDays: 0, theporndbRecentDays: 0, vrOnly: false, ...settings };
  (h as unknown as { settings: unknown }).settings = { get: () => own };
  const wire = stashdbFetch(db);
  const others: string[] = [];
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    if (site.owns(request)) return site.fetch(request);
    others.push(`${request.url} ${request.body ?? ""}`);
    return /theporndb\.net/.test(request.url) ? tpdb.fetch(request) : wire(request);
  });
  const indexed: Candidate[] = [];
  (h as unknown as { sources: unknown }).sources = { resolve: (q: { kind: string }) => ({ candidates: q.kind === "indexer_search" ? indexed : [] }) };
  return { h, site, db, indexed, others, settings: own, held: () => h.storedItems(KIND).map((i) => i.id), item: () => h.storedItems(KIND)[0]! as KindItemInput };
}
type Install = ReturnType<typeof install>;

const FOUND = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }";
const find = async (w: Install, filter: Record<string, unknown>, scene_filter: Record<string, unknown> = {}) =>
  ((await stashGraphQL(w, "FindScenes", FOUND, { filter: { page: 1, per_page: 40, ...filter }, scene_filter })).findScenes as { scenes: { id: string; title: string }[] }).scenes.map((s) => s.id);
const get = (w: Install, path: string) => handle({ method: "GET", path: `/ether/v1/frontend/stash${path}`, headers: VIEWER }, w.h);

const PAGE = `query FindScene($id: ID) { findScene(id: $id) { id title code details date files { path } paths { screenshot } studio { id name } performers { id name image_path } tags { id name } stash_ids { endpoint stash_id } } }`;
interface Page {
  id: string; title: string; code: string; details: string; date: string; files: { path: string }[]; paths: { screenshot: string | null };
  studio: { id: string; name: string }; performers: { id: string; name: string; image_path: string | null }[]; tags: { id: string; name: string }[]; stash_ids: { endpoint: string; stash_id: string }[];
}
const page = async (w: Install, id: string) => (await stashGraphQL(w, "FindScene", PAGE, { id })).findScene as Page | null;

describe("a JAVStash Scene looked up", () => {
  it("is found by its page's link, its own id or the plugin's, and kept under the plugin's", withClock(T0, async () => {
    for (const world of [{}, { stashdb: [] }, { stashdb: [], theporndb: true }]) {
      for (const q of [`https://javstash.org/scenes/${uuid(1)}`, ` www.javstash.org/scenes/${uuid(1).toUpperCase()}/edit?x=1 `, uuid(1), javs(1), javs(1).toUpperCase()]) {
        const w = install(world);
        assert.deepEqual(await find(w, { q }), [javs(1)], q);
        assert.deepEqual(w.held(), [javs(1)]);
        assert.ok(!w.others.some((asked) => asked.includes("javs-")), "its id is told to no other source");
      }
    }
  }));

  it("is asked of JAVStash only while its card is on, and for no search's words or file's hash", withClock(T0, async () => {
    const off = install({ settings: { "integration.javstash.enabled": false } });
    assert.deepEqual(await find(off, { q: javs(1) }), []);
    const w = install({ stashdb: [] });
    for (const q of ["Harbour Night", "0123456789abcdef", `https://stashdb.org/scenes/${uuid(1)}`]) assert.deepEqual(await find(w, { q }), [], q);
    assert.deepEqual([off.site.asked, w.site.asked], [[], []]);
  }));

  it("gives way to StashDB's Scene of the same id", withClock(T0, async () => {
    const w = install({ stashdb: [theirs(1, { title: "Another" })] });
    assert.deepEqual(await find(w, { q: uuid(1) }), [uuid(1)]);
    assert.deepEqual(w.site.asked, []);
  }));

  it("shows its details, and its picture from the plugin", withClock(T0, async () => {
    const w = install();
    await find(w, { q: javs(1) });
    const shown = (await page(w, javs(1)))!;
    assert.deepEqual([shown.title, shown.code, shown.details, shown.date], ["Harbour Night 1", "PIER-001", "By the water.", "2026-12-10"]);
    assert.deepEqual([shown.studio.id, shown.studio.name], [javs(900), "Pier Pictures"]);
    assert.deepEqual(shown.performers.map((p) => [p.id, p.name, p.image_path]), [[javs(700), "Wren Alder", `/stash/performer/${javs(700)}/image?c=${uuid(70)}&own=1`]]);
    assert.ok(shown.tags.some((t) => t.name === "Outdoors"));
    assert.deepEqual(shown.stash_ids.map(({ endpoint, stash_id }) => [endpoint, stash_id]), [["https://javstash.org/graphql", uuid(1)]]);
    assert.doesNotMatch(shown.files[0]!.path, /^(stashdb|theporndb):/);
    assert.match(shown.paths.screenshot!, new RegExp(`^/stash/scene/${javs(1)}/screenshot`));
    const picture = await get(w, shown.paths.screenshot!.slice("/stash".length));
    assert.deepEqual([picture.status, "art" in picture, "blob" in picture], [200, false, true]);
    assert.doesNotMatch(JSON.stringify(w.item()), /javstash\.org\/images/);
  }));

  it("gives no app a link to JAVStash's pictures: not Kodi, nor a VR player", withClock(T0, async () => {
    const w = install();
    await find(w, { q: javs(1) });
    const kodi = await handle({ method: "POST", path: STASH_GRAPHQL, headers: VIEWER, body: JSON.stringify({ operationName: "findScene", query: PAGE.replace("query FindScene", "query findScene"), variables: { id: javs(1) } }) }, w.h);
    assert.equal(kodi.status, 200);
    assert.match(JSON.stringify(kodi.body), /Harbour Night 1/);
    assert.doesNotMatch(JSON.stringify(kodi.body), /javstash\.org\/images/);
    w.h.mount = "/deovr";
    const vr = (path: string) => handle({ method: "GET", path: `${VR_ADAPTER_PREFIX}${path}`, headers: { ...VIEWER, "X-Ether-Origin": w.h.origin! } }, w.h);
    const scene = await vr(`/scene/${javs(1)}`);
    assert.equal(scene.status, 200);
    assert.match((scene.body as unknown as { thumbnailUrl: string }).thumbnailUrl, new RegExp(`^https://ether\\.example/deovr/scene/${javs(1)}/picture`));
    assert.doesNotMatch(JSON.stringify(scene.body), /javstash\.org/);
    const picture = await vr(`/scene/${javs(1)}/picture`);
    assert.deepEqual([picture.status, "art" in picture, "blob" in picture], [200, false, true]);
  }));

  it("Plays a Release Matched to it", withClock(T0, async () => {
    const w = install();
    await find(w, { q: javs(1) });
    w.indexed.push({ title: "PierPictures 26 12 10 Wren Alder Harbour Night XXX 1080p MP4-WRB", infoHash: "ab".repeat(20), seeders: 10, indexer: "x", cached: true });
    const item = w.item();
    const resolve = async () => (await handle({ method: "POST", path: "/ether/v1/kinds/scene/resolve", body: JSON.stringify({ libraryKey: "pk-x-scene", item }) }, w.h)).body as unknown as { job?: string; sources?: { release: { infoHash: string } }[] };
    assert.equal((await resolve()).job, PREPARE_JOB);
    await handle({ method: "POST", path: PREPARE_JOB, body: { libraryKey: "pk-x-scene", item } }, w.h);
    assert.equal((await resolve()).sources?.[0]?.release.infoHash, "ab".repeat(20));
  }));

  it("is fetched again by its id when Ether no longer holds it", withClock(T0, async () => {
    const w = install({ stashdb: [] });
    await find(w, { q: javs(1) });
    await w.h.kinds!.delete(KIND, [javs(1)]);
    mock.timers.setTime(T0 + 60_000);
    assert.equal((await page(w, javs(1)))?.title, "Harbour Night 1");
    assert.deepEqual(w.held(), [javs(1)]);
  }));
});

describe("a JAVStash Studio, Performer and Tag", () => {
  const PERFORMER = "query FindPerformer($id: ID!) { findPerformer(id: $id) { id name favorite alias_list image_path scene_count stash_ids { endpoint stash_id } } }";
  const STUDIO = "query FindStudio($id: ID!) { findStudio(id: $id) { id name favorite image_path scene_count stash_ids { endpoint stash_id } } }";
  const TAG = "query FindTag($id: ID!) { findTag(id: $id) { id name scene_count } }";
  type Row = { id: string; name: string; favorite: boolean; alias_list?: string[]; image_path: string | null; scene_count: number; stash_ids: { endpoint: string; stash_id: string }[] };
  const rows = async (w: Install) => [
    (await stashGraphQL(w, "FindPerformer", PERFORMER, { id: javs(700) })).findPerformer as Row,
    (await stashGraphQL(w, "FindStudio", STUDIO, { id: javs(900) })).findStudio as Row,
    (await stashGraphQL(w, "FindTag", TAG, { id: javs(800) })).findTag as Row,
  ] as const;
  const kept = async (world: World = {}) => {
    const w = install(world);
    await find(w, { q: javs(1) });
    mock.timers.setTime(T0 + 60_000);
    return w;
  };

  it("open as JAVStash has them, with their Scenes, and a picture by the plugin's own link", withClock(T0, async () => {
    for (const world of [{}, { stashdb: [] }, { stashdb: [], theporndb: true }]) {
      const w = await kept(world);
      w.site.db.details.performer = () => ({ images: [{ url: `https://javstash.org/images/${uuid(70)}`, width: 300 }] });
      const [performer, studio, tag] = await rows(w);
      assert.deepEqual([performer.id, performer.name, performer.alias_list, performer.image_path, performer.scene_count], [javs(700), "Wren Alder", ["Alder"], `/stash/performer/${javs(700)}/image?c=${uuid(70)}&own=1`, 1]);
      assert.deepEqual(performer.stash_ids.map(({ endpoint, stash_id }) => [endpoint, stash_id]), [["https://javstash.org/graphql", uuid(700)]]);
      assert.deepEqual([studio.id, studio.name, studio.image_path, studio.scene_count], [javs(900), "Pier Pictures", null, 1]);
      assert.deepEqual([tag.id, tag.name, tag.scene_count], [javs(800), "Outdoors", 1]);
    }
  }));

  it("open by the name kept while JAVStash does not answer or its key is gone", withClock(T0, async () => {
    for (const gone of [(w: Install) => void (w.site.down = true), (w: Install) => void w.h.secrets.delete(JAVSTASH_KEY_SECRET)]) {
      const w = await kept();
      gone(w);
      const [performer, studio] = await rows(w);
      assert.deepEqual([performer?.name, studio?.name], ["Wren Alder", "Pier Pictures"]);
    }
  }));

  it("list their Scenes by id, whether their name is kept or not", withClock(T0, async () => {
    const w = await kept();
    const { asked } = w.site;
    const before = asked.length;
    for (const [field, id] of [["studios", javs(900)], ["studios", javs(901)], ["performers", javs(700)]] as const) {
      assert.deepEqual(await find(w, {}, { [field]: { value: [id], modifier: "INCLUDES", depth: 0 } }), [javs(1)], id);
    }
    assert.equal(asked.length, before);
    const other = { id: uuid(950), name: "Quay Films", aliases: [], parent: null };
    w.site.db.scenes.push(theirs(5, { studio: other as unknown as StashScene["studio"] }));
    assert.deepEqual(await find(w, {}, { studios: { value: [javs(950)], modifier: "INCLUDES", depth: 0 } }), []);
    assert.match(asked.at(-1)!.query, /findStudio/);
  }));

  it("can be a Favourite, listed with the others, and brings no other source's Scenes", withClock(T0, async () => {
    const w = await kept({ stashdb: [] });
    const star = (op: string, type: string, id: string) => stashGraphQL(w, op, `mutation ${op}($id: ID!, $favorite: Boolean!) { ${type}(input: { id: $id, favorite: $favorite }) { id } }`, { id, favorite: true });
    await star("UpdatePerformerFavorite", "performerUpdate", javs(700));
    await star("UpdateStudioFavorite", "studioUpdate", javs(900));
    const [performer, studio] = await rows(w);
    assert.deepEqual([performer.favorite, studio.favorite], [true, true]);
    const listed = (await stashGraphQL(w, "FindPerformers", "query FindPerformers($filter: FindFilterType, $performer_filter: PerformerFilterType) { findPerformers(filter: $filter, performer_filter: $performer_filter) { performers { id name } } }", { filter: { page: 1, per_page: 20 }, performer_filter: { filter_favorites: true } })).findPerformers as { performers: { id: string; name: string }[] };
    assert.deepEqual(listed.performers.map((p) => [p.id, p.name]), [[javs(700), "Wren Alder"]]);
    assert.ok(!w.others.some((asked) => asked.includes("javs-")));
    assert.equal(await packFavouritesWanted(w.h), false, "no Pack is searched for");
    await star("UpdateStudioFavorite", "studioUpdate", uuid(902));
    assert.equal(await packFavouritesWanted(w.h), true, "a StashDB Studio's are");
  }));
});

describe("a JAVStash Scene kept", () => {
  it("says its Performers' birthdays on its page", withClock(T0, async () => {
    const w = install();
    w.site.db.details.performer = () => ({ birth_date: "2000-02-03" });
    await find(w, { q: javs(1) });
    mock.timers.setTime(T0 + 60_000);
    const shown = (await stashGraphQL(w, "FindScene", "query FindScene($id: ID) { findScene(id: $id) { id performers { id birthdate } } }", { id: javs(1) })).findScene as { performers: { birthdate: string | null }[] };
    assert.deepEqual(shown.performers.map((p) => p.birthdate), ["2000-02-03"]);
  }));

  it("cannot be edited here, as its details are JAVStash's", withClock(T0, async () => {
    const w = install();
    await find(w, { q: javs(1) });
    const outcome = await editLocalScene(w.h, javs(1), { title: "Mine" });
    assert.deepEqual(outcome, { ok: false, reason: "Scenes from JAVStash cannot be edited: their details are JAVStash's." });
  }));

  it("becomes Available, and is no longer, without a request to JAVStash", withClock(T0, async () => {
    const w = install();
    await find(w, { q: javs(1) });
    const before = w.site.asked.length;
    await settle(w.h, javs(1), "play", { stash: async () => assert.fail("JAVStash asked"), shown: true });
    w.indexed.push({ title: "PierPictures 26 12 10 Wren Alder Harbour Night XXX 1080p MP4-WRB", infoHash: "ab".repeat(20), seeders: 10, indexer: "x", cached: true });
    await handle({ method: "POST", path: PREPARE_JOB, body: { libraryKey: "pk-x-scene", item: w.item() } }, w.h);
    assert.equal(w.item().fields?.availability, "yes");
    assert.equal(w.site.asked.length, before);
  }));

  it("stays for the Rolling window from when it was looked up, whatever its date, then leaves", withClock(T0, async () => {
    const w = install({ settings: { recentDays: 30, javstashRecentDays: 0, theporndbRecentDays: 30, keepUntouchedDays: 3 } });
    await find(w, { q: javs(1) });
    const pass = async () => {
      for (let i = 0; i < 40; i++) if ((await removalTask.step(w.h, Date.now(), undefined)).done) return;
      assert.fail("the pass never ended");
    };
    for (let day = 0; day < 3; day++) {
      await pass();
      assert.deepEqual(w.held(), [javs(1)], `day ${day}`);
      mock.timers.setTime(Date.now() + 86_400_000);
    }
    for (let day = 0; day < 4; day++) {
      await pass();
      mock.timers.setTime(Date.now() + 86_400_000);
    }
    assert.deepEqual(w.held(), []);
  }));

  it("is saved again when JAVStash's turn comes, its tries not counted while it waits", withClock(T0, async () => {
    const w = install();
    await noteLate(w.h.kv, { written: [], late: [{ id: javs(1) }], untried: [] }, Date.now());
    mock.timers.setTime(T0 + 2 * 3_600_000);
    // Its first request asks whose key it is; the Scene waits for the next turn.
    const first = await lateScenesTask.step(w.h, Date.now(), undefined);
    assert.equal(first.done, false);
    assert.match(first.progress, /JAVStash/);
    assert.ok(first.continueInMs! > 0 && first.continueInMs! <= JAVSTASH_GAP_MS);
    mock.timers.setTime(Date.now() + first.continueInMs!);
    await lateScenesTask.step(w.h, Date.now(), undefined);
    assert.deepEqual(w.held(), [javs(1)]);
    w.site.down = true;
    await noteLate(w.h.kv, { written: [], late: [{ id: javs(2) }], untried: [] }, Date.now());
    mock.timers.setTime(Date.now() + 2 * 3_600_000);
    const down = await lateScenesTask.step(w.h, Date.now(), undefined);
    assert.equal(down.failed, undefined);
    assert.match(down.progress, /JAVStash/);
    assert.doesNotMatch(down.progress, /StashDB/);
  }));
});
