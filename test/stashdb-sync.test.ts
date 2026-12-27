// StashDB's sync of what is held in Ether: new Scenes of the days to import come in, edits to held
// Scenes are applied whatever their date, edits to Scenes not held are not written. Driven as Ether
// drives it: the catalogue job over the StashDB fake.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { askForImport } from "../src/catalogue/job.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { keepStashDbScenes } from "../src/catalogue/keep-stashdb.ts";
import { readFilters } from "../src/catalogue/filters.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeStashDB, iso } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const T0 = Date.parse("2026-12-18T10:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Scene `n`, dated `daysAgo` before T0, last updated long before. */
const dated = (n: number, daysAgo: number): StashScene => ({ ...FakeStashDB.scene(n, T0 - 400 * DAY), id: uuid(n), release_date: dateOf(T0 - daysAgo * DAY), duration: 1800 });

function install(settings: Record<string, unknown>, db: FakeStashDB) {
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, ...settings }) };
  void askForImport(h);
  const run = async (at: number) => {
    let t = at;
    for (let i = 0; i < 400; i++) {
      const step = await catalogueStep(h, { stashdb: db, now: () => iso((t += 1000)) });
      if (step.done || step.continueInMs === undefined) return step;
    }
    throw new Error("did not finish");
  };
  const held = () => h.storedItems(KIND).map((i) => i.id).sort();
  const titleOf = (id: string) => h.storedItems(KIND).find((i) => i.id === id)?.title;
  /** A Viewer's lookup keeps these Scenes, as `stashdb/lookups.ts` does. */
  const lookUp = async (scenes: StashScene[]) => keepStashDbScenes(h, scenes, await readFilters(h), T0);
  return { h, run, held, titleOf, lookUp };
}

/** Edits Scene `id` an hour after T0: a new title. */
const edit = (db: FakeStashDB, id: string, title: string) => {
  db.scenes = db.scenes.map((s) => (s.id === id ? { ...s, title, updated: iso(T0 + HOUR) } : s));
};

describe("StashDB's sync", () => {
  it("applies an edit to a looked-up Scene from before the days, and writes no Scene it does not hold", async () => {
    const db = new FakeStashDB();
    db.scenes = [dated(1, 5), dated(2, 900), dated(3, 1200)];
    const t = install({ recentDays: 30 }, db);
    await t.run(T0);
    assert.deepEqual(t.held(), [uuid(1)]);
    await t.lookUp([db.scenes[1]!]);
    assert.deepEqual(t.held(), [uuid(1), uuid(2)]);

    edit(db, uuid(2), "Looked Up, Renamed");
    edit(db, uuid(3), "Never Held, Renamed");
    await t.run(T0 + 2 * HOUR);
    assert.equal(t.titleOf(uuid(2)), "Looked Up, Renamed", "the held Scene's edit is applied");
    assert.deepEqual(t.held(), [uuid(1), uuid(2)], "the Scene not held is not written");
  });

  it("applies a Tag rename's re-fetch to a looked-up Scene from before the days", async () => {
    const db = new FakeStashDB();
    const tagged = (s: StashScene) => ({ ...s, tags: [{ id: "tag-1", name: "Old name" }] }) as StashScene;
    db.scenes = [tagged(dated(1, 5)), tagged(dated(2, 900)), tagged(dated(3, 1200))];
    const t = install({ recentDays: 30 }, db);
    await t.run(T0);
    await t.lookUp([db.scenes[1]!]);
    db.scenes = db.scenes.map((s) => ({ ...s, tags: [{ id: "tag-1", name: "New name" }] }));
    db.editsBy["tag-renames"] = [{ id: "e1", operation: "MODIFY", closed: iso(T0 + HOUR), target: { id: "tag-1" }, merge_sources: [], details: { name: "New name" } }] as never;
    await t.run(T0 + 2 * HOUR);
    assert.deepEqual(t.held(), [uuid(1), uuid(2)]);
    for (const item of t.h.storedItems(KIND)) assert.deepEqual(item.fields!.tags, ["New name"], item.id);
  });

  it("still removes a held Scene that an edit moves out of What to import's other filters", async () => {
    const db = new FakeStashDB();
    db.scenes = [dated(1, 5), dated(2, 900)];
    const t = install({ recentDays: 30, excludeTags: "Left Out" }, db);
    await t.run(T0);
    await t.lookUp([db.scenes[1]!]);
    db.scenes = db.scenes.map((s) => ({ ...s, tags: [{ id: "tag-9", name: "Left Out" }], updated: iso(T0 + HOUR) }));
    await t.run(T0 + 2 * HOUR);
    assert.deepEqual(t.held(), []);
  });

  it("adds a new Scene dated within the days, not one dated before them, and applies an edit to a held Scene that aged out", async () => {
    const db = new FakeStashDB();
    db.scenes = [dated(1, 2), dated(2, 20), dated(3, 200)];
    const t = install({}, db);
    await t.run(T0);
    assert.deepEqual(t.held(), [uuid(1), uuid(2)]);
    await t.lookUp([db.scenes[2]!]);

    // Two weeks on: Scene 2 is now dated before the days; StashDB adds two Scenes and edits two.
    const later = T0 + 14 * DAY;
    db.scenes.push({ ...dated(4, -13), created: iso(later - HOUR), updated: iso(later - HOUR) });
    db.scenes.push({ ...dated(5, 60), created: iso(later - HOUR), updated: iso(later - HOUR) });
    db.scenes = db.scenes.map((s) => (s.id === uuid(2) || s.id === uuid(3) ? { ...s, title: `${s.title}, edited`, updated: iso(later - HOUR) } : s));
    const asked = db.daysAsked.length;
    await t.run(later);
    assert.deepEqual(t.held(), [uuid(1), uuid(2), uuid(3), uuid(4)], "the new Scene within the days comes in; the one before them does not");
    assert.equal(t.titleOf(uuid(2)), "Scene 2, edited", "an edit to a Scene the days left behind is applied");
    assert.equal(t.titleOf(uuid(3)), "Scene 3, edited", "an edit to a looked-up Scene is applied");
    assert.ok(db.daysAsked.slice(asked).every((d) => d === undefined), "the sync's changed Scenes are asked whatever their day");
  });
});
