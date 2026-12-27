// The trailer of a VR Scene as DeoVR's preview (#267): which Scenes are sent one, and those ThePornDB's walk keeps
// in passing. Driven as Ether drives the plugin, with the fakes over the host's HTTP.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import type { KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { DEOVR_ADAPTER_PREFIX, handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import type { MemoryHost } from "../src/testing/memory-host.ts";
import { thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import { indexItems } from "../src/testing/work.ts";
import type { TpdbPerformer, TpdbScene, TpdbSite } from "../src/theporndb/client.ts";
import { THEPORNDB_INDEX_KEY, readThePornDBIndex } from "../src/theporndb/index-state.ts";
import { thePornDBIndexStep } from "../src/theporndb/index-task.ts";
import { noteMergedInto } from "../src/theporndb/merged.ts";
import { sceneFromThePornDB } from "../src/theporndb/source.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const trailerOf = (n: number) => `https://cdn.pier.example/previews/${n}/preview720.mp4`;
const VR = { id: 7, uuid: tpdbUuid(7, 4), name: "Virtual Reality" };
const OUTDOOR = { id: 5, uuid: tpdbUuid(5, 4), name: "Outdoor" };

const pier: TpdbSite = { uuid: tpdbUuid(11, 1), id: 11, parent_id: null, network_id: null, name: "North Pier", url: "https://northpier.example" };
const cast = ["Ada Lane", "Bea Moor", "Cat Dale"].map((name, i): TpdbPerformer => ({ id: tpdbUuid(i + 1, 2), _id: i + 1, name, disambiguation: null, aliases: [], extras: { gender: "Female", birthday: "1995-05-05" } }));

/** ThePornDB's Scene `n`, a VR Scene with a trailer unless said otherwise. */
function scene(n: number, more: Partial<TpdbScene> = {}): TpdbScene {
  const who = cast[n % cast.length]!;
  return {
    ...tpdbScene(n, new Date(T0 - n * DAY).toISOString().slice(0, 10), T0 - 100 * DAY), title: `Pier Walk ${n}`, site: pier, duration: 1800, tags: [VR], trailer: trailerOf(n),
    performers: [{ id: tpdbUuid(n, 3), _id: 1000 + n, name: who.name, parent: who }], ...more,
  };
}
const idOf = (s: TpdbScene) => `tpdb-${s.id}`;
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** StashDB's own of that Scene. */
const twinOf = (s: TpdbScene, n: number): StashScene => ({
  ...FakeStashDB.scene(n, T0), id: uuid(n), title: s.title, release_date: s.date, duration: 1800, studio: { id: "s-pier", name: "North Pier", parent: null }, tags: [{ id: "t-vr", name: "Virtual Reality" }],
  performers: s.performers!.map((p) => ({ as: null, performer: { id: `sp-${p.name}`, name: p.name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [] } })),
});

/** Has Ether hold these, Available, and lets DeoVR in. */
async function hold(h: MemoryHost, items: KindItemInput[]) {
  await indexItems(h, items);
  (h as unknown as Record<string, unknown>).kinds = { ...h.kinds, browse: etherBrowse(items).browse };
  Object.assign(h, { origin: "http://192.168.1.20:32720", mount: "/deovr" });
}
const ask = async (h: MemoryHost, path: string) => {
  const reply = await handle({ method: "GET", path: DEOVR_ADAPTER_PREFIX + path, headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": "http://192.168.1.20:32720" } }, h);
  assert.equal(reply.status, 200, path);
  return reply.body as Record<string, unknown>;
};
/** The preview DeoVR is sent for a held Scene; the field is there with an address, or not at all. */
async function preview(h: MemoryHost, id: string): Promise<unknown> {
  const sent = await ask(h, `/scene/${id}`);
  assert.equal("videoPreview" in sent, typeof sent.videoPreview === "string" && sent.videoPreview !== "");
  return sent.videoPreview;
}

/** ThePornDB's walk to its end over these Scenes, StashDB's rows in the index before it. */
async function walked(scenes: TpdbScene[], { stashdb = [] as StashScene[], before = async (_: MemoryHost) => {} } = {}) {
  const tpdb = new FakeThePornDB(() => Date.now());
  Object.assign(tpdb, { sites: [pier], scenes, performers: cast });
  const w = thePornDBInstall(tpdb);
  await w.h.kv.delete(THEPORNDB_INDEX_KEY);
  if (stashdb.length > 0) await sceneIndex(w.h).put("stashdb", stashdb);
  await before(w.h);
  for (let i = 0; i < 500 && !(await readThePornDBIndex(w.h)).walked; i++) {
    const { continueInMs } = await thePornDBIndexStep(w.h, Date.now());
    mock.timers.setTime(Date.now() + Math.max(100, continueInMs ?? 0));
  }
  assert.ok((await readThePornDBIndex(w.h)).walked);
  return w;
}
/** The item a Scene has that came by GraphQL: without the trailer. */
const byGraphQL = (s: TpdbScene) => sceneToItem(sceneFromThePornDB({ ...s, trailer: null }), true);

describe("a Scene's preview in DeoVR", () => {
  it("is its trailer, in the Scene and not in the library, whose short form has no field for it", withClock(T0, async () => {
    const [one, none, page] = [scene(1), scene(2, { trailer: null }), scene(3, { trailer: "http://cdn.pier.example/a.mp4" })];
    const { h } = thePornDBInstall();
    await hold(h, [one, none, page].map((s) => sceneToItem(sceneFromThePornDB(s), true)));
    assert.equal(await preview(h, idOf(one)), trailerOf(1));
    assert.equal(await preview(h, idOf(none)), undefined);
    assert.equal(await preview(h, idOf(page)), undefined, "not https");
    const [list] = (await ask(h, "/")).scenes as { list: object[] }[];
    assert.deepEqual(Object.keys(list!.list[0]!), ["title", "videoLength", "thumbnailUrl", "video_url"]);
    assert.deepEqual(h.requests, []);
  }));
});

describe("the trailers of ThePornDB's walk", () => {
  it("are kept of the VR Scenes alone, with no request more", withClock(T0, async () => {
    const [vr, flat, none] = [scene(1), scene(2, { tags: [OUTDOOR] }), scene(3, { trailer: null })];
    const { h, tpdb } = await walked([vr, flat, none]);
    const pages = tpdb.received.map((r) => new URL(r.url).pathname);
    assert.equal(pages.filter((p) => p === "/scenes").length, 1, pages.join());
    assert.ok(pages.every((p) => p === "/sites" || p === "/scenes"), pages.join());
    const kept = (await Promise.all((await h.kv.list("theporndb/trailers/"))!.map((k) => h.kv.get(k)))).join();
    assert.ok(kept.includes(trailerOf(1)) && !kept.includes(trailerOf(2)), kept);
    await hold(h, [vr, none].map(byGraphQL));
    assert.equal(await preview(h, idOf(vr)), trailerOf(1));
    assert.equal(await preview(h, idOf(none)), undefined);
  }));

  it("are the StashDB Scene's where the index has one that is surely the same, and only then", withClock(T0, async () => {
    const [one, near, two] = [scene(1), scene(2), scene(4)];
    const twins = [twinOf(one, 1), { ...twinOf(near, 2), title: "Something Else" }, twinOf(two, 3), twinOf(two, 4)];
    const { h } = await walked([one, near, two], { stashdb: twins });
    await hold(h, [...twins.map((s) => sceneToItem(s, true)), byGraphQL(near), byGraphQL(two)]);
    assert.equal(await preview(h, uuid(1)), trailerOf(1));
    assert.equal(await preview(h, uuid(2)), undefined, "another title");
    assert.equal(await preview(h, uuid(3)), undefined, "two StashDB Scenes are the same");
    assert.equal(await preview(h, idOf(near)), trailerOf(2));
    assert.equal(await preview(h, idOf(two)), trailerOf(4));
  }));

  it("are the StashDB Scene's a ThePornDB one was Merged into", withClock(T0, async () => {
    const one = scene(1);
    const into = { ...twinOf(one, 1), title: "Named otherwise" };
    const { h } = await walked([one, scene(2)], { before: (host) => noteMergedInto(host, idOf(one), into.id) });
    await hold(h, [sceneToItem(into, true)]);
    assert.equal(await preview(h, into.id), trailerOf(1));
  }));
});
