// Scenes StashDB dates after today are kept back until their release date (`catalogue/upcoming.ts`),
// unless the Owner lists them ("List Scenes before their release date"); and the import
// goes newest released first (`stashdb/sync.ts`, `byDate`), 2026-12-11, both after how Ether keeps
// its own film catalogue.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { askForImport, type JobStep } from "../src/catalogue/job.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { readState } from "../src/catalogue/state.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { isUpcoming, SHOW_UPCOMING_SETTING, UPCOMING_KEYS } from "../src/catalogue/upcoming.ts";
import { createStashDB, StashDBError, type StashDB } from "../src/stashdb/client.ts";
import { FULL_PAGE_SIZE } from "../src/stashdb/sync.ts";
import { FakeStashDB, iso, MIN, stashdbFetch, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const DAY = 24 * 60 * MIN;
const day = (ms: number) => iso(ms).slice(0, 10);

async function hostWith(settings: Record<string, unknown> = {}): Promise<MemoryHost> {
  const host = new MemoryHost();
  host.secrets.set(API_KEY_SECRET, "key");
  (host as unknown as { settings: { get(): unknown } }).settings = { get: () => settings };
  await askForImport(host);
  return host;
}

async function runJob(host: MemoryHost, db: StashDB, clock: { t: number }): Promise<JobStep[]> {
  const steps: JobStep[] = [];
  for (let i = 0; i < 1_000; i++) {
    const step = await catalogueStep(host, { stashdb: db, now: () => iso((clock.t += 1000)) });
    steps.push(step);
    if (step.done || step.continueInMs === undefined) return steps;
  }
  throw new Error("job did not finish");
}

/** StashDB asked for many Scenes by id in one request, as the plugin's own client asks it. */
class StashDBById extends FakeStashDB {
  /** Every such request: its ids. */
  byIdAsked: string[][] = [];
  async scenesById(asked: string[]) {
    this.byIdAsked.push(asked);
    return createStashDB({ apiKey: "fake", fetch: stashdbFetch(this) }).scenesById!(asked);
  }
}

/** Released Scenes, plus one dated three days after T0. */
function library(): StashDBById {
  const db = new StashDBById();
  for (let i = 0; i < 5; i++) db.scenes.push({ ...FakeStashDB.scene(i, T0 - i * MIN), release_date: day(T0 - (i + 1) * DAY) });
  db.scenes.push({ ...FakeStashDB.scene(9, T0 - 10 * MIN), release_date: day(T0 + 3 * DAY) });
  return db;
}

const ids = (host: MemoryHost) => new Set(host.storedItems(KIND).map((i) => i.id));
const kept = (host: MemoryHost) => Object.keys(JSON.parse((host.kv.get(UPCOMING_KEYS.stashdb) as string | null) ?? "{}"));

describe("a Scene dated after today", () => {
  it("is after today by its date as written, a partial date included", () => {
    const today = "2026-12-11";
    assert.equal(isUpcoming({ release_date: "2026-12-12" }, today), true);
    assert.equal(isUpcoming({ release_date: "2026-12-11" }, today), false);
    assert.equal(isUpcoming({ release_date: "2027" }, today), true);
    assert.equal(isUpcoming({ release_date: "2026-12" }, today), false, "this month");
    assert.equal(isUpcoming({ release_date: "2026" }, today), false, "this year");
    assert.equal(isUpcoming({ release_date: null }, today), false, "undated");
  });

  it("is kept back by the import, and listed by the first sync on or after its date", async () => {
    const host = await hostWith();
    const db = library();
    const clock = { t: T0 };
    await runJob(host, db, clock);
    assert.equal(ids(host).has("s9"), false);
    assert.equal(ids(host).size, 5);
    assert.deepEqual(kept(host), ["s9"]);

    clock.t += DAY;
    await runJob(host, db, clock);
    assert.equal(ids(host).has("s9"), false, "a day later: still to come");

    clock.t += 2 * DAY;
    await runJob(host, db, clock);
    assert.equal(ids(host).has("s9"), true, "on its date");
    assert.deepEqual(kept(host), []);
    assert.equal(host.kv.get(UPCOMING_KEYS.stashdb), null, "nothing kept: no key");
  });

  it("is listed at once when the Owner lists Scenes before their release date", async () => {
    const host = await hostWith({ [SHOW_UPCOMING_SETTING]: true });
    await runJob(host, library(), { t: T0 });
    assert.equal(ids(host).has("s9"), true);
    assert.deepEqual(kept(host), []);
  });

  it("kept back, is listed by the next sync once the Owner turns the setting on", async () => {
    const settings: Record<string, unknown> = {};
    const host = await hostWith(settings);
    const db = library();
    const clock = { t: T0 };
    await runJob(host, db, clock);
    assert.equal(ids(host).has("s9"), false);
    settings[SHOW_UPCOMING_SETTING] = true;
    clock.t += 2 * 60 * MIN;
    await runJob(host, db, clock);
    assert.equal(ids(host).has("s9"), true);
  });

  it("is taken out of the library when an edit moves a listed Scene's date past today", async () => {
    const host = await hostWith();
    const db = library();
    const clock = { t: T0 };
    await runJob(host, db, clock);
    assert.equal(ids(host).has("s0"), true);
    clock.t += 2 * 60 * MIN;
    const s0 = db.scenes.find((s) => s.id === "s0")!;
    s0.release_date = day(clock.t + 5 * DAY);
    s0.updated = iso(clock.t);
    await runJob(host, db, clock);
    assert.equal(ids(host).has("s0"), false);
    assert.ok(kept(host).includes("s0"));
  });

  it("leaves the kept list when StashDB deletes it, and is never listed", async () => {
    const host = await hostWith();
    const db = library();
    const clock = { t: T0 };
    await runJob(host, db, clock);
    clock.t += 2 * 60 * MIN;
    // StashDB's deletion: the Scene leaves its lists, and the next sync's destroy walk names it.
    db.scenes = db.scenes.filter((s) => s.id !== "s9");
    db.editsBy["scene-destroys"] = [{ id: "e1", operation: "DESTROY", closed: iso(clock.t), target: { id: "s9" }, merge_sources: [] }];
    await runJob(host, db, clock);
    assert.deepEqual(kept(host), []);
    clock.t += 5 * DAY;
    await runJob(host, db, clock);
    assert.equal(ids(host).has("s9"), false);
  });
});

describe("a kept Scene whose date has come", () => {
  /** Ether refuses the next write, once (as on PostgreSQL about once an hour, 2026-11-24). */
  function refuseNextWrite(host: MemoryHost): void {
    const kinds = host.kinds as unknown as { upsert: (kind: string, items: unknown[]) => unknown };
    const upsert = kinds.upsert.bind(host.kinds);
    kinds.upsert = (kind, items) => {
      kinds.upsert = upsert;
      throw new Error("plugins: kinds.upsert: canceling statement due to lock timeout");
    };
  }

  it("is listed by the retry when Ether refuses the write that lists it", async () => {
    const host = await hostWith();
    const db = library();
    const clock = { t: T0 };
    await runJob(host, db, clock);
    assert.deepEqual(kept(host), ["s9"]);

    clock.t += 3 * DAY;
    refuseNextWrite(host);
    const steps = await runJob(host, db, clock);
    assert.ok(steps.some((s) => /Ether refused a write; trying again/.test(s.progress)), "the write was refused once");
    assert.equal(ids(host).has("s9"), true, "listed by the retry");
    assert.deepEqual(kept(host), []);
  });

  it("is written again, never lost, when the job stops after Ether took the write and before the kept list is stored", async () => {
    const host = await hostWith();
    const db = library();
    const clock = { t: T0 };
    await runJob(host, db, clock);

    clock.t += 3 * DAY;
    // The call ends at the store of the kept list (empty now, so its key is deleted), nothing saved after it.
    const kv = host.kv as unknown as { delete: (key: string) => unknown };
    const del = kv.delete.bind(host.kv);
    kv.delete = (key) => {
      if (key !== UPCOMING_KEYS.stashdb) return del(key);
      kv.delete = del;
      throw new Error("stopped here");
    };
    await assert.rejects(runJob(host, db, clock), /stopped here/);
    assert.equal(ids(host).has("s9"), true, "Ether took the write");
    assert.deepEqual(kept(host), ["s9"], "still kept: the call did not finish");

    await runJob(host, db, clock);
    assert.equal(host.storedItems(KIND).filter((i) => i.id === "s9").length, 1, "listed once");
    assert.equal(ids(host).size, 6);
    assert.deepEqual(kept(host), []);
  });

  for (const [what, message] of [
    ["Ether cannot write within its deadline, even alone", "plugins: kinds.upsert: context deadline exceeded"],
    ["Ether refuses as an item", 'pluginitems: kind item "s9": statement timeout'],
  ] as const) {
    it(`stays kept when it is the one Scene ${what}, tried once by the sync, and listed by the next`, async () => {
      const host = await hostWith();
      const db = library();
      const clock = { t: T0 };
      await runJob(host, db, clock);
      assert.deepEqual(kept(host), ["s9"]);

      clock.t += 3 * DAY;
      // Two pages of new Scenes, before s9 is asked for.
      for (let i = 0; i < FULL_PAGE_SIZE + 2; i++) db.scenes.push({ ...FakeStashDB.scene(100 + i, clock.t - i), release_date: day(T0) });
      // Ether fails every write that holds s9, and takes the others.
      const kinds = host.kinds as unknown as { upsert: (kind: string, items: { id: string }[]) => unknown };
      const upsert = kinds.upsert.bind(host.kinds);
      let tried = 0;
      kinds.upsert = (kind, items) => {
        if (items.some((item) => item.id === "s9")) {
          tried++;
          throw new Error(message);
        }
        return upsert(kind, items);
      };
      const steps = await runJob(host, db, clock);
      assert.equal(steps.at(-1)?.done, true, "the sync finished");
      assert.equal(ids(host).has(`s${100 + FULL_PAGE_SIZE + 1}`), true, "the second page is written");
      assert.ok(tried <= 2, `s9 tried ${tried} times: in one step only, as a batch then alone`);
      assert.equal(ids(host).has("s100"), true, "the page's other Scenes are written");
      assert.equal(ids(host).has("s9"), false);
      assert.deepEqual(kept(host), ["s9"], "still kept");

      kinds.upsert = upsert;
      clock.t += 2 * 60 * MIN;
      await runJob(host, db, clock);
      assert.equal(ids(host).has("s9"), true, "listed by the next sync");
      assert.deepEqual(kept(host), []);
    });
  }
});

describe("the source asked for the kept Scenes whose date has come", () => {
  const AHEAD = ["s20", "s21", "s22"];
  /** Three kept back, whose date has come since. */
  async function due() {
    const host = await hostWith();
    const db = library();
    for (const [i, id] of AHEAD.entries()) db.scenes.push({ ...FakeStashDB.scene(20 + i, T0 - DAY), id, release_date: day(T0 + 2 * DAY) });
    const clock = { t: T0 };
    await runJob(host, db, clock);
    clock.t += 2 * DAY;
    const listed = () => AHEAD.filter((id) => ids(host).has(id));
    assert.deepEqual([listed(), kept(host).sort()], [[], [...AHEAD, "s9"]]);
    const scene = (id: string) => db.scenes.find((s) => s.id === id)!;
    return { host, db, clock, listed, scene, sync: () => runJob(host, db, clock) };
  }

  it("keeps one whose date it has moved on, with its new date, until then", async () => {
    const { host, clock, listed, scene, sync } = await due();
    // As it is found on the day, its change not walked.
    scene("s21").release_date = day(clock.t + 4 * DAY);
    await sync();
    assert.deepEqual([listed(), kept(host).sort()], [["s20", "s22"], ["s21", "s9"]]);
    clock.t += 3 * DAY;
    await sync();
    assert.deepEqual(kept(host), ["s21"]);
    clock.t += DAY;
    await sync();
    assert.deepEqual([listed(), kept(host)], [AHEAD, []]);
  });

  it("asks again for one whose date it brought forward and Ether did not take", async () => {
    const { host, clock, scene, sync } = await due();
    await sync();
    clock.t += 60 * MIN;
    Object.assign(scene("s9"), { release_date: day(T0), updated: iso(clock.t) });
    const kinds = host.kinds as unknown as { upsert: (kind: string, items: { id: string }[]) => unknown };
    const upsert = kinds.upsert.bind(host.kinds);
    kinds.upsert = (kind, items) => {
      if (items.some((item) => item.id === "s9")) throw new Error('pluginitems: kind item "s9": statement timeout');
      return upsert(kind, items);
    };
    await sync();
    assert.deepEqual(JSON.parse(host.kv.get(UPCOMING_KEYS.stashdb) as string), { s9: { release_date: day(T0) } });
    kinds.upsert = upsert;
    // Changed long enough ago that no walk brings it.
    scene("s9").updated = iso(T0 - DAY);
    await sync();
    assert.deepEqual([ids(host).has("s9"), kept(host)], [true, []]);
  });

  it("neither lists nor keeps one it has deleted, or one left out for a Performer's age", async () => {
    const { host, listed, scene, sync } = await due();
    scene("s20").deleted = true;
    scene("s21").performers = [{ as: null, performer: { id: "p1", name: "Wren Alder", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: day(T0 - 17 * 365 * DAY) } }] as unknown as ReturnType<typeof scene>["performers"];
    await sync();
    assert.deepEqual([listed(), kept(host)], [["s22"], ["s9"]]);
  });

  it("loses nothing when it does not answer that day: they are listed by the sync it answers", async () => {
    const { host, db, clock, listed, sync } = await due();
    const answer = db.scenesById.bind(db);
    db.scenesById = async () => {
      throw new StashDBError("unreachable", "StashDB unreachable");
    };
    const steps = await sync();
    assert.match(steps.at(-1)!.progress, /^Stopped: StashDB unreachable/);
    assert.deepEqual([listed(), kept(host).sort()], [[], [...AHEAD, "s9"]]);
    db.scenesById = answer;
    clock.t += 60 * MIN;
    await sync();
    assert.deepEqual([listed(), kept(host)], [AHEAD, ["s9"]]);
  });

  it("lists the others when there is one it cannot answer, which stays kept", async () => {
    const { host, db, clock, listed, sync } = await due();
    const answer = db.scenesById.bind(db);
    db.scenesById = async (asked) => {
      if (asked.includes("s20")) throw new StashDBError("bad_response", "StashDB: internal system error");
      return answer(asked);
    };
    const steps = await sync();
    assert.match(steps.at(-1)!.progress, /^Synced StashDB/);
    assert.deepEqual([listed(), kept(host).sort()], [["s21", "s22"], ["s20", "s9"]]);
    db.scenesById = answer;
    clock.t += 60 * MIN;
    await sync();
    assert.deepEqual(listed(), AHEAD);
  });
});

describe("a thousand Scenes dated ahead", () => {
  const COUNT = 1_000;
  const uuid = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  /** Each some 5 KB as its source gives it, 30 a day from tomorrow on, and 200 released ones changed since; in pages of 500. */
  async function install(settings: Record<string, unknown> = {}) {
    const host = await hostWith(settings);
    const db = new StashDBById();
    db.cap = 500;
    const credits = Array.from({ length: 12 }, (_, i) => ({ as: null, performer: { id: uuid(9_000 + i), name: `Performer number ${i}`, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: "1990-02-03" } }));
    for (let i = 0; i < COUNT + 200; i++) {
      const ahead = i < COUNT ? 1 + Math.floor(i / 30) : -1 - (i % 20);
      db.scenes.push({ ...FakeStashDB.scene(i, T0 - DAY - ((i + 200) % (COUNT + 200)) * MIN), id: uuid(i), release_date: day(T0 + ahead * DAY), details: "What it is about. ".repeat(100), performers: credits } as unknown as (typeof db.scenes)[number]);
    }
    /** What a step read and wrote of the kept list, in bytes. */
    const bytes = { read: 0, written: 0 };
    const kv = host.kv as unknown as { get: (key: string) => string | null; put: (key: string, value: string) => unknown };
    const [get, put] = [kv.get.bind(host.kv), kv.put.bind(host.kv)];
    kv.get = (key) => {
      const value = get(key);
      if (key === UPCOMING_KEYS.stashdb) bytes.read += value?.length ?? 0;
      return value;
    };
    kv.put = (key, value) => {
      if (key === UPCOMING_KEYS.stashdb) bytes.written += value.length;
      return put(key, value);
    };
    const clock = { t: T0 };
    /** A whole run, and the bytes of each of its steps. */
    const run = async () => {
      const steps: (typeof bytes)[] = [];
      for (let done = false; !done; ) {
        Object.assign(bytes, { read: 0, written: 0 });
        done = (await catalogueStep(host, { stashdb: db, now: () => iso((clock.t += 1000)) })).done === true;
        steps.push({ ...bytes });
      }
      return steps;
    };
    return { host, db, clock, run, settings };
  }

  it("are a list under 100 KB, which a step that changes nothing of it does not write", async (t) => {
    const { host, clock, run } = await install();
    const most = (steps: { read: number; written: number }[]) => [Math.max(...steps.map((s) => s.read)), Math.max(...steps.map((s) => s.written))];
    const imported = most(await run());
    assert.equal(kept(host).length, COUNT);
    const size = (host.kv.get(UPCOMING_KEYS.stashdb) as string).length;
    clock.t += 60 * MIN;
    const quiet = most(await run());
    t.diagnostic(JSON.stringify({ size, imported, quiet }));
    assert.ok(size < 100_000, `${size} bytes`);
    assert.ok(imported.every((b) => b <= 2 * size), `${imported} bytes of a step of the import`);
    assert.deepEqual([quiet[0]! <= 2 * size, quiet[1]], [true, 0], `${quiet} bytes of a step of a quiet sync`);
  });

  it("are asked for by id once a day, in one request, when some are due and not before", async () => {
    const { host, db, clock, run } = await install();
    await run();
    clock.t += 60 * MIN;
    await run();
    assert.equal(db.byIdAsked.length, 0);
    clock.t += DAY;
    for (let i = 0; i < 3; i++) {
      await run();
      clock.t += 60 * MIN;
    }
    assert.deepEqual(db.byIdAsked.map((asked) => asked.length), [30]);
    assert.equal(ids(host).size, 230);
    assert.equal(kept(host).length, COUNT - 30);
  });

  it("are all handed over by one sync once the Owner lists them, a request of 40 a step", async () => {
    const { host, db, clock, run, settings } = await install();
    await run();
    settings[SHOW_UPCOMING_SETTING] = true;
    clock.t += 60 * MIN;
    await run();
    assert.equal(ids(host).size, COUNT + 200);
    assert.deepEqual(kept(host), []);
    assert.equal(db.byIdAsked.length, COUNT / 40);
  });
});

describe("the import", () => {
  it("goes newest released first, so its first page holds the newest Scenes", async () => {
    const host = await hostWith({ recentDays: 365 });
    const db = new FakeStashDB();
    const n = FULL_PAGE_SIZE * 2;
    // Updated order and release order disagree: the most recently edited are the oldest releases.
    for (let i = 0; i < n; i++) db.scenes.push({ ...FakeStashDB.scene(i, T0 - i * MIN), release_date: day(T0 - Math.ceil((n - i) / 10) * DAY) });
    await catalogueStep(host, { stashdb: db, now: () => iso(T0) });
    const first = ids(host);
    assert.equal(first.size, FULL_PAGE_SIZE);
    assert.ok(first.has(`s${n - 1}`) && !first.has("s0"), "the newest releases, not the latest edits");
    await runJob(host, db, { t: T0 + 1000 });
    assert.equal(ids(host).size, n);
    assert.equal((await readState(host)).scenesSince, iso(T0), "the next sync walks from when the import began");
  });
});
