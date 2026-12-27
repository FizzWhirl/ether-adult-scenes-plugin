// Vela, Ether's own app, finds Scenes Ether does not hold (#252): what Ether asks the plugin beside its
// own search (`browse.liveSearch`) and when someone opens a Studio or Performer (`browse.expand`), and that what
// they brought leaves again. Driven as Ether does (`upstream/contract.md`): its calls name no Viewer, and it stores,
// pinned, any answered Scene that is not as it has it.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { asJobHost } from "../src/job-host.ts";
import { handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { thePornDBIndexFilled } from "../src/testing/work.ts";
import type { TpdbScene } from "../src/theporndb/client.ts";
import { indexThePornDBScenes } from "../src/theporndb/index-walk.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";
import { sceneFromThePornDB } from "../src/theporndb/source.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const n3 = (n: number) => String(n).padStart(3, "0");
const many = <T>(count: number, make: (n: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i + 1));

/** StashDB's Scene `n`, released 100 + n days ago. */
const ours = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - (100 + n) * DAY), id: uuid(n), title: `Harbour ${n3(n)}`, release_date: dayOf(T0 - (100 + n) * DAY), duration: 600 + n, tags: [], studio: { id: uuid(9001), name: "Harbour Pictures", parent: null }, ...over,
});
const wren = { id: tpdbUuid(7, 2), _id: 7, name: "Wren Alder", disambiguation: null, aliases: [], extras: { gender: "Female" } };
const pier = { uuid: tpdbUuid(21, 1), id: 21, parent_id: null, network_id: null, name: "Pier Films", url: "https://pierfilms.com" };
const theirs = (n: number): TpdbScene => ({ ...tpdbScene(n, dayOf(T0 - (100 + n) * DAY), T0 - 40 * DAY), title: `Pier ${n3(n)}`, site: pier, performers: [{ id: tpdbUuid(5000 + n, 3), _id: 5000 + n, name: wren.name, parent: wren }] });

interface World {
  stashdb?: StashScene[];
  theporndb?: TpdbScene[];
  settings?: Record<string, unknown>;
}

/** An install with both keys, every Scene in its index, and Ether holding none. */
async function install({ stashdb = [], theporndb = [], settings = {} }: World) {
  const db = new FakeStashDB();
  db.scenes = stashdb;
  const tpdb = new FakeThePornDB(() => Date.now());
  Object.assign(tpdb, { scenes: theporndb, sites: [pier], performers: [wren] });
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 0, ...settings }) };
  const wire = stashdbFetch(db);
  const w = { h, db, tpdb, down: false, sent: [] as string[], pinned: new Set<string>(), held: () => h.storedItems(KIND).map((i) => i.id).sort(), titles: () => h.storedItems(KIND).map((i) => i.title).sort() };
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    w.sent.push(request.url);
    if (w.down) throw new Error("connection refused");
    return /theporndb\.net/.test(request.url) ? tpdb.fetch(request) : wire(request);
  });
  await sceneIndex(h).put("stashdb", stashdb);
  await indexThePornDBScenes(h, theporndb.map(sceneFromThePornDB), T0);
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 1, total: 1, caughtUp: true } }));
  await thePornDBIndexFilled(h);
  return w;
}
type Install = Awaited<ReturnType<typeof install>>;

interface Page {
  items: KindItemInput[];
  cursor?: string;
}
/** A call of Ether's, which names no Viewer, so `kinds.browse` refuses; what it answers is stored as Ether stores it. */
async function call(w: Install, route: "search" | "expand", body: object): Promise<{ status: number; page: Page }> {
  const reply = await handle({ method: "POST", path: `/ether/v1/kinds/scene/${route}`, headers: {}, body: JSON.stringify(body) }, asJobHost(w.h));
  const page = reply.body as unknown as Page;
  const stored = new Map(w.h.storedItems(KIND).map((i) => [i.id, i]));
  const items = reply.status === 200 ? page.items : [];
  // `LiveSearchItemsStored`: one that differs has them all written; an expansion always writes, pinned.
  if (route === "expand" || items.some((i) => JSON.stringify(stored.get(i.id)) !== JSON.stringify(i))) {
    await w.h.kinds.upsert(KIND, items);
    for (const i of items) w.pinned.add(i.id);
  }
  return { status: reply.status, page };
}
const search = async (w: Install, query: string, limit = 500) => (await call(w, "search", { query, limit })).page.items.map((i) => i.title);
/** A Studio or Performer opened: Ether asks until there is no cursor. */
async function open(w: Install, facet: string, value: string): Promise<{ pages: string[][]; status: number }> {
  const pages: string[][] = [];
  for (let cursor: string | undefined; ; ) {
    const { status, page } = await call(w, "expand", { facet, value, ...(cursor ? { cursor } : {}) });
    if (status !== 200) return { pages, status };
    pages.push(page.items.map((i) => i.title));
    if (!page.cursor) return { pages, status };
    assert.notEqual(page.cursor, cursor);
    cursor = page.cursor;
  }
}

describe("a search in Vela", () => {
  it("is read as a Stash app's, and finds the newest Scenes Ether does not hold", withClock(T0, async () => {
    const w = await install({ stashdb: many(60, (n) => ours(n, n > 50 ? { release_date: `2019-01-${n - 40}` } : {})), theporndb: many(3, theirs) });
    assert.deepEqual(await search(w, "harbour pictures 2019", 4), ["Harbour 060", "Harbour 059", "Harbour 058", "Harbour 057"], "a Studio and a year, not words of a title");
    assert.deepEqual(await search(w, "wren alder"), ["Pier 001", "Pier 002", "Pier 003"]);
    assert.deepEqual([w.held().length, w.pinned.size], [7, 0], "each is stored by the plugin before it is answered, so Ether has nothing to write");
    assert.equal((await search(w, "harbour")).length, 40, "at most");
  }));

  it("finds the Scene of a pasted link", withClock(T0, async () => {
    const w = await install({ stashdb: many(3, (n) => ours(n)) });
    assert.deepEqual(await search(w, `https://stashdb.org/scenes/${uuid(2)}`), ["Harbour 002"]);
  }));

  it("asks a source for nothing but the Scenes shown, and nothing once they are held", withClock(T0, async () => {
    const w = await install({ stashdb: many(60, (n) => ours(n)) });
    await search(w, "harbour 2026");
    const { length } = w.sent;
    assert.ok(length <= 3, `the words, and the Scenes: ${length}`);
    await search(w, "harbour 2026");
    assert.equal(w.sent.length, length);
    await runBackgroundWork(w, 50);
    assert.equal(w.held().length, 40, "no page after is fetched ahead");
  }));

  it("keeps to What to import", withClock(T0, async () => {
    const w = await install({ stashdb: [ours(1), ours(2, { duration: 60 })], settings: { minMinutes: 5 } });
    assert.deepEqual(await search(w, "harbour"), ["Harbour 001"]);
  }));

  it("asks nothing while no source is asked", withClock(T0, async () => {
    const w = await install({ stashdb: many(3, (n) => ours(n)) });
    w.h.secrets.delete(API_KEY_SECRET);
    w.h.secrets.delete(THEPORNDB_KEY_SECRET);
    assert.deepEqual(await search(w, "harbour"), []);
    assert.deepEqual((await open(w, "studio", "Harbour Pictures")).pages, [[]]);
    assert.deepEqual([w.sent, w.held()], [[], []]);
  }));

  it("while the sources are down shows what is held, and says so when that is nothing, for Ether to ask again soon", withClock(T0, async () => {
    const w = await install({ stashdb: many(3, (n) => ours(n)) });
    await search(w, `https://stashdb.org/scenes/${uuid(2)}`);
    w.down = true;
    assert.deepEqual(await search(w, "harbour"), ["Harbour 002"]);
    assert.equal((await call(w, "search", { query: uuid(3), limit: 12 })).status, 502);
    assert.equal((await open(w, "studio", "Harbour Pictures")).status, 502);
  }));
});

describe("a Studio or Performer opened in Vela", () => {
  it("fills with their newest Scenes, a small page first, and asks nothing when it has them", withClock(T0, async () => {
    const w = await install({ stashdb: [...many(230, (n) => ours(n)), ours(300, { studio: { id: uuid(9002), name: "Quay", parent: null } })], theporndb: many(3, theirs) });
    const { pages } = await open(w, "studio", "Harbour Pictures");
    assert.deepEqual(pages.map((p) => p.length), [20, 100, 80]);
    assert.deepEqual(w.titles(), many(200, (n) => `Harbour ${n3(n)}`));
    const { length } = w.sent;
    assert.deepEqual((await open(w, "studio", "Harbour Pictures")).pages, [[]]);
    assert.equal(w.sent.length, length);
    assert.deepEqual((await open(w, "performers", "Wren Alder")).pages, [["Pier 001", "Pier 002", "Pier 003"]]);
  }));

  it("passes over a Scene its source no longer has", withClock(T0, async () => {
    const w = await install({ stashdb: many(30, (n) => ours(n)) });
    w.db.scenes = w.db.scenes.filter((s) => s.id !== uuid(20));
    assert.deepEqual((await open(w, "studio", "Harbour Pictures")).pages.map((p) => p.length), [19, 10]);
  }));

  it("does so for the facets the manifest names", () => {
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8")) as { ether: { contributes: { mediaKinds: { browse: { liveSearch?: boolean; facets: string[]; expand?: { facets: string[] } } }[] } } };
    const { liveSearch, expand, facets } = manifest.ether.contributes.mediaKinds[0]!.browse;
    assert.equal(liveSearch, true);
    assert.deepEqual(expand!.facets, ["studio", "performers"]);
    assert.ok(expand!.facets.every((f) => facets.includes(f)));
  });
});

describe("what Vela brought", () => {
  it("leaves by the Rolling window, pinned by Ether or not, unless a Viewer touched it", withClock(T0, async () => {
    const w = await install({ stashdb: many(5, (n) => ours(n)), theporndb: many(5, theirs), settings: { keepUntouchedDays: 10 } });
    await search(w, "harbour");
    await open(w, "performers", "Wren Alder");
    assert.deepEqual([w.held().length, w.pinned.size], [10, 5]);
    await stashGraphQL(w, "SceneAddPlay", "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", { id: `tpdb-${tpdbUuid(2)}` });
    const daysOn = async (n: number) => (mock.timers.setTime(Date.now() + n * DAY), runBackgroundWork(w, 400));
    await daysOn(5);
    assert.equal(w.held().length, 10, "looked up within the window");
    await daysOn(6);
    await daysOn(1);
    assert.deepEqual(w.titles(), ["Pier 002"]);
  }));
});
