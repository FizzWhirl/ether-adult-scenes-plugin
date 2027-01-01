// Scene lists answered from the Scene index (docs/scene-index/spec.md, "A list"; ticket #229): every
// Scene of StashDB is in the index, few are held in Ether, and a list shows them all, fetched as its
// pages are asked. Driven as an app does: StashFlow's and Kodi's requests through `handle`, StashDB
// answering over the host's HTTP, Ether's browse over what is held.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { markedHeld } from "../src/catalogue/index-held.ts";
import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { indexStep } from "../src/catalogue/index-task.ts";
import { indexHeld, indexStashDbScenes } from "../src/catalogue/index-writes.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { noteLate } from "../src/catalogue/late-scenes.ts";
import { upsertScenes } from "../src/catalogue/scene-writes.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { withLocalFile } from "../src/local/scenes.ts";
import { LocalFileStore } from "../src/local/store.ts";
import { handle } from "../src/plugin.ts";
import { dayOf } from "../src/rolling-window/seen.ts";
import { lookedUpOn } from "../src/testing/rolling-window.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { anotherInstance } from "../src/testing/instances.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, STASH_GRAPHQL, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HARBOUR = uuid(9001);
const WOMAN = uuid(9002);

/** Scene `n` of Harbour, `n` weeks before T0. */
const scene = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - n * 7 * DAY),
  id: uuid(n),
  title: `Harbour ${String(n).padStart(3, "0")}`,
  release_date: new Date(T0 - n * 7 * DAY).toISOString().slice(0, 10),
  duration: 600 + n,
  studio: { id: HARBOUR, name: "Harbour Pictures", parent: null },
  ...over,
});
const harbour = (n: number, over: (i: number) => Partial<StashScene> = () => ({})) => Array.from({ length: n }, (_, i) => scene(i + 1, over(i + 1)));
const woman = (n: number, age: number) => [{ as: null, performer: { id: uuid(9100 + n), name: `Woman ${n}`, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: `${2026 - age}-01-01` } }] as unknown as StashScene["performers"];

interface World {
  settings?: Record<string, unknown>;
  held?: StashScene[];
  /** How many the walk has read so far; all, and it has finished, when not said. */
  walked?: number;
}

/** An install whose index holds all of `scenes`, StashDB's, and whose Ether holds a few. */
async function install(scenes: StashScene[], { settings = {}, held = [], walked }: World = {}) {
  const db = new FakeStashDB();
  db.scenes = scenes;
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  const set: Record<string, unknown> = { recentDays: 0, ...settings };
  (h as unknown as { settings: unknown }).settings = { get: () => set };
  const wire = stashdbFetch(db);
  const world = {
    w: { h },
    db,
    set,
    /** Requests for Scenes by id, and every other but a list's details. */
    byId: [] as string[][],
    others: [] as string[],
    /** Requests for Studios' logos by themselves. */
    logos: 0,
    /** StashDB fails, or takes this long to answer. */
    down: false,
    slowMs: 0,
    rule: undefined as ((item: KindItemInput) => boolean) | undefined,
    held: () => h.storedItems(KIND).map((i) => i.id),
    put: (...more: StashScene[]) => {
      db.scenes.push(...more);
      return sceneIndex(h).put("stashdb", more);
    },
  };
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    const { query, variables } = JSON.parse(request.body ?? "{}") as { query: string; variables: Record<string, string> };
    if (query.startsWith("query ScenesById(")) world.byId.push(Object.values(variables));
    else if (/searchScenes|queryScenes/.test(query)) world.others.push(query);
    else if (query.startsWith("query StudioImages(")) world.logos++;
    if (world.down) throw new Error("connection refused");
    if (world.slowMs > 0) {
      mock.timers.setTime(Date.now() + Math.min(world.slowMs, request.timeoutMs ?? Infinity));
      if (world.slowMs > (request.timeoutMs ?? Infinity)) throw new Error("timed out");
    }
    return wire(request);
  });
  (h.kinds as { browse?: unknown }).browse = (kind: string, q: never) => {
    const ether = etherBrowse(h.storedItems(KIND));
    if (world.rule) ether.rule = world.rule;
    return ether.browse(kind, q);
  };
  const read = scenes.slice(0, walked);
  await sceneIndex(h).put("stashdb", read);
  if (held.length > 0) await upsertScenes(h, held.map((s) => sceneToItem(s, false, { keep: [], drop: [], list: [] })));
  const cursor = walked === undefined ? null : { page: 2, before: read.at(-1)!.release_date };
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor, tail: [], walked: read.length, total: scenes.length, caughtUp: walked === undefined } }));
  return world;
}
type Install = Awaited<ReturnType<typeof install>>;

const SCENES = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }";
type Found = { count: number; scenes: { id: string; title: string }[] };
const NEWEST = { sort: "date", direction: "DESC" };
const find = async (t: Install, filter: Record<string, unknown>, sceneFilter: Record<string, unknown> = {}) =>
  (await stashGraphQL(t.w, "FindScenes", SCENES, { filter: { per_page: 40, ...filter }, scene_filter: sceneFilter })).findScenes as Found;
const studio = (t: Install, page: number, filter: Record<string, unknown> = {}) => find(t, { page, ...NEWEST, ...filter }, { studios: { value: [HARBOUR], modifier: "INCLUDES", depth: 0 } });
const all = (t: Install, page: number) => find(t, { page, ...NEWEST });
/** One request as sent, errors and all. */
const ask = async (t: Install, body: Record<string, unknown>) => {
  const reply = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "12" }, body: JSON.stringify(body) }, t.w.h);
  return (typeof reply.body === "string" ? JSON.parse(reply.body) : reply.body) as { data?: Record<string, any>; errors?: { message: string; extensions?: { code?: string } }[] };
};
const numbers = (found: Found) => found.scenes.map((s) => Number(s.id.slice(-12)));
const upTo = (n: number, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => from + i);
/** The list scrolled as StashFlow does: to its first page that is not full. */
async function scroll(t: Install, pageOf: (page: number) => Promise<Found>, between: (page: number) => Promise<void> | void = () => {}) {
  const shown: number[] = [];
  const counts = new Set<number>();
  for (let page = 1; page < 100; page++) {
    const found = await pageOf(page);
    shown.push(...numbers(found));
    counts.add(found.count);
    if (found.scenes.length < 40) return { shown, counts: [...counts] };
    await between(page);
    mock.timers.setTime(Date.now() + 2_000);
  }
  throw new Error("the list never ends");
}

describe("a page of the Scene index's Scenes", () => {
  it("fetches those not held in one request and shows them, and Background work keeps them without asking again", withClock(T0, async () => {
    const scenes = harbour(100);
    const t = await install(scenes, { held: scenes.slice(0, 5) });
    const found = await studio(t, 1);
    assert.deepEqual(numbers(found), upTo(40));
    assert.equal(found.count, 100, "every Scene, held or not");
    assert.deepEqual(t.byId.map((ids) => ids.length), [35], "one request, for those not held");
    assert.deepEqual(t.others, [], "no list or search asked of StashDB");
    assert.deepEqual(t.held(), upTo(5).map(uuid), "the answer waits for no write");
    await runBackgroundWork(t.w, 20);
    assert.deepEqual(t.held().sort(), upTo(40).map(uuid), "kept");
    assert.equal(t.byId.length, 1, "as the list was given them");
    assert.equal(await lookedUpOn(t.w.h, uuid(40)), dayOf(T0), "as looked up today");

    restartInstanceForTest(t.w.h);
    assert.deepEqual(numbers(await studio(t, 1)), upTo(40), "asked again");
    assert.equal(t.byId.length, 1, "from what is held");
  }));

  it("shows the logo of each Scene's Studio, which comes with the Scenes and is not asked for after", withClock(T0, async () => {
    const images = [{ url: "https://stashdb.org/images/aaaaaaaa-0000-4000-8000-000000000001", width: 600 }];
    const t = await install(harbour(50, () => ({ studio: { id: HARBOUR, name: "Harbour Pictures", parent: null, images } })));
    const { scenes } = (await stashGraphQL(t.w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { scenes { id studio { image_path } } } }", { filter: { per_page: 40, ...NEWEST } })).findScenes as { scenes: { studio: { image_path: string | null } }[] };
    assert.equal(scenes.filter((s) => s.studio.image_path?.includes("aaaaaaaa-0000-4000-8000-000000000001")).length, 40);
    assert.equal(t.logos, 0);
  }));

  it("is what was walked before StashDB's walk has finished, StashDB asked for the rest of a page that does not fill", withClock(T0, async () => {
    const scenes = harbour(150);
    const t = await install(scenes, { walked: 50 });
    assert.deepEqual([numbers(await all(t, 1)), (await all(t, 1)).count], [upTo(40), 50], "the list with no filter grows with the walk");
    assert.deepEqual(numbers(await studio(t, 1)), upTo(40));
    assert.deepEqual(t.others, [], "a page the index fills waits for nothing");
    const { shown } = await scroll(t, (page) => studio(t, page));
    assert.deepEqual([...shown].sort((a, b) => a - b), upTo(150), "a Studio's page has every Scene, each once");
    assert.ok(t.others.length > 0, "StashDB asked for the Studio's Scenes");
    t.others.length = 0;
    assert.equal((await find(t, { q: "Harbour 149" })).count, 1, "and so has a search");
  }));

  it("passes over what a Rule hides and what StashDB no longer has, and is full to the list's end", withClock(T0, async () => {
    const scenes = harbour(100, (n) => (n % 3 === 0 ? { title: "Hidden" } : {}));
    const t = await install(scenes);
    t.rule = (i) => i.title !== "Hidden";
    t.db.scenes = scenes.filter((_, i) => i % 10 !== 1);
    const { shown } = await scroll(t, (page) => studio(t, page));
    assert.deepEqual(shown, upTo(100).filter((n) => n % 3 !== 0 && n % 10 !== 2), "each once, in order");
    const asked = t.byId.flat();
    // Those StashDB no longer has are not kept, so nothing says they were asked for.
    const twice = asked.filter((id, i) => asked.indexOf(id) !== i && t.db.scenes.some((s) => s.id === id));
    assert.deepEqual(twice, [], "a hidden Scene is not fetched again");
    assert.deepEqual(numbers(await studio(t, 2)), shown.slice(40, 80), "a page asked again is the same");
  }));

  it("keeps its count and its Scenes through a scroll, whatever comes meanwhile", withClock(T0, async () => {
    const t = await install(harbour(130));
    let n = 500;
    const { shown, counts } = await scroll(t, (page) => studio(t, page), async () => {
      await t.put(scene(++n, { release_date: "2026-12-25" }));
      await sceneIndex(t.w.h).remove([uuid(100 + (n % 10))]);
    });
    assert.deepEqual(shown, upTo(130));
    assert.deepEqual(counts, [130]);
    assert.equal(numbers(await studio(t, 1))[0], 501, "opened again, it has what came");
  }));

  it("goes on in the scroll it began when page 1 is asked again meanwhile", withClock(T0, async () => {
    const t = await install(harbour(130));
    await studio(t, 1);
    await studio(t, 2);
    await t.put(scene(500, { release_date: "2026-12-25" }));
    await studio(t, 1);
    assert.deepEqual(numbers(await studio(t, 3)), upTo(120, 81));
    assert.equal(numbers(await studio(t, 2))[0], 40, "the new scroll's second page");
  }));
});

describe("what the plugin keeps of lists scrolled", () => {
  it("is of the newest alone, though several are begun side by side", withClock(T0, async () => {
    const t = await install(harbour(5), { held: harbour(5) });
    const kept = () => (t.w.h.kv.list("stash/index-list/") as string[]).length;
    for (let day = 0; day < 20; day++) {
      // A home screen's rows, each asked of an instance of its own.
      await Promise.all([0, 1, 2, 3].map((k) => find({ ...t, w: { h: anotherInstance(t.w.h, () => new Promise((r) => setImmediate(r))) as MemoryHost } }, { sort: "random_7", per_page: 5 + day * 4 + k, page: 1 })));
      mock.timers.setTime(Date.now() + DAY);
    }
    await find(t, { sort: "random_7", per_page: 99, page: 1 });
    assert.equal(kept(), 64);
  }));
});

/** Counts an install's calls to Ether from here on, by service and name. */
function countCalls(t: Install): Record<string, number> {
  const calls: Record<string, number> = {};
  for (const service of ["kv", "kinds", "http"] as const) {
    const o = t.w.h[service] as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const name of Object.keys(o)) {
      const f = o[name];
      if (typeof f !== "function") continue;
      o[name] = (...a) => {
        calls[`${service}.${name}`] = (calls[`${service}.${name}`] ?? 0) + 1;
        return f.apply(o, a);
      };
    }
  }
  return calls;
}

describe("what a page costs, as Ether runs its calls one after another", () => {
  it("is a few calls, though none of its 40 Scenes is held", withClock(T0, async () => {
    const t = await install(harbour(300));
    await studio(t, 1);
    const calls = countCalls(t);
    assert.equal((await studio(t, 2)).scenes.length, 40);
    const { "kv.get": reads = 0, "kv.put": writes = 0, ...rest } = calls;
    // None writes a Scene. Three ask whether the Viewer sees all that Ether holds (`seesEveryScene`), one of them once an hour; the
    // lists are of the writes the index is still to hear of.
    assert.deepEqual(rest, { "kinds.browse": 3, "kinds.items": 1, "kv.list": 2, "http.fetch": 1 });
    assert.ok(reads <= 28 && writes <= 4, `${reads} reads and ${writes} writes of the plugin's storage`);
  }));

  it("does not show in what is kept: a Scene Available or with a Local file though not held is written so", withClock(T0, async () => {
    const t = await install(harbour(60));
    await new LocalFileStore(t.w.h.kv).put({ root: "/v", path: "a.mp4", size: 1, state: "identified", sceneId: uuid(3), seenAt: T0 });
    await indexStashDbScenes(t.w.h, [scene(3)]);
    // One Ether did not take in time, whose file the index was not told of.
    await new LocalFileStore(t.w.h.kv).put({ root: "/v", path: "b.mp4", size: 1, state: "identified", sceneId: uuid(4), seenAt: T0 });
    await noteLate(t.w.h.kv, { written: [], late: [{ id: uuid(4) }], untried: [] }, T0);
    await studio(t, 1);
    const files = t.w.h.storedItems(KIND).filter((i) => i.fields?.localFile === "yes").map((i) => i.id);
    assert.deepEqual(files.sort(), [uuid(3), uuid(4)]);
  }));

  it("is not held up by others changing the index, which is told of the Scenes written later", withClock(T0, async () => {
    const t = await install(harbour(60));
    await t.w.h.kv.put("scene-index/writing", JSON.stringify({ token: "a walk's page", until: T0 + 20_000 }));
    assert.deepEqual(numbers(await studio(t, 1)), upTo(40));
    assert.equal(Date.now(), T0);
    assert.deepEqual([t.held().length, (await markedHeld(t.w.h, upTo(40).map(uuid))).size], [40, 0]);
    mock.timers.setTime(Date.now() + 60_000);
    await indexStep(t.w.h, Date.now());
    assert.equal((await markedHeld(t.w.h, upTo(40).map(uuid))).size, 40);
  }));

  it("is no error when a file of the index is gone, and comes from the source", withClock(T0, async () => {
    const t = await install(harbour(60));
    const { h } = t.w;
    for (const file of [...(h as unknown as { durable: Map<string, unknown> }).durable.keys()]) await h.cache.delete(file);
    restartInstanceForTest(h);
    assert.deepEqual(numbers(await studio(t, 1)), upTo(40));
  }));

  it("shows a Scene the index wrongly has as held, and it is held once opened", withClock(T0, async () => {
    const t = await install(harbour(60), { held: harbour(5) });
    await t.w.h.kinds!.delete(KIND, [uuid(2)]);
    assert.ok((await studio(t, 1)).scenes.some((s) => s.id === uuid(2)));
    const { findScene } = (await stashGraphQL(t.w, "FindScene", "query FindScene($id: ID!) { findScene(id: $id) { id } }", { id: uuid(2) })) as { findScene: { id: string } };
    assert.deepEqual([findScene.id, t.held().includes(uuid(2))], [uuid(2), true]);
  }));
});

describe("What to import on a list from the index", () => {
  it("applies as the list is asked, but for a Scene touched or with a Local file", withClock(T0, async () => {
    const scenes = harbour(30);
    const t = await install(scenes, { held: scenes });
    await sceneIndex(t.w.h).put("held", [{ scene: scenes[2]!, fields: withLocalFile(sceneToItem(scenes[2]!, true, { keep: [], drop: [], list: [] })).fields! }]);
    assert.equal((await studio(t, 1)).count, 30);
    await ask(t, { operationName: "SceneAddPlay", query: "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", variables: { id: uuid(5) } });
    // Each is 10 minutes and some seconds long.
    t.set.minMinutes = 11;
    const longer = await studio(t, 1);
    assert.deepEqual(numbers(longer), [3, 5]);
    assert.equal(longer.count, 2);
  }));

  it("leaves out JAV titles and movies while their switch is off, but for one touched or with a Local file", withClock(T0, async () => {
    const scenes = harbour(8, (n) => ({ ...(n % 4 === 1 ? { sceneType: "JAV" as const } : n % 4 === 2 ? { sceneType: "Movie" as const } : {}) }));
    const t = await install(scenes, { held: scenes, settings: { jav: true, movies: true } });
    await sceneIndex(t.w.h).put("held", [{ scene: scenes[1]!, fields: withLocalFile(sceneToItem(scenes[1]!, true, { keep: [], drop: [], list: [] })).fields! }]);
    await ask(t, { operationName: "SceneAddPlay", query: "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", variables: { id: uuid(5) } });
    assert.deepEqual(numbers(await studio(t, 1)), upTo(8));
    t.set.movies = false;
    assert.deepEqual(numbers(await studio(t, 1)), [1, 2, 3, 4, 5, 7, 8]);
    t.set.jav = false;
    const neither = await studio(t, 1);
    assert.deepEqual(numbers(neither), [2, 3, 4, 5, 7, 8]);
    assert.equal(neither.count, 6);
  }));

  it("leaves out Scenes dated after today unless the Owner lists them", withClock(T0, async () => {
    const t = await install([scene(1), scene(2, { release_date: "2026-12-26" }), scene(3, { release_date: "2027-01-05" })]);
    assert.deepEqual(numbers(await studio(t, 1)), [2, 1]);
    t.set.showUpcoming = true;
    assert.deepEqual(numbers(await studio(t, 1)), [3, 2, 1]);
  }));
});

describe("a list from the index while StashDB does not answer", () => {
  it("shows the held Scenes when it is down, and the others first on the next page once it is back", withClock(T0, async () => {
    const scenes = harbour(200);
    const t = await install(scenes, { held: scenes.filter((_, i) => i % 2 === 1) });
    t.down = true;
    const first = await all(t, 1);
    assert.deepEqual(numbers(first), upTo(80).filter((n) => n % 2 === 0), "a full page of held ones");
    assert.equal(first.count, 200);
    t.down = false;
    assert.deepEqual(numbers(await all(t, 2)), upTo(80).filter((n) => n % 2 === 1), "those owed");
    assert.deepEqual(numbers(await all(t, 3)), upTo(120, 81), "and on from there");
  }));

  it("answers in time when it is slow", withClock(T0, async () => {
    const scenes = harbour(60);
    const t = await install(scenes, { held: scenes.slice(10, 20) });
    t.slowMs = 60_000;
    const found = await all(t, 1);
    assert.deepEqual(numbers(found), upTo(20, 11));
    assert.ok(Date.now() - T0 <= 13_000, `answered after ${Date.now() - T0} ms`);
  }));

  it("shows the held Scenes when nothing is left of the time", withClock(T0, async () => {
    const scenes = harbour(60);
    const t = await install(scenes, { held: scenes.slice(10, 20) });
    const due = new Date(T0 - 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const body = JSON.stringify({ operationName: "FindScenes", query: SCENES, variables: { filter: { page: 1, per_page: 40, ...NEWEST }, scene_filter: {} } });
    const reply = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "12", "X-Ether-Deadline": due }, body }, t.w.h);
    const { data } = (typeof reply.body === "string" ? JSON.parse(reply.body) : reply.body) as { data: { findScenes: Found } };
    assert.deepEqual(numbers(data.findScenes), upTo(20, 11));
    assert.deepEqual(t.byId, [], "nothing asked of StashDB");
  }));

  it("does not end StashFlow's scroll: a later page is not found yet, then goes on", withClock(T0, async () => {
    const t = await install(harbour(100));
    await all(t, 1);
    t.down = true;
    const body = { operationName: "FindScenes", query: SCENES, variables: { filter: { page: 2, per_page: 40, ...NEWEST }, scene_filter: {} } };
    assert.equal((await ask(t, body)).errors?.[0]?.extensions?.code, "PAGE_NOT_FOUND_YET");
    t.down = false;
    assert.deepEqual(numbers(await all(t, 2)), upTo(80, 41));
  }));
});

describe("the page after", () => {
  it("is fetched ahead by Background work, once a page past the first was asked", withClock(T0, async () => {
    const t = await install(harbour(300));
    await studio(t, 1);
    await runBackgroundWork(t.w, 5);
    assert.equal(t.byId.length, 1, "nothing ahead of page 1");
    await studio(t, 2);
    mock.timers.setTime(Date.now() + 60_000);
    await runBackgroundWork(t.w, 30);
    assert.ok(t.held().includes(uuid(120)), "page 3 kept");
    assert.ok(!t.held().includes(uuid(121)), "and no more");
    const before = t.byId.length;
    assert.deepEqual(numbers(await studio(t, 3)), upTo(120, 81));
    assert.equal(t.byId.length, before, "page 3 asks StashDB nothing");
  }));
});

describe("a random list asked again", () => {
  const random = (t: Install, seed: number, page = 1, filter: Record<string, unknown> = {}, sceneFilter: Record<string, unknown> = {}) => find(t, { page, sort: `random_${seed}`, direction: "DESC", ...filter }, sceneFilter);
  /** Background work's turn, a minute on. */
  const minute = async (t: Install) => {
    mock.timers.setTime(Date.now() + 60_000);
    await runBackgroundWork(t.w, 30);
  };
  const HARBOURS = { studios: { value: [HARBOUR], modifier: "INCLUDES", depth: 0 } };

  for (const [name, filter, sceneFilter] of [["with no filter", {}, {}], ["with a search", { q: "Harbour" }, {}], ["with a filter", {}, HARBOURS]] as const) {
    it(`opens under another seed from what was fetched ahead, ${name}, and asks StashDB for no more than before`, withClock(T0, async () => {
      const t = await install(harbour(400));
      let before = [...numbers(await random(t, 1, 1, filter, sceneFilter)), ...numbers(await random(t, 1, 2, filter, sceneFilter))];
      await minute(t);
      assert.equal(t.byId.length, 3, "both pages and the one after");
      for (const [i, seed] of [2, 3, 4].entries()) {
        const found = await random(t, seed, 1, filter, sceneFilter);
        assert.equal(t.byId.length, 3 + i, "asks for nothing as it opens");
        assert.equal(found.count, 400);
        assert.equal(new Set([...before, ...numbers(found)]).size, before.length + 40, "no Scene of the list before");
        before = numbers(found);
        await minute(t);
        assert.equal(t.byId.length, 4 + i, "one page fetched for the one shown");
      }
      const second = numbers(await random(t, 4, 2, filter, sceneFilter));
      assert.equal(t.byId.length, 6, "its second page is the one fetched ahead");
      assert.equal(new Set([...before, ...second]).size, 80);
    }));
  }

  it("fetches nothing ahead of a first page that was fetched itself", withClock(T0, async () => {
    const t = await install(harbour(400));
    for (const seed of [1, 2, 3]) {
      await random(t, seed);
      await minute(t);
      assert.equal(t.byId.length, seed);
    }
  }));

  it("has the same first page under one seed for an hour, whatever was asked meanwhile, and each Scene once after it", withClock(T0, async () => {
    const t = await install(harbour(130));
    const first = numbers(await random(t, 1));
    await random(t, 1, 2);
    await random(t, 2);
    await t.put(...upTo(520, 501).map((n) => scene(n)));
    await minute(t);
    mock.timers.setTime(Date.now() + 40 * 60_000);
    const { shown } = await scroll(t, (page) => random(t, 1, page));
    assert.deepEqual(shown.slice(0, 40), first);
    assert.deepEqual([...shown].sort((a, b) => a - b), [...upTo(130), ...upTo(520, 501)]);
    mock.timers.setTime(T0 + 61 * 60_000);
    assert.notDeepEqual(numbers(await random(t, 1)), first);
  }));

  it("leaves out what the list no longer has", withClock(T0, async () => {
    const t = await install(harbour(200));
    const first = numbers(await random(t, 1));
    await random(t, 1, 2);
    await minute(t);
    await sceneIndex(t.w.h).remove(first.slice(0, 5).map(uuid));
    const again = numbers(await random(t, 1));
    assert.deepEqual(again.slice(0, 35), first.slice(5));
    assert.equal(again.length, 40);
  }));

  it("shows a Viewer whose Rule hides half of them a whole page of those fetched ahead", withClock(T0, async () => {
    const t = await install(harbour(600, (n) => (n % 2 ? { title: "Hidden" } : {})));
    t.rule = (i) => i.title !== "Hidden";
    await random(t, 1);
    await random(t, 1, 2);
    await minute(t);
    const asked = t.byId.length;
    const shown = numbers(await random(t, 2));
    assert.ok(t.byId.length <= asked + 1, "one request at most, should those not be enough");
    assert.equal(new Set(shown).size, 40);
    assert.ok(shown.every((n) => n % 2 === 0));
  }));

  it("shows every Scene of the list about as often, over many openings", withClock(T0, async () => {
    const t = await install(harbour(60));
    const times = new Map<number, number>();
    for (let seed = 1; seed <= 300; seed++) {
      for (const n of numbers(await random(t, seed * 7919, 1, { per_page: 10 }))) times.set(n, (times.get(n) ?? 0) + 1);
      if (seed % 3 === 0) await random(t, seed * 7919, 2, { per_page: 10 });
    }
    // 50 times each on average, give or take 6.5.
    assert.equal(times.size, 60);
    assert.deepEqual([...times].filter(([, n]) => n < 25 || n > 75), []);
  }));

  it("is any Scene for StashFlow's Random Scene button, each time", withClock(T0, async () => {
    const t = await install(harbour(400));
    const got = new Set<number>();
    for (let i = 0; i < 10; i++) got.add(numbers(await find(t, { page: 1, per_page: 1, sort: "random", direction: "DESC" }))[0]!);
    assert.ok(got.size >= 8, `${got.size} of 10 differ`);
    assert.deepEqual(t.w.h.kv.list("stash/index-list/"), [], "no list is noted for it");
  }));
});

describe("every kind of list from the index", () => {
  it("sorts and filters over Scenes not held", withClock(T0, async () => {
    const t = await install(harbour(60, (n) => (n === 7 ? { duration: null } : { performers: n % 2 ? woman(n, 20 + (n % 30)) : [] })));
    assert.deepEqual(numbers(await find(t, { sort: "date", direction: "ASC", per_page: 3 })), [60, 59, 58]);
    assert.deepEqual(numbers(await find(t, { sort: "title", direction: "ASC", per_page: 3 })), [1, 2, 3]);
    assert.deepEqual(numbers(await find(t, { sort: "duration", direction: "DESC", per_page: 3 })), [60, 59, 58]);
    assert.deepEqual(numbers(await find(t, { sort: "duration", direction: "ASC", per_page: 60 })), [...upTo(60).filter((n) => n !== 7), 7], "of unknown length last");
    const ages = numbers(await find(t, { sort: "performer_age", direction: "ASC", per_page: 60 }));
    assert.deepEqual(ages.slice(0, 2).sort((a, b) => a - b), [1, 31], "aged 21");
    assert.equal(ages.slice(29).every((n) => n % 2 === 0 || n === 7), true, "of unknown age last");
    assert.deepEqual(numbers(await find(t, NEWEST, { duration: { value: 610, modifier: "LESS_THAN" } })), [1, 2, 3, 4, 5, 6, 8, 9]);
  }));

  it("lists a network's Studios' Scenes and a Performer's, none held", withClock(T0, async () => {
    const NETWORK = uuid(9003);
    const child = { id: uuid(9004), name: "Harbour Nights", parent: { id: NETWORK, name: "Harbour Group" } };
    const t = await install(harbour(20, (n) => ({ ...(n > 10 ? { studio: child as StashScene["studio"] } : {}), ...(n % 5 === 0 ? { performers: woman(1, 30) } : {}) })));
    t.db.studio = async (id) => (id === NETWORK ? ({ id, name: "Harbour Group" } as never) : null);
    t.db.names = async (_kind, ids) => ids.map(() => "Harbour Group");
    assert.deepEqual(numbers(await find(t, NEWEST, { studios: { value: [NETWORK], modifier: "INCLUDES", depth: 0 } })), upTo(20, 11));
    assert.deepEqual(numbers(await find(t, NEWEST, { performers: { value: [uuid(9101)], modifier: "INCLUDES" } })), [5, 10, 15, 20]);
  }));

  it("in random order shows each Scene once, page by page", withClock(T0, async () => {
    const t = await install(harbour(130));
    const { shown } = await scroll(t, (page) => find(t, { page, sort: "random_42", direction: "ASC" }));
    assert.deepEqual([...shown].sort((a, b) => a - b), upTo(130));
    assert.notDeepEqual(shown, upTo(130));
  }));

  it("sorted by the Viewer's rating shows the rated ones first, then the rest", withClock(T0, async () => {
    const t = await install(harbour(60));
    await studio(t, 1);
    for (const [n, rating100] of [[9, 60], [20, 100]] as const) await ask(t, { operationName: "UpdateSceneRating", query: "mutation UpdateSceneRating($id: ID!, $rating: Int) { sceneUpdate(input: {id: $id, rating100: $rating}) { id } }", variables: { id: uuid(n), rating: rating100 } });
    const { shown, counts } = await scroll(t, (page) => find(t, { page, sort: "rating", direction: "DESC" }));
    assert.deepEqual(shown, [20, 9, ...upTo(60).filter((n) => n !== 9 && n !== 20)]);
    assert.deepEqual(counts, [60]);
  }));

  it("puts the Scene whose title is typed first, though not held, and finds words over all", withClock(T0, async () => {
    const scenes = [...harbour(50), scene(60, { title: "Lighthouse Keepers of the Harbour" }), scene(61, { title: "Keepers" })];
    const t = await install(scenes);
    assert.equal((await find(t, { q: "Lighthouse Keepers of the Harbour" })).scenes[0]?.title, "Lighthouse Keepers of the Harbour");
    assert.deepEqual(numbers(await find(t, { q: "keepers", ...NEWEST })), [60, 61]);
    assert.deepEqual(t.others.filter((q) => q.includes("searchScenes(")), [], "no search of StashDB");
  }));

  it("answers Kodi's add-on", withClock(T0, async () => {
    const t = await install(harbour(60));
    const kodi = async (page: number) =>
      (await ask(t, { query: "query findScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }", variables: { filter: { page, per_page: 40, ...NEWEST }, scene_filter: {} } })).data!.findScenes as Found;
    assert.deepEqual(numbers(await kodi(1)), upTo(40));
    t.down = true;
    const short = await kodi(2);
    assert.deepEqual([numbers(short), short.count], [[], 60], "a page StashDB does not answer is short, not an error");
    t.down = false;
    assert.deepEqual(numbers(await kodi(2)), upTo(60, 41));
  }));

  it("lists Available from what is held", withClock(T0, async () => {
    const scenes = harbour(60);
    const t = await install(scenes);
    const held = [sceneToItem(scenes[3]!, true, { keep: [], drop: [], list: [] })];
    await t.w.h.kinds!.upsert(KIND, held);
    await indexHeld(t.w.h, held);
    assert.deepEqual(numbers(await find(t, NEWEST, { organized: true })), [4]);
  }));
});
