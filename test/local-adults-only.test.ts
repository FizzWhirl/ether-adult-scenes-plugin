// A Local file of a Scene the plugin leaves out for a Performer's age (ADR-0013) stays that Scene's file,
// and is shown nowhere: not as the Scene, and not as a Local Scene. Through each step by which the
// folder scan may claim a file (`src/local/claim.ts`), and by what the Owner does with one, driven as Ether
// runs the scan. Each once with the birth date or the Tag on the Scene itself, and once with only another source having it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { localRemoveAction, localRestoreAction } from "../src/local/ignored.ts";
import { localLibraryPage } from "../src/local/page.ts";
import { localScanStep, PARTS_SPLIT_KEY } from "../src/local/scan.ts";
import { LocalFileStore } from "../src/local/store.ts";
import { sceneIndex, type IndexSource } from "../src/index/scene-index.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import type { FakeFile } from "../src/testing/fake-folders.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { stashGraphQL } from "../src/testing/theporndb-install.ts";

const ROOT = "/Volumes/media/scenes";
const SCENE = "5b0c2b1e-0000-4000-8000-000000000002";
const T0 = Date.parse("2026-12-28T10:00:00Z");
const DAY = 86_400_000;
const oshash = (n: number) => `a1b2c3d4e5f6071${n}`;
/** A video of its own contents. */
const video = (n: number): FakeFile => ({ size: 1_500_000_000 + n, mtime: 1_732_000_000, md5: `9e107d9d372bb6826bd81d3542a419d${n}`, oshash: oshash(n), video: { durationSec: 1800, width: 1920, height: 1080 } });

const harbour = (birth_date: string | null, id = SCENE): StashScene => ({
  ...FakeStashDB.scene(1, T0 - 400 * DAY), id, title: "Harbour Lights", release_date: "2024-03-15", duration: 1800, tags: [],
  code: "HARB-024",
  studio: { id: "st-harbour", name: "Harbour Pictures", parent: null },
  performers: [{ as: null, performer: { id: `${id}-p`, name: "Ada Quay", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date } }] as StashScene["performers"],
  fingerprints: [1, 2, 3].map((n) => ({ hash: oshash(n), algorithm: "OSHASH", duration: 1800, submissions: 2, reports: 0 })) as StashScene["fingerprints"],
});
const NAMED = "HarbourPictures.24.03.15.Ada.Quay.Harbour.Lights.XXX.1080p.mp4";

const tagged = (name: string) => [{ id: "t-1", name }];

/** StashDB's Scene, and what else says that it is left out. */
const WORLDS: Record<string, { scene: StashScene; beside: { source: IndexSource; scene: StashScene } | null }> = {
  "by its own birth date": { scene: harbour("2008-01-01"), beside: null },
  "by ThePornDB's alone": { scene: harbour(null), beside: { source: "theporndb", scene: { ...harbour("2008-01-01", "tpdb-00000000-0000-4000-8000-000000000001"), code: null } } },
  // The same title by its product code alone.
  "by JAVStash's alone": { scene: harbour(null), beside: { source: "javstash", scene: { ...harbour("2008-01-01", "javs-00000000-0000-4000-8000-000000000001"), title: "Lights of the Harbour", studio: null, code: "harb00024" } } },
  "by its own Tag": { scene: { ...harbour(null), tags: tagged("Loli") }, beside: null },
  "by a Tag of JAVStash's alone": { scene: harbour(null), beside: { source: "javstash", scene: { ...harbour(null, "javs-00000000-0000-4000-8000-000000000001"), title: "Lights of the Harbour", studio: null, code: "harb00024", tags: tagged("ロリ") } } },
};

for (const [by, { scene, beside }] of Object.entries(WORLDS)) {
  describe(`a Local file of a Scene left out ${by}`, () => {
    async function setup(files: Record<string, FakeFile>) {
      const host = new MemoryHost({ folders: { [ROOT]: files } });
      (host as unknown as Record<string, unknown>).settings = { get: () => ({ localLossPercent: 100 }) };
      const db = new FakeStashDB();
      db.scenes = [scene];
      await sceneIndex(host).put("stashdb", [scene]);
      if (beside) await sceneIndex(host).put(beside.source, [beside.scene]);
      let now = T0;
      const scan = async (later = 1000) => {
        now += later;
        for (let i = 0; i < 2000; i++) if ((await localScanStep(host, { stashdb: db, now: () => now })).done) return;
        throw new Error("the scan did not finish");
      };
      const states = async () => Object.fromEntries((await new LocalFileStore(host.kv).all()).map((r) => [r.path, `${r.state}${r.sceneId === SCENE ? "" : " as another"}`]));
      return { host, db, files, scan, states };
    }
    /** In no list, and nothing the Owner sees names it. */
    async function shownNowhere(host: MemoryHost): Promise<void> {
      const found = (await stashGraphQL({ h: host }, "FindScenes", "query FindScenes { findScenes { count scenes { title } } }", { filter: { per_page: 40 } })).findScenes;
      assert.deepEqual(found, { __typename: "FindScenesResultType", count: 0, scenes: [] });
      const { data } = await localLibraryPage(host, {});
      assert.deepEqual([data.matched, data.scenes], [[], []]);
      assert.ok(!JSON.stringify(data).includes("Harbour Lights"), "nor is its title anywhere on the page");
    }

    it("found by its fingerprint, and a copy of it", async () => {
      const t = await setup({ "a.mp4": video(1), "b/a.mp4": video(1) });
      await t.scan();
      assert.deepEqual(await t.states(), { "a.mp4": "identified", "b/a.mp4": "identified" });
      await shownNowhere(t.host);
      t.files["c.mp4"] = video(1);
      await t.scan();
      assert.equal((await t.states())["c.mp4"], "identified", "a copy that comes later too");
      await shownNowhere(t.host);
    });

    it("found by its name", async () => {
      const t = await setup({ [NAMED]: video(7) });
      await t.scan();
      assert.deepEqual(await t.states(), { [NAMED]: "identified" });
      await shownNowhere(t.host);
    });

    it("gone Missing, and back unchanged", async () => {
      const t = await setup({ "a.mp4": video(1), "other.mp4": video(2) });
      await t.scan();
      delete t.files["a.mp4"];
      await t.scan();
      assert.equal((await t.states())["a.mp4"], "missing");
      await shownNowhere(t.host);
      t.files["a.mp4"] = video(1);
      await t.scan();
      assert.equal((await t.states())["a.mp4"], "identified");
      await shownNowhere(t.host);
    });

    it("renamed, and moved after it went Missing", async () => {
      const t = await setup({ "a.mp4": video(1), "b.mp4": video(2) });
      await t.scan();
      delete t.files["a.mp4"];
      t.files["renamed.mp4"] = video(1);
      await t.scan();
      assert.deepEqual(await t.states(), { "renamed.mp4": "identified", "b.mp4": "identified" });
      delete t.files["renamed.mp4"];
      await t.scan();
      // A few seconds off, so its contents alone say which it is.
      t.files["moved.mp4"] = { ...video(1), video: { durationSec: 1795, width: 1920, height: 1080 } };
      await t.scan();
      assert.deepEqual(await t.states(), { "moved.mp4": "identified", "b.mp4": "identified" });
      await shownNowhere(t.host);
    });

    it("in numbered parts, which stay one Scene's, those identified before parts were split too", async () => {
      const parts = Object.fromEntries([1, 2, 3].map((n) => [`Harbour/Harbour Lights Part ${n}.mp4`, video(n)]));
      const t = await setup(parts);
      await t.scan();
      const all = Object.fromEntries(Object.keys(parts).map((p) => [p, "identified"]));
      assert.deepEqual(await t.states(), all);
      await shownNowhere(t.host);
      await t.host.kv.delete(PARTS_SPLIT_KEY);
      await t.scan();
      assert.deepEqual(await t.states(), all);
      await shownNowhere(t.host);
    });

    it("a Local Scene until StashDB had its fingerprint, whose fold is not listed", async () => {
      const t = await setup({ "a.mp4": video(1) });
      t.db.scenes = [];
      await t.scan();
      assert.equal((await t.states())["a.mp4"], "unmatched as another");
      t.db.scenes = [scene];
      await t.scan(8 * DAY);
      assert.deepEqual(await t.states(), { "a.mp4": "identified" });
      await shownNowhere(t.host);
    });

    it("Ignored by the Owner, and taken back", async () => {
      const t = await setup({ "a.mp4": video(1) });
      await t.scan();
      const form = { params: { values: { file: "a.mp4" } } };
      await localRemoveAction(t.host, form, { stashdb: t.db });
      assert.equal((await t.states())["a.mp4"], "ignored");
      await localRestoreAction(t.host, form, { stashdb: t.db });
      assert.deepEqual(await t.states(), { "a.mp4": "identified" });
      await shownNowhere(t.host);
      await t.scan();
      await shownNowhere(t.host);
    });
  });
}
