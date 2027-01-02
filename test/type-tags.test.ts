// The Tags that say a Scene's type (`catalogue/type-tags.ts`): in StashFlow's and Kodi's lists, on a Scene's page, in Vela, and among its item's Tags for Ether's libraries.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import { typeTagsTask } from "../src/catalogue/type-tags-task.ts";
import { retagScenes } from "../src/catalogue/write-scenes.ts";
import type { Host, KindBrowseQuery, KindItemInput } from "../src/host.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { planLists } from "../src/stash/scene-finder.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { DAY, type JavStashInstall, javStashInstall, javs, maker, T0, tag, theirs } from "../src/testing/javstash-install.ts";
import { listPage, namesIn } from "../src/testing/lists.ts";
import { castScene, listedInEveryOrder, tagged } from "../src/testing/scene-library.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

const SCENES = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }";
const ofType = (title: string, sceneType: "JAV" | "Movie" | undefined, ...tags: string[]): StashScene => ({ ...tagged(castScene(title, ["FEMALE", 25]), ...tags), ...(sceneType ? { sceneType } : {}) });

describe("a list by type", () => {
  const scenes = [
    ofType("Typed", "JAV", "Night"), ofType("Tagged so by StashDB", undefined, "JAV"), ofType("A film", "Movie"), ofType("A film of them", "Movie", "JAV", "Night"),
    ofType("An ordinary one", undefined, "Night"), ofType("Another", undefined),
    ofType("With a headset", undefined, "Virtual Reality"),
  ];
  for (const [what, tags, want] of [
    ["JAV", { modifier: "INCLUDES", value: ["Type: JAV"] }, ["Typed", "Tagged so by StashDB", "A film of them"]],
    ["a movie", { modifier: "INCLUDES", value: ["Type: Movie"] }, ["A film", "A film of them"]],
    ["VR", { modifier: "INCLUDES", value: ["Type: VR"] }, ["With a headset"]],
    ["both", { modifier: "INCLUDES_ALL", value: ["Type: Movie", "Type: JAV"] }, ["A film of them"]],
    ["either, or a Tag", { modifier: "INCLUDES", value: ["Type: Movie", "t-Night"] }, ["A film", "A film of them", "Typed", "An ordinary one"]],
    ["one with a Tag", { modifier: "INCLUDES_ALL", value: ["Type: JAV", "t-Night"] }, ["Typed", "A film of them"]],
    ["one without the other", { modifier: "INCLUDES", value: ["Type: JAV"], excludes: ["Type: Movie"] }, ["Typed", "Tagged so by StashDB"]],
    ["none of them", { modifier: "EXCLUDES", value: ["Type: JAV", "Type: Movie", "Type: VR"] }, ["An ordinary one", "Another"]],
  ] as const) {
    it(what, () => listedInEveryOrder({ list: ["FEMALE"], scenes, filter: { tags }, want: [...want], settings: { jav: true, movies: true, vrOnly: false } }).then(() => {}));
  }
});

/** StashDB's and JAVStash's titles, one of them both's. */
async function installed(settings: Record<string, unknown> = { vrOnly: false }): Promise<JavStashInstall> {
  const stashdb = new FakeStashDB();
  const theirsToo = (n: number, title: string, tags: string[], code: string | null = null): StashScene => ({
    ...FakeStashDB.scene(n, T0 - 5 * DAY), title, code, release_date: new Date(T0 - n * DAY).toISOString().slice(0, 10), tags: tags.map((name, i) => ({ id: `5b0c2b1e-0000-4000-8000-00000000090${i}`, name })),
  });
  stashdb.scenes = [theirsToo(1, "Pier 1", [], "PIER-001"), theirsToo(2, "An ordinary one", ["Quay"]), theirsToo(3, "With a headset", ["Virtual Reality"])];
  const w = javStashInstall([theirs(1, { studio: maker(61, "Harbour"), tags: [tag(71, "夕日")] }), theirs(4, { studio: maker(61, "Harbour"), tags: [tag(72, "VR専用")] })], { stashdb, settings: { recentDays: 30, javstashRecentDays: 30, ...settings } });
  await w.post("/ether/action/start-import");
  await w.runNow();
  await w.work();
  mock.timers.setTime(Date.now() + 2 * 60_000);
  restartInstanceForTest(w.h);
  return w;
}
const inEther = (w: JavStashInstall) => w.h.storedItems(KIND).map((i) => [i.id, i.fields!.tags] as const).sort(([a], [b]) => (a < b ? -1 : 1));
const ofTag = async (w: JavStashInstall, ...value: string[]) =>
  ((await stashGraphQL(w, "FindScenes", SCENES, { filter: { page: 1, per_page: 25 }, scene_filter: { tags: { value, modifier: "INCLUDES" } } })).findScenes as { scenes: { id: string }[] }).scenes.map((s) => s.id).sort();

describe("the Tags of a Scene's type", () => {
  it("begin StashFlow's and Kodi's list of Tags, each with its Scenes, and open as one", withClock(T0, async () => {
    const w = await installed();
    const { count, rows } = await listPage(w, "tag");
    assert.deepEqual(rows.slice(0, 2).map((r) => [r.name, r.scene_count]), [["Type: JAV", 2], ["Type: VR", 2]], "no movie here");
    assert.equal(count, rows.length);
    for (const { id, scene_count } of rows.slice(0, 2)) assert.equal((await ofTag(w, id)).length, scene_count, id);
    for (const q of ["type", "jav"]) assert.ok(namesIn(await listPage(w, "tag", { q })).includes("Type: JAV"), q);
    assert.ok(!namesIn(await listPage(w, "tag", { q: "quay" })).includes("Type: JAV"));
    assert.deepEqual(namesIn(await listPage(w, "tag", {}, { scene_count: { modifier: "GREATER_THAN", value: 0 } })).slice(0, 2), ["Type: JAV", "Type: VR"]);
    assert.deepEqual(namesIn(await listPage(w, "tag", {}, { favorite: true })), []);
    const { findTag } = await stashGraphQL(w, "FindTag", "query FindTag($id: ID!) { findTag(id: $id) { id name description scene_count } }", { id: "Type: VR" });
    const { id, description, scene_count } = findTag as Record<string, unknown>;
    assert.deepEqual([id, description, scene_count], ["Type: VR", "Scenes made for a VR headset.", 2]);
  }));

  it("leave VR out where its Scenes are left to VR players", withClock(T0, async () => {
    const w = await installed({});
    assert.deepEqual(namesIn(await listPage(w, "tag", { q: "type" })), ["Type: JAV"]);
  }));

  it("are on a Scene's page and among its item's Tags, first, and are no Tag of its source's", withClock(T0, async () => {
    const w = await installed();
    const { findScene } = await stashGraphQL(w, "FindScene", "query FindScene($id: ID!) { findScene(id: $id) { id tags { id name } } }", { id: javs(4) });
    assert.deepEqual((findScene as { tags: { name: string }[] }).tags.map((t) => t.name), ["Type: JAV", "Type: VR", "VR専用"]);
    assert.deepEqual(Object.fromEntries(inEther(w))[javs(4)], ["Type: JAV", "Type: VR", "VR専用"]);
  }));

  it("are given once to the Scenes Ether had before, and nothing else is written", withClock(T0, async () => {
    const w = await installed();
    const are = inEther(w);
    const without = w.h.storedItems(KIND).map((i) => ({ ...i, fields: { ...i.fields, tags: (i.fields!.tags as string[]).filter((t) => !t.startsWith("Type: ")) } }));
    await (w.h as unknown as Host).kinds!.upsert(KIND, without as KindItemInput[]);
    await w.h.kv.delete("catalogue/type-tags");
    assert.notDeepEqual(inEther(w), are);
    const host = w.h as unknown as Host;
    assert.ok(await typeTagsTask.wanted(host, Date.now()));
    const before = w.h.calls.upserts;
    assert.deepEqual(await typeTagsTask.step(host, Date.now(), undefined), { done: true, progress: `Gave ${are.filter(([, tags]) => String(tags).includes("Type: ")).length} Scenes the Tags for what they are.` });
    assert.equal(w.h.calls.upserts - before, 1);
    assert.deepEqual(inEther(w), are);
    assert.equal(await typeTagsTask.wanted(host, Date.now()), null);
  }));

  it("are given in smaller writes where Ether is late with many, and one that is always late is passed over", withClock(T0, async () => {
    const w = await installed();
    const host = w.h as unknown as Host;
    const upsert = host.kinds!.upsert.bind(host.kinds!);
    await upsert(KIND, (w.h.storedItems(KIND) as KindItemInput[]).map((i) => ({ ...i, fields: { ...i.fields, tags: [] } })));
    await w.h.kv.delete("catalogue/type-tags");
    mock.method(host.kinds!, "upsert", async (kind: string, items: KindItemInput[]) => {
      if (items.length > 1 || items[0]!.id === javs(4)) throw new Error('__ETHER_FAULT__{"code":"timeout","message":"host call kinds.upsert exceeded its 30 s deadline"}');
      return upsert(kind, items);
    });
    for (let steps = 0; (await typeTagsTask.wanted(host, Date.now())) && steps < 40; steps++) await typeTagsTask.step(host, Date.now(), undefined);
    assert.equal(await typeTagsTask.wanted(host, Date.now()), null);
    const without = inEther(w).filter(([id, tags]) => !String(tags).includes("Type: ") && id.startsWith("javs-")).map(([id]) => id);
    assert.deepEqual(without, [javs(4)]);
  }));

  it("are no words of a saved filter's search, nor Tags of a Scene that has none", withClock(T0, async () => {
    const item = { id: "1", title: "Pier", fields: { sceneType: "Movie", tags: ["Type: Movie"] } } as unknown as KindItemInput;
    const lists = (query: KindBrowseQuery) => planLists({ query } as Parameters<typeof planLists>[0], item);
    assert.deepEqual([{ query: "movie" }, { query: "pier" }, { empty: { tags: true } }, { facets: { tags: ["Type: Movie"] } }, { excludeFacets: { tags: ["Type: Movie"] } }].map(lists), [false, true, true, true, false]);
  }));

  it("are not given to a Scene Ether refuses, which keeps none of the others from theirs", withClock(T0, async () => {
    const w = await installed();
    const host = w.h as unknown as Host;
    const bare = (w.h.storedItems(KIND) as KindItemInput[]).map((i) => ({ ...i, fields: { ...i.fields, tags: [] } }));
    const upsert = host.kinds!.upsert.bind(host.kinds!);
    const wrote: string[] = [];
    mock.method(host.kinds!, "upsert", async (kind: string, items: KindItemInput[]) => {
      if (items.some((i) => i.id === javs(4))) throw new Error(`plugins: kind item "${javs(4)}": summary is too long`);
      wrote.push(...items.map((i) => i.id));
      return upsert(kind, items);
    });
    assert.equal(await retagScenes(host, bare), wrote.length);
    assert.ok(wrote.length > 0 && !wrote.includes(javs(4)));
  }));
});
