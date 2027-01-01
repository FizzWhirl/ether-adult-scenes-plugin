// A Studio's, Performer's or Tag's page while StashDB is down or its key is gone (#244): it opens by the name
// that is kept, and lists the Scenes held, after a restart too. Driven as StashFlow opens one.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { NO_FILTERS } from "../src/catalogue/filters.ts";
import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { writeScenes } from "../src/catalogue/write-scenes.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const id = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [HARBOUR, FLEET, ANNA, BEACH] = [id(901), id(902), id(903), id(904)];

const sceneOf = (n: number): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 100 * DAY),
  id: id(n),
  title: `Pier ${n}`,
  release_date: "2026-09-10",
  studio: { id: HARBOUR, name: "Harbour Pictures", parent: { id: FLEET, name: "Fleet" } },
  performers: [{ as: null, performer: { id: ANNA, name: "Anna Quay", gender: "FEMALE", disambiguation: null, deleted: false, merged_into_id: null } }],
  tags: [{ id: BEACH, name: "Beach" }],
});

/** An install with 3 indexed Scenes, of which Ether holds the two a Viewer's list showed; then what `after` does, and a restart. */
async function install(after: (w: { h: MemoryHost; stash: { down: boolean } }) => unknown) {
  const db = new FakeStashDB();
  db.scenes = [sceneOf(1), sceneOf(2)];
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  (h as unknown as { settings: unknown }).settings = { get: () => ({ recentDays: 0 }) };
  const wire = stashdbFetch(db);
  const stash = { down: false };
  (h as unknown as { http: unknown }).http = httpOf((request: HostFetchRequest) => {
    if (stash.down) throw new Error("connection refused");
    return wire(request);
  });
  await sceneIndex(h).put("stashdb", db.scenes);
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 2, total: 2, caughtUp: true } }));
  const w = { h, db, stash };
  assert.deepEqual(await listed(w, {}), ["Pier 1", "Pier 2"]);
  mock.timers.setTime(Date.now() + 60_000);
  await runBackgroundWork(w);
  await sceneIndex(h).put("stashdb", [sceneOf(3)]);
  await after(w);
  restartInstanceForTest(h);
  mock.timers.setTime(Date.now() + 40 * 60_000);
  return w;
}

const SCENES = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { title } } }";
async function listed(w: { h: MemoryHost }, scene_filter: Record<string, unknown>): Promise<string[]> {
  const found = (await stashGraphQL(w, "FindScenes", SCENES, { filter: { page: 1, per_page: 40, sort: "title", direction: "ASC" }, scene_filter })).findScenes as { scenes: { title: string }[] };
  return found.scenes.map((s) => s.title);
}
const opened = async (w: { h: MemoryHost }, kind: "Studio" | "Performer" | "Tag", of: string) =>
  ((await stashGraphQL(w, `Find${kind}`, `query Find${kind}($id: ID!) { find${kind}(id: $id) { id name scene_count } }`, { id: of }))[`find${kind}`]) as { id: string; name: string; scene_count: number } | null;

const all = (value: string) => ({ value: [value], modifier: "INCLUDES" });

for (const [what, after] of [
  ["StashDB is down", ({ stash }) => (stash.down = true)],
  ["StashDB's key is removed", ({ h }) => h.secrets.delete(API_KEY_SECRET)],
] as [string, Parameters<typeof install>[0]][])
  describe(`after a restart, while ${what}`, () => {
    it("a Studio's page opens and lists the Scenes held", withClock(T0, async () => {
      const w = await install(after);
      assert.deepEqual(await listed(w, { studios: { ...all(HARBOUR), depth: 0 } }), ["Pier 1", "Pier 2"]);
      assert.equal((await opened(w, "Studio", HARBOUR))?.name, "Harbour Pictures");
    }));
    it("so does its parent Studio's", withClock(T0, async () => {
      const w = await install(after);
      assert.deepEqual(await listed(w, { studios: { ...all(FLEET), depth: 0 } }), ["Pier 1", "Pier 2"]);
      assert.equal((await opened(w, "Studio", FLEET))?.name, "Fleet");
    }));
    it("a Performer's page opens and lists the Scenes held", withClock(T0, async () => {
      const w = await install(after);
      assert.deepEqual(await listed(w, { performers: all(ANNA) }), ["Pier 1", "Pier 2"]);
      assert.equal((await opened(w, "Performer", ANNA))?.name, "Anna Quay");
    }));
    it("a Tag's page opens and lists the Scenes held", withClock(T0, async () => {
      const w = await install(after);
      assert.deepEqual(await listed(w, { tags: all(BEACH) }), ["Pier 1", "Pier 2"]);
      assert.equal((await opened(w, "Tag", BEACH))?.name, "Beach");
    }));
  });

it("a Studio StashDB renamed opens and lists by its new name after a restart", withClock(T0, async () => {
  const w = await install(async ({ h }) => {
    const renamed = [1, 2].map((n) => ({ ...sceneOf(n), studio: { id: HARBOUR, name: "Harbour Films", parent: null } }));
    await writeScenes(h, renamed, { filters: NO_FILTERS });
    await sceneIndex(h).put("stashdb", renamed);
  });
  w.stash.down = true;
  assert.deepEqual(await listed(w, { studios: { ...all(HARBOUR), depth: 0 } }), ["Pier 1", "Pier 2"]);
  assert.equal((await opened(w, "Studio", HARBOUR))?.name, "Harbour Films");
}));

it("a Studio no Scene here names still says StashDB is not answering", withClock(T0, async () => {
  const w = await install(({ stash }) => (stash.down = true));
  await assert.rejects(() => opened(w, "Studio", id(950)), /StashDB is not answering/);
}));
