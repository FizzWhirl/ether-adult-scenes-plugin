// The catalogue job on the memory host: mapping real Scenes, the first import, resuming, a sync with deletions, merges and renames, and StashDB trouble.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it, mock } from "node:test";

import { filterKey, filtersOfKey, keepScene, keepsAllOf, NO_FILTERS, type CatalogueFilters } from "../src/catalogue/filters.ts";
import { fitSummary, ITEM_SHAPE, MAX_HINT_BYTES, MAX_SUMMARY_CHARS, utf8Length, performerPeople, releasedAt, sceneToItem } from "../src/catalogue/item.ts";
import { isItemRejection } from "../src/catalogue/write-scenes.ts";
import { askForImport, MAX_RETRIES, REQUEST_GAP_MS, UPSERT_BATCH, nextBatch, WRITE_TARGET_MS, STATE_KEY, type JobStep } from "../src/catalogue/job.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { readState } from "../src/catalogue/state.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { n } from "../src/numbers.ts";
import { catalogueTask } from "../src/catalogue/work-task.ts";
import { trendingIds } from "../src/catalogue/trending.ts";
import type { Host, KindItemInput } from "../src/host.ts";
import { handle, START_PATH } from "../src/plugin.ts";
import { RUN_NOW_JOB } from "../src/work/routes.ts";
import { WORK_SCHEDULE } from "../src/work/job.ts";
import { clipBytes, fitJobReply, JOB_TEXT_MAX_BYTES } from "../src/job-reply.ts";
import { StashDBError, type StashDB, type StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB, fakeWith, iso, MIN, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost, httpOf } from "../src/testing/memory-host.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { statusPage } from "../src/status/page.ts";
import { withClock } from "../src/testing/theporndb-install.ts";
import { arriveSlowly } from "../src/testing/slow-pages.ts";

const HOUR = 3_600_000;

const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
const realScenes = JSON.parse(
  await readFile(new URL("./fixtures/stashdb-2026-11-19/query-scenes-page.json", import.meta.url), "utf8"),
).data.queryScenes.scenes as StashScene[];

function hostWith(settings: Record<string, unknown> = {}): MemoryHost {
  const host = new MemoryHost();
  host.secrets.set(API_KEY_SECRET, "key");
  (host as unknown as { settings: { get(): unknown } }).settings = { get: () => ({ recentDays: 365, ...settings }) };
  void askForImport(host);
  return host;
}

/** `n` Scenes, 20 a day: s0 the newest. */
function newScenes(n: number): FakeStashDB {
  const db = fakeWith(n);
  db.scenes.forEach((s, i) => (s.release_date = iso(T0 - Math.floor(i / 20) * 86_400_000).slice(0, 10)));
  return db;
}

/** Run the job to the end, as Ether would, collecting every step. */
async function runJob(host: Host, db: StashDB, clock = { t: T0 }): Promise<JobStep[]> {
  const steps: JobStep[] = [];
  for (let i = 0; i < 10_000; i++) {
    const step = await catalogueStep(host, { stashdb: db, now: () => iso((clock.t += 1000)) });
    steps.push(step);
    if (step.done || step.continueInMs === undefined) return steps;
  }
  throw new Error("job did not finish");
}

describe("a StashDB Scene as an Ether item", () => {
  it("gives each Performer once, with the first of their StashDB images as a portrait", () => {
    const performer = (id: string, name: string, images?: { url: string }[]) => ({
      as: null,
      performer: { id, name, disambiguation: null, gender: null, deleted: false, merged_into_id: null, ...(images ? { images } : {}) },
    });
    const scene = {
      ...realScenes[0]!,
      performers: [
        performer("p1", "Nomi Carter", [{ url: "https://stashdb.org/images/a" }, { url: "https://stashdb.org/images/b" }]),
        performer("p2", "Anna", []),
        performer("p3", "Anna", [{ url: "https://stashdb.org/images/c" }]),
        performer("p4", "No Image"),
      ],
    } as StashScene;
    assert.deepEqual(performerPeople(scene), [
      { name: "Nomi Carter", thumb: "https://stashdb.org/images/a" },
      { name: "Anna", thumb: "https://stashdb.org/images/c" },
      { name: "No Image" },
    ]);
  });

  it("maps real Scenes: id, title, fields, poster link, date", () => {
    for (const scene of realScenes) {
      const item = sceneToItem(scene);
      assert.equal(item.id, scene.id);
      assert.match(item.id, /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/, "Ether's external-id rule");
      assert.equal(item.level, "scene");
      assert.equal(item.playable, true);
      assert.equal(item.title, scene.title);
      assert.equal(item.fields!.studio, scene.studio!.name);
      // A people field: names (these recorded responses predate portraits).
      assert.deepEqual(item.fields!.performers, scene.performers.map((p) => ({ name: p.performer.name })));
      assert.deepEqual(item.fields!.tags, [...new Set(scene.tags.map((t) => t.name))]);
      assert.equal(item.art![0]!.role, "poster");
      assert.equal(item.art![0]!.url, scene.images[0]!.url, "a link to StashDB's image, not a copy");
      assert.equal(item.year, Number(scene.release_date!.slice(0, 4)));
      assert.equal(item.etag, scene.updated);
      assert.equal("availability" in item.fields!, false, "Phase 2 owns availability");
    }
  });

  it("leaves out what a Scene does not have", () => {
    const bare = { ...realScenes[0]!, title: null, code: null, studio: null, duration: null, release_date: null, production_date: null, images: [], details: null };
    const item = sceneToItem(bare);
    assert.equal(item.title, "Untitled scene");
    assert.equal(item.fields!.studio, undefined);
    assert.equal(item.fields!.duration, undefined);
    assert.equal(item.art, undefined);
    assert.equal(item.year, undefined);
  });

  it("formats counts without relying on the locale (QuickJS ignores it)", () => {
    assert.equal(n(0), "0");
    assert.equal(n(999), "999");
    assert.equal(n(2000), "2,000");
    assert.equal(n(1130430), "1,130,430");
  });

  it("reads partial StashDB dates", () => {
    assert.equal(releasedAt("2023-10-01"), Date.UTC(2023, 9, 1) / 1000);
    assert.equal(releasedAt("2023-10"), Date.UTC(2023, 9, 1) / 1000);
    assert.equal(releasedAt("2023"), Date.UTC(2023, 0, 1) / 1000);
    assert.equal(releasedAt("soon"), undefined);
  });
});

describe("fields for the owner's library Rules", () => {
  it("adds performer genders and the network, from a recorded StashDB page, and no sites", () => {
    const [onlyAll, povr, reptyle] = realScenes as [StashScene, StashScene, StashScene];
    assert.deepEqual(sceneToItem(onlyAll).fields!.network, "Only All Sites");
    assert.equal(sceneToItem(povr).fields!.sites, undefined);
    const r = sceneToItem(reptyle).fields!;
    assert.deepEqual([...(r.genders as string[])].sort(), ["Female", "Male"]);
    assert.equal(r.sites, undefined, "no sites (item shape 9): Rules by Studio use `studio` and `network`");
  });

  it("declares every field a Rule can use as indexed", () => {
    const fields = manifest.ether.contributes.mediaKinds[0].fields as { key: string; indexed?: boolean }[];
    for (const key of ["studio", "performers", "tags", "duration", "genders", "network"]) {
      assert.equal(fields.find((f) => f.key === key)?.indexed, true, key);
    }
  });
});

describe("the first import", () => {
  it("does nothing without an API key, and says why", async () => {
    const host = new MemoryHost();
    const step = await catalogueStep(host);
    assert.equal(step.done, true);
    assert.match(step.progress, /API key/);
    assert.equal(host.calls.upserts, 0);
  });

  it("imports every Scene, in writes of UPSERT_BATCH, one StashDB request per call", async () => {
    const host = hostWith();
    const db = newScenes(4500);
    const steps = await runJob(host, db);
    assert.equal(host.storedItems(KIND).length, 4500);
    assert.equal(db.asked.length, 3, "pages of 1,500");
    assert.equal(steps.length, 3);
    assert.ok(steps.slice(0, -1).every((s) => s.continueInMs === REQUEST_GAP_MS));
    assert.match(steps[0]!.progress, /Importing StashDB's newest Scenes: 1,500 of 4,500 Scenes/);
    assert.match(steps.at(-1)!.progress, /Imported 4,500 Scenes/);
    assert.equal(host.calls.upserts, 4500 / UPSERT_BATCH, "1,500 per page in writes of UPSERT_BATCH");

    const state = await readState(host);
    assert.equal(state.run, null);
    // The walk went newest released first, so the next sync walks from when the import began.
    assert.equal(state.scenesSince, state.editsSince, "the import's start");
    assert.ok(state.scenesSince! > iso(T0));
    assert.deepEqual(db.askedByDate.map(([page]) => page), [1, 2, 3], "by release date");
    assert.ok(state.editsSince, "edits are followed from when the import began");
  });

  it("resumes where it stopped, from plugin storage", async () => {
    const host = hostWith();
    const db = newScenes(4500);
    // One call, then the job ends (deadline, restart or cancel).
    await catalogueStep(host, { stashdb: db });
    assert.equal(host.storedItems(KIND).length, 1500);
    db.asked = [];
    await runJob(host, db);
    assert.equal(host.storedItems(KIND).length, 4500);
    assert.deepEqual(db.asked.map(([page]) => page), [2, 3], "no page fetched twice");
  });
});

describe("a write Ether refuses", () => {
  it("is tried again from the same page after a pause, counting every Scene once", async () => {
    // 2026-11-24, on PostgreSQL: about once an hour a write failed, the job ended with HTTP 500 and
    // waited for the next hourly sync.
    const host = hostWith();
    const db = newScenes(4500);
    const kinds = host.kinds as unknown as { upsert: (kind: string, items: unknown[]) => unknown };
    const upsert = kinds.upsert.bind(host.kinds);
    let calls = 0;
    kinds.upsert = (kind, items) => {
      if (++calls === 2) throw new Error("plugins: kinds.upsert: canceling statement due to lock timeout");
      return upsert(kind, items);
    };
    const steps = await runJob(host, db);
    const refused = steps.find((s) => /Ether refused a write/.test(s.progress));
    assert.match(refused!.progress, /trying again in 15 s \(plugins: kinds.upsert: canceling statement due to lock timeout\)/);
    assert.equal(refused!.continueInMs, 15_000);
    assert.match(steps.at(-1)!.progress, /Imported 4,500 Scenes/);
    assert.equal(host.storedItems(KIND).length, 4500);
    const state = await readState(host);
    assert.equal(state.lastError, null, "cleared once StashDB and Ether answered again");
  });
});

describe("a write that runs out of time", () => {
  it("is tried again smaller, so one slow batch does not hold the build", async () => {
    // 2026-11-24, on PostgreSQL: the same 100 items exceeded Ether's 30 s host-call deadline 44
    // times in a row, each retry resending them unchanged.
    const host = hostWith();
    const db = newScenes(300);
    const kinds = host.kinds as unknown as { upsert: (kind: string, items: unknown[]) => unknown };
    const upsert = kinds.upsert.bind(host.kinds);
    const sizes: number[] = [];
    kinds.upsert = (kind, items) => {
      sizes.push(items.length);
      if (items.length > 25) throw new Error('__ETHER_FAULT__{"code":"timeout","message":"host call kinds.upsert exceeded its 30 s deadline"}');
      return upsert(kind, items);
    };
    const steps = await runJob(host, db);
    assert.match(steps.at(-1)!.progress, /Imported 300 Scenes/);
    assert.equal(host.storedItems(KIND).length, 300);
    assert.deepEqual(sizes.slice(0, 2), [100, 25], "a quarter of the batch after the timeout");
  });
});

describe("a Scene Ether cannot write in time even alone", () => {
  it("is skipped and its id kept, so the walk goes on", async () => {
    const host = hostWith();
    const db = newScenes(300);
    const kinds = host.kinds as unknown as { upsert: (kind: string, items: { id: string }[]) => unknown };
    const upsert = kinds.upsert.bind(host.kinds);
    const slow = db.scenes[7]!.id;
    kinds.upsert = (kind, items) => {
      if (items.some((i) => i.id === slow)) throw new Error('__ETHER_FAULT__{"code":"timeout","message":"host call kinds.upsert exceeded its 30 s deadline"}');
      return upsert(kind, items);
    };
    const steps = await runJob(host, db);
    assert.match(steps.at(-1)!.progress, /Imported 300 Scenes/);
    assert.equal(host.storedItems(KIND).length, 299);
    assert.equal(host.storedItems(KIND).some((i) => i.id === slow), false);
  });
});

describe("rewriting every Scene when the item fields change", () => {
  it("reads the days to import again, once, then syncs as usual", async () => {
    const host = hostWith();
    const db = newScenes(300);
    const clock = { t: T0 };
    await runJob(host, db, clock);
    // As an install from before ITEM_SHAPE 2 left it.
    const state = JSON.parse((await host.kv.get(STATE_KEY))!);
    delete state.itemShape;
    await host.kv.put(STATE_KEY, JSON.stringify(state));
    db.asked = [];
    const steps = await runJob(host, db, clock);
    assert.match(steps.at(-1)!.progress ?? "", /Synced StashDB: 300 Scenes updated/, "every kept Scene rewritten, not only changed ones");
    assert.equal(db.asked.filter(([page]) => page === 1).length >= 1, true, "walked from the start");
    assert.equal(JSON.parse((await host.kv.get(STATE_KEY))!).itemShape, ITEM_SHAPE);
    assert.equal(host.storedItems(KIND).length, 300);
    db.asked = [];
    const next = await runJob(host, db, clock);
    const updated = Number(/Synced StashDB: (\d+) Scenes updated/.exec(next.at(-1)!.progress ?? "")?.[1]);
    assert.ok(updated < 300, `only once: the next run is a normal sync (${updated} recent Scenes)`);
  });
});

describe("a new item shape while a rewrite is under way", () => {
  /** An install mid-way through a full rewrite with the previous item shape. */
  async function midRewrite() {
    const host = hostWith();
    const db = newScenes(4500);
    const clock = { t: T0 };
    await runJob(host, db, clock);
    const state = JSON.parse((await host.kv.get(STATE_KEY))!);
    state.itemShape = 2;
    await host.kv.put(STATE_KEY, JSON.stringify(state));
    // Two of three pages rewritten, by a run writing the previous shape.
    await catalogueStep(host, { stashdb: db, now: () => iso((clock.t += 1000)) });
    await catalogueStep(host, { stashdb: db, now: () => iso((clock.t += 1000)) });
    const mid = JSON.parse((await host.kv.get(STATE_KEY))!);
    assert.equal(mid.run.full, true);
    assert.equal(mid.run.cursor.offset, 3000);
    mid.run.shape = ITEM_SHAPE - 1;
    await host.kv.put(STATE_KEY, JSON.stringify(mid));
    return { host, db, clock };
  }

  it("walks every Scene again from the start, once, and loses none", async () => {
    const { host, db, clock } = await midRewrite();
    const written = new Set<string>();
    const kinds = host.kinds!;
    const upsert = kinds.upsert.bind(kinds);
    (host as unknown as { kinds: unknown }).kinds = { ...kinds, upsert: (kind: string, items: KindItemInput[]) => (items.forEach((i) => written.add(i.id)), upsert(kind, items)) };
    db.asked = [];
    const steps = await runJob(host, db, clock);
    assert.deepEqual(db.asked.slice(0, 3).map(([page]) => page), [1, 2, 3], "from page 1, not page 3");
    assert.match(steps[0]!.progress, /Reading StashDB's days to import again: 1,500 of 4,500/);
    assert.equal(written.size, 4500, "every Scene written with the new shape");
    assert.equal(JSON.parse((await host.kv.get(STATE_KEY))!).itemShape, ITEM_SHAPE);
    db.asked = [];
    const next = await runJob(host, db, clock);
    assert.ok(Number(/(\d+) Scenes updated/.exec(next.at(-1)!.progress)?.[1]) < 4500, "the next run is a normal sync");
  });

});

describe("StashDB's trending Scenes", () => {
  class TrendingDB extends FakeStashDB {
    trendingAsked = 0;
    failTrending = false;
    async trending(limit: number) {
      this.trendingAsked++;
      if (this.failTrending) throw new StashDBError("unreachable", "down");
      return this.scenes.slice(0, Math.min(limit, 3));
    }
  }
  const trendingDB = () => {
    const db = new TrendingDB();
    db.scenes = newScenes(10).scenes;
    return db;
  };

  it("are fetched once a day in a call of their own, and kept in order", async () => {
    const host = hostWith();
    const db = trendingDB();
    const clock = { t: T0 };
    const steps = await runJob(host, db, clock);
    assert.match(steps[0]!.progress, /Fetched StashDB's 3 trending Scenes/);
    assert.equal(steps[0]!.continueInMs, REQUEST_GAP_MS);
    assert.match(steps.at(-1)!.progress, /Imported 10 Scenes/);
    assert.deepEqual(await trendingIds(host, ["stashdb"]), ["s0", "s1", "s2"]);
    await runJob(host, db, clock);
    assert.equal(db.trendingAsked, 1, "not again the same day");
    clock.t += 25 * 3600_000;
    restartInstanceForTest(host);
    await runJob(host, db, clock);
    assert.equal(db.trendingAsked, 2, "again a day later");
  });

  it("never stop the catalogue when StashDB fails them, and are tried again within the hour", async () => {
    const host = hostWith();
    const db = trendingDB();
    db.failTrending = true;
    const clock = { t: T0 };
    const steps = await runJob(host, db, clock);
    assert.match(steps[0]!.progress, /could not be fetched/);
    assert.match(steps.at(-1)!.progress, /Imported 10 Scenes/);
    assert.equal(db.trendingAsked, 1);
    await runJob(host, db, clock);
    assert.equal(db.trendingAsked, 1, "not every call");
  });
});

describe("Scenes Ether would refuse", () => {
  it("trims the hints of a Scene with a huge cast to fit under 16 KiB, keeping every Performer in the field", () => {
    const db = newScenes(1);
    db.scenes[0]!.performers = Array.from({ length: 105 }, (_, i) => ({
      as: null,
      performer: {
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, name: `Performer Number ${i}`, disambiguation: null,
        gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [`Alias One ${i}`, `Alias Two ${i}`],
        images: [{ url: `https://stashdb.org/images/00000000-0000-4000-8000-${String(i).padStart(12, "0")}` }],
      },
    }));
    const item = sceneToItem(db.scenes[0]!);
    assert.ok(utf8Length(JSON.stringify(item.hints)) <= MAX_HINT_BYTES);
    assert.equal((item.fields!.performers as unknown[]).length, 105);
    const small = sceneToItem(realScenes[0]!);
    assert.deepEqual((small.hints as { performerNames: string[] }).performerNames.length > 0, true, "ordinary Scenes are untouched");
  });

  it("names no more of a cast than Ether takes in a field, and says how many there are", () => {
    const db = newScenes(1);
    const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    db.scenes[0]!.performers = Array.from({ length: 300 }, (_, i) => ({ as: null, performer: { id: id(i), name: `Performer Number ${i}`, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], images: [] } }));
    const fields = sceneToItem(db.scenes[0]!).fields as Record<string, { name: string }[]>;
    assert.deepEqual(["performers", "featured", "performerIds"].map((key) => fields[key]!.length), [256, 256, 256]);
    assert.deepEqual([fields.performers![255]!.name, fields.performerIds![255], fields.performerCount], ["Performer Number 255", id(255), 300]);
  });

  it("cuts a summary over Ether's 20,000 characters, and leaves others alone", () => {
    const long = "word ".repeat(6000).trim();
    const cut = fitSummary(long);
    assert.ok([...cut].length <= MAX_SUMMARY_CHARS);
    assert.ok(cut.endsWith("word…"));
    assert.equal(fitSummary("short"), "short");
  });

  it("skips an item Ether refuses instead of stopping the import", async () => {
    const host = hostWith();
    const db = newScenes(50);
    const kinds = host.kinds!;
    const upsert = kinds.upsert.bind(kinds);
    (host as unknown as { kinds: unknown }).kinds = {
      ...kinds,
      upsert: (kind: string, items: KindItemInput[]) => {
        if (items.some((i) => i.id === "s7")) throw new Error('plugins: kind item "s7": hints are larger than 16 KiB');
        return upsert(kind, items);
      },
    };
    const steps = await runJob(host, db);
    assert.match(steps.at(-1)!.progress ?? "", /Imported/);
    assert.equal(host.storedItems(KIND).length, 49);
  });

  it("recognises the refusal when Ether wraps it as JSON", () => {
    const wrapped = `__ETHER_FAULT__${JSON.stringify({ code: "x", message: 'plugins: kind item "s7": summary is longer than 20000 characters' })}`;
    assert.ok(isItemRejection(new Error(wrapped)));
    assert.ok(!isItemRejection(new Error("StashDB answered HTTP 502")));
    // A field with more than it may have, as Ether v0.4.2 names it (seen 2026-12-28).
    const field = `__ETHER_FAULT__${JSON.stringify({ code: "host_error", message: 'pluginitems: invalid item: item "s7" field "featured": people array has more than 256 entries' })}`;
    assert.ok(isItemRejection(new Error(field)));
    // A database error inside one item's write, as Ether names it since #768.
    const pg = '__ETHER_FAULT__{"code":"host_error","message":"pluginitems: kind item \\"s7\\": ERROR: value too long (SQLSTATE 22001)"}';
    assert.ok(isItemRejection(new Error(pg)));
  });
});

describe("the owner's gender filters", () => {
  const performer = (id: string, gender: string | null) => ({
    as: null,
    performer: { id, name: `P ${id}`, disambiguation: null, gender, deleted: false, merged_into_id: null },
  });
  const cast = (db: FakeStashDB, i: number, genders: (string | null)[]) => {
    db.scenes[i]!.performers = genders.map((g, j) => performer(`${i}-${j}`, g));
  };
  /** Scenes 0–4: woman and man; woman alone; trans woman and man; men only; nobody listed. */
  function castOf(db: FakeStashDB) {
    cast(db, 0, ["FEMALE", "MALE"]);
    cast(db, 1, ["FEMALE"]);
    cast(db, 2, ["TRANSGENDER_FEMALE", "MALE"]);
    cast(db, 3, ["MALE", "MALE"]);
    cast(db, 4, []);
  }
  const ids = (host: MemoryHost) => host.storedItems(KIND).map((i) => i.id).sort();

  it("keeps Scenes with a woman, never a trans performer, and none with no gender listed", () => {
    const f = { keep: ["FEMALE"], drop: ["TRANSGENDER_FEMALE", "TRANSGENDER_MALE"], list: [] };
    const db = newScenes(5);
    castOf(db);
    assert.deepEqual(db.scenes.map((sc) => keepScene(sc, f)), [true, true, false, false, false]);
    assert.ok(db.scenes.every((sc) => keepScene(sc, NO_FILTERS)), "no filters: everything");
  });

  it("imports only matching Scenes, and a later change removes those that stop matching", async () => {
    const settings: Record<string, unknown> = { genderTransFemale: "excluded" };
    const host = hostWith(settings);
    const db = newScenes(5);
    castOf(db);
    const clock = { t: T0 };
    await runJob(host, db, clock);
    assert.deepEqual(ids(host), ["s0", "s1", "s3"]);
    settings.genderFemale = "required";
    const steps = await runJob(host, db, clock);
    assert.deepEqual(ids(host), ["s0", "s1"], "the men-only Scene is removed on the next run");
    assert.match(steps.at(-1)!.progress ?? "", /Synced StashDB/);
  });

  it("adds Scenes when the filters loosen, and removes them when they tighten", async () => {
    const settings: Record<string, unknown> = { genderFemale: "required", genderTransFemale: "excluded", genderMale: "excluded" };
    const host = hostWith(settings);
    const db = newScenes(5);
    castOf(db);
    const clock = { t: T0 };
    await runJob(host, db, clock);
    assert.deepEqual(ids(host), ["s1"]);
    settings.genderMale = "allowed"; // looser: s0 comes in
    await runJob(host, db, clock);
    assert.deepEqual(ids(host), ["s0", "s1"]);
    settings.genderMale = "excluded"; // tighter again: s0 must go
    await runJob(host, db, clock);
    assert.deepEqual(ids(host), ["s1"]);
  });

  it("knows which filter changes can leave a Scene that must go", () => {
    const f = (keep: string[], drop: string[]): CatalogueFilters => ({ keep, drop, list: [] });
    const t = (before: CatalogueFilters, now: CatalogueFilters) => keepsAllOf(before, now);
    assert.ok(t(f(["FEMALE"], ["MALE", "INTERSEX"]), f(["FEMALE"], ["MALE"])), "dropping fewer");
    assert.ok(t(f(["FEMALE"], []), f(["FEMALE", "NON_BINARY"], [])), "keeping more");
    assert.ok(t(f(["FEMALE"], []), NO_FILTERS), "no filters now");
    assert.ok(!t(NO_FILTERS, f([], ["MALE"])), "no filters before");
    assert.ok(!t(f(["FEMALE"], []), f(["FEMALE"], ["MALE"])), "dropping more");
    assert.ok(!t(f(["FEMALE", "MALE"], []), f(["FEMALE"], [])), "keeping fewer");
    assert.ok(!t(f([], ["MALE"]), f(["FEMALE"], ["MALE"])), "a keep rule added");
    const k = f(["FEMALE"], ["TRANSGENDER_FEMALE", "TRANSGENDER_MALE"]);
    assert.deepEqual(filtersOfKey(filterKey(k)), k);
    assert.deepEqual(filtersOfKey(""), NO_FILTERS);
  });

  it("leaves hidden genders out of the Performers tab's field, but not out of the Scene", () => {
    const db = newScenes(1);
    cast(db, 0, ["FEMALE", "MALE"]);
    const item = sceneToItem(db.scenes[0]!, false, { keep: [], drop: [], list: ["FEMALE"] });
    assert.deepEqual((item.fields!.featured as { name: string }[]).map((p) => p.name), ["P 0-0"]);
    assert.deepEqual((item.fields!.performers as { name: string }[]).map((p) => p.name), ["P 0-0", "P 0-1"]);
  });
});

describe("a sync after the import", () => {
  async function imported() {
    const host = hostWith();
    const db = newScenes(300);
    db.scenes.forEach((s, i) => {
      if (i % 10 === 0) s.tags = [{ id: "tag-1", name: "Old name" }];
    });
    const clock = { t: T0 };
    await runJob(host, db, clock);
    return { host, db, clock };
  }

  it("updates changed Scenes, removes deleted ones and re-fetches renamed Tags' Scenes", async () => {
    const { host, db, clock } = await imported();
    const after = clock.t + 60 * MIN;

    // A Scene changed, one was deleted, and Tag "tag-1" was renamed without touching its Scenes.
    db.scenes[5]!.title = "Better title";
    db.scenes[5]!.updated = iso(after);
    db.scenes = db.scenes.filter((s) => s.id !== "s7");
    db.editsBy["scene-destroys"] = [{ id: "e1", operation: "DESTROY", closed: iso(after), target: { id: "s7" }, merge_sources: [] }];
    db.scenes.forEach((s) => s.tags.forEach((t) => (t.name = "New name")));
    db.editsBy["tag-renames"] = [{ id: "e2", operation: "MODIFY", closed: iso(after), target: { id: "tag-1" }, merge_sources: [], details: { name: "New name" } }];

    db.asked = [];
    clock.t = after + 10 * MIN;
    const steps = await runJob(host, db, clock);
    const items = new Map(host.storedItems(KIND).map((i) => [i.id, i]));
    assert.equal(items.get("s5")!.title, "Better title");
    assert.equal(items.has("s7"), false);
    assert.deepEqual(items.get("s290")!.fields!.tags, ["New name"], "a Scene untouched since the import is re-fetched");
    assert.equal(items.size, 299);
    assert.match(steps.at(-1)!.progress, /Synced StashDB/);
    // The changed Scenes, the edits and one batched re-fetch, each one request.
    assert.equal(steps.length, 3);
    const state = await readState(host);
    assert.equal(state.scenesSince, iso(after));
  });

  it("re-fetches the surviving Tag after a merge, once even if several edits name it", async () => {
    const { host, db, clock } = await imported();
    const after = clock.t + 60 * MIN;
    const merge = (id: string) => ({ id, operation: "MERGE" as const, closed: iso(after), target: { id: "tag-1" }, merge_sources: [{ id: `old-${id}` }] });
    db.editsBy["tag-merges"] = [merge("m1"), merge("m2")];
    db.asked = [];
    clock.t = after + MIN;
    await runJob(host, db, clock);
    const refetchPages = db.asked.length - 2;
    assert.equal(refetchPages, 1);
  });
});

describe("StashDB trouble", () => {
  class Down implements StashDB {
    calls = 0;
    readonly failure: "unreachable" | "key_rejected" | "bad_response";
    readonly message: string | undefined;
    constructor(failure: "unreachable" | "key_rejected" | "bad_response", message?: string) {
      this.failure = failure;
      this.message = message;
    }
    async check(): Promise<never> {
      throw new StashDBError(this.failure, "down");
    }
    async scenesByUpdated(): Promise<never> {
      this.calls++;
      throw new StashDBError(this.failure, this.message ?? (this.failure === "unreachable" ? "connect timeout" : "StashDB rejected the API key"));
    }
    async scenesByDate(): Promise<never> {
      return this.scenesByUpdated();
    }
    async rowsByDate(): Promise<never> {
      return this.scenesByUpdated();
    }
    async scenesByCreated(): Promise<never> {
      throw new StashDBError(this.failure, "down");
    }
    async edits(): Promise<never> {
      throw new StashDBError(this.failure, "down");
    }
    async names(): Promise<never> {
      throw new StashDBError(this.failure, "down");
    }
    async scene(): Promise<never> {
      throw new StashDBError(this.failure, "down");
    }
    performers = this.scene;
    studios = this.scene;
    studioImages = this.scene;
    studiosNamed = this.scene;
    tagsNamed = this.scene;
    performersListed = this.scene;
    scenesByFingerprints = this.scene;
    searchScenes = this.scene;
    tags = this.scene;
    performer = this.scene;
    studio = this.scene;
    tag = this.scene;
  }

  it("retries an unreachable StashDB with growing pauses, then stops without failing", async () => {
    const host = hostWith();
    const db = new Down("unreachable");
    const steps = await runJob(host, db);
    const waits = steps.flatMap((s) => (s.continueInMs ? [s.continueInMs] : []));
    assert.deepEqual(waits, [15_000, 30_000, 60_000, 120_000, 240_000].slice(0, MAX_RETRIES));
    assert.equal(steps.at(-1)!.done, true);
    assert.match(steps.at(-1)!.progress, /next scheduled sync/);
    const state = await readState(host);
    assert.ok(state.run, "the run is kept for the schedule");
    assert.equal(state.lastError!.failure, "unreachable");
  });

  it("asks for smaller pages when they arrive too late, soon, and says so on Status", withClock(T0, async () => {
    const host = hostWith();
    const db = newScenes(400);
    arriveSlowly(db, 100);
    // 400 of its 1,500 there are: late at 750 too, and at 375.
    for (const size of [750, 375, 188]) {
      assert.deepEqual(await catalogueStep(host, { stashdb: db }), { progress: `StashDB's answer did not arrive in time; asking for ${size} at a time`, continueInMs: REQUEST_GAP_MS });
    }
    const state = await readState(host);
    assert.equal(state.lastError, null, "no failure: it goes on");
    const { data } = await statusPage(host, Date.now());
    assert.match(data.catalogue.find((r) => r.key === "next")!.value, /The run in progress continues first\. StashDB's answers arrive slowly, so it is asked for fewer Scenes at a time$/);
    const steps = await runJob(host, db);
    assert.match(steps.at(-1)!.progress, /^Imported 400 Scenes/);
    assert.deepEqual(db.askedByDate, [[1, 1500], [1, 750], [1, 375], [1, 188], [2, 188], [3, 188]]);
    assert.equal(host.storedItems(KIND).length, 400);
  }));

  it("begins each walk of a sync at the size the one before came to", withClock(T0, async () => {
    const host = hostWith();
    const db = newScenes(400);
    await runJob(host, db);
    db.scenes.forEach((s, i) => (s.updated = iso(T0 + HOUR + i)));
    arriveSlowly(db, 100);
    db.asked.length = 0;
    mock.timers.setTime(T0 + 2 * HOUR);
    await runJob(host, db, { t: T0 + 2 * HOUR });
    const sizes = db.asked.map(([, size]) => size);
    assert.deepEqual(sizes, [500, 250, 250, 250], "two pages of Scenes, then the edits");
  }));

  it("keeps every job answer within Ether's 1,024-byte progress limit, however long StashDB's error", async () => {
    // Seen 2026-11-22: Ether ended the full rewrite at 943,635 Scenes with "job progress exceeds 1024 bytes".
    const host = hostWith();
    const db = new Down("bad_response", `HTTP 502: ${"<html>gateway é 😀 ".repeat(200)}`);
    const steps = (await runJob(host, db)).map(fitJobReply);
    for (const s of steps) assert.ok(utf8Length(s.progress) <= JOB_TEXT_MAX_BYTES, `progress is ${utf8Length(s.progress)} bytes`);
    assert.match(steps[0]!.progress, /^StashDB answered badly; trying again in 15 s \(HTTP 502: .*…$/s);
    assert.equal(steps.at(-1)!.done, true);
  });

  it("retries a garbled answer the same way, since one bad page is usually passing", async () => {
    // Seen 2026-11-21: HTTP 200 with a body that is not JSON stopped the full import at 273,000.
    const host = hostWith();
    const db = new Down("bad_response");
    const steps = await runJob(host, db);
    assert.equal(db.calls, MAX_RETRIES + 1);
    assert.match(steps[0]!.progress, /StashDB answered badly; trying again in 15 s/);
    assert.equal(steps.at(-1)!.done, true);
    assert.ok((await readState(host)).run, "the run is kept for the schedule");
  });

  it("forgets the last failure once StashDB answers again, mid-run", async () => {
    const host = hostWith();
    const db = newScenes(4500);
    // The import walks newest released first.
    const real = db.scenesByDate.bind(db);
    let failed = false;
    db.scenesByDate = (async (...args: Parameters<typeof real>) => {
      if (!failed) {
        failed = true;
        throw new StashDBError("unreachable", "connect timeout");
      }
      return real(...args);
    }) as typeof db.scenesByDate;
    await catalogueStep(host, { stashdb: db, now: () => iso(T0) });
    assert.equal((await readState(host)).lastError!.failure, "unreachable");
    const step = await catalogueStep(host, { stashdb: db, now: () => iso(T0 + 1000) });
    assert.ok(!step.done, "the import carries on");
    assert.equal((await readState(host)).lastError, null);
  });

  it("stops at once on a rejected key, and says so", async () => {
    const host = hostWith();
    const db = new Down("key_rejected");
    const steps = await runJob(host, db);
    assert.equal(steps.length, 1);
    assert.match(steps[0]!.progress, /rejected the API key/);
    assert.equal(db.calls, 1);
  });

  describe("that does not answer for its edits, or for a re-fetch", () => {
    const merge = (closed: number) => ({ id: "m1", operation: "MERGE" as const, closed: iso(closed), target: { id: "tag-1" }, merge_sources: [{ id: "old" }] });
    /** An import done; then `fails` are not answered, a Tag was Merged into another, a Scene changed and one was deleted. */
    async function hourAfter(fails: { edits?: boolean; refetch?: boolean; all?: boolean }) {
      const host = hostWith();
      const db = newScenes(50);
      db.scenes[40]!.tags = [{ id: "tag-1", name: "Old name" }];
      const clock = { t: T0 };
      await runJob(host, db, clock);
      const at = clock.t + 30 * MIN;
      clock.t += 60 * MIN;
      db.editsBy["tag-merges"] = [merge(at)];
      db.editsBy["scene-destroys"] = [{ id: "e1", operation: "DESTROY", closed: iso(at), target: { id: "s7" }, merge_sources: [] }];
      db.scenes[40]!.tags = [{ id: "tag-1", name: "New name" }];
      db.scenes[5]!.title = "Better title";
      db.scenes[5]!.updated = iso(at);
      const late = () => new StashDBError("unreachable", "StashDB unreachable: host call timed out", undefined, 0, true);
      const [edits, updated, check] = [db.edits.bind(db), db.scenesByUpdated.bind(db), db.check.bind(db)];
      const asked = { edits: 0, refetch: 0, check: 0 };
      db.edits = async (...page) => {
        if (++asked.edits && (fails.edits || fails.all)) throw late();
        return edits(...page);
      };
      db.scenesByUpdated = async (page, size, filter) => {
        if (filter && ++asked.refetch && (fails.refetch || fails.all)) throw late();
        return updated(page, size, filter);
      };
      db.check = async () => {
        asked.check++;
        if (fails.all) throw late();
        return check();
      };
      const item = (id: string) => host.storedItems(KIND).find((i) => i.id === id);
      return { host, db, clock, fails, asked, item };
    }

    it("brings in the rest, leaves that to the next syncs, and loses none of it", async () => {
      const w = await hourAfter({ edits: true });
      const steps = await runJob(w.host, w.db, w.clock);
      assert.match(steps.at(-1)!.progress, /^Synced StashDB: .*; left to the next sync, as StashDB did not answer for them: deletions, merges and renames$/);
      assert.deepEqual([w.item("s5")!.title, w.item("s7")!.id, w.item("s40")!.fields!.tags], ["Better title", "s7", ["Old name"]]);
      const state = await readState(w.host);
      assert.deepEqual([state.run, state.lastError, state.lastFinished], [null, null, iso(w.clock.t)]);
      assert.equal(w.asked.check, 1);

      // The next is not held up: it is asked for once.
      Object.assign(w.asked, { edits: 0, check: 0 });
      w.clock.t += 60 * MIN;
      assert.ok((await runJob(w.host, w.db, w.clock)).every((s) => (s.continueInMs ?? 0) <= REQUEST_GAP_MS));
      assert.deepEqual([w.asked.edits, w.asked.check], [1, 1]);

      w.fails.edits = false;
      w.clock.t += 60 * MIN;
      const last = await runJob(w.host, w.db, w.clock);
      assert.doesNotMatch(last.at(-1)!.progress, /left/);
      assert.deepEqual([w.item("s7"), w.item("s40")!.fields!.tags], [undefined, ["New name"]], "deleted and Merged two syncs ago");
      assert.equal((await readState(w.host)).left, undefined);
    });

    it("does the same for the Scenes of what was Merged", async () => {
      const w = await hourAfter({ refetch: true });
      assert.match((await runJob(w.host, w.db, w.clock)).at(-1)!.progress, /did not answer for them: Scenes of what was merged or renamed$/);
      Object.assign(w.asked, { refetch: 0 });
      w.clock.t += 60 * MIN;
      await runJob(w.host, w.db, w.clock);
      assert.equal(w.asked.refetch, 1);
      w.fails.refetch = false;
      w.clock.t += 60 * MIN;
      await runJob(w.host, w.db, w.clock);
      assert.deepEqual([w.item("s40")!.fields!.tags, (await readState(w.host)).left], [["New name"], undefined]);
    });

    it("spends itself on one of several re-fetches, and the next sync begins with another", async () => {
      const w = await hourAfter({});
      const studio = (n: number) => ({ id: `r${n}`, operation: "MODIFY" as const, closed: iso(w.clock.t - 30 * MIN), target: { id: `studio-${n}` }, merge_sources: [], details: { name: "New" } });
      w.db.editsBy["tag-merges"] = [];
      w.db.editsBy["studio-renames"] = [1, 2, 3].map(studio);
      const updated = w.db.scenesByUpdated.bind(w.db);
      const asked: string[] = [];
      w.db.scenesByUpdated = async (page, size, filter) => {
        if (filter?.by !== "parentStudio") return updated(page, size, filter);
        asked.push(filter.id);
        if (filter.id === "studio-1") throw new StashDBError("unreachable", "StashDB unreachable: host call timed out", undefined, 0, true);
        return { count: 0, scenes: [] };
      };
      await runJob(w.host, w.db, w.clock);
      assert.deepEqual(new Set(asked), new Set(["studio-1"]));
      asked.length = 0;
      w.clock.t += 60 * MIN;
      await runJob(w.host, w.db, w.clock);
      assert.deepEqual(asked, ["studio-2", "studio-3", "studio-1"]);
      assert.deepEqual((await readState(w.host)).left, [{ refetch: { by: "parentStudio", id: "studio-1" } }]);
    });

    it("leaves the edits too when it is the Performers of a Merge it does not answer for, as they are written", async () => {
      const w = await hourAfter({});
      w.db.editsBy["performer-merges"] = [{ id: "p1", operation: "MERGE", closed: iso(w.clock.t - MIN), target: { id: "0193a6c2-0000-7000-8000-000000000001" }, merge_sources: [{ id: "0193a6c2-0000-7000-8000-000000000002" }] }];
      let asked = 0;
      Object.assign(w.db, { performersById: async () => { asked++; throw new StashDBError("unreachable", "StashDB unreachable: host call timed out", undefined, 0, true); } });
      const steps = await runJob(w.host, w.db, w.clock);
      assert.match(steps.at(-1)!.progress, /did not answer for them: deletions, merges and renames$/);
      assert.equal(asked, MAX_RETRIES + 1);
      Object.assign(w.db, { performersById: async () => [] });
      w.clock.t += 60 * MIN;
      await runJob(w.host, w.db, w.clock);
      assert.deepEqual([w.item("s7"), w.item("s40")!.fields!.tags], [undefined, ["New name"]]);
    });

    it("waits as before while StashDB answers nothing at all", async () => {
      const w = await hourAfter({ all: true });
      const steps = await runJob(w.host, w.db, w.clock);
      assert.match(steps.at(-1)!.progress, /next scheduled sync carries on from here/);
      const state = await readState(w.host);
      assert.deepEqual([state.run!.tasks[0], state.lastError!.failure, state.left], [{ walk: "edits" }, "unreachable", undefined]);
      w.fails.all = false;
      await runJob(w.host, w.db, w.clock);
      assert.deepEqual(w.item("s40")!.fields!.tags, ["New name"]);
    });
  });

  it("carries on from the same page once StashDB is back", async () => {
    const host = hostWith();
    const db = newScenes(4500);
    await catalogueStep(host, { stashdb: db });
    await catalogueStep(host, { stashdb: new Down("unreachable") });
    db.asked = [];
    await runJob(host, db);
    assert.equal(host.storedItems(KIND).length, 4500);
    assert.equal(db.asked[0]![0], 2);
  });
});

describe("routes", () => {
  it("the schedule starts the first build only once a key is saved and the owner asked for it", async () => {
    // Ether reads `{job}` from the body with a plain json.Unmarshal: it must leave as an object.
    const bare = await handle({ method: "POST", path: WORK_SCHEDULE }, new MemoryHost());
    assert.equal(typeof bare.body, "object");
    assert.deepEqual(bare.body, {});
    const host = new MemoryHost();
    host.secrets.set(API_KEY_SECRET, "key");
    // With the key saved, upkeep (New releases, the recheck) is wanted, but not the catalogue.
    assert.equal(await catalogueTask.wanted(host, Date.now()), null, "a saved key alone builds nothing: What to import comes first");
    const asked = await handle({ method: "POST", path: START_PATH }, host);
    assert.equal(typeof asked.body, "object");
    assert.deepEqual(asked.body, { job: RUN_NOW_JOB, label: "$t:jobRunNow", toast: { text: "StashDB sync runs next", kind: "info" }, refresh: true });
    assert.notEqual(await catalogueTask.wanted(host, Date.now()), null, "and the schedule carries on from then");
  });

  it("the schedule syncs a catalogue that is already built, with no button", async () => {
    const host = hostWith();
    await host.kv.put(STATE_KEY, JSON.stringify({ version: 1, scenesSince: null, editsSince: null, run: null, lastError: null, lastFinished: "2026-11-20T00:00:00Z" }));
    assert.notEqual(await catalogueTask.wanted(host, Date.now()), null);
  });

  it("the Test button reports a working key through the host's fetch", async () => {
    const host = hostWith();
    const sent: Record<string, string>[] = [];
    (host as unknown as { http: Host["http"] }).http = httpOf(
      (request) => {
        sent.push(request.headers ?? {});
        return { status: 200, headers: {}, body: JSON.stringify({ data: { version: { version: "v0.10.3" }, me: { name: "x", roles: ["READ"] } } }) };
      }
    );
    const res = await handle({ method: "POST", path: "/ether/test" }, host);
    const body = res.body as unknown as { ok: boolean; message: string };
    assert.equal(body.ok, true);
    // The message is the set-up checklist's verdict (test/test-verdict.test.ts).
    assert.match(body.message, /^Next is Choose what to import, in the plugin's setup, on its Overview tab\./);
    assert.equal(sent[0]!.ApiKey, "key");
  });

  it("the Test button fails, as a 200, on a rejected key", async () => {
    const host = hostWith();
    (host as unknown as { http: Host["http"] }).http = httpOf(() => ({ status: 401, headers: {}, body: "" }));
    const res = await handle({ method: "POST", path: "/ether/test" }, host);
    assert.equal(res.status, 200);
    assert.match((res.body as unknown as { message: string }).message, /rejected the API key/);
  });
});

describe("write size", () => {
  it("shrinks a write that held Ether's write slot too long, to about the target", () => {
    assert.equal(nextBatch(100, WRITE_TARGET_MS * 4), 25);
    assert.equal(nextBatch(100, 280_000), 1, "a cold 4 m 40 s write drops to one item");
    assert.equal(nextBatch(1, 60_000), 1);
  });
  it("grows back when writes are quick, up to UPSERT_BATCH", () => {
    assert.equal(nextBatch(1, 100), 2);
    assert.equal(nextBatch(40, 100), 50);
    assert.equal(nextBatch(UPSERT_BATCH, 10), UPSERT_BATCH);
  });
  it("keeps the size when a write is near the target", () => {
    assert.equal(nextBatch(60, WRITE_TARGET_MS), 60);
  });
});

describe("job answer limit", () => {
  it("cuts text to the byte limit without splitting a character, and leaves short text alone", () => {
    assert.equal(clipBytes("short"), "short");
    const exact = "a".repeat(JOB_TEXT_MAX_BYTES);
    assert.equal(clipBytes(exact), exact);
    for (const unit of ["a", "é", "€", "😀"]) {
      const cut = clipBytes(unit.repeat(2000));
      assert.ok(utf8Length(cut) <= JOB_TEXT_MAX_BYTES);
      assert.ok(cut.endsWith("…"));
      assert.ok(!cut.includes("�"));
      assert.equal([...cut.slice(0, -1)].every((ch) => ch === unit), true);
    }
    assert.deepEqual(fitJobReply({ progress: "ok", continueInMs: 1000 }), { progress: "ok", continueInMs: 1000 });
  });
});

describe("removals over Ether's 1,000-item limit", () => {
  it("are sent in batches Ether takes when a tighter filter leaves a whole page out", async () => {
    const settings: Record<string, unknown> = {};
    const host = hostWith(settings);
    const db = newScenes(2500);
    db.scenes.forEach((s, i) => (s.performers = [{ as: null, performer: { id: `p${i}`, name: `P ${i}`, disambiguation: null, gender: "MALE", deleted: false, merged_into_id: null } }]));
    const clock = { t: T0 };
    await runJob(host, db, clock);
    assert.equal(host.storedItems(KIND).length, 2500);
    settings.genderMale = "excluded";
    const steps = await runJob(host, db, clock);
    assert.match(steps.at(-1)!.progress, /Synced StashDB/);
    assert.equal(host.storedItems(KIND).length, 0);
  });
});
