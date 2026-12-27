// What to import changed while a run reads StashDB, or between runs (#54, 2026-12-11). Pages already
// written have the old choice, so the run begins again with the new one, and at the end the Scenes of
// the days to import are held as chosen.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { askForImport } from "../src/catalogue/job.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FULL_PAGE_SIZE } from "../src/stashdb/sync.ts";
import { FakeStashDB, iso, MIN, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const DAY = 24 * 60 * MIN;
const N = FULL_PAGE_SIZE * 3;

/** Three pages of Scenes (two with A left out), every other one tagged A, released over 300 days. */
function library(): FakeStashDB {
  const db = new FakeStashDB();
  for (let i = 0; i < N; i++) {
    const tag = i % 2 === 0 ? "A" : "B";
    db.scenes.push({ ...FakeStashDB.scene(i, T0 - i * MIN), release_date: iso(T0 - (Math.floor(i / 15) + 1) * DAY).slice(0, 10), tags: [{ id: `t-${tag}`, name: tag }] } as StashScene);
  }
  return db;
}

async function setup(settings: Record<string, unknown>) {
  const host = new MemoryHost();
  host.secrets.set(API_KEY_SECRET, "key");
  (host as unknown as { settings: { get(): unknown } }).settings = { get: () => ({ recentDays: 365, ...settings }) };
  await askForImport(host);
  return host;
}

/** Runs the job to its end; `between(n)` runs after its n-th call (1-based), as an Owner's save would. */
async function run(host: MemoryHost, db: FakeStashDB, clock: { t: number }, between?: (n: number) => void) {
  for (let i = 1; i <= 500; i++) {
    const step = await catalogueStep(host, { stashdb: db, now: () => iso((clock.t += 1000)) });
    if (step.done || step.continueInMs === undefined) return;
    between?.(i);
  }
  throw new Error("did not finish");
}

const tagged = (host: MemoryHost, tag: string) => host.storedItems(KIND).filter((i) => Number(i.id.slice(1)) % 2 === (tag === "A" ? 0 : 1)).length;

describe("What to import changed during the import", () => {
  it("narrowed: begins again, and removes the Scenes its first page kept", async () => {
    const settings: Record<string, unknown> = {};
    const host = await setup(settings);
    const db = library();
    const clock = { t: T0 };
    await run(host, db, clock, (n) => n === 1 && (settings.excludeTags = ["A"]));
    assert.equal(tagged(host, "A"), 0);
    assert.equal(tagged(host, "B"), N / 2);
  });

  it("widened: begins again, and fetches the Scenes StashDB was told to leave out", async () => {
    const settings: Record<string, unknown> = { excludeTags: ["A"] };
    const host = await setup(settings);
    const db = library();
    const clock = { t: T0 };
    await run(host, db, clock, (n) => n === 1 && delete settings.excludeTags);
    assert.equal(host.storedItems(KIND).length, N);
  });

  it("changed and changed back: every Scene is held", async () => {
    const settings: Record<string, unknown> = {};
    const host = await setup(settings);
    const db = library();
    const clock = { t: T0 };
    await run(host, db, clock, (n) => {
      if (n === 1) settings.excludeTags = ["A"];
      if (n === 2) delete settings.excludeTags;
    });
    assert.equal(host.storedItems(KIND).length, N);
  });

  it("unchanged: the next sync walks only what changed", async () => {
    const host = await setup({ excludeTags: ["A"] });
    const db = library();
    const clock = { t: T0 };
    await run(host, db, clock);
    db.askedByDate = [];
    clock.t += 2 * 60 * MIN;
    await run(host, db, clock);
    assert.deepEqual(db.askedByDate, []);
  });
});

describe("What to import changed between runs", () => {
  it("narrowed: the next sync removes the Scenes StashDB is now told to leave out", async () => {
    const settings: Record<string, unknown> = {};
    const host = await setup(settings);
    const db = library();
    const clock = { t: T0 };
    await run(host, db, clock);
    assert.equal(tagged(host, "A"), N / 2);
    settings.excludeTags = ["A"];
    clock.t += 2 * 60 * MIN;
    await run(host, db, clock);
    assert.equal(tagged(host, "A"), 0);
    assert.equal(tagged(host, "B"), N / 2);
  });
});

describe("a listed Scene StashDB edits into a Tag left out", () => {
  it("is removed by the next hourly sync", async () => {
    const host = await setup({ excludeTags: ["A"] });
    const db = library();
    const clock = { t: T0 };
    await run(host, db, clock);
    assert.ok(host.storedItems(KIND).some((i) => i.id === "s1"));
    clock.t += 2 * 60 * MIN;
    const s1 = db.scenes.find((s) => s.id === "s1")!;
    s1.tags = [{ id: "t-A", name: "A" }];
    s1.updated = iso(clock.t);
    await run(host, db, clock);
    assert.equal(host.storedItems(KIND).some((i) => i.id === "s1"), false);
  });
});

describe("What to import changed during an hourly sync", () => {
  it("narrowed: begins again, and removes what is now left out", async () => {
    const settings: Record<string, unknown> = {};
    const host = await setup(settings);
    const db = library();
    const clock = { t: T0 };
    await run(host, db, clock);
    assert.equal(tagged(host, "A"), N / 2);

    // A sync: one Scene changed, and the choice narrowed while StashDB answers it.
    clock.t += 2 * 60 * MIN;
    db.scenes[1]!.updated = iso(clock.t);
    await run(host, db, clock, (n) => n === 1 && (settings.excludeTags = ["A"]));

    clock.t += 2 * 60 * MIN;
    await run(host, db, clock);
    assert.equal(tagged(host, "A"), 0);
    assert.equal(tagged(host, "B"), N / 2);
  });
});
