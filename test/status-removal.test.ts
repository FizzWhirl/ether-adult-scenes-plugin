// The Status page's Catalogue panel on the Rolling window (#70): it says the Scenes looked up and kept, the
// Scenes removed in the last pass, the Scenes due to leave, and a pass's progress while one runs.
// The removal task counts them; the page reads its record only. Driven as Ether drives it, through
// `handle`, over the StashDB fake.
import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { KIND } from "../src/catalogue/kind.ts";
import { askForImport } from "../src/catalogue/job.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { handle } from "../src/plugin.ts";
import { removalTask } from "../src/rolling-window/removal.ts";
import { STATUS_PAGE, type StatusPage } from "../src/status/page.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeStashDB, iso, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

const T0 = Date.parse("2026-12-19T10:00:00Z");
const DAY = 86_400_000;
const days = (k: number) => mock.timers.setTime(Date.now() + k * DAY);
const HARBOUR = "5b0c2b1e-0000-4000-8000-0000000000a1";
const uuid = (k: number) => `5b0c2b1e-0000-4000-8000-${String(k).padStart(12, "0")}`;
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const stashScene = (k: number, daysAgo: number): StashScene => ({
  ...FakeStashDB.scene(k, T0 - 4000 * DAY),
  id: uuid(k),
  title: `Harbour ${k}`,
  release_date: dateOf(T0 - daysAgo * DAY),
  duration: 1800,
  studio: { id: HARBOUR, name: "Harbour Pictures", parent: null },
});

/** StashDB's days to import held: Scenes 1–3. */
async function install() {
  const db = new FakeStashDB();
  db.scenes = [stashScene(1, 2), stashScene(2, 7), stashScene(3, 12)];
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false }) };
  (h as unknown as { http: unknown }).http = httpOf(stashdbFetch(db));
  await askForImport(h);
  let t = Date.now();
  for (let i = 0; i < 200; i++) {
    const step = await catalogueStep(h, { stashdb: db, now: () => iso((t += 1000)) });
    if (step.done || step.continueInMs === undefined) break;
  }
  const w = { h };
  return { w, held: () => h.storedItems(KIND).map((i) => i.id).sort() };
}

async function catalogue(w: { h: MemoryHost }) {
  const page = (await handle({ method: "GET", path: STATUS_PAGE }, w.h)).body as unknown as StatusPage;
  return page.data.catalogue;
}
const valueOf = (rows: { key: string; value: string }[], key: string) => rows.find((r) => r.key === key)?.value;
const open = (w: { h: MemoryHost }, id: string) => stashGraphQL(w, "FindScene", "query FindScene($id: ID) { findScene(id: $id) { id } }", { id }, "12");
const visit = (w: { h: MemoryHost }) => stashGraphQL(w, "GetVersion", "query GetVersion { version { version } }", {}, "12");
const play = (w: { h: MemoryHost }, id: string) => stashGraphQL(w, "SceneAddPlay", "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", { id }, "12");

/** 1,500 Scenes from 2015: two pages of the walk. */
const old = () => Array.from({ length: 1500 }, (_, i) => ({ id: `5b0c2b1e-0000-4000-9000-${String(i).padStart(12, "0")}`, title: `Old ${i}`, level: "scene", released: Math.floor((T0 - 4000 * DAY) / 1000), hints: { date: "2015-12-01" } }));

describe("The Status page on the Rolling window", () => {
  it(
    "a pass lists the Scenes nobody Touched, removes them the next day, and the page says each",
    withClock(T0, async () => {
      const t = await install();
      await t.w.h.kinds.upsert(KIND, [...[4, 5].map((k) => ({ ...old()[0]!, id: uuid(k), fields: { stashId: uuid(k) } })), ...old().slice(0, 2)]);
      for (const k of [4, 5]) await open(t.w, uuid(k));
      await play(t.w, uuid(4));
      await runBackgroundWork(t.w, 400);
      let rows = await catalogue(t.w);
      assert.equal(valueOf(rows, "looked-up"), "2 (counted just now)", "Scenes 4 and 5, opened within the Rolling window");
      assert.equal(valueOf(rows, "removed"), "None (just now)");
      assert.equal(valueOf(rows, "due"), "2 untouched Scenes at the next pass, after each recent Viewer's next visit");
      await visit(t.w);
      days(1);
      await runBackgroundWork(t.w, 400);
      assert.deepEqual(t.held(), [1, 2, 3, 4, 5].map(uuid));
      rows = await catalogue(t.w);
      assert.match(valueOf(rows, "removed")!, /^2 Scenes \(/);
      assert.equal(valueOf(rows, "due"), undefined, "none due");
    }),
  );

  it(
    "Due to leave counts only what the next pass removes: a Scene whose last day is tomorrow goes the pass after",
    withClock(T0, async () => {
      const t = await install();
      // Dated 29 days ago: within the 30 Recent days until tomorrow ends.
      await t.w.h.kinds.upsert(KIND, [{ id: uuid(8), title: "Harbour 8", level: "scene", released: Math.floor((T0 - 29 * DAY) / 1000), hints: { date: dateOf(T0 - 29 * DAY) } }, ...old().slice(0, 4)]);
      await runBackgroundWork(t.w, 400);
      assert.equal(valueOf(await catalogue(t.w), "due"), "4 untouched Scenes at the next pass, after each recent Viewer's next visit; 1 more later");
    }),
  );

  it(
    "a pass under way says how far it has read",
    withClock(T0, async () => {
      const t = await install();
      await t.w.h.kinds.upsert(KIND, old());
      const step = await removalTask.step(t.w.h, Date.now(), undefined);
      assert.equal(step.done, false);
      assert.equal(valueOf(await catalogue(t.w), "pass"), "Under way: 1,000 of about 1,503 read, none removed yet");
    }),
  );
});
