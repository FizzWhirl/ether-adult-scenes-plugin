// All the lists of a VR player (docs/vr-players/spec.md, "The lists"): asked for as DeoVR does, once a Viewer has starred, rated, played
// and saved filters in StashFlow, and Background work has run as Ether runs it. StashDB answers over the host's HTTP.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { indexWalked } from "../src/catalogue/index-writes.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { upsertScenes } from "../src/catalogue/scene-writes.ts";
import { TRENDING_KEY } from "../src/catalogue/trending.ts";
import { countsNow } from "../src/directory/count.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { withLocalFile } from "../src/local/file-marks.ts";
import { localSceneItem } from "../src/local/scenes.ts";
import { LocalFileStore, type LocalFileRecord } from "../src/local/store.ts";
import { readQueue } from "../src/playback/prewarm-queue.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { VR_ADAPTER_PREFIX, handle } from "../src/plugin.ts";
import { noteNamesOf } from "../src/stash/known-names.ts";
import { ViewerState } from "../src/stash/viewer-state.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { WORK_JOB } from "../src/work/job.ts";
import { statusPage } from "../src/status/page.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { vrListsTask } from "../src/vr/lists-task.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const VIEWER = "12";

const studio = (n: number) => ({ id: uuid(9000 + n), name: `Studio ${String(n).padStart(2, "0")}`, parent: null });
const tag = (name: string) => ({ id: uuid(8000 + [...name].reduce((n, c) => n + c.charCodeAt(0), 0)), name });
const VR = tag("Virtual Reality");
const OUTDOORS = tag("Outdoors");
const performer = (n: number) => ({ as: null, performer: { id: uuid(7000 + n), name: `Performer ${n}`, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: null } });

/** VR Scene `n`, `n` days old, of a Studio of its own; `more` tags beside. */
const scene = (n: number, { more = [] as { id: string; name: string }[], ...over }: Partial<StashScene> & { more?: { id: string; name: string }[] } = {}): StashScene =>
  ({ ...FakeStashDB.scene(n, T0 - n * DAY), id: uuid(n), title: `Scene ${n}`, release_date: new Date(T0 - n * DAY).toISOString().slice(0, 10), duration: 600 + n, tags: [VR, ...more], ...over }) as StashScene;
const scenes = (n: number, over: (i: number) => Parameters<typeof scene>[1] = () => ({})) => Array.from({ length: n }, (_, i) => scene(i + 1, over(i + 1)));

/** An install whose index has all these Scenes of StashDB's, and whose Ether holds some, `available` or not. */
async function install(all: StashScene[], { held = all, available = [], trending = [] }: { held?: StashScene[]; available?: number[]; trending?: number[] } = {}) {
  const db = new FakeStashDB();
  db.scenes = [...all];
  const h = new MemoryHost({ sources: {} });
  h.origin = "http://192.168.1.20:32720";
  h.mount = "/deovr";
  h.secrets.set(API_KEY_SECRET, "key");
  const settings: Record<string, unknown> = { hintProviders: false, recentDays: 0 };
  (h as unknown as { settings: unknown }).settings = { get: () => settings };
  const t = { w: { h }, h, db, settings, asked: [] as string[], rule: (_item: KindItemInput) => true };
  const wire = stashdbFetch(db);
  (h as unknown as { http: unknown }).http = httpOf((request: HostFetchRequest) => (t.asked.push(request.url), wire(request)));
  (h.kinds as { browse?: unknown }).browse = (kind: string, q: never) => {
    const ether = etherBrowse(h.storedItems(KIND));
    ether.rule = (item) => t.rule(item);
    return ether.browse(kind, q);
  };
  await sceneIndex(h).put("stashdb", all);
  if (held.length > 0) await upsertScenes(h, held.map((s) => sceneToItem(s, available.some((n) => uuid(n) === s.id), { keep: [], drop: [], list: [] })));
  await noteNamesOf(h, held, T0);
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: all.length, total: all.length, caughtUp: true }, upkept: { at: Date.now(), rows: 0 } }));
  await h.kv.put(TRENDING_KEY, JSON.stringify({ at: T0, tried: T0, ids: trending.map(uuid) }));
  t.asked.length = 0;
  return t;
}
type Install = Awaited<ReturnType<typeof install>>;

/** The library as DeoVR is given it. */
async function tiles({ h }: Install, viewer = VIEWER): Promise<{ name: string; list: { title: string; video_url: string }[] }[]> {
  const reply = await handle({ method: "GET", path: `${VR_ADAPTER_PREFIX}/`, headers: { "X-Ether-Viewer": viewer, "X-Ether-Origin": h.origin! } }, h);
  assert.equal(reply.status, 200);
  return (reply.body as unknown as { scenes: Awaited<ReturnType<typeof tiles>> }).scenes;
}
/** The library as `[list, Scene numbers]`. */
const library = async (t: Install, viewer?: string): Promise<[string, number[]][]> => (await tiles(t, viewer)).map((l) => [l.name, l.list.map((s) => Number(s.video_url.slice(-12)))]);
/** A Local Scene of this file, `days` old, as a folder scan leaves it; its id. */
async function localScene({ h }: Install, path: string, days: number): Promise<string> {
  const md5 = String(days + 1).padStart(32, "a");
  const record = { root: "/media", path, size: 9e9, mtime: 1, md5, state: "unmatched", sceneId: `local-${md5}`, seenAt: T0, probe: { durationSec: 1800, width: 2880, height: 2880 } } as LocalFileRecord;
  await new LocalFileStore(h.kv).put(record);
  const title = path.split("/").pop()!.split(/[_ ]/)[0]!;
  await upsertScenes(h, [withLocalFile(localSceneItem(record, { title, date: new Date(T0 - days * DAY).toISOString().slice(0, 10), performers: [], guessed: [] }))]);
  return record.sceneId!;
}
const list = async (t: Install, name: string, viewer?: string) => (await library(t, viewer)).find(([n]) => n === name)?.[1];
const names = async (t: Install, viewer?: string) => (await library(t, viewer)).map(([name]) => name);
const upTo = (n: number, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => from + i);
const state = (t: Install, viewer = VIEWER) => new ViewerState(t.h.kv, viewer);
/** Saved as StashFlow saves one. */
const save = (t: Install, name: string, object_filter: Record<string, unknown>, find_filter: Record<string, unknown> = {}, viewer = VIEWER) =>
  stashGraphQL(t.w, "SaveSceneSavedFilter", "mutation SaveSceneSavedFilter($input: SaveFilterInput!) { saveFilter(input: $input) { id } }", { input: { mode: "SCENES", name, find_filter: { page: 1, sort: "date", direction: "DESC", ...find_filter }, object_filter, ui_options: {} } }, viewer);
/** As StashFlow keeps a list of ids. */
const ids = (items: string[], excluded: string[] = [], modifier = "INCLUDES") => ({ modifier, value: { items: items.map((id) => ({ id, label: id })), excluded: excluded.map((id) => ({ id, label: id })), depth: 0 } });
const later = (ms: number) => mock.timers.setTime(Date.now() + ms);
const heldNow = (t: Install) => t.h.storedItems(KIND).map((i) => Number(i.id.slice(-12))).sort((a, b) => a - b);

describe("a VR player's lists", () => {
  it("come in the spec's order, an empty one left out", withClock(T0, async () => {
    const all = scenes(6, (i) => ({ studio: studio(i <= 3 ? 1 : 2), performers: i === 5 ? [performer(1)] : [] }) as never);
    const t = await install([...all, scene(7, { tags: [] })], { available: [2, 7], trending: [4, 7, 1] });
    await library(t);
    await runBackgroundWork(t.w);
    assert.deepEqual((await library(t)).map(([name, l]) => [name, name === "Random" ? [...l].sort() : l]), [
      ["Ready to play", [2]],
      ["Recent", upTo(6)],
      ["Trending", [4, 1]],
      ["Not watched yet", upTo(6)],
      ["Random", upTo(6)],
      ["Studio 01", [1, 2, 3]],
      ["Studio 02", [4, 5, 6]],
    ]);
    await state(t).update(uuid(3), () => ({ plays: 1, playedAt: T0, resume: 60 }));
    await state(t).update(uuid(6), () => ({ plays: 1, playedAt: T0 + 1, resume: 90 }));
    await state(t).update(uuid(1), () => ({ rating: 40 }));
    await state(t).update(uuid(4), () => ({ rating: 90 }));
    await state(t).setFavourite("performer", uuid(7001), true);
    await state(t).setFavourite("studio", studio(1).id, true);
    await save(t, "Mine", {});
    const now = await library(t);
    assert.deepEqual(now.map(([name]) => name), ["Ready to play", "Continue watching", "Recent", "Your Favourites", "Trending", "Top rated by you", "Not watched yet", "Random", "Mine", "Studio 01", "Studio 02"]);
    const of = Object.fromEntries(now);
    assert.deepEqual([of["Continue watching"], of["Your Favourites"], of["Top rated by you"], of["Not watched yet"], of.Mine], [[6, 3], [1, 2, 3, 5], [4, 1], [1, 2, 4, 5], upTo(6)]);
  }));

  it("keep what was watched and rated as StashDB's Scene of a title that JAVStash's is listed for", withClock(T0, async () => {
    const ours = [scene(1, { code: "PIER-001" }), scene(2, { code: "PIER-002" }), scene(3)];
    const t = await install(ours);
    const theirs = [101, 102].map((n) => ({ ...scene(n, { code: `pier0000${n - 100}`, release_date: ours[n - 101]!.release_date }), id: `javs-${uuid(n)}` }) as StashScene);
    await sceneIndex(t.h).put("javstash", theirs);
    await upsertScenes(t.h, theirs.map((s) => sceneToItem(s, false, { keep: [], drop: [], list: [] })));
    await library(t);
    assert.deepEqual([await list(t, "Recent"), await list(t, "Not watched yet")], [[101, 102, 3], [101, 102, 3]]);
    await state(t).update(uuid(1), () => ({ plays: 1, playedAt: T0, resume: 60, rating: 80 }));
    const of = Object.fromEntries(await library(t));
    assert.deepEqual([of["Continue watching"], of["Top rated by you"], of["Not watched yet"], of.Recent], [[1], [1], [102, 3], [101, 102, 3]]);
  }));

  it("have none with a Performer under 18 on its date, whatever the Viewer did with it (ADR-0013)", withClock(T0, async () => {
    const born = (birth_date: string) => ({ ...performer(1), performer: { ...performer(1).performer, birth_date } });
    const t = await install(scenes(6, (i) => ({ studio: studio(1), performers: [born(i === 2 ? "2010-01-01" : "1990-01-01")] }) as never), { available: upTo(6), trending: upTo(6) });
    for (const n of upTo(6)) await state(t).update(uuid(n), () => ({ plays: 1, playedAt: T0, resume: 60, rating: 80 }));
    await state(t).setFavourite("performer", uuid(7001), true);
    await save(t, "Mine", {});
    const without2 = async () => {
      const lists = await library(t);
      assert.ok(lists.length >= 7, lists.map(([name]) => name).join());
      for (const [name, l] of lists) assert.deepEqual([...l].sort(), [1, 3, 4, 5, 6], name);
      const opened = await handle({ method: "GET", path: `${VR_ADAPTER_PREFIX}/scene/${uuid(2)}`, headers: { "X-Ether-Viewer": VIEWER, "X-Ether-Origin": t.h.origin! } }, t.h);
      assert.equal(opened.status, 404);
    };
    await without2();
    await runBackgroundWork(t.w);
    await without2();
    assert.deepEqual(heldNow(t), [1, 3, 4, 5, 6]);
    // Of a title JAVStash has too, by its code, whose birth date StashDB does not know.
    const coded = { ...scene(3, { code: "PIER-003", studio: studio(1), performers: [born("1990-01-01")] } as never) };
    await indexWalked(t.h, "stashdb", [coded]);
    // Its file is asked for piece by piece, and the plugin keeps the Scene in mind a few minutes for that.
    const piece = async (n: number) => (await handle({ method: "GET", path: `${VR_ADAPTER_PREFIX}/scene/${uuid(n)}/play`, headers: { "X-Ether-Viewer": VIEWER, "X-Ether-Origin": t.h.origin! } }, t.h)).status;
    assert.deepEqual([await piece(3), await piece(3)], [200, 200]);
    await indexWalked(t.h, "javstash", [{ ...scene(103, { code: "pier00003", release_date: coded.release_date, performers: [born("2010-01-01")] } as never), id: `javs-${uuid(103)}` }]);
    assert.deepEqual([await piece(3), await piece(1)], [404, 200]);
    for (const [name, l] of await library(t)) assert.deepEqual([...l].sort(), [1, 4, 5, 6], name);
    await runBackgroundWork(t.w);
    assert.deepEqual(heldNow(t), [1, 4, 5, 6]);
  }));

  it("are the Viewer's own", withClock(T0, async () => {
    const t = await install(scenes(5));
    await state(t, "3").update(uuid(1), () => ({ rating: 80, resume: 5, plays: 2, playedAt: T0 }));
    await state(t, "3").setFavourite("studio", studio(1).id, true);
    await save(t, "Theirs", {}, {}, "3");
    assert.deepEqual(await names(t), ["Recent", "Not watched yet"]);
    assert.deepEqual(await list(t, "Not watched yet"), upTo(5));
    assert.deepEqual(await names(t, "3"), ["Continue watching", "Recent", "Top rated by you", "Not watched yet", "Theirs"]);
  }));

  it("are at most 25 with 250 Scenes in all, the Studios making room for saved filters first", withClock(T0, async () => {
    const t = await install(scenes(130, (i) => ({ studio: studio(i % 10) })), { available: upTo(130) });
    await library(t);
    await runBackgroundWork(t.w);
    const few = await library(t);
    assert.equal(few.length, 4 + 10);
    const sizes = few.map(([, l]) => l.length);
    assert.ok(Math.max(...sizes) <= 50 && sizes.reduce((a, b) => a + b, 0) <= 250, sizes.join());
    assert.deepEqual([few.at(-1)![1].length, few[0]![1].length], [13, 30], "a short list leaves its room to the others");
    for (let i = 1; i <= 16; i++) await save(t, `Filter ${i}`, {});
    const some = await library(t);
    assert.deepEqual([some.length, some.filter(([n]) => n.startsWith("Filter")).length, some.filter(([n]) => n.startsWith("Studio")).length], [25, 16, 5]);
    assert.ok(some.reduce((n, [, l]) => n + l.length, 0) <= 250);
    for (let i = 17; i <= 40; i++) await save(t, `Filter ${i}`, {});
    const most = await library(t);
    assert.deepEqual([most.length, most.at(-1)![0], most[0]![1].length], [25, "Filter 21", 10]);
  }));

  it("have no Scene that is hidden, gone or no longer a VR Scene, its place taken by the next", withClock(T0, async () => {
    const t = await install(scenes(60));
    t.rule = (item) => item.id !== uuid(1);
    await t.h.kinds!.delete(KIND, [uuid(2)]);
    await sceneIndex(t.h).remove([uuid(3)]);
    assert.deepEqual(await list(t, "Recent"), upTo(53, 4));
    t.rule = (item) => Number(item.id.slice(-12)) > 55;
    assert.deepEqual(await list(t, "Recent"), upTo(60, 56));
    t.rule = () => false;
    assert.deepEqual(await library(t), [["VR Scenes are being fetched: look again in a few minutes", []]], "nobody has looked for more yet");
    await runBackgroundWork(t.w);
    assert.deepEqual(await library(t), [["No VR Scenes, or this Viewer's Rules hide them", []]]);
  }));

  it("have a Local Scene whose file's name alone says it is one, wherever a Tag would have it", withClock(T0, async () => {
    const t = await install(scenes(60), { available: upTo(60) });
    const boat = await localScene(t, "trips/Boat_360_TB.mp4", 0);
    await localScene(t, "trips/Lake 180.mp4", 1);
    await state(t).update(boat, () => ({ rating: 90, resume: 60, plays: 1, playedAt: T0 }));
    await save(t, "By title", {}, { q: "boat" });
    await save(t, "Long ones", { duration: { modifier: "GREATER_THAN", value: { value: 600 } } });
    await save(t, "Short ones", { duration: { modifier: "LESS_THAN", value: { value: 600 } } });
    await library(t);
    await runBackgroundWork(t.w);
    const shown = await tiles(t);
    const where = shown.filter((l) => l.list.some((s) => s.video_url.endsWith(boat))).map((l) => l.name);
    assert.deepEqual(where.filter((name) => name !== "Random"), ["Ready to play", "Continue watching", "Recent", "Top rated by you", "By title", "Long ones"]);
    for (const { list } of shown) for (const s of list) assert.equal(s.title, s.video_url.endsWith(boat) ? "Boat [360 TB]" : `Scene ${Number(s.video_url.slice(-12))}`);
    assert.deepEqual([shown[0]!.list.length, shown[0]!.list[0]!.title], [49, "Boat [360 TB]"], "the newest, and one of as many as there is room for");
  }));

  it("have a Scene's marks after its title in each of them", withClock(T0, async () => {
    const t = await install(scenes(3), { available: [1, 2] });
    await new ReleaseStore(t.h).update(uuid(2), () => ({ releases: [{ title: "Lake_MKX200", infoHash: "a".repeat(40), cached: true }], checkedAt: T0, searchedAt: T0 }));
    await save(t, "Mine", {});
    const said = (await tiles(t)).map((l) => [l.name, l.list.map((s) => s.title)]);
    const [one, two, three] = ["Scene 1", "Scene 2 [MKX200]", "Scene 3 (not Available yet)"];
    assert.deepEqual(said, [["Ready to play", [one, two]], ["Recent", [one, two, three]], ["Not watched yet", [one, two, three]], ["Mine", [one, two, three]]]);
  }));

  it("are all there in time when storage is slow, the titles not reached without their marks", withClock(T0, async () => {
    const t = await install(scenes(60), { available: upTo(60) });
    const store = new ReleaseStore(t.h);
    for (const n of upTo(60)) await store.update(uuid(n), () => ({ releases: [{ title: "Lake_MKX200", infoHash: "a".repeat(40), cached: true }], checkedAt: T0, searchedAt: T0 }));
    await tiles(t);
    const get = t.h.kv.get.bind(t.h.kv);
    const slow = (ms: number) => ((t.h.kv as { get: typeof get }).get = (key) => (key.startsWith("releases/") && later(ms), get(key)));
    slow(500);
    const from = Date.now();
    const shown = await tiles(t);
    assert.ok(Date.now() - from <= 5_000, `${Date.now() - from} ms`);
    assert.deepEqual(shown.map((l) => [l.name, l.list.length]), [["Ready to play", 50], ["Recent", 50], ["Not watched yet", 50]]);
    const marked = shown[0]!.list.filter((s) => s.title.endsWith(" [MKX200]")).length;
    assert.ok(marked > 0 && marked < 50, `${marked} with their marks`);
    slow(0);
    assert.ok((await tiles(t)).every((l) => l.list.every((s) => s.title.endsWith(" [MKX200]"))));
  }));

  it("lose no Scene to a read that fails, only what it would have said of it", withClock(T0, async () => {
    const t = await install(scenes(60), { available: upTo(60) });
    const boat = await localScene(t, "trips/Boat_360_TB.mp4", 0);
    const store = new ReleaseStore(t.h);
    for (const n of upTo(60)) await store.update(uuid(n), () => ({ releases: [{ title: "Lake_MKX200", infoHash: "a".repeat(40), cached: true }], checkedAt: T0, searchedAt: T0 }));
    const before = await tiles(t);
    const get = t.h.kv.get.bind(t.h.kv);
    const failing = (fails: (key: string) => boolean) => ((t.h.kv as { get: typeof get }).get = async (key) => (fails(key) ? Promise.reject(new Error("storage is busy")) : get(key)));
    const shown = async () => (await tiles(t)).map((l) => [l.name, l.list.length]);
    const all = before.map((l) => [l.name, l.list.length]);
    let failed = 0;
    failing((key) => key.startsWith("releases/") && failed++ === 0);
    const bare = (await tiles(t))[0]!.list.filter((s) => !s.title.endsWith("]")).length;
    assert.ok(bare > 0 && bare < 10, `${bare} without their marks`);
    for (const prefix of ["releases/", "local/files/", "vr/plays", "vr/lists", "vr/viewers"]) {
      failing((key) => key.startsWith(prefix));
      assert.deepEqual(await shown(), all, prefix);
    }
    const said = await handle({ method: "GET", path: `${VR_ADAPTER_PREFIX}/scene/${boat}`, headers: { "X-Ether-Viewer": VIEWER, "X-Ether-Origin": t.h.origin! } }, t.h);
    assert.equal(said.status, 200);
  }));

  it("have the Local Scenes a file's name alone says are VR in time, however many Local files there are and however slow storage is", withClock(T0, async () => {
    const t = await install(scenes(5), { available: upTo(5) });
    for (const n of upTo(300)) await localScene(t, `trips/${n % 10 === 0 ? `Boat${n}_360_TB` : `Lake${n}`}.mp4`, n);
    await library(t);
    await runBackgroundWork(t.w);
    later(2 * 60_000);
    const get = t.h.kv.get.bind(t.h.kv);
    (t.h.kv as { get: typeof get }).get = (key) => (later(50), get(key));
    const from = Date.now();
    const shown = await tiles(t);
    assert.ok(Date.now() - from <= 5_000, `${Date.now() - from} ms`);
    assert.equal(shown.find((l) => l.name === "Recent")!.list.length, 35);
  }));

  it("list a Local Scene from when its file is there until it is gone or renamed", withClock(T0, async () => {
    const t = await install(scenes(1), { available: [1] });
    const store = new LocalFileStore(t.h.kv);
    const recent = async () => (await tiles(t)).find((l) => l.name === "Recent")!.list.map((s) => s.title);
    await localScene(t, "trips/Early_360_TB.mp4", 0);
    assert.deepEqual(await recent(), ["Early [360 TB]", "Scene 1"]);
    const boat = await localScene(t, "trips/Boat_360_TB.mp4", 2);
    assert.deepEqual(await recent(), ["Early [360 TB]", "Scene 1", "Boat [360 TB]"], "at once");
    const record = (await store.forScene(boat))[0]!;
    // The same file under another folder: the Scene is one until the last file with a mark is gone.
    await store.put({ ...record, path: "more/Boat_360_TB.mp4" });
    await store.remove("/media", record.path);
    assert.equal((await recent()).length, 3);
    await store.put({ ...record, path: "more/Boat.mp4" });
    await store.remove("/media", "more/Boat_360_TB.mp4");
    assert.deepEqual(await recent(), ["Early [360 TB]", "Scene 1"]);
  }));

  it("ask no source, and list only what Ether holds", withClock(T0, async () => {
    const all = scenes(10);
    const t = await install(all, { held: all.slice(4) });
    assert.deepEqual(await list(t, "Recent"), upTo(10, 5));
    await save(t, "By words", {}, { q: "scene" });
    await save(t, "By chance", {}, { sort: "random_5" });
    assert.deepEqual((await list(t, "By words"))!.length, 6);
    assert.deepEqual((await list(t, "By chance"))!.length, 6);
    assert.deepEqual(t.asked, []);
  }));
});

describe("a saved filter as a VR player's list", () => {
  const [OUTSIDE, INDOORS] = [tag("Outdoor"), tag("Indoors")];
  const all = scenes(8, (i) => ({ studio: studio(i <= 4 ? 1 : 2), performers: i % 4 === 0 ? [performer(1)] : [], more: [i % 2 ? OUTSIDE : INDOORS] }) as never);

  const cases: [string, Record<string, unknown>, Record<string, unknown>, number[]][] = [
    ["a Studio", { studios: ids([studio(2).id]) }, {}, [5, 6, 7, 8]],
    ["a Tag, another left out", { tags: ids([VR.id], [OUTSIDE.id]) }, {}, [2, 4, 6, 8]],
    ["a Performer left out", { performers: { modifier: "EXCLUDES", value: { items: [{ id: uuid(7001), label: "" }], excluded: [] } } }, {}, [1, 2, 3, 5, 6, 7]],
    ["Available", { organized: { value: "true", modifier: "EQUALS" } }, {}, [3]],
    ["not Available", { organized: { value: "false", modifier: "EQUALS" } }, {}, [1, 2, 4, 5, 6, 7, 8]],
    ["a length between two", { duration: { modifier: "BETWEEN", value: { value: 602, value2: 604 } } }, {}, [2, 3, 4]],
    ["a length as a request has it", { duration: { modifier: "GREATER_THAN", value: 606 } }, {}, [7, 8]],
    ["days between two", { date: { modifier: "BETWEEN", value: { value: "2026-12-22", value2: "2026-12-24" } } }, {}, [2, 3, 4]],
    ["its own rating", { rating100: { modifier: "GREATER_THAN", value: { value: 50 } } }, {}, [6]],
    ["what is missing", { is_missing: { value: "performers", modifier: "EQUALS" } }, {}, [1, 2, 3, 5, 6, 7]],
    ["a StashDB id", { stash_id_endpoint: { modifier: "EQUALS", value: { endpoint: "https://stashdb.org/graphql", stashID: uuid(5) } } }, {}, [5]],
    ["words", {}, { q: "Scene 7" }, [7]],
    ["a Scene's link", {}, { q: `https://stashdb.org/scenes/${uuid(7)}` }, [7]],
    ["a Scene's id", {}, { q: uuid(7) }, [7]],
    ["a Scene's id its criteria leave out", { tags: ids([VR.id], [OUTSIDE.id]) }, { q: uuid(7) }, []],
    ["the link of one that is no VR Scene", {}, { q: `https://stashdb.org/scenes/${uuid(9)}` }, []],
    ["another order", {}, { sort: "duration", direction: "DESC" }, upTo(8).reverse()],
  ];
  for (const [what, criteria, find, want] of cases)
    it(`lists the VR Scenes of ${what}`, withClock(T0, async () => {
      const t = await install([...all, scene(9, { tags: [OUTSIDE] })], { available: [3] });
      await state(t).update(uuid(6), () => ({ rating: 80 }));
      await save(t, "Mine", criteria, find);
      assert.deepEqual((await list(t, "Mine")) ?? [], want);
    }));

  it("lists the held VR Scenes alone in every order, by words too", withClock(T0, async () => {
    const others = [scene(20, { tags: [OUTSIDE] }), scene(21), scene(22, { duration: null })];
    const t = await install([...all, ...others], { held: [...all, others[0]!, others[2]!], trending: [20, 21, 3, 5] });
    for (const id of [2, 20, 21]) await state(t).update(uuid(id), () => ({ rating: 80, plays: 1, playedAt: T0 }));
    const orders = ["date", "title", "duration", "rating", "play_count", "last_played_at", "created_at", "performer_age", "tag_count", "random", "random_1", "random_7"].flatMap((sort) => ["ASC", "DESC"].map((direction) => ({ sort, direction })));
    for (const q of ["", "scene"])
      for (const some of [orders.slice(0, 12), orders.slice(12)]) {
        for (const [i, order] of some.entries()) await state(t).savePreset({ id: String(i + 1), mode: "SCENES", name: `Filter ${i}`, find_filter: { ...order, q }, object_filter: {}, ui_options: {} });
        const filters = (await library(t)).filter(([n]) => n.startsWith("Filter"));
        assert.equal(filters.length, 12);
        for (const [name, listed] of filters) assert.deepEqual([...listed].sort((a, b) => a - b), [...upTo(8), 22], `${q} ${JSON.stringify(some[Number(name.slice(7))])}`);
      }
    assert.deepEqual(await list(t, "Trending"), [3, 5]);
  }));

  it("is left out when it cannot be read, and the others are listed, one in no order there is among them", withClock(T0, async () => {
    const t = await install(all);
    await save(t, "First", {});
    await save(t, "Resolution", { resolution: { value: "FOUR_K", modifier: "EQUALS" } });
    await save(t, "A Tag nobody knows", { tags: ids([VR.id], [uuid(8999)]) });
    await save(t, "Not a filter", { duration: "long" } as never);
    await save(t, "No order", {}, { sort: 5 });
    await save(t, "Last", {});
    assert.deepEqual(await names(t), ["Recent", "Not watched yet", "First", "No order", "Last"]);
  }));
});

describe("VR Scenes in VR players only", () => {
  /** What a Stash app lists, newest first, and how many it says there are. */
  const flat = async (t: Install, scene_filter: Record<string, unknown> = {}, filter: Record<string, unknown> = {}) => {
    t.h.mount = "/stash";
    const query = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id } } }";
    const { count, scenes } = (await stashGraphQL(t.w, "FindScenes", query, { filter: { per_page: 40, sort: "date", direction: "DESC", ...filter }, scene_filter }, VIEWER)).findScenes as { count: number; scenes: { id: string }[] };
    t.h.mount = "/deovr";
    assert.equal(count, scenes.length);
    return scenes.map((s) => (s.id.startsWith("local-") ? "local" : Number(s.id.slice(-12))));
  };
  const world = async () => {
    const t = await install(scenes(6, (i) => ({ studio: studio(1), ...(i % 2 === 0 ? { tags: [OUTDOORS] } : { more: [OUTDOORS] }) }) as never), { trending: [1, 2] });
    await localScene(t, "Lake_180_SBS.mp4", 7);
    await state(t).update(uuid(3), () => ({ plays: 1, playedAt: T0 }));
    await state(t).setFavourite("studio", studio(1).id, true);
    return t;
  };

  it("are in every app's lists once the Owner says so", withClock(T0, async () => {
    const t = await world();
    t.settings.vrOnly = false;
    assert.deepEqual(await flat(t), [1, 2, 3, 4, 5, 6, "local"]);
  }));

  it("leave, as installed, a Stash app's lists, searches, Groups and counts, played or a file's own too, and stay in a VR player's", withClock(T0, async () => {
    const t = await world();
    await save(t, "Favourites' newest", { groups: ids(["fav-newest"]) });
    const before = await library(t);
    assert.deepEqual(await flat(t), [2, 4, 6]);
    assert.deepEqual(await flat(t, { tags: { value: [OUTDOORS.id], modifier: "INCLUDES", depth: 0 } }), [2, 4, 6]);
    assert.deepEqual(await flat(t, {}, { q: "Scene 3" }), []);
    for (const [group, of] of [["trending", [2]], ["fav-newest", [2, 4, 6]], ["unmatched", []]] as const) assert.deepEqual(await flat(t, { groups: { value: [group], modifier: "INCLUDES" } }), of, group);
    assert.deepEqual(await library(t), before);
    assert.deepEqual(before.find(([name]) => name === "Favourites' newest")?.[1], [1, 3, 5]);
    t.settings.vrOnly = false;
    assert.equal((await flat(t)).length, 7);
    assert.deepEqual(await flat(t, { groups: { value: ["fav-newest"], modifier: "INCLUDES" } }), [1, 2, 3, 4, 5, 6], "at once");
  }));

  it("are left out in every order, and found by a VR player's saved search for what only they have", withClock(T0, async () => {
    const t = await world();
    await save(t, "By name", {}, { q: "Virtual Reality" });
    const before = await library(t);
    assert.deepEqual(before.find(([name]) => name === "By name")?.[1], [1, 3, 5]);
    t.settings.vrOnly = true;
    restartInstanceForTest(t.h);
    assert.deepEqual(await library(t), before);
    for (const order of [{ sort: "date", direction: "ASC" }, { sort: "random_1" }, { sort: "random_7" }, { sort: "title" }, { sort: "duration" }]) assert.deepEqual((await flat(t, {}, order)).sort(), [2, 4, 6], order.sort);
  }));

  it("are left out however many files there are, though storage is full, and one more file has no list counted anew", withClock(T0, async () => {
    const t = await world();
    for (let n = 100; n < 400; n++) await localScene(t, `Pier ${n}_180_SBS.mp4`, n);
    t.settings.vrOnly = true;
    const put = t.h.kv.put.bind(t.h.kv);
    t.h.kv.put = async (key: string, ...rest: unknown[]) => (key.startsWith("local/") ? Promise.reject(new Error("storage is full")) : (put as (...all: unknown[]) => Promise<void>)(key, ...rest));
    assert.deepEqual(await flat(t), [2, 4, 6]);
    t.h.kv.put = put;
    const { asked } = await countsNow(t.h);
    await localScene(t, "Quay_180_SBS.mp4", 500);
    assert.equal((await countsNow(t.h)).asked, asked);
  }));

  it("still open by their link, and are left out by the VR Tag of any record of a title", withClock(T0, async () => {
    const t = await install([scene(1), scene(2, { code: "PIER-002", tags: [OUTDOORS] })]);
    t.settings.vrOnly = true;
    assert.deepEqual(await flat(t), [2]);
    const { findScene } = await stashGraphQL(t.w, "FindScene", "query FindScene($id: ID!) { findScene(id: $id) { id } }", { id: uuid(1) }, VIEWER);
    assert.equal((findScene as { id: string }).id, uuid(1));
    await sceneIndex(t.h).put("javstash", [scene(2, { id: `javs-${uuid(2)}`, code: "PIER-002", tags: [tag("VR専用")] })]);
    assert.deepEqual(await flat(t), []);
  }));
});

describe("the VR lists' Background work", () => {
  const isListed = async (t: Install) => (await statusPage(t.h, Date.now())).data.work.find((r) => r.label === "VR lists");

  it("runs only once a VR player has asked, and no longer than 7 days after", withClock(T0, async () => {
    const all = scenes(8);
    const t = await install(all, { held: [] });
    await runBackgroundWork(t.w);
    assert.deepEqual(heldNow(t), []);
    assert.deepEqual(await library(t), [["VR Scenes are being fetched: look again in a few minutes", []]], "the first answers with what is held");
    later(60_000);
    await runBackgroundWork(t.w);
    assert.deepEqual(heldNow(t), upTo(8));
    assert.deepEqual(await list(t, "Recent"), upTo(8));

    const add = async (n: number) => {
      const s = scene(n);
      t.db.scenes.push(s);
      await sceneIndex(t.h).put("stashdb", [s]);
    };
    await add(20);
    later(2 * HOUR);
    await runBackgroundWork(t.w);
    assert.ok(heldNow(t).includes(20), "each hour");
    await add(21);
    later(6 * DAY);
    await runBackgroundWork(t.w);
    assert.ok(heldNow(t).includes(21));
    await add(22);
    later(2 * DAY);
    await runBackgroundWork(t.w);
    assert.ok(!heldNow(t).includes(22));
  }));

  it("takes a Viewer it has not seen at once", withClock(T0, async () => {
    const all = scenes(8, (i) => ({ more: i === 8 ? [tag("Outdoor")] : [] }));
    const t = await install(all, { held: all.slice(0, 7) });
    await library(t);
    later(60_000);
    await runBackgroundWork(t.w);
    assert.deepEqual(heldNow(t), upTo(8));
    const s = scene(30);
    t.db.scenes.push(s);
    await sceneIndex(t.h).put("stashdb", [s]);
    await library(t, "3");
    later(2 * 60_000);
    await runBackgroundWork(t.w);
    assert.ok(heldNow(t).includes(30));
  }));

  it("takes a Viewer who asks while a run goes on right after it", withClock(T0, async () => {
    const all = scenes(8);
    const t = await install(all, { held: all.slice(0, 7) });
    await save(t, "Theirs", {}, { q: "Scene 30" }, "3");
    await library(t);
    let run = await vrListsTask.step(t.h, Date.now(), undefined);
    await library(t, "3");
    const s = scene(30, { release_date: "2020-01-01" });
    t.db.scenes.push(s);
    for (let i = 0; i < 20 && !run.done; i++) run = await vrListsTask.step(t.h, Date.now(), run.carry);
    assert.equal(run.done, true);
    await sceneIndex(t.h).put("stashdb", [s]);
    later(2 * 60_000);
    await runBackgroundWork(t.w);
    assert.deepEqual(await list(t, "Theirs", "3"), [30]);
  }));

  it("brings the Scenes of saved filters, and no more of one in random order once it is full", withClock(T0, async () => {
    const OUTSIDE = tag("Outdoor");
    const all = scenes(200, (i) => ({ studio: studio(i), more: i > 190 ? [OUTSIDE] : [] }));
    const t = await install(all, { held: [] });
    await save(t, "Outside", { tags: ids([OUTSIDE.id]) });
    await save(t, "Any", {}, { sort: "random_5" });
    await library(t);
    later(60_000);
    await runBackgroundWork(t.w);
    assert.deepEqual(await list(t, "Outside"), upTo(200, 191));
    assert.ok((await library(t)).every(([, l]) => l.length <= 50));
    const before = heldNow(t).length;
    later(2 * HOUR);
    await runBackgroundWork(t.w);
    assert.equal(heldNow(t).length, before);
  }));

  it("learns the names a saved filter needs that no held Scene has", withClock(T0, async () => {
    const [OUTSIDE, INDOORS] = [tag("Outdoor"), tag("Indoors")];
    const t = await install(scenes(6, (i) => ({ more: i > 3 ? [OUTSIDE] : [] })), { held: [] });
    await save(t, "Not outside", { tags: ids([VR.id], [OUTSIDE.id]) });
    await save(t, "Not indoors", { tags: ids([VR.id], [INDOORS.id]) });
    t.db.scenes.push(scene(90, { tags: [INDOORS] }));
    await library(t);
    later(60_000);
    await runBackgroundWork(t.w);
    assert.deepEqual([await list(t, "Not outside"), await list(t, "Not indoors")], [upTo(3), upTo(6)]);
  }));

  it("carries little from one step to the next, however many filters there are", withClock(T0, async () => {
    const tags = upTo(25).map((i) => tag(`Tag ${"x".repeat(i)}`));
    const all = scenes(25 * 50 + 300, (i) => ({ studio: studio(i % 10), more: i > 300 ? [tags[(i - 301) % 25]!] : [] }));
    const t = await install(all, { held: [] });
    for (const [i, { id }] of tags.entries()) await save(t, `Filter ${i}`, { tags: ids([id]) });
    await library(t);
    later(60_000);
    let [continuation, most]: [unknown, number] = [undefined, 0];
    for (let i = 0; i < 300; i++) {
      const reply = (await handle({ method: "POST", path: WORK_JOB, body: continuation === undefined ? {} : { continuation } }, t.h)).body as { done?: boolean; continuation?: unknown; continueInMs?: number };
      if (reply.done) break;
      continuation = reply.continuation;
      most = Math.max(most, JSON.stringify(continuation).length);
      later(Math.max(100, reply.continueInMs ?? 0));
    }
    assert.ok(most < 20_000, `${most} characters, of the 65,536 Ether takes`);
    assert.ok(heldNow(t).length >= 25 * 50, `${heldNow(t).length} fetched`);
  }));

  it("chooses other Scenes for Random each day", withClock(T0, async () => {
    const t = await install(scenes(300));
    await library(t);
    later(60_000);
    await runBackgroundWork(t.w);
    const first = (await list(t, "Random"))!;
    later(2 * HOUR);
    await runBackgroundWork(t.w);
    assert.deepEqual(await list(t, "Random"), first);
    later(DAY);
    await runBackgroundWork(t.w);
    const other = (await list(t, "Random"))!;
    assert.notDeepEqual(other, first);
    // One gone since it was chosen.
    await t.h.kinds!.delete(KIND, [uuid(other[0]!)]);
    assert.deepEqual(await list(t, "Random"), other.slice(1));
  }));

  it("leaves the first five of Recent, Your Favourites and Trending to be Prepared ahead, when that is on", withClock(T0, async () => {
    for (const on of [true, false]) {
      const t = await install(scenes(60, (i) => ({ studio: studio(i > 50 ? 1 : 2) })), { held: [], trending: [31, 32, 33, 34, 35, 36], available: [] });
      t.settings.prepareAhead = on;
      await state(t).setFavourite("studio", studio(1).id, true);
      await library(t);
      later(60_000);
      let carry: unknown;
      for (let i = 0; i < 50; i++) {
        const step = await vrListsTask.step(t.h, Date.now(), carry);
        assert.ok(!step.failed, step.progress);
        if (step.done) break;
        carry = step.carry;
      }
      const queued = (await readQueue(t.h.kv)).ids.map((id) => Number(id.slice(-12))).sort((a, b) => a - b);
      assert.deepEqual(queued, on ? [...upTo(5), ...upTo(35, 31), ...upTo(55, 51)] : []);
    }
  }));

  it("has a row on Status as the others have", withClock(T0, async () => {
    const t = await install(scenes(3), { held: [] });
    assert.equal((await isListed(t))?.value, "Not run yet");
    await library(t);
    later(60_000);
    await runBackgroundWork(t.w);
    assert.equal((await isListed(t))?.value, "Last run just now");
  }));
});
