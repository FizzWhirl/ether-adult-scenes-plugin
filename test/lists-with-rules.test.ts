// Lists of a Viewer whose Ether Rules show few Scenes (#244; docs/scene-index/spec.md, "A list"). Ether tells a
// plugin nothing of a Rule: a Scene has to be written before the Viewer's own request says whether it shows. So a page
// can take several asks, each said to be not found yet, and goes on where the last one stopped. Driven as StashFlow scrolls and
// presses Retry; StashDB's requests and Ether's writes take what they do on a real one, on the mocked clock.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { upsertScenes } from "../src/catalogue/scene-writes.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { manyFrom, MemoryHost } from "../src/testing/memory-host.ts";
import { REAL_COSTS } from "../src/testing/real-costs.ts";
import { runBackgroundWork, STASH_GRAPHQL, withClock } from "../src/testing/theporndb-install.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
/** StashDB's answer to requests sent side by side. */
const ROUND_MS = 1_000;
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** `n` Scenes, a day apart, the newest 100 days old. */
const scenesOf = (n: number): StashScene[] =>
  Array.from({ length: n }, (_, i) => ({ ...FakeStashDB.scene(i + 1, T0 - (i + 100) * DAY), id: uuid(i + 1), title: `Harbour ${i + 1}`, release_date: new Date(T0 - (i + 100) * DAY).toISOString().slice(0, 10), duration: 600 }));

const numberOf = (id: string) => Number(id.slice(-12));

/** An install whose index has these Scenes, StashDB's, and whose Viewer sees those the Rule shows. */
async function install(scenes: StashScene[], shows: (item: KindItemInput) => boolean, held: StashScene[] = []) {
  const db = new FakeStashDB();
  db.scenes = scenes;
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  const set: Record<string, unknown> = { hintProviders: false, recentDays: 0 };
  (h as unknown as { settings: unknown }).settings = { get: () => set };
  const wire = stashdbFetch(db);
  const passes = (ms: number) => mock.timers.setTime(Date.now() + ms);
  const world = { h, w: { h }, down: false, shows, asked: [] as number[], held: () => h.storedItems(KIND).map((i) => numberOf(i.id)) };
  const answer = async (request: HostFetchRequest) => {
    const { query, variables } = JSON.parse(request.body ?? "{}") as { query: string; variables: Record<string, string> };
    if (query.startsWith("query ScenesById(")) world.asked.push(...Object.values(variables).map(numberOf));
    if (world.down) throw new Error("connection refused");
    return wire(request);
  };
  (h as unknown as { http: unknown }).http = {
    fetch: (request: HostFetchRequest) => (passes(ROUND_MS), answer(request)),
    fetchMany: (requests: HostFetchRequest[]) => (passes(ROUND_MS), manyFrom(answer)(requests)),
  };
  const upsert = h.kinds!.upsert.bind(h.kinds);
  (h.kinds as { upsert: unknown }).upsert = (kind: string, items: KindItemInput[], ...rest: []) => (passes(items.length * REAL_COSTS.writeMs), upsert(kind, items, ...rest));
  (h.kinds as { browse?: unknown }).browse = (kind: string, q: never) => {
    const ether = etherBrowse(h.storedItems(KIND));
    ether.rule = world.shows;
    return ether.browse(kind, q);
  };
  await sceneIndex(h).put("stashdb", scenes);
  if (held.length > 0) await upsertScenes(h, held.map((s) => sceneToItem(s, true, { keep: [], drop: [], list: [] })));
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: scenes.length, total: scenes.length, caughtUp: true } }));
  return world;
}
type Install = Awaited<ReturnType<typeof install>>;

const SCENES = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }";
interface Answer {
  shown: number[];
  count: number;
  notYet: boolean;
  took: number;
}

async function ask(t: Install, page: number, filter: Record<string, unknown> = {}): Promise<Answer> {
  const start = Date.now();
  const variables = { filter: { page, per_page: 40, sort: "date", direction: "DESC", ...filter }, scene_filter: {} };
  const reply = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "12" }, body: JSON.stringify({ operationName: "FindScenes", query: SCENES, variables }) }, t.h);
  const body = (typeof reply.body === "string" ? JSON.parse(reply.body) : reply.body) as { data?: { findScenes: { count: number; scenes: { id: string }[] } }; errors?: { extensions?: { code?: string } }[] };
  const code = body.errors?.[0]?.extensions?.code;
  if (body.errors) assert.equal(code, "PAGE_NOT_FOUND_YET");
  const found = body.data?.findScenes;
  return { shown: (found?.scenes ?? []).map((s) => numberOf(s.id)), count: found?.count ?? 0, notYet: code !== undefined, took: Date.now() - start };
}

interface Scroll {
  shown: number[];
  /** How often each page was asked. */
  asks: number[];
  slowest: number;
}

/** The list as StashFlow scrolls it: a page not found yet is asked again (Retry), and one that is not full ends it. */
async function scroll(t: Install, { most = 200, filter = () => ({}) }: { most?: number; filter?: (ask: number) => Record<string, unknown> } = {}): Promise<Scroll> {
  const out: Scroll = { shown: [], asks: [], slowest: 0 };
  let sent = 0;
  for (let page = 1; ; page++) {
    let got: Answer;
    let asks = 0;
    do {
      if (++sent > most) throw new Error(`page ${page} not found after ${asks} asks`);
      asks++;
      got = await ask(t, page, filter(asks));
      out.slowest = Math.max(out.slowest, got.took);
      mock.timers.setTime(Date.now() + 2_000);
    } while (got.notYet);
    out.asks.push(asks);
    out.shown.push(...got.shown);
    if (got.shown.length < 40) return out;
  }
}

const oneIn = (k: number) => (item: KindItemInput) => numberOf(item.id) % k === 0;
const those = (n: number, k: number) => Array.from({ length: Math.floor(n / k) }, (_, i) => (i + 1) * k);

describe("a Viewer whose Rule shows 1 Scene in 50", () => {
  it("reaches the end of a list of 3,000 by scrolling, each Scene asked of StashDB once", withClock(T0, async () => {
    const t = await install(scenesOf(3000), oneIn(50));
    const got = await scroll(t);
    assert.deepEqual(got.shown, those(3000, 50));
    assert.equal(t.asked.length, 3000);
    assert.ok(got.slowest <= 13_000, `answered after ${got.slowest} ms`);
    assert.ok(got.asks.reduce((a, b) => a + b, 0) <= 12, `${got.asks} asks`);
  }));

  it("has a random list whole, though StashFlow asks for its first page again under another seed", withClock(T0, async () => {
    const t = await install(scenesOf(1500), oneIn(50));
    let seed = 1;
    const { shown } = await scroll(t, { filter: (ask) => ({ sort: `random_${ask === 1 ? seed : ++seed}`, direction: "ASC" }) });
    assert.deepEqual([...shown].sort((a, b) => a - b), those(1500, 50));
    assert.equal(t.asked.length, 1500);
  }));

  it("shows the same whatever Background work fetched ahead, which leaves fewer pages to ask for again", withClock(T0, async () => {
    const t = await install(scenesOf(3000), oneIn(50));
    const shown: number[] = [];
    let asks = 0;
    for (let page = 1, last = false; !last; page++) {
      let got = await ask(t, page);
      for (asks++; got.notYet; asks++) {
        await runBackgroundWork(t.w, 40);
        got = await ask(t, page);
      }
      shown.push(...got.shown);
      last = got.shown.length < 40;
    }
    assert.deepEqual(shown, those(3000, 50));
    assert.ok(asks <= 6, `${asks} asks`);
  }));

  it("leaves in Ether what it showed, and nothing hidden, once untouched Scenes are removed", withClock(T0, async () => {
    const t = await install(scenesOf(600), oneIn(50));
    assert.equal((await ask(t, 1)).notYet, true);
    await runBackgroundWork(t.w, 5);
    await scroll(t);
    assert.equal(t.held().length, 600, "each had to be written for Ether to say whether it shows");
    for (let day = 0; day < 3; day++) {
      mock.timers.setTime(Date.now() + DAY);
      await runBackgroundWork(t.w);
    }
    assert.deepEqual(t.held().sort((a, b) => a - b), those(600, 50));
  }));

  it("gives Kodi, which does not ask again, a short page that has more when it is opened again", withClock(T0, async () => {
    const t = await install(scenesOf(1000), oneIn(50));
    const kodi = async () => {
      const reply = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "12" }, body: JSON.stringify({ query: "query findScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }", variables: { filter: { page: 1, per_page: -1, sort: "date", direction: "DESC" }, scene_filter: {} } }) }, t.h);
      const { data } = (typeof reply.body === "string" ? JSON.parse(reply.body) : reply.body) as { data: { findScenes: { scenes: { id: string }[] } } };
      mock.timers.setTime(Date.now() + 5_000);
      return data.findScenes.scenes.map((x) => numberOf(x.id));
    };
    const first = await kodi();
    assert.ok(first.length >= 5 && first.length < 20);
    assert.ok((await kodi()).length > first.length);
    await kodi();
    assert.deepEqual(await kodi(), those(1000, 50));
  }));
});

describe("a Viewer whose Rule shows Available Scenes alone", () => {
  // None that Ether does not hold is Available, so fetching them shows nothing.
  const available = (item: KindItemInput) => item.fields?.availability === "yes";

  it("has every one of a long list, which goes on with the Scenes held once a thousand were fetched in vain", withClock(T0, async () => {
    const scenes = scenesOf(6000);
    const held = scenes.filter((_, i) => (i + 1) % 60 === 0);
    const t = await install(scenes, available, held);
    const got = await scroll(t);
    assert.deepEqual(got.shown, those(6000, 60));
    assert.ok(t.asked.length <= 1_400, `${t.asked.length} fetched`);
    assert.ok(got.asks.reduce((a, b) => a + b, 0) <= 7, `${got.asks} asks`);
    assert.ok(got.slowest <= 13_000, `answered after ${got.slowest} ms`);

    t.asked.length = 0;
    const title = await scroll(t, { filter: () => ({ sort: "title", direction: "ASC" }) });
    assert.deepEqual([...title.shown].sort((a, b) => a - b), those(6000, 60));
    assert.ok(title.asks.every((n) => n === 1), `another list asks each page once: ${title.asks}`);
    assert.ok(t.asked.length <= 400, `${t.asked.length} fetched`);
  }));

  it("sees at once that a list has none", withClock(T0, async () => {
    const t = await install(scenesOf(300), available);
    assert.deepEqual((await scroll(t)).shown, []);
  }));
});

describe("a first page none of whose Scenes can be shown now", () => {
  it("says so while StashDB is down, and has them once it is back", withClock(T0, async () => {
    const t = await install(scenesOf(100), () => true);
    t.down = true;
    assert.equal((await ask(t, 1)).notYet, true);
    assert.equal((await ask(t, 1)).notYet, true, "each time");
    t.down = false;
    assert.deepEqual((await ask(t, 1)).shown, those(40, 1));
  }));

  it("is an empty list when the list has no Scene, or the Rule hides them all", withClock(T0, async () => {
    const none = await ask(await install([], () => true), 1);
    assert.deepEqual([none.shown, none.notYet], [[], false]);
    const hidden = await ask(await install(scenesOf(100), () => false), 1);
    assert.deepEqual([hidden.shown, hidden.notYet], [[], false]);
  }));

  it("does not fail an app that asks for the count alone", withClock(T0, async () => {
    const t = await install(scenesOf(100), () => true);
    t.down = true;
    const got = await ask(t, 1, { per_page: 1 });
    assert.deepEqual([got.count, got.notYet], [100, false]);
  }));
});

describe("a Scene opened by an id an app still has", () => {
  const open = async (t: Install, id: string) => {
    const reply = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "12" }, body: JSON.stringify({ operationName: "FindScene", query: "query FindScene($id: ID!) { findScene(id: $id) { id title } }", variables: { id } }) }, t.h);
    return ((typeof reply.body === "string" ? JSON.parse(reply.body) : reply.body) as { data: { findScene: { title: string } | null } }).data.findScene?.title ?? null;
  };

  it("is fetched when Ether no longer holds it", withClock(T0, async () => {
    const t = await install(scenesOf(3), () => true);
    assert.equal(await open(t, uuid(2)), "Harbour 2");
    assert.deepEqual(t.held(), [2]);
    assert.equal(await open(t, uuid(9)), null, "one no source has");
    assert.deepEqual(t.asked, [2]);
  }));

  it("stays hidden when a Rule hides it, and is not fetched again", withClock(T0, async () => {
    const t = await install(scenesOf(3), (item) => numberOf(item.id) !== 2);
    assert.equal(await open(t, uuid(2)), null);
    assert.equal(await open(t, uuid(2)), null);
    assert.deepEqual(t.asked, [2]);
    t.down = true;
    assert.equal(await open(t, uuid(3)), null, "while StashDB is down");
  }));
});
