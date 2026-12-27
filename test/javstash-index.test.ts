// JAVStash's Scenes in the Scene index (docs/javstash/spec.md, "In the Scene index"): the walk, what follows it, and the
// lists, counts and searches answered from it. Driven as Ether drives the plugin, Background work a call at a time, over
// JAVStash's fake, which fails the test when a rule of JAVStash's is broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { KEPT_FOR_OTHERS } from "../src/catalogue/index-keeping.ts";
import { indexStep } from "../src/catalogue/index-task.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { Host, HostFetchRequest } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_GAP_MS } from "../src/javstash/client.ts";
import { javStashIndexTask } from "../src/javstash/index-task.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { handle } from "../src/plugin.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { statusPage } from "../src/status/page.ts";
import type { EditStream, StashScene } from "../src/stashdb/client.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB, iso, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, STASH_GRAPHQL, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { WORK_JOB } from "../src/work/job.ts";

const T0 = Date.parse("2026-12-28T10:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;
const uuid = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const javs = (n: number) => `javs-${uuid(n)}`;

type Credit = StashScene["performers"][number];
const maker = (n: number, name: string) => ({ id: uuid(n), name, aliases: [], parent: null }) as unknown as StashScene["studio"];
const credit = (n: number, name: string, over: object = {}) => ({ as: null, performer: { id: uuid(n), name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: "1996-02-03", ...over } }) as unknown as Credit;
const tag = (n: number, name: string) => ({ id: uuid(n), name });

/** Scene `n` as JAVStash has it, released `n` days before T0. */
const theirs = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 4000 * DAY - n * 60_000), id: uuid(n), code: `PIER-${String(n).padStart(3, "0")}`, release_date: new Date(T0 - n * DAY).toISOString().slice(0, 10), duration: 7200, ...over,
});
const many = (n: number, from = 1) => Array.from({ length: n }, (_, i) => theirs(from + i));

/** An install with a JAVStash key, and StashDB's with `stashdb` its Scenes. */
function install(scenes: StashScene[], stashdb?: FakeStashDB) {
  const site = new FakeJavStash(scenes);
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
  if (stashdb) h.secrets.set(API_KEY_SECRET, "key");
  const settings: Record<string, unknown> = { hintProviders: false, recentDays: 0, theporndbRecentDays: 0 };
  (h as unknown as { settings: unknown }).settings = { get: () => settings };
  /** When each request reached JAVStash. */
  const at: number[] = [];
  /** What JAVStash answers in place of itself, while set; nothing: as itself. */
  const instead: { answer?: (request: HostFetchRequest) => void | { status: number; headers: Record<string, string>; body: string } } = {};
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    if (stashdb && !site.owns(request)) return stashdbFetch(stashdb)(request);
    assert.ok(site.owns(request), request.url);
    at.push(Date.now());
    return instead.answer?.(request) ?? site.fetch(request);
  });
  const w = {
    h, site, at, settings, instead,
    db: site.db,
    work: (calls?: number) => runBackgroundWork(w, calls),
    /** Background work until `until`, the clock moving as it asks. */
    async workUntil(until: () => boolean | Promise<boolean>) {
      let continuation: unknown;
      for (let i = 0; i < 3_000; i++) {
        if (await until()) return;
        const reply = (await handle({ method: "POST", path: WORK_JOB, body: continuation === undefined ? {} : { continuation } }, h)).body as unknown as Record<string, unknown>;
        continuation = reply.done === true ? undefined : reply.continuation;
        mock.timers.setTime(Date.now() + Math.max(100, Number(reply.continueInMs ?? 60_000)));
      }
      throw new Error("it never came to that");
    },
    rows: async () => (await sceneIndex(h).status()).rows,
    statusSays: async () => (await statusPage(h, Date.now())).data.catalogue.find((r) => r.key === "index")?.value,
    held: () => h.storedItems(KIND).map((i) => i.id),
  };
  return w;
}
type Install = ReturnType<typeof install>;

const FOUND = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title code } } }";
interface List {
  count: number;
  scenes: { id: string; title: string; code: string }[];
}
const list = async (w: Install, filter: Record<string, unknown> = {}, scene_filter: Record<string, unknown> = {}) =>
  (await stashGraphQL(w, "FindScenes", FOUND, { filter: { page: 1, per_page: 40, sort: "date", direction: "DESC", ...filter }, scene_filter })).findScenes as List;
const ids = ({ scenes }: List) => scenes.map((s) => s.id);
const upTo = (n: number, from = 1) => Array.from({ length: n }, (_, i) => javs(from + i));

describe("JAVStash's walk into the Scene index", () => {
  it("reads every Scene, a few hundred at a time and none faster than JAVStash allows, and writes none to Ether", withClock(T0, async () => {
    const w = install(many(1_420));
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
    const w = install(many(1_420));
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
    const w = install(scenes);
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
    const w = install(many(7_000));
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
    const w = install(many(9_000));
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
    const w = install(many(30_000));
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
    const w = install(many(300));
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
    await w.workUntil(async () => (await w.statusSays()) === "All 300 JAVStash Scenes");
  }));

  it("stops while JAVStash rejects the key, and goes on with one it takes", withClock(T0, async () => {
    const w = install(many(300));
    w.instead.answer = () => ({ status: 401, headers: {}, body: "" });
    await w.workUntil(async () => (await w.statusSays()) === "JAVStash: not started. JAVStash rejected the API key; correct it on JAVStash's card on Ether's Integrations page, or press Test connection there to ask again");
    delete w.instead.answer;
    await w.workUntil(async () => (await w.statusSays()) === "All 300 JAVStash Scenes");
  }));

  it("stops at the index's share of storage, and goes on when there is room", withClock(T0, async () => {
    const w = install(many(300));
    const quota = w.h.durableQuotaBytes;
    w.h.durableQuotaBytes = KEPT_FOR_OTHERS;
    await w.work();
    assert.deepEqual([w.db.askedByDate.length, (await w.rows()).javstash], [0, 0]);
    assert.match((await w.statusSays())!, /^JAVStash: not started\. Ether's storage for the plugin has no room for more/);
    w.h.durableQuotaBytes = quota;
    await w.workUntil(async () => (await w.statusSays()) === "All 300 JAVStash Scenes");
  }));

  it("lists only what Ether holds while the key is gone, and all of it once it is back, without another walk", withClock(T0, async () => {
    const w = install(many(300));
    await w.work();
    await list(w, { q: javs(7) });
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
    const w = install(many(300));
    w.h.secrets.delete(JAVSTASH_KEY_SECRET);
    await w.work();
    assert.deepEqual([w.at.length, await w.statusSays()], [0, undefined]);
    assert.ok(!(await statusPage(w.h, Date.now())).data.work.some((r) => /JAVStash/.test(r.label)));
  }));
});

describe("JAVStash's changes, after the walk", () => {
  /** JAVStash closes this edit now. */
  const edit = (w: Install, stream: EditStream, id: string, details: unknown = null, from: string[] = []) =>
    void w.db.editsBy[stream].unshift({ id: `e${Date.now()}`, closed: iso(Date.now()), target: { id }, merge_sources: from.map((source) => ({ id: source })), details } as never);

  it("brings in each hour what is new or changed, which no edit says, and what is deleted", withClock(T0, async () => {
    const w = install(many(300));
    await w.work();
    mock.timers.setTime(Date.now() + 1000);
    const now = { created: iso(Date.now()), updated: iso(Date.now()) };
    w.db.scenes = [theirs(301, { release_date: "2026-12-28", ...now }), ...w.db.scenes.filter((s) => s.id !== uuid(5)).map((s) => (s.id === uuid(2) ? { ...s, title: "Another name", updated: iso(Date.now()) } : s))];
    edit(w, "scene-destroys", uuid(5));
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

  it("keeps in the lists one deleted there that Ether holds", withClock(T0, async () => {
    const w = install(many(20));
    await w.work();
    await list(w, { q: javs(5) });
    w.db.scenes = w.db.scenes.filter((s) => s.id !== uuid(5));
    edit(w, "scene-destroys", uuid(5));
    edit(w, "scene-destroys", uuid(6));
    w.db.scenes = w.db.scenes.filter((s) => s.id !== uuid(6));
    mock.timers.setTime(Date.now() + HOUR);
    await w.work();
    const { count, scenes } = await list(w);
    assert.equal(count, 19);
    assert.ok(scenes.some((s) => s.id === javs(5)));
    assert.equal((await w.rows()).held, 1);
  }));

  it("reads again the Scenes of a maker, Performer or Tag renamed or Merged", withClock(T0, async () => {
    const [old, merged] = [credit(700, "Wren Alder"), credit(701, "Ivy Marsh")];
    const w = install(many(250).map((s) => ({ ...s, studio: maker(900, "Pier Pictures"), performers: [old], tags: [tag(800, "Outdoors")] })));
    await w.work();
    w.db.scenes = w.db.scenes.map((s) => ({ ...s, studio: maker(900, "Quay Films"), performers: [merged], tags: [tag(800, "By the sea")] }));
    edit(w, "studio-renames", uuid(900), { name: "Quay Films" });
    edit(w, "performer-merges", uuid(701), null, [uuid(700)]);
    edit(w, "tag-renames", uuid(800), { name: "By the sea" });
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
    const w = install(scenes);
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
    const w = install(scenes, stashdb);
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
    const w = install(scenes, stashdb);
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
    assert.deepEqual(ids(await list(w, {}, performer)), [javs(1)]);
    const counted = async () => ((await stashGraphQL(w, "FindPerformer", "query FindPerformer($id: ID!) { findPerformer(id: $id) { scene_count } }", { id: uuid(50) })).findPerformer as { scene_count: number }).scene_count;
    assert.equal(await counted(), 1);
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
      const w = install([theirs(1, { title: "桟橋", ...base, ...ofTheirs })], stashdb);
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
    const w = install([...scenes, theirs(5, { performers: [elder] })]);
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
