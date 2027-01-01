// JAVStash's Scenes in the Scene index (docs/javstash/spec.md, "In the Scene index"): the walk, what follows it, and the
// lists, counts and searches answered from it. Driven as Ether drives the plugin, Background work a call at a time, over
// JAVStash's fake, which fails the test when a rule of JAVStash's is broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { DISK_FULL, KEPT_FOR_OTHERS } from "../src/catalogue/index-keeping.ts";
import { indexStep } from "../src/catalogue/index-task.ts";
import type { Host } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_GAP_MS } from "../src/javstash/client.ts";
import { javStashIndexTask } from "../src/javstash/index-task.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { START_PATH } from "../src/plugin.ts";
import { statusPage } from "../src/status/page.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB, iso } from "../src/testing/fake-stashdb.ts";
import { credit, DAY, HOUR, ids, javs, javStashInstall, list, maker, many, T0, tag, theirs, upTo, uuid } from "../src/testing/javstash-install.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { RUN_NOW_JOB } from "../src/work/routes.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

describe("JAVStash's walk into the Scene index", () => {
  it("reads every Scene, a few hundred at a time and none faster than JAVStash allows, and writes none to Ether", withClock(T0, async () => {
    const w = javStashInstall(many(1_420));
    await w.work();
    assert.equal((await w.rows()).javstash, 1_420);
    assert.deepEqual(w.held(), []);
    assert.ok(w.db.askedByDate.length <= 4 && w.db.askedByDate.every(([, size]) => size <= 500), JSON.stringify(w.db.askedByDate));
    w.at.forEach((ms, i) => i > 0 && assert.ok(ms - w.at[i - 1]! >= JAVSTASH_GAP_MS, `request ${i} came ${ms - w.at[i - 1]!} ms after the one before`));
    const shown = await list(w);
    assert.equal(shown.count, 1_420);
    assert.deepEqual(ids(shown), upTo(40), "the newest first, each fetched by its id");
    assert.deepEqual([shown.scenes[0]!.title, shown.scenes[0]!.code], ["Scene 1", "PIER-001"]);
  }));

  it("asks for smaller pages while one does not come in time or is too large, and leaves no Scene out", withClock(T0, async () => {
    const w = javStashInstall(many(1_420));
    const most = { late: 200, large: 450 };
    w.instead.answer = ({ body }) => {
      const size = (JSON.parse(String(body)) as { variables?: { input?: { per_page?: number } } }).variables?.input?.per_page ?? 0;
      if (size > most.large) throw new Error("plugins: response larger than 10485760 bytes");
      if (size > most.late) throw new Error("context deadline exceeded (Client.Timeout exceeded while awaiting headers)");
    };
    await w.work();
    assert.equal(await w.statusSays(), "All 1,420 JAVStash Scenes");
    assert.equal((await w.rows()).javstash, 1_420);
  }));

  it("writes no more to storage for a Scene than StashDB's walk does", withClock(T0, async () => {
    const written = async (walk: () => Promise<{ h: MemoryHost }>, of: MemoryHost) => {
      const put = of.cache.put.bind(of.cache);
      let bytes = 0;
      of.cache.put = async (...args: Parameters<typeof put>) => {
        const { bodyBase64 = "", body = "" } = args[2] as { bodyBase64?: string; body?: string };
        bytes += bodyBase64.length * 0.75 + body.length;
        return put(...args);
      };
      await walk();
      return bytes;
    };
    const scenes = many(9_000).map((s, i) => ({ ...s, title: `Title ${i} of many`, studio: maker(900 + (i % 40), `Maker ${i % 40}`), performers: [credit(700 + (i % 300), `Person ${i % 300}`)], tags: [tag(800 + (i % 50), `Tag ${i % 50}`)] }));
    const w = javStashInstall(scenes);
    const javstash = await written(async () => (await w.work(), w), w.h);
    const h = new MemoryHost({ sources: {} });
    h.secrets.set(API_KEY_SECRET, "key");
    const db = new FakeStashDB();
    db.scenes = scenes;
    const stashdb = await written(async () => {
      for (let done = false, now = T0; !done; now += 1000) done = (await indexStep(h, now, { stashdb: db })).done;
      return { h };
    }, h);
    assert.equal((await w.rows()).javstash, 9_000);
    assert.equal((await sceneIndex(h).status()).rows.stashdb, 9_000);
    assert.ok(javstash < stashdb * 1.1, `${javstash} beside ${stashdb}`);
  }));

  it("goes on after a restart from what it put last, and says on Status how far it is", withClock(T0, async () => {
    const w = javStashInstall(many(7_000));
    assert.equal(await w.statusSays(), "JAVStash: starts soon. Lists and their counts grow as it fills");
    await w.workUntil(async () => (await w.rows()).javstash > 0);
    const { javstash } = await w.rows();
    assert.ok(javstash > 2_000 && javstash < 3_000, String(javstash));
    assert.match((await w.statusSays())!, /^JAVStash: \d,\d{3} of 7,000 Scenes, \d,\d{3} to go\. Lists and their counts grow as it fills$/);
    assert.equal((await list(w)).count, javstash, "what is read is listed already");
    await w.workUntil(() => w.db.askedByDate.length > 7);
    restartInstanceForTest(w.h);
    const asked = w.db.askedByDate.length;
    await w.work();
    assert.ok(w.db.askedByDate.slice(asked).every(([page]) => page > 4), "not from the top");
    assert.equal((await w.rows()).javstash, 7_000);
    assert.equal(await w.statusSays(), "All 7,000 JAVStash Scenes");
    assert.equal((await list(w)).count, 7_000);
    assert.deepEqual(ids(await list(w, { page: 175 })), upTo(40, 6_961), "to the last page");
  }));

  it("goes on when each step lands on another of the plugin's instances", withClock(T0, async () => {
    const w = javStashInstall(many(9_000));
    const kinds = Array.from({ length: 3 }, () => Object.create(w.h.kinds!) as object);
    let turn = 0;
    const step = () => {
      const host = Object.create(w.h) as Host;
      Object.defineProperty(host, "kinds", { value: kinds[turn++ % kinds.length] });
      return javStashIndexTask.step(host, Date.now(), undefined);
    };
    for (let i = 0; i < 400 && (await w.rows()).javstash < 9_000; i++) mock.timers.setTime(Date.now() + Math.max(1000, (await step()).continueInMs ?? 0));
    assert.equal((await w.rows()).javstash, 9_000);
    assert.ok(w.at.length < 21 * 4, `${w.at.length} requests`);
  }));

  it("leaves the next turn to a Viewer", withClock(T0, async () => {
    const w = javStashInstall(many(30_000));
    await w.workUntil(() => w.db.askedByDate.length > 5);
    const { length } = w.at;
    const found = await list(w, { q: javs(1_500) });
    assert.deepEqual(ids(found), [javs(1_500)], "answered at once, not when the walk is done");
    assert.equal(w.at.length, length + 1);
    await w.work();
    assert.equal((await w.rows()).javstash, 30_000);
    for (let i = 50; i < w.at.length; i++) assert.ok(w.at[i]! - w.at[i - 50]! >= 57_000, "never more than JAVStash allows in a minute");
  }));

  it("rests as long as JAVStash says, and waits when it does not answer", withClock(T0, async () => {
    const w = javStashInstall(many(1_420));
    await w.workUntil(() => w.db.askedByDate.length > 0);
    w.instead.answer = () => ({ status: 429, headers: { "Retry-After": "600" }, body: "" });
    const { length } = w.at;
    await w.workUntil(() => w.at.length > length);
    const [rested] = w.at.slice(-1);
    assert.match((await w.statusSays())!, /JAVStash asked for a wait; it is asked again after$/);
    delete w.instead.answer;
    await w.workUntil(() => w.at.length > length + 1);
    assert.ok(w.at.at(-1)! - rested! >= 600_000);
    w.site.down = true;
    await w.workUntil(async () => /JAVStash did not answer/.test((await w.statusSays())!));
    w.site.down = false;
    await w.workUntil(async () => (await w.statusSays()) === "All 1,420 JAVStash Scenes");
  }));

  it("stops while JAVStash rejects the key, and goes on with one it takes", withClock(T0, async () => {
    const w = javStashInstall(many(300));
    w.instead.answer = () => ({ status: 401, headers: {}, body: "" });
    await w.workUntil(async () => (await w.statusSays()) === "JAVStash: not started. JAVStash rejected the API key");
    delete w.instead.answer;
    await w.workUntil(async () => (await w.statusSays()) === "All 300 JAVStash Scenes");
  }));

  it("stops at the index's share of storage, and goes on when there is room", withClock(T0, async () => {
    const w = javStashInstall(many(300));
    const quota = w.h.durableQuotaBytes;
    w.h.durableQuotaBytes = KEPT_FOR_OTHERS;
    await w.work();
    assert.deepEqual([w.db.askedByDate.length, (await w.rows()).javstash], [0, 0]);
    assert.match((await w.statusSays())!, /^JAVStash: not started\. Ether's storage for the plugin has no room for more/);
    w.h.durableQuotaBytes = quota;
    await w.workUntil(async () => (await w.statusSays()) === "All 300 JAVStash Scenes");
  }));

  it("says the disk is nearly full when Ether saves nothing more, once for every source, and goes on when there is space", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    stashdb.scenes = Array.from({ length: 50 }, (_, i) => FakeStashDB.scene(i + 1, T0 - (i + 1) * DAY));
    const w = javStashInstall(many(300), { stashdb });
    w.h.diskFull = true;
    for (let i = 0; i < 4; i++) {
      await w.work();
      mock.timers.setTime(Date.now() + HOUR);
    }
    assert.equal(await w.statusSays(), `StashDB: not started. JAVStash: not started. ${DISK_FULL}`);
    assert.equal(w.db.askedByDate.length, 1, "what was read is kept for the next try");
    w.h.diskFull = false;
    await w.workUntil(async () => /^All 50 StashDB Scenes.*All 300 JAVStash Scenes/.test((await w.statusSays()) ?? ""));
  }));

  it("goes before StashDB's walk, which goes on from where it was once this one is over", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    stashdb.scenes = Array.from({ length: 50 }, (_, i) => FakeStashDB.scene(i + 1, T0 - (i + 1) * DAY));
    const w = javStashInstall(many(7_000), { stashdb });
    await w.workUntil(async () => (await w.rows()).javstash > 0);
    assert.equal((await w.rows()).stashdb, 0);
    assert.match((await w.statusSays())!, /^StashDB: after JAVStash's\. JAVStash: \d,\d{3} of 7,000 Scenes, \d,\d{3} to go\. Lists and their counts grow as it fills$/);
    await w.work();
    assert.deepEqual([(await w.rows()).javstash, (await w.rows()).stashdb], [7_000, 50]);
    assert.match((await w.statusSays())!, /^All 50 StashDB Scenes.*All 7,000 JAVStash Scenes/);
  }));

  it("runs with StashDB's walk in the job Start importing starts, to the end of both, until there is nothing left to walk", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    stashdb.scenes = Array.from({ length: 50 }, (_, i) => FakeStashDB.scene(i + 1, T0 - (i + 1) * DAY));
    const w = javStashInstall(many(7_000), { stashdb });
    assert.equal((await w.post(START_PATH)).job, RUN_NOW_JOB);
    await w.runNow();
    assert.deepEqual([(await w.rows()).javstash, (await w.rows()).stashdb], [7_000, 50]);
    await w.work();
    const pages = w.db.askedByDate.length;
    await w.post(START_PATH);
    await w.runNow();
    assert.equal(w.db.askedByDate.length, pages, "Sync now walks nothing again");
  }));

  it("keeps nobody waiting in that job while JAVStash does not answer, and goes on there when it does", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    stashdb.scenes = Array.from({ length: 50 }, (_, i) => FakeStashDB.scene(i + 1, T0 - (i + 1) * DAY));
    const w = javStashInstall(many(1_420), { stashdb });
    let stashDbIn = 0;
    w.instead.answer = () => {
      if (stashDbIn === 0 || Date.now() < T0 + HOUR) return { status: 502, headers: {}, body: "" };
    };
    const put = w.h.cache.put.bind(w.h.cache);
    w.h.cache.put = async (...args: Parameters<typeof put>) => {
      const done = await put(...args);
      stashDbIn ||= Date.now();
      return done;
    };
    await w.post(START_PATH);
    await w.runNow();
    assert.ok(stashDbIn > 0 && stashDbIn < T0 + 10 * 60_000, `StashDB's Scenes came in after ${(stashDbIn - T0) / 60_000} minutes`);
    assert.deepEqual([(await w.rows()).javstash, (await w.rows()).stashdb], [1_420, 50], "both to their end, with no Background work");
  }));

  it("carries StashDB's walk through a failure", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    stashdb.scenes = Array.from({ length: 7_000 }, (_, i) => FakeStashDB.scene(i + 1, T0 - (i + 1) * DAY));
    const w = javStashInstall(many(10), { stashdb });
    await w.post(START_PATH);
    const fetch = w.h.http!.fetch.bind(w.h.http);
    let failed = 0;
    w.h.http!.fetch = async (request: Parameters<typeof fetch>[0]) => (!w.site.owns(request) && (await w.rows()).stashdb > 0 && failed++ < 3 ? { status: 502, headers: {}, body: "" } : fetch(request)) as Awaited<ReturnType<typeof fetch>>;
    await w.runNow();
    assert.ok(failed > 0);
    assert.equal((await w.rows()).stashdb, 7_000);
  }));

  it("is not waited for by StashDB's while it stands still, whatever the reason", withClock(T0, async () => {
    const stateKey = "javstash/index/state";
    const reasons: Record<string, (w: ReturnType<typeof javStashInstall>) => void> = {
      "no answer": (w) => void (w.instead.answer = () => ({ status: 502, headers: {}, body: "" })),
      "an answer nobody foresaw": (w) => void (w.instead.answer = () => ({ status: 200, headers: {}, body: JSON.stringify({ data: { queryScenes: { count: 1, scenes: [null] } } }) })),
      "its record cannot be read": (w) => {
        const get = w.h.kv.get.bind(w.h.kv);
        w.h.kv.get = async (key: string) => (key === stateKey ? Promise.reject(new Error("storage is busy")) : get(key));
      },
    };
    for (const [reason, happens] of Object.entries(reasons)) {
      const stashdb = new FakeStashDB();
      stashdb.scenes = Array.from({ length: 50 }, (_, i) => FakeStashDB.scene(i + 1, T0 - (i + 1) * DAY));
      const w = javStashInstall(many(7_000), { stashdb });
      happens(w);
      for (let i = 0; i < 4 && (await w.rows()).stashdb < 50; i++) {
        await w.work();
        mock.timers.setTime(Date.now() + HOUR);
      }
      assert.deepEqual([(await w.rows()).stashdb, (await w.rows()).javstash], [50, 0], reason);
    }
  }));

  it("lists only what Ether holds while the key is gone, and all of it once it is back, without another walk", withClock(T0, async () => {
    const w = javStashInstall(many(300));
    await w.work();
    await list(w, { q: javs(7) });
    mock.timers.setTime(Date.now() + 60_000);
    await w.work();
    assert.deepEqual(w.held(), [javs(7)]);
    w.h.secrets.delete(JAVSTASH_KEY_SECRET);
    const without = await list(w);
    assert.deepEqual([without.count, ids(without)], [1, [javs(7)]]);
    assert.equal(await w.statusSays(), undefined);
    const { length } = w.db.askedByDate;
    mock.timers.setTime(Date.now() + 2 * HOUR);
    await w.work();
    w.h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
    assert.equal((await list(w)).count, 300);
    assert.equal(await w.statusSays(), "All 300 JAVStash Scenes");
    await w.work();
    assert.equal(w.db.askedByDate.length, length);
  }));

  it("asks and says nothing without a key", withClock(T0, async () => {
    const w = javStashInstall(many(300));
    w.h.secrets.delete(JAVSTASH_KEY_SECRET);
    await w.work();
    assert.deepEqual([w.at.length, await w.statusSays()], [0, undefined]);
    assert.ok(!(await statusPage(w.h, Date.now())).data.work.some((r) => /JAVStash/.test(r.label)));
  }));
});

describe("JAVStash's changes, after the walk", () => {
  it("brings in each hour what is new or changed, which no edit says, and what is deleted", withClock(T0, async () => {
    const w = javStashInstall(many(300));
    await w.work();
    mock.timers.setTime(Date.now() + 1000);
    const now = { created: iso(Date.now()), updated: iso(Date.now()) };
    w.db.scenes = [theirs(301, { release_date: "2026-12-28", ...now }), ...w.db.scenes.filter((s) => s.id !== uuid(5)).map((s) => (s.id === uuid(2) ? { ...s, title: "Another name", updated: iso(Date.now()) } : s))];
    w.edit("scene-destroys", uuid(5));
    const { length } = w.at;
    await w.work();
    assert.equal(w.at.length, length, "not before the hour is over");
    mock.timers.setTime(Date.now() + HOUR);
    await w.work();
    const after = await list(w);
    assert.equal(after.count, 300);
    assert.deepEqual(ids(after).slice(0, 6), [javs(301), javs(1), javs(2), javs(3), javs(4), javs(6)]);
    assert.deepEqual(ids(await list(w, { q: "Another name" })), [javs(2)]);
    assert.ok(w.db.askedByDate.length < 8, "and does not walk again");
  }));

  it("takes one deleted there out of the lists and Ether, held or not", withClock(T0, async () => {
    const w = javStashInstall(many(20));
    await w.work();
    await list(w, { q: javs(5) });
    assert.deepEqual(w.held(), [javs(5)]);
    for (const n of [5, 6]) w.edit("scene-destroys", uuid(n));
    w.db.scenes = w.db.scenes.filter((s) => ![5, 6].map(uuid).includes(s.id));
    mock.timers.setTime(Date.now() + HOUR);
    await w.work();
    assert.equal((await list(w)).count, 18);
    assert.ok(!w.held().some((id) => [5, 6].map(javs).includes(id)));
  }));

  it("reads again the Scenes of a maker, Performer or Tag renamed or Merged", withClock(T0, async () => {
    const [old, merged] = [credit(700, "Wren Alder"), credit(701, "Ivy Marsh")];
    const w = javStashInstall(many(250).map((s) => ({ ...s, studio: maker(900, "Pier Pictures"), performers: [old], tags: [tag(800, "Outdoors")] })));
    await w.work();
    w.db.scenes = w.db.scenes.map((s) => ({ ...s, studio: maker(900, "Quay Films"), performers: [merged], tags: [tag(800, "By the sea")] }));
    w.edit("studio-renames", uuid(900), { name: "Quay Films" });
    w.edit("performer-merges", uuid(701), null, [uuid(700)]);
    w.edit("tag-renames", uuid(800), { name: "By the sea" });
    mock.timers.setTime(Date.now() + HOUR);
    await w.work();
    for (const [q, count] of [["Quay", 250], ["Pier Pictures", 0], ["Ivy Marsh", 250], ["Wren", 0], ["By the sea", 250], ["Outdoors", 0]] as const) assert.equal((await list(w, { q, sort: "title" })).count, count, q);
  }));
});

describe("JAVStash's Scenes in lists and searches", () => {
  const sakura = credit(700, "青木 さくら", { aliases: ["Sakura Aoki", "波野 凪"] });
  const wren = credit(701, "Wren Alder");
  const scenes = [
    theirs(1, { title: "港の夜と静かな海辺の散歩", studio: maker(900, "波止場映像"), performers: [sakura], tags: [tag(800, "屋外撮影")], duration: 3600 }),
    theirs(2, { title: "NO.1 ＳＴＹＬＥ 静かな海", studio: maker(901, "Quay Films"), performers: [sakura, wren], tags: [tag(801, "Outdoors")], duration: 5400 }),
    theirs(3, { title: "Harbour Night", studio: maker(901, "Quay Films"), performers: [wren], tags: [tag(800, "屋外撮影"), tag(801, "Outdoors")], duration: 7200 }),
    theirs(4, { title: null, code: "QUAY-0044", studio: maker(900, "波止場映像"), duration: 1800 }),
  ];
  const walked = async () => {
    const w = javStashInstall(scenes);
    await w.work();
    mock.timers.setTime(Date.now() + 60_000);
    return w;
  };

  it("finds them by words of the title, code, maker, Performer or Tag, in any letters, in every order", withClock(T0, async () => {
    const w = await walked();
    for (const [q, found] of [
      ["静かな", [1, 2]], ["海辺", [1]], ["静かな海", [1, 2]], ["港", [1]], ["夜", [1]], ["散歩", [1]], ["歩", [1]], ["静かな 散歩", [1]], ["散歩道", []],
      ["style", [2]], ["ＳＴＹＬＥ", [2]], ["harbour", [3]],
      ["波止場", [1, 4]], ["映像", [1, 4]], ["quay films", [2, 3]], ["さくら", [1, 2]], ["青木さくら", [1, 2]], ["青木 さくら", [1, 2]], ["wren", [2, 3]], ["屋外", [1, 3]], ["撮影", [1, 3]], ["outdoors", [2, 3]],
      ["sakura aoki", [1, 2]], ["aoki 静かな", [1, 2]], ["波野", [1, 2]], ["aoki wren", [2]],
      ["PIER-001", [1]], ["pier-002", [2]], ["pier001", [1]], ["QUAY-0044", [4]], ["静かな PIER-002", [2]],
    ] as [string, number[]][]) {
      for (const sort of [undefined, "date", "title", "duration", "created_at"]) {
        const { count, scenes: shown } = await list(w, { q, sort });
        assert.deepEqual([shown.map((s) => s.id).sort(), count], [found.map(javs), found.length], `${q} by ${sort}`);
      }
    }
  }));

  it("finds a Performer's by the name StashDB has, an alias on JAVStash, beside those StashDB has", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    const named = { ...credit(50, "Sakura Aoki").performer, id: "p-sakura" };
    stashdb.scenes = [{ ...FakeStashDB.scene(1, T0 - DAY), title: "Quiet Evening", release_date: "2026-12-01", performers: [{ as: null, performer: named }] } as StashScene, { ...FakeStashDB.scene(2, T0 - DAY), title: "Aoki and Sakura, the trees", release_date: "2026-11-01" }];
    const w = javStashInstall(scenes, { stashdb });
    await w.work();
    mock.timers.setTime(Date.now() + 60_000);
    const { count, scenes: shown } = await list(w, { q: "Sakura Aoki" });
    assert.deepEqual([count, shown.map((s) => s.id)], [3, [javs(1), javs(2), stashdb.scenes[0]!.id]]);
  }));

  it("lists a title StashDB has too once, as JAVStash's, found by what either says of it, and StashDB's again without the key", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    const [star, other] = [{ ...credit(50, "Sakura Aoki").performer, id: uuid(50) }, { ...credit(51, "Ivy Marsh").performer, id: uuid(51) }];
    const of = (n: number, over: object) => ({ ...FakeStashDB.scene(n, T0 - DAY), id: uuid(500 + n), performers: [{ as: null, performer: star }], ...over }) as StashScene;
    // One JAVStash has some days later, its code spelled as a shop does; and one with a code of its own.
    stashdb.scenes = [
      of(1, { title: "Quiet Evening", code: "1pier00001", release_date: "2026-12-07" }),
      of(2, { title: "Loud Evening", code: "PIER-901", release_date: "2026-12-01", performers: [{ as: null, performer: other }] }),
    ];
    const w = javStashInstall(scenes, { stashdb });
    await w.work();
    mock.timers.setTime(Date.now() + 60_000);
    const [title, theirsAlone] = stashdb.scenes.map((s) => s.id) as [string, string];
    const every = [javs(1), javs(2), javs(3), javs(4), theirsAlone].sort();
    const performer = { performers: { value: [uuid(50)], modifier: "INCLUDES" } };
    w.h.secrets.delete(JAVSTASH_KEY_SECRET);
    assert.deepEqual(ids(await list(w)).sort(), [title, theirsAlone].sort());
    assert.deepEqual(ids(await list(w, {}, performer)), [title]);
    w.h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
    for (const sort of ["date", "title", "duration", "created_at", "random_5"]) {
      const { count, scenes: shown } = await list(w, { sort });
      assert.deepEqual([shown.map((s) => s.id).sort(), count], [every, 5], sort);
    }
    const pages = await Promise.all([1, 2, 3].map((page) => list(w, { page, per_page: 2 })));
    assert.deepEqual(pages.flatMap(ids).sort(), every);
    assert.deepEqual(ids(await list(w, { q: "quiet evening" })), [javs(1)]);
    assert.deepEqual(ids(await list(w, {}, performer)).sort(), [javs(1), javs(2)], "JAVStash's Performer is the same person, with another Scene there");
    const counted = async () => ((await stashGraphQL(w, "FindPerformer", "query FindPerformer($id: ID!) { findPerformer(id: $id) { scene_count } }", { id: uuid(50) })).findPerformer as { scene_count: number }).scene_count;
    assert.equal(await counted(), 2);
    assert.deepEqual(ids(await list(w, { q: title })), [title], "a link to StashDB's opens StashDB's");
  }));

  it("lists a title as StashDB has it where What to import or a date to come leaves JAVStash's out, but not one with a Tag or Studio left out", withClock(T0, async () => {
    const [boats, lamp] = [tag(850, "Boats"), maker(950, "Blue Lamp")];
    // JAVStash's record beside StashDB's, what the Owner asks, and which of the two is listed: neither is null.
    const cases: [string, Partial<StashScene>, Partial<StashScene>, Record<string, unknown>, "ours" | "theirs" | null][] = [
      ["nothing asked", {}, {}, {}, "theirs"],
      ["Female required, and JAVStash names no Performer", { performers: [] }, {}, { genderFemale: "required" }, "ours"],
      ["Male left out, and JAVStash alone names one", { performers: [credit(60, "湊", { gender: "MALE" })] }, {}, { genderMale: "excluded" }, "ours"],
      ["JAVStash's too short", { duration: 600 }, {}, { minMinutes: 60 }, "ours"],
      ["both too short", { duration: 600 }, { duration: 660 }, { minMinutes: 60 }, null],
      ["StashDB's too short", {}, { duration: 600 }, { minMinutes: 60 }, "theirs"],
      ["JAVStash's still to come", { release_date: "2027-01-07" }, { release_date: "2026-12-20" }, {}, "ours"],
      ["a Tag left out on JAVStash's", { tags: [boats] }, {}, { excludeTags: ["Boats"] }, null],
      ["a Tag left out on StashDB's", {}, { tags: [boats] }, { excludeTags: ["Boats"] }, null],
      ["a Studio left out on JAVStash's", { studio: lamp }, {}, { excludeStudios: ["Blue Lamp"] }, null],
    ];
    for (const [what, ofTheirs, ofOurs, asked, want] of cases) {
      const stashdb = new FakeStashDB();
      const performers = [credit(50, "Sakura Aoki")];
      const base = { release_date: "2026-12-07", duration: 7200, tags: [], performers };
      stashdb.scenes = [{ ...FakeStashDB.scene(1, T0 - DAY), id: uuid(501), title: "Quiet Evening", code: "PIER-001", ...base, ...ofOurs } as StashScene];
      const w = javStashInstall([theirs(1, { title: "桟橋", ...base, ...ofTheirs })], { stashdb });
      await w.work();
      mock.timers.setTime(Date.now() + 60_000);
      Object.assign(w.settings, asked);
      const wanted = want === null ? [] : [want === "ours" ? uuid(501) : javs(1)];
      const all = await list(w);
      assert.deepEqual([ids(all), all.count], [wanted, wanted.length], what);
      assert.deepEqual(ids(await list(w, { q: "quiet evening" })), wanted, what);
      if (!ofTheirs.performers) assert.deepEqual(ids(await list(w, {}, { performers: { value: [uuid(50)], modifier: "INCLUDES" } })), wanted, what);
      // Let in again, it is JAVStash's at once.
      for (const key of Object.keys(asked)) delete w.settings[key];
      if (want === null) assert.deepEqual(ids(await list(w)), [javs(1)], what);
    }
  }));

  it("knows how old each Performer was, by the Scene's date", withClock(T0, async () => {
    const elder = credit(702, "汐見 楓", { birth_date: "1980-01-01" });
    const w = javStashInstall([...scenes, theirs(5, { performers: [elder] })]);
    await w.work();
    const aged = (value: number, value2: number) => list(w, {}, { performer_age: { value, value2, modifier: "BETWEEN" } });
    assert.deepEqual(ids(await aged(40, 50)), [javs(5)]);
    assert.deepEqual(ids(await aged(30, 31)), [javs(1), javs(2), javs(3)]);
  }));

  it("filters, sorts and counts them by maker, Performer, Tag, length and date", withClock(T0, async () => {
    const w = await walked();
    const by = async (field: string, id: string, filter = {}) => ids(await list(w, filter, { [field]: { value: [id], modifier: "INCLUDES" } }));
    assert.deepEqual(await by("studios", javs(901)), [javs(2), javs(3)]);
    assert.deepEqual(await by("performers", javs(700)), [javs(1), javs(2)]);
    assert.deepEqual(await by("tags", javs(800)), [javs(1), javs(3)]);
    assert.deepEqual(await by("performers", javs(701), { q: "静かな" }), [javs(2)]);
    assert.deepEqual(ids(await list(w, { sort: "duration" })), [3, 2, 1, 4].map(javs));
    assert.deepEqual(ids(await list(w, { sort: "date", direction: "ASC" })), [4, 3, 2, 1].map(javs));
    assert.deepEqual(ids(await list(w, {}, { duration: { value: 5000, modifier: "GREATER_THAN" } })), [javs(2), javs(3)]);
  }));
});
