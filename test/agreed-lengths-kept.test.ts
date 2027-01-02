// The length found for a Scene its Catalogue source gives none, written on the Scene (`src/playback/scene-length.ts`,
// `src/catalogue/agreed-lengths.ts`): its item, its row of the Scene index, and what a sync then leaves and replaces.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { indexStashDbScenes } from "../src/catalogue/index-writes.ts";
import { askForImport } from "../src/catalogue/job.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { rewriteHeld } from "../src/catalogue/write-scenes.ts";
import type { KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { keepLength } from "../src/playback/scene-length.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { thePornDBInstall } from "../src/testing/theporndb-install.ts";
import { keepThePornDBScenes } from "../src/theporndb/keep.ts";
import { sceneFromThePornDB } from "../src/theporndb/source.ts";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1);
const ID = "0193a6c2-6a4f-7c11-9e0a-3b2c1d4e5f60";
const OTHER = "0193a6c2-6a4f-7c11-9e0a-3b2c1d4e5f61";
const scene = (id: string, more: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(1, T0), id, title: "Behind The Booty", release_date: "2026-11-20",
  studio: { id: "5b0c2b1e-0000-4000-8000-0000000000bb", name: "Only BBC", parent: null }, ...more,
});
const lengths = ({ fields, index }: KindItemInput) => [fields!.duration, fields!.lengthMinutes, index];
const itemOf = (h: MemoryHost, id: string) => h.storedItems(KIND).find((i) => i.id === id)!;
const inIndex = async (h: MemoryHost, id: string) => (await (await sceneIndex(h).at()).known([id])).get(id)?.duration;

/** StashDB's sync from its start to its end. */
async function sync(h: MemoryHost, db: FakeStashDB, day = 2) {
  let t = T0 + day * DAY;
  for (let i = 0; i < 50; i++) if ((await catalogueStep(h, { stashdb: db, now: () => new Date((t += 1000)).toISOString() })).done) return;
  assert.fail("the sync ends");
}

/** An install of StashDB's with a Scene of no length and one of an hour, synced and indexed. */
async function install(settings: Record<string, unknown> = {}) {
  const db = new FakeStashDB();
  db.scenes = [scene(ID), scene(OTHER, { duration: 3600, title: "Another" })];
  const h = new MemoryHost();
  h.secrets.set(API_KEY_SECRET, "key");
  (h as unknown as { settings: unknown }).settings = { get: () => ({ recentDays: 365, ...settings }) };
  (h as unknown as { http: unknown }).http = httpOf(stashdbFetch(db));
  await askForImport(h);
  await sync(h, db, 1);
  await indexStashDbScenes(h, db.scenes);
  return { h, db };
}

describe("a length found for a Scene", () => {
  it("is on its item as a source's would be, and where the Scene index sorts and filters by it", async () => {
    const { h, db } = await install();
    const before = itemOf(h, ID);
    assert.deepEqual([lengths(before), await inIndex(h, ID)], [[undefined, undefined, undefined], 0]);
    await keepLength(h, before, 1806);
    const now = itemOf(h, ID);
    assert.deepEqual([lengths(now), await inIndex(h, ID)], [[1806, 30, 1806], 1806]);
    assert.equal(now.etag, before.etag);
    const given = sceneToItem({ ...db.scenes[0]!, duration: 1806 }, false);
    assert.equal(JSON.stringify(now.fields), JSON.stringify(given.fields), "the same fields in the same order");
    const longest = await (await sceneIndex(h).at()).page({ query: { sort: "field:index:desc" }, offset: 0, limit: 10 });
    assert.deepEqual(longest.ids, [OTHER, ID]);
  });

  it("stays when a sync writes the Scene again, or the walk reads it, without one", async () => {
    const { h, db } = await install();
    await keepLength(h, itemOf(h, ID), 1806);
    db.scenes[0] = scene(ID, { title: "Behind The Booty Again", updated: new Date(T0 + 1.5 * DAY).toISOString() });
    await sync(h, db);
    assert.equal(itemOf(h, ID).title, "Behind The Booty Again");
    assert.deepEqual([lengths(itemOf(h, ID)), await inIndex(h, ID)], [[1806, 30, 1806], 1806]);
    await indexStashDbScenes(h, db.scenes);
    await rewriteHeld(h, ID, { available: "yes" });
    assert.deepEqual([lengths(itemOf(h, ID)), await inIndex(h, ID)], [[1806, 30, 1806], 1806]);
  });

  it("gives way to the source's own, once it has one", async () => {
    const { h, db } = await install();
    await keepLength(h, itemOf(h, ID), 1806);
    db.scenes[0] = scene(ID, { duration: 1790, updated: new Date(T0 + 1.5 * DAY).toISOString() });
    await sync(h, db);
    assert.deepEqual([lengths(itemOf(h, ID)), await inIndex(h, ID)], [[1790, 29, 1790], 1790]);
    await keepLength(h, itemOf(h, ID), 1806);
    assert.equal(itemOf(h, ID).index, 1790);
  });

  it("is on the item though the source does not answer, and on the row once it does", async () => {
    const { h, db } = await install();
    const { http } = h;
    (h as unknown as { http: unknown }).http = httpOf(async () => ({ status: 503, headers: {}, body: "" }));
    await keepLength(h, itemOf(h, ID), 1806);
    assert.deepEqual([itemOf(h, ID).index, await inIndex(h, ID)], [1806, 0]);
    (h as unknown as { http: unknown }).http = http;
    await indexStashDbScenes(h, db.scenes);
    assert.equal(await inIndex(h, ID), 1806);
  });

  it("removes no Scene as a sync writes it again, though What to import's shortest length is longer", async () => {
    const { h, db } = await install({ minMinutes: 40 });
    await keepLength(h, itemOf(h, ID), 1806);
    db.scenes[0] = scene(ID, { title: "Behind The Booty Again", updated: new Date(T0 + 1.5 * DAY).toISOString() });
    await sync(h, db);
    assert.deepEqual([itemOf(h, ID).title, itemOf(h, ID).index], ["Behind The Booty Again", 1806]);
  });

  it("is a ThePornDB Scene's too", async () => {
    const { h, tpdb } = thePornDBInstall(new FakeThePornDB(() => Date.now()));
    tpdb.scenes = [tpdbScene(1, "2026-11-20", T0 - DAY)];
    const given = tpdb.scenes.map(sceneFromThePornDB);
    await keepThePornDBScenes(h, given, Date.now());
    const { id } = given[0]!;
    await keepLength(h, itemOf(h, id), 1806);
    assert.deepEqual([lengths(itemOf(h, id)), await inIndex(h, id)], [[1806, 30, 1806], 1806]);
    await keepThePornDBScenes(h, given, Date.now());
    assert.deepEqual([lengths(itemOf(h, id)), await inIndex(h, id)], [[1806, 30, 1806], 1806]);
  });
});
