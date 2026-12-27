// StashDB's days to import changed, and a Tag or Studio left out: the Scenes held that no longer belong, and that
// nobody Touched, go through the removal task's ordinary rule; more days are read by the next sync.
// Driven as Ether drives it, through `handle`, over the StashDB fake.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { handle } from "../src/plugin.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { askForImport, syncWanted } from "../src/catalogue/job.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeStashDB, iso, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { withLocalFile } from "../src/local/file-marks.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

const T0 = Date.parse("2026-12-19T10:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;
const days = (k: number) => mock.timers.setTime(Date.now() + k * DAY);
const HARBOUR = "5b0c2b1e-0000-4000-8000-0000000000a1";
const uuid = (k: number) => `5b0c2b1e-0000-4000-8000-${String(k).padStart(12, "0")}`;
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Harbour's Scene `k`, dated `daysAgo` before T0. */
const stashScene = (k: number, daysAgo: number): StashScene => ({
  ...FakeStashDB.scene(k, T0 - 4000 * DAY),
  id: uuid(k),
  title: `Harbour ${k}`,
  release_date: dateOf(T0 - daysAgo * DAY),
  duration: 1800,
  studio: { id: HARBOUR, name: "Harbour Pictures", parent: null },
});

/** StashDB imported with these settings (all its Scenes, unless said): 1 to 3 within 30 days, 4 to 7 older. */
async function install(set: Record<string, unknown> = { recentDays: 365 }) {
  const db = new FakeStashDB();
  db.scenes = [stashScene(1, 2), stashScene(2, 7), stashScene(3, 12), stashScene(4, 100), stashScene(5, 120), stashScene(6, 200), stashScene(7, 300)];
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  let settings: Record<string, unknown> = { hintProviders: false, ...set };
  (h as unknown as { settings: unknown }).settings = { get: () => settings };
  (h as unknown as { http: unknown }).http = httpOf(stashdbFetch(db));
  await askForImport(h);
  let t = Date.now();
  for (let i = 0; i < 200; i++) {
    const step = await catalogueStep(h, { stashdb: db, now: () => iso((t += 1000)) });
    if (step.done || step.continueInMs === undefined) break;
  }
  const w = { h };
  return {
    w,
    db,
    held: () => h.storedItems(KIND).map((i) => i.id).sort(),
    /** The Owner saves What to import with these changes. */
    save: (changes: Record<string, unknown>) => (settings = { ...settings, ...changes }),
  };
}

/** StashFlow opens a Scene's page (FindScene), as Viewer 12. */
const open = (w: { h: MemoryHost }, id: string) => stashGraphQL(w, "FindScene", "query FindScene($id: ID) { findScene(id: $id) { id } }", { id }, "12");
/** Viewer 12 comes back: a request that reads no Scene, after which their sweep runs. */
const visit = (w: { h: MemoryHost }) => stashGraphQL(w, "GetVersion", "query GetVersion { version { version } }", {}, "12");
const play = (w: { h: MemoryHost }, id: string) => stashGraphQL(w, "SceneAddPlay", "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", { id }, "12");

describe("StashDB's days to import", () => {
  it(
    "made fewer: untouched Scenes outside them are listed by the next pass and go the day after; a played one and one opened within the Rolling window stay",
    withClock(T0, async () => {
      const t = await install();
      assert.equal(t.held().length, 7);
      await runBackgroundWork(t.w, 400);
      await play(t.w, uuid(4));
      await open(t.w, uuid(5));
      t.save({ recentDays: 30 });
      for (let i = 0; i < 2; i++) {
        await visit(t.w);
        assert.equal(t.held().length, 7, "nothing goes before a Viewer's sweep had a day");
        days(1);
        await runBackgroundWork(t.w, 400);
      }
      assert.deepEqual(t.held(), [1, 2, 3, 4, 5].map(uuid));
    }),
  );

  it(
    "made more, the Scenes of the days before come in with the next sync; made fewer, nothing is read again",
    withClock(T0, async () => {
      const t = await install({ recentDays: 10 });
      await runBackgroundWork(t.w, 400);
      assert.deepEqual(t.held(), [1, 2].map(uuid));
      t.save({ recentDays: 5 });
      assert.equal(await syncWanted(t.w.h, Date.now()), false);
      t.save({ recentDays: 20 });
      assert.equal(await syncWanted(t.w.h, Date.now()), true);
      await runBackgroundWork(t.w, 400);
      assert.deepEqual(t.held(), [1, 2, 3].map(uuid));
      assert.equal(await syncWanted(t.w.h, Date.now()), false);
    }),
  );
});

describe("StashDB's days to import, changed while the import runs", () => {
  /** An import of 365 days, `change` called before each step with how many went before. */
  async function importing(change: (step: number, save: (recentDays: number) => void) => void) {
    const db = new FakeStashDB();
    db.scenes = Array.from({ length: 300 }, (_, i) => stashScene(i + 1, i + 1));
    db.tooLargeOver = 100;
    const h = new MemoryHost({ sources: {} });
    h.secrets.set(API_KEY_SECRET, "key");
    let recentDays = 365;
    (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays }) };
    await askForImport(h);
    let t = Date.now();
    const run = async () => {
      for (let i = 0; i < 200; i++) {
        change(i, (days) => (recentDays = days));
        const step = await catalogueStep(h, { stashdb: db, now: () => iso((t += 1000)) });
        if (step.done || step.continueInMs === undefined) return;
      }
    };
    await run();
    return { h, held: () => h.storedItems(KIND).length, save: (days: number) => (recentDays = days), sync: async () => (await syncWanted(h, t)) && (change = () => {}, await run(), true) };
  }

  it("made fewer, then more again after it ended: the days left out are read by the next sync", withClock(T0, async () => {
    const t = await importing((step, save) => step === 2 && save(5));
    assert.ok(t.held() < 300);
    t.save(365);
    assert.equal(await t.sync(), true);
    assert.equal(t.held(), 300);
  }));

  it("made fewer and more again before it ended: it holds them all", withClock(T0, async () => {
    const t = await importing((step, save) => step === 2 ? save(5) : step === 3 && save(365));
    assert.equal(t.held(), 300);
  }));
});

describe("A Tag or Studio left out (#167)", () => {
  const OTHER = { id: "5b0c2b1e-0000-4000-8000-0000000000c1", name: "Quay Films", parent: { id: "5b0c2b1e-0000-4000-8000-0000000000c2", name: "Quay Network" } };
  /** Scenes 1 to 3 within the 30 days; 4 to 7 older, each looked up; 4, 5 and 6 with the Tag, 7 of another Studio (those within the days are the catalogue's walk's, `stashdb-sync.test.ts`). */
  async function lookedUp() {
    const t = await install();
    const tagged = [4, 5, 6].map(uuid);
    t.db.scenes = t.db.scenes.map((s, i) => ({ ...s, ...(tagged.includes(s.id) ? { tags: [{ id: "tag-x", name: "Left Out" }] } : {}), ...(s.id === uuid(7) ? { studio: OTHER } : {}), updated: iso(Date.now() + 1000 + (i === 0 ? HOUR : 0)) }));
    days(1);
    await runBackgroundWork(t.w, 400);
    for (const k of [4, 5, 6, 7]) await open(t.w, uuid(k));
    t.save({ recentDays: 30 });
    for (let i = 0; i < 3; i++) {
      await runBackgroundWork(t.w, 400);
      await visit(t.w);
      days(1);
    }
    await runBackgroundWork(t.w, 400);
    assert.deepEqual(t.held(), [1, 2, 3, 4, 5, 6, 7].map(uuid), "looked up within the window");
    return t;
  }
  type Lookedup = Awaited<ReturnType<typeof lookedUp>>;
  /** The rest of the day of the save, and the next. */
  async function aDayOn(t: Lookedup) {
    await runBackgroundWork(t.w, 400);
    await visit(t.w);
    days(1);
    await runBackgroundWork(t.w, 400);
  }

  it("removes the held Scenes that have the Tag whatever their date; one played and one with a Local file stay", withClock(T0, async () => {
    const t = await lookedUp();
    await play(t.w, uuid(4));
    await t.w.h.kinds.upsert(KIND, [withLocalFile(t.w.h.storedItems(KIND).find((i) => i.id === uuid(5))!)]);
    t.save({ excludeTags: ["Left Out"] });
    await runBackgroundWork(t.w, 400);
    assert.ok(t.held().includes(uuid(6)), "listed first, for the Viewers' sweeps");
    await aDayOn(t);
    assert.deepEqual(t.held(), [1, 2, 3, 4, 5, 7].map(uuid));
  }));

  it("removes a left-out Studio's, by its parent's name too", withClock(T0, async () => {
    const t = await lookedUp();
    t.save({ excludeStudios: ["Quay Network"] });
    await aDayOn(t);
    assert.deepEqual(t.held(), [1, 2, 3, 4, 5, 6].map(uuid));
  }));

  it("keeps a Favourite's, and all of them when the Tag is wanted again the same day", withClock(T0, async () => {
    const t = await lookedUp();
    await stashGraphQL(t.w, "UpdateStudioFavorite", "mutation UpdateStudioFavorite($id: ID!, $favorite: Boolean!) { studioUpdate(input: { id: $id, favorite: $favorite }) { id } }", { id: OTHER.id, favorite: true }, "12");
    t.save({ excludeStudios: ["Quay Films"], excludeTags: ["Left Out"] });
    await runBackgroundWork(t.w, 400);
    t.save({ excludeTags: [] });
    await visit(t.w);
    days(1);
    await runBackgroundWork(t.w, 400);
    await aDayOn(t);
    assert.deepEqual(t.held(), [1, 2, 3, 4, 5, 6, 7].map(uuid));
  }));

  /** Scene 6's lookup lapsed, and the pass listed it as ageing out; a day on. */
  async function ageingOut(): Promise<Lookedup> {
    const t = await lookedUp();
    for (let i = 0; i < 60; i++) {
      days(1);
      await runBackgroundWork(t.w, 400);
      await visit(t.w);
      const { gen } = JSON.parse((await t.w.h.kv.get("rolling-window/due")) ?? "{}") as { gen?: string };
      if (((await t.w.h.kv.get(`rolling-window/due/${gen}/0`)) ?? "").includes(uuid(6))) {
        days(1);
        return t;
      }
    }
    throw new Error("never listed");
  }

  it("a Scene listed for its age, then looked up, waits a day of its own once its Tag is left out", withClock(T0, async () => {
    const t = await ageingOut();
    await open(t.w, uuid(6));
    t.save({ excludeTags: ["Left Out"] });
    await runBackgroundWork(t.w, 400);
    assert.ok(t.held().includes(uuid(6)), "not in the pass that follows the save");
    await aDayOn(t);
    assert.ok(!t.held().includes(uuid(6)));
  }));

  it("the same Scene stays when the Tag is wanted again meanwhile", withClock(T0, async () => {
    const t = await ageingOut();
    await open(t.w, uuid(6));
    t.save({ excludeTags: ["Left Out"] });
    await runBackgroundWork(t.w, 400);
    t.save({ excludeTags: [] });
    await aDayOn(t);
    assert.ok(t.held().includes(uuid(6)));
  }));

  it("a save just before midnight UTC removes nothing until 24 hours after the listing, a pass between or not", withClock(T0, async () => {
    const t = await lookedUp();
    mock.timers.setTime(Date.parse(`${dateOf(Date.now())}T23:40:00Z`));
    t.save({ excludeTags: ["Left Out"] });
    await runBackgroundWork(t.w, 400);
    await visit(t.w);
    const saved = Date.now();
    mock.timers.setTime(saved + 40 * 60_000);
    await runBackgroundWork(t.w, 400);
    await visit(t.w);
    assert.ok(t.held().includes(uuid(6)), "40 minutes on, the next UTC day");
    mock.timers.setTime(saved + DAY + 40 * 60_000);
    await runBackgroundWork(t.w, 400);
    assert.ok(!t.held().includes(uuid(6)), "listed 24 hours by then");
  }));

  it("a Tag put back and left out again between two passes counts from the later save", withClock(T0, async () => {
    const t = await lookedUp();
    /** As Ether saves: the new settings to the plugin first, then stored. */
    const save = async (excludeTags: string[]) => {
      await handle({ method: "POST", path: "/ether/configure", body: { hintProviders: false, excludeTags } }, t.w.h);
      t.save({ excludeTags });
    };
    await save(["Left Out"]);
    await runBackgroundWork(t.w, 400);
    await visit(t.w);
    mock.timers.setTime(Date.now() + 20 * 3_600_000);
    await save([]);
    await save(["Left Out"]);
    const again = Date.now();
    mock.timers.setTime(again + 5 * 3_600_000);
    await runBackgroundWork(t.w, 400);
    await visit(t.w);
    assert.ok(t.held().includes(uuid(6)), "listed 25 hours, left out again 5 hours ago");
    mock.timers.setTime(again + 2 * DAY);
    await runBackgroundWork(t.w, 400);
    assert.ok(!t.held().includes(uuid(6)));
  }));
});
