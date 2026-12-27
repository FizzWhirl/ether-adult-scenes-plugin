// A Scene's trailer (#266): the address ThePornDB's REST API gives, kept with the Scene, and with the StashDB
// Scene its own surely is; never fetched, asked for by itself, nor given to an app that would send it the Viewer's
// token. Driven as Ether drives the plugin, through `handle`, with the fakes over the host's HTTP.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import { deleteScenes } from "../src/catalogue/scene-writes.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, isThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, thePornDBInstall, withClock, type ThePornDBInstall } from "../src/testing/theporndb-install.ts";
import { indexThePornDBScenes } from "../src/theporndb/index-walk.ts";
import type { TpdbPerformer, TpdbScene, TpdbSite } from "../src/theporndb/client.ts";
import { mergeIntoStashDB } from "../src/theporndb/merge.ts";
import { sceneFromThePornDB } from "../src/theporndb/source.ts";
import { noteTrailers, trailerFile, trailersOf } from "../src/theporndb/trailers.ts";

const T0 = Date.parse("2026-12-18T10:00:00Z");
const HOUR = 3_600_000;
const TRAILER = "https://cdn.pier.example/previews/9388/preview720.mp4";

const pier: TpdbSite = { uuid: tpdbUuid(11, 1), id: 11, parent_id: null, network_id: null, name: "North Pier", url: "https://northpier.example" };
const ada: TpdbPerformer = { id: tpdbUuid(1, 2), _id: 1, name: "Ada Lane", disambiguation: null, aliases: [], extras: { gender: "Female", birthday: "2000-06-15" } };

let made = 0;
function scene(title: string, more: Partial<TpdbScene> = {}): TpdbScene {
  const n = ++made;
  return {
    ...tpdbScene(n, "2026-12-18", T0 - 40 * 24 * HOUR), title, site: pier, duration: 1800,
    performers: [{ id: tpdbUuid(n, 3), _id: 1000 + n, name: ada.name, parent: ada }], ...more,
  };
}
const idOf = (s: TpdbScene) => `tpdb-${s.id}`;

function install(scenes: TpdbScene[], settings: Record<string, unknown> = {}, more: { newIndex?: boolean } = {}) {
  const tpdb = new FakeThePornDB(() => Date.now());
  Object.assign(tpdb, { scenes, sites: [pier], performers: [ada] });
  const w = thePornDBInstall(tpdb, more);
  (w.h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 0, ...settings }) };
  return w;
}
const itemOf = (w: ThePornDBInstall, id: string) => w.h.storedItems(KIND).find((i) => i.id === id);
/** What a player is to be given for the Scene of this id. */
async function trailer(w: ThePornDBInstall, id: string): Promise<string | undefined> {
  const item = itemOf(w, id);
  assert.ok(item, `${id} is held`);
  return (await trailersOf(w.h.kv, [item])).get(id);
}
const search = (w: ThePornDBInstall, q: string) => stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { scenes { id } } }", { filter: { q, page: 1 } });
const open = async (w: ThePornDBInstall, id: string) =>
  (await stashGraphQL(w, "FindScene", "query FindScene($id: ID) { findScene(id: $id) { id paths { preview } performers { id birthdate } } }", { id })).findScene as { id: string; paths: { preview: string | null } } | null;
const paths = (w: ThePornDBInstall) => w.tpdb.received.map((r) => new URL(r.url).pathname);

describe("a trailer's address", () => {
  it("is an https one of a video file, by its ending or a bare file id", () => {
    for (const yes of [
      TRAILER,
      "https://www.studio.example/vod/content//upload/one/trailer/one.mp4",
      "https://cdn77.studio.example/8a13/5/7790/1.mp4?tm=%7Bl%3A25%7D%2C%7Bn%3A5%2Cs%3A1%7D&height=244&w=432",
      "https://videos.studio.example/0dda074642f8f8ea",
    ]) assert.equal(trailerFile(yes), yes);
  });

  it("is no page, no http address, and none with a name and password in it", () => {
    for (const no of [
      null, "", "trailer.mp4", "http://cdn.pier.example/a.mp4", "https://cdn.pier.example/", "https://pier.example/trailers/first-light", "https://pier.example/watch.html",
      "https://tube.example/watch?v=0dda074642f8f8ea", "https://pier.example/watch?file=/a.mp4", "https://me:secret@cdn.pier.example/a.mp4", "https://cdn.pier.example/a.mp4 b", `https://cdn.pier.example/${"a".repeat(1000)}.mp4`,
    ]) assert.equal(trailerFile(no), null, String(no));
  });
});

describe("a ThePornDB Scene's trailer", () => {
  it("is kept with the Scene from ThePornDB's REST API, and StashFlow is not given it", withClock(T0, async () => {
    const [one, page, none] = [scene("Morning Light", { trailer: TRAILER }), scene("Morning Mist", { trailer: "https://northpier.example/trailers/mist" }), scene("Morning Rain", { trailer: null })];
    const w = install([one, page, none], { theporndbRecentDays: 3 }, { newIndex: true });
    await runBackgroundWork(w);
    assert.equal(await trailer(w, idOf(one)), TRAILER);
    assert.equal(await trailer(w, idOf(page)), undefined);
    assert.equal(await trailer(w, idOf(none)), undefined);
    // StashFlow 1.48.0 opens a preview with the Viewer's Ether token, whatever server it is on (`stash-scene.ts`).
    assert.equal((await open(w, idOf(one)))?.paths.preview, null);
    assert.ok(!paths(w).some((p) => p.includes("preview720")), "nor does the plugin ask for it");
  }));

  it("stays when the Scene is kept again from GraphQL, which has none, and nothing else of the item changes", withClock(T0, async () => {
    const one = scene("Noon Light", { trailer: TRAILER });
    const w = install([one], { theporndbRecentDays: 3 }, { newIndex: true });
    await runBackgroundWork(w);
    const before = structuredClone(itemOf(w, idOf(one))!);
    assert.equal(await trailer(w, idOf(one)), TRAILER);
    one.last_updated = new Date(Date.now()).toISOString();
    mock.timers.setTime(Date.now() + HOUR);
    await runBackgroundWork(w);
    const after = itemOf(w, idOf(one))!;
    assert.notEqual(after.etag, before.etag, "written again");
    assert.deepEqual({ ...after, etag: before.etag }, before);
  }));

  /** A Scene the index has and Ether does not: a page or an opening brings it by GraphQL. */
  async function byGraphQL(one: TpdbScene) {
    const w = install([one]);
    await indexThePornDBScenes(w.h, [sceneFromThePornDB(one)], Date.now());
    return w;
  }

  it("is learned as a Scene that came by GraphQL is opened, from the one request that asks its Performers' birthdays", withClock(T0, async () => {
    const one = scene("Evening Light", { trailer: TRAILER });
    const w = await byGraphQL(one);
    await open(w, idOf(one));
    assert.deepEqual(paths(w), ["/graphql", `/scenes/${one.id}`]);
    assert.equal(await trailer(w, idOf(one)), TRAILER);
    await open(w, idOf(one));
    assert.equal(paths(w).length, 2, "asked for once");
  }));

  it("is asked for by no request of its own, with none known or ThePornDB failing", withClock(T0, async () => {
    const one = scene("Late Light");
    const w = await byGraphQL(one);
    await open(w, idOf(one));
    await open(w, idOf(one));
    assert.equal(paths(w).length, 2);
    assert.equal(await trailer(w, idOf(one)), undefined);

    const other = scene("Last Light", { trailer: TRAILER });
    const failing = await byGraphQL(other);
    const fetch = failing.tpdb.fetch.bind(failing.tpdb);
    failing.tpdb.fetch = async (r) => (r.url.includes("/scenes/") ? { status: 500, headers: {}, body: "" } : fetch(r));
    assert.ok(await open(failing, idOf(other)));
    assert.equal(await trailer(failing, idOf(other)), undefined);
  }));
});

describe("a StashDB Scene's trailer", () => {
  const PIER = "5b0c2b1e-0000-4000-8000-0000000000bb";
  const twinOf = (s: TpdbScene, n: number): StashScene => ({
    ...FakeStashDB.scene(n, T0 - 5 * 24 * HOUR), title: s.title, release_date: s.date, duration: 1800, studio: { id: PIER, name: "North Pier", parent: null },
    performers: [{ as: null, performer: { id: "sp-ada", name: "Ada Lane", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [] } }],
  });
  function addStashDB(w: ThePornDBInstall, twins: StashScene[]) {
    const db = new FakeStashDB();
    db.scenes = twins;
    db.details.studio = (s) => (s.id === PIER ? { urls: [{ url: "https://www.northpier.example/" }] } : {});
    const stashdb = stashdbFetch(db);
    (w.h as unknown as { http: unknown }).http = httpOf((r: HostFetchRequest) => (isThePornDB(r.url) ? w.tpdb.fetch(r) : stashdb(r)));
    w.h.secrets.set(API_KEY_SECRET, "key");
  }

  it("is its ThePornDB twin's, told as a search finds the twin, and not that of another Scene of the day", withClock(T0, async () => {
    const [one, other] = [scene("Harbour Song", { trailer: TRAILER }), scene("Harbour Dance", { trailer: `${TRAILER}?other`, date: "2026-12-16" })];
    const w = install([one, other]);
    const [twin, sameDay] = [twinOf(one, 1), { ...twinOf(other, 2), title: "Something Else" }];
    addStashDB(w, [twin, sameDay]);
    await search(w, "Harbour");
    assert.equal(await trailer(w, twin.id), TRAILER);
    assert.equal(itemOf(w, idOf(one)), undefined, "ThePornDB's own is not kept");
    assert.equal((await trailersOf(w.h.kv, [{ id: sameDay.id, hints: {} }])).size, 0);
  }));

  it("is that of the ThePornDB Scene Merged into it", withClock(T0, async () => {
    const one = scene("Merged Light", { trailer: TRAILER });
    const w = install([one], { theporndbRecentDays: 3 }, { newIndex: true });
    await runBackgroundWork(w);
    const twin = twinOf(one, 3);
    addStashDB(w, [twin]);
    assert.ok(await mergeIntoStashDB(w.h, idOf(one), twin, Date.now()));
    assert.equal(await trailer(w, twin.id), TRAILER);
  }));
});

describe("trailers kept beside the items", () => {
  it("are at most 150 a key, the oldest dropped, and survive a key that cannot be written", withClock(T0, async () => {
    const w = install([]);
    const all = Array.from({ length: 12_000 }, (_, i) => ({ id: `scene-${i}`, trailer: `${TRAILER}?${i}` }));
    await noteTrailers(w.h.kv, all);
    const kept = await trailersOf(w.h.kv, all.map(({ id }) => ({ id })));
    assert.ok(kept.size <= 64 * 150 && kept.size > 8_000, String(kept.size));
    assert.equal(kept.get("scene-11999"), `${TRAILER}?11999`);
    await noteTrailers({ ...w.h.kv, put: () => { throw new Error("busy"); } } as typeof w.h.kv, [{ id: "scene-x", trailer: TRAILER }]);
    assert.equal((await trailersOf(w.h.kv, [{ id: "scene-x" }])).size, 0);
  }));
});

describe("a JAV title by GraphQL, which does not say it is one", () => {
  it("is not brought back as a Scene once it is no longer held", withClock(T0, async () => {
    const jav = scene("SAVR-01242: A Class", { type: "JAV", external_id: "savr-01242" });
    const w = install([], { jav: true });
    w.tpdb.jav = [jav];
    await search(w, "SAVR-01242");
    assert.equal(itemOf(w, idOf(jav))?.fields?.sceneType, "JAV");
    await deleteScenes(w.h, [idOf(jav)]);
    const asked = paths(w).length;
    assert.equal(await open(w, idOf(jav)), null);
    assert.equal(paths(w).length, asked);
  }));
});
