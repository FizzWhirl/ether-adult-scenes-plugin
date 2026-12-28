// New Releases and Local files named by a product code, found among JAVStash's titles (`src/javstash/by-code.ts`, #305): in the Scene
// index, then on JAVStash, whose fake fails the test when a rule of JAVStash's is broken. The feed's and the scan's own steps, as Ether
// drives them, over the host's HTTP.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_GAP_MS } from "../src/javstash/client.ts";
import { checkJavStashKey, JAVSTASH_KEY_SECRET, javStashNow } from "../src/javstash/key.ts";
import { isHiddenFromLists } from "../src/local/file-marks.ts";
import { localLibraryPage } from "../src/local/page.ts";
import { localScanStep } from "../src/local/scan.ts";
import { LocalFileStore } from "../src/local/store.ts";
import { feedDueAt, FEED_EVERY_MS, feedStep, readFeedState } from "../src/playback/feed.ts";
import { prepare } from "../src/playback/prepare.ts";
import { resolve } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { dayOf } from "../src/rolling-window/seen.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import type { FakeFile } from "../src/testing/fake-folders.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { lookedUpOn } from "../src/testing/rolling-window.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { indexFilled, javStashIndexFilled } from "../src/testing/work.ts";

const T0 = Date.parse("2026-12-28T10:00:00Z");
const DAY = 86_400_000;
const uuid = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const javs = (n: number) => `javs-${uuid(n)}`;
const ROOT = "/Volumes/media/scenes";

/** Title `n` as JAVStash has it: two hours, in Japanese. */
const title = (n: number, code: string, over: object = {}): StashScene =>
  ({
    ...FakeStashDB.scene(n, T0 - n * DAY), id: uuid(n), title: `港の灯り その${n}`, code, duration: 7200, release_date: "2026-11-20",
    studio: { id: uuid(9_000), name: "港Studio", aliases: [], parent: null },
    performers: [{ as: null, performer: { id: uuid(8_000), name: "灯台あかり", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: ["Akari Todai"], birth_date: "1996-02-03" } }],
    ...over,
  }) as unknown as StashScene;

interface World {
  /** Titles the index has not heard of yet. */
  newer?: StashScene[];
  stashdb?: StashScene[];
  files?: Record<string, FakeFile>;
}

async function install(titles: StashScene[], { newer = [], stashdb, files = {} }: World = {}) {
  const site = new FakeJavStash([...titles, ...newer]);
  const h = new MemoryHost({ sources: {}, folders: { [ROOT]: files } });
  h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0 }) };
  const theirs = new FakeStashDB();
  if (stashdb) {
    theirs.scenes = stashdb;
    h.secrets.set(API_KEY_SECRET, "key");
  }
  /** When each request reached JAVStash. */
  const at: number[] = [];
  /** What JAVStash answers in place of itself, while set. */
  const instead: { answer?: (request: HostFetchRequest) => { status: number; headers: Record<string, string>; body: string } } = {};
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    if (!site.owns(request)) return stashdbFetch(theirs)(request);
    at.push(Date.now());
    return instead.answer?.(request) ?? site.fetch(request);
  });
  const feed: Candidate[] = [];
  /** What the indexers were searched for. */
  const searched: string[] = [];
  (h as unknown as { sources: unknown }).sources = {
    resolve: (q: { kind: string; query?: string }) => {
      if (q.kind === "indexer_search" && q.query) searched.push(q.query);
      return { candidates: q.kind === "indexer_search" ? feed : [] };
    },
  };
  await sceneIndex(h).put("javstash", titles.map((s) => ({ ...s, id: `javs-${s.id}` })));
  if (stashdb) await sceneIndex(h).put("stashdb", stashdb);
  await indexFilled(h);
  await javStashIndexFilled(h);
  return {
    h, site, feed, at, searched, instead,
    /** What the scan is handed for StashDB, whose fake has no search over HTTP. */
    stashdb: stashdb ? { stashdb: theirs } : {},
    /** What JAVStash was asked, each request's codes and how many ids. */
    asked: () => site.asked.map(({ query, variables }) => {
      assert.match(query, /^query ScenesByCode\(/);
      const all = Object.values(variables);
      return { codes: all.flatMap((v) => (typeof v === "string" ? [] : [(v as { code: { value: string } }).code.value])), ids: all.filter((v) => typeof v === "string").length };
    }),
    held: () => h.storedItems(KIND).map((i) => i.id).sort(),
    item: (n: number) => h.storedItems(KIND).find((i) => i.id === javs(n)) as KindItemInput | undefined,
    releases: async (id: string) => (await new ReleaseStore(h).get(id))?.releases.map((r) => r.title) ?? [],
  };
}
type Install = Awaited<ReturnType<typeof install>>;

/** Steps until one says it is done, the clock moving as each asks. */
async function until(step: () => Promise<{ done: boolean; continueInMs?: number }>): Promise<void> {
  for (let i = 0; i < 300; i++) {
    const { done, continueInMs } = await step();
    if (done) return;
    mock.timers.setTime(Date.now() + Math.max(100, continueInMs ?? 0));
  }
  throw new Error("it never ended");
}
const readFeed = (w: Install) => until(() => feedStep(w.h, Date.now()));
const scan = (w: Install) => until(() => localScanStep(w.h, w.stashdb) as Promise<{ done: boolean; continueInMs?: number }>);

let hashes = 1;
/** A torrent a debrid service holds. */
const cached = (name: string): Candidate => ({ title: name, infoHash: (hashes++).toString(16).padStart(40, "0"), seeders: 5, indexer: "x", cached: true });

describe("a new Release named by a product code", () => {
  it("brings its title from the index, Available, with its Rolling window begun", withClock(T0, async () => {
    const w = await install([title(1, "QXZV-718"), title(2, "QXZV-719")]);
    w.feed.push(cached("[FHD] QXZV-718ch Akari Todai"));
    await readFeed(w);
    assert.deepEqual(w.held(), [javs(1)]);
    assert.equal((w.item(1)!.fields as Record<string, unknown>).availability, "yes");
    assert.deepEqual(await w.releases(javs(1)), ["[FHD] QXZV-718ch Akari Todai"]);
    assert.equal(await lookedUpOn(w.h, javs(1)), dayOf(T0));
    assert.deepEqual(w.asked(), [{ codes: [], ids: 1 }], "fetched by its id, no code asked for");
  }));

  it("is looked for on JAVStash by its code when the index lacks it, and one nobody has not again for a day", withClock(T0, async () => {
    const w = await install([title(1, "QXZV-718")], { newer: [title(3, "QXZV-900")] });
    w.feed.push(cached("QXZV-900 new"), cached("QXZV-901 unknown"));
    await readFeed(w);
    assert.deepEqual(w.held(), [javs(3)]);
    assert.deepEqual(w.asked(), [{ codes: ["QXZV-900", "QXZV-901"], ids: 0 }], "both in one request");
    restartInstanceForTest(w.h);
    w.feed.push(cached("QXZV-901 unknown again"));
    mock.timers.setTime(Date.now() + FEED_EVERY_MS);
    await readFeed(w);
    assert.equal(w.asked().length, 1, "not asked for again");
    // By then the index's sync has it.
    const late = title(4, "QXZV-901");
    w.site.db.scenes.push(late);
    await sceneIndex(w.h).put("javstash", [{ ...late, id: javs(4) }]);
    restartInstanceForTest(w.h);
    w.feed.push(cached("QXZV-901 once more"));
    mock.timers.setTime(Date.now() + FEED_EVERY_MS);
    await readFeed(w);
    assert.deepEqual(w.held(), [javs(3), javs(4)]);
  }));

  it("is found however many longer numbers its label has, in the index or on JAVStash, and when another title mentions its code", withClock(T0, async () => {
    const longer = (label: string, from: number) => Array.from({ length: 10 }, (_, i) => title(from + i, `${label}-123${i}`));
    const w = await install([...longer("QXZV", 10), title(1, "QXZV-123"), ...longer("QXZW", 30), title(3, "QXZX-450", { title: "総集編 QXZY-555 収録" })], { newer: [title(2, "QXZW-123"), title(4, "QXZY-555")] });
    w.feed.push(...["QXZV-123 x", "QXZW-123 x", "QXZY-555 x", "FC2PPV-1234567 x"].map(cached));
    await readFeed(w);
    assert.deepEqual(w.held(), [javs(1), javs(2), javs(4)]);
    assert.ok(w.asked().every(({ codes }) => !codes.includes("QXZV-123")));
    assert.ok(w.asked().some(({ codes }) => codes.includes("FC2-PPV-1234567")));
  }));

  it("of a day and number is the site's it names", withClock(T0, async () => {
    const w = await install([title(1, "021415_01-10mu"), title(2, "021415_01-paco"), title(3, "021415-001-carib")]);
    w.feed.push(cached("10musume 021415_01"), cached("1pondo 021415_01"), cached("Caribbeancom 021415-001"));
    await readFeed(w);
    assert.deepEqual(w.held(), [javs(1), javs(3)]);
  }));

  it("brings nothing for a neighbour, a part, or a set", withClock(T0, async () => {
    const w = await install([title(1, "QXZV-718"), title(2, "QXZV-719")]);
    w.feed.push(...["QXZV-717", "QXZV-718-A", "QXZV-718-2", "QXZV-718 QXZV-719", "QXZV-718~722", "300QXZV-718"].map(cached));
    await readFeed(w);
    assert.deepEqual(w.held(), []);
  }));

  it("many of them cost a request for each twenty, at JAVStash's pace", withClock(T0, async () => {
    const titles = Array.from({ length: 50 }, (_, i) => title(i + 1, `QXZV-${200 + i}`));
    const w = await install(titles);
    w.feed.push(...titles.map((t) => cached(`${t.code} x`)));
    await readFeed(w);
    assert.equal(w.held().length, 50);
    assert.deepEqual(w.asked().map((a) => a.ids), [20, 20, 10]);
    const sent = w.at.slice(1);
    sent.forEach((ms, i) => i > 0 && assert.ok(ms - sent[i - 1]! >= JAVSTASH_GAP_MS, `${ms - sent[i - 1]!} ms`));
  }));

  it("waits while JAVStash is out of reach, the others going on, and is found once it answers", withClock(T0, async () => {
    const theirs = { ...FakeStashDB.scene(5, T0), id: uuid(500), title: "Harbour Lights", release_date: "2026-12-27", studio: { id: uuid(501), name: "Harbour", parent: null }, performers: [{ as: null, performer: { id: uuid(502), name: "Nomi Carter", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [] } }] } as unknown as StashScene;
    const w = await install([title(1, "QXZV-718")], { stashdb: [theirs] });
    w.site.down = true;
    w.feed.push(cached("QXZV-718 x"), cached("Harbour 26 12 27 Nomi Carter Harbour Lights XXX 1080p"));
    await readFeed(w);
    assert.deepEqual(w.held(), [uuid(500)]);
    assert.equal((await readFeedState(w.h)).forJavStash?.releases.length, 1);
    w.site.down = false;
    mock.timers.setTime(Date.now() + FEED_EVERY_MS);
    await readFeed(w);
    assert.deepEqual(w.held(), [uuid(500), javs(1)].sort());
  }));

  it("asks JAVStash nothing about a studio Scene's Release", withClock(T0, async () => {
    const w = await install([title(1, "QXZV-718")]);
    w.feed.push(cached("Harbour 26 12 27 Nomi Carter Harbour Lights XXX 1080p QXZV-718"), cached("Harbour Lights 1080p"));
    await readFeed(w);
    assert.deepEqual([w.asked(), w.held()], [[], []]);
  }));
});

/** The ways JAVStash fails. */
const FAILS = {
  "its key rejected": () => ({ status: 401, headers: {}, body: "Unauthorized" }),
  "no connection": () => { throw new Error("connection refused"); },
  "asked too often": () => ({ status: 429, headers: { "Retry-After": "600" }, body: "" }),
} satisfies Record<string, () => { status: number; headers: Record<string, string>; body: string }>;
type Failure = keyof typeof FAILS;

/** StashDB's Scene `k`, of the day `k` half hours after T0 falls on, each with a Performer of its own. */
const harbour = (k: number): StashScene =>
  ({
    ...FakeStashDB.scene(1_000 + k, T0), id: uuid(20_000 + k), title: `Harbour Lights ${k}`, release_date: new Date(T0 + Math.floor(k / 48) * DAY).toISOString().slice(0, 10), duration: 1800, studio: { id: uuid(501), name: "Harbour", parent: null },
    performers: [{ as: null, performer: { id: uuid(30_000 + k), name: `Nomi Carter${String.fromCharCode(97 + (k % 26), 97 + Math.floor(k / 26))}`, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: null } }],
  }) as unknown as StashScene;
const releaseOf = (s: StashScene): string => `Harbour ${s.release_date!.slice(2).replaceAll("-", " ")} ${s.performers[0]!.performer.name} ${s.title} XXX 1080p`;

/** Three days of ten new code names and one of StashDB's Scenes each half hour, the feed asked whenever it is due; JAVStash as `failure` has it until `failsFor` is over. */
async function threeDays(failure: Failure | null, failsFor = 3 * DAY, titles: StashScene[] = []) {
  const polls = 144;
  const w = await install(titles, { stashdb: Array.from({ length: polls }, (_, k) => harbour(k)) });
  let n = 0;
  let most = 0;
  for (let poll = 0; Date.now() < T0 + 3 * DAY; ) {
    if (failure) w.instead.answer = Date.now() < T0 + failsFor ? FAILS[failure] : undefined;
    if (Date.now() >= T0 + poll * FEED_EVERY_MS && poll < polls) {
      w.feed.length = 0;
      for (let i = 0; i < 10; i++, n++) w.feed.push(cached(titles[n] ? `${titles[n]!.code} x` : `QX${String.fromCharCode(65 + (n % 26), 65 + (Math.floor(n / 26) % 26))}-${200 + n} x`));
      w.feed.push(cached(releaseOf(harbour(poll++))));
    }
    const step = await feedStep(w.h, Date.now());
    const s = await readFeedState(w.h);
    most = Math.max(most, s.forJavStash?.releases.length ?? 0);
    const due = step.done ? Math.max(Date.now() + 1_000, Math.min((await feedDueAt(w.h)) ?? Infinity, T0 + poll * FEED_EVERY_MS)) : Date.now() + Math.max(100, step.continueInMs ?? 0);
    mock.timers.setTime(Math.min(due, T0 + 3 * DAY));
  }
  const held = w.held();
  return { w, most, requests: w.at.length, stashDbs: held.filter((id) => !id.startsWith("javs-")).length, javStashs: held.filter((id) => id.startsWith("javs-")).length };
}

describe("new Releases while JAVStash fails for days", () => {
  it("ask a rejected key once a day, and StashDB's Scenes all come", withClock(T0, async () => {
    const { requests, stashDbs, most } = await threeDays("its key rejected");
    assert.ok(requests <= 3, `${requests} requests`);
    assert.ok(stashDbs >= 143, `${stashDbs} of 144`);
    assert.equal(most, 0, "none waits for it");
  }));

  for (const failure of ["no connection", "asked too often"] as const) {
    it(`ask it a few times an hour at most with ${failure}, and StashDB's Scenes all come`, withClock(T0, async () => {
      const { requests, stashDbs, most, w } = await threeDays(failure);
      assert.ok(requests <= 80, `${requests} requests`);
      for (const at of w.at) assert.ok(w.at.filter((ms) => ms >= at && ms < at + 3_600_000).length <= 4, "in one hour");
      assert.ok(stashDbs >= 143, `${stashDbs} of 144`);
      assert.ok(most <= 300);
    }));
  }

  it("find the titles of those that waited, once it answers", withClock(T0, async () => {
    const titles = Array.from({ length: 200 }, (_, i) => title(i + 1, `QXZV-${200 + i}`));
    const { javStashs, stashDbs } = await threeDays("no connection", DAY / 4, titles);
    assert.deepEqual([javStashs, stashDbs >= 143], [200, true]);
  }));

  it("ask at once with another key, or once the key passes its test", withClock(T0, async () => {
    const w = await install([title(1, "QXZV-718"), title(2, "QXZV-719")]);
    w.instead.answer = FAILS["its key rejected"];
    w.feed.push(cached("QXZV-717 x"));
    await readFeed(w);
    w.feed.push(cached("QXZV-718 x"));
    mock.timers.setTime(Date.now() + FEED_EVERY_MS);
    await readFeed(w);
    assert.equal(w.at.length, 1);
    delete w.instead.answer;
    assert.equal((await checkJavStashKey(w.h))?.answer, "accepted");
    w.feed.push(cached("QXZV-719 x"));
    mock.timers.setTime(Date.now() + FEED_EVERY_MS);
    await readFeed(w);
    assert.deepEqual(w.held(), [javs(2)]);
  }));
});

describe("a Play of a JAV title", () => {
  it("costs one search, for its code, and plays the Release that has it", withClock(T0, async () => {
    const w = await install([title(1, "QXZV-718")]);
    w.feed.push(cached("QXZV-719 Akari Todai"), cached("QXZV-718-A x"), cached("[FHD] QXZV-718-C x"));
    const item = sceneToItem({ ...title(1, "QXZV-718"), id: javs(1) }, false);
    let continuation: unknown;
    await until(async () => {
      const step = await prepare(w.h, { item, ...(continuation === undefined ? {} : { continuation }) } as Parameters<typeof prepare>[1], Date.now());
      continuation = (step as { continuation?: unknown }).continuation;
      return step;
    });
    assert.deepEqual(w.searched, ["QXZV-718"]);
    assert.deepEqual(await w.releases(javs(1)), ["[FHD] QXZV-718-C x"]);
    assert.equal(((await resolve(w.h, { item })) as { sources: unknown[] }).sources.length, 1);
  }));
});

/** The same title on StashDB, by its code; its Performer born on this day. */
const onStashDb = (n: number, code: string, birth_date: string | null): StashScene => title(n, code, { title: `Meadow ${n}`, performers: [{ ...title(n, code).performers[0], performer: { ...title(n, code).performers[0]!.performer, birth_date } }] });
const MINOR = "2010-01-01";
const bornOn = (birth_date: string | null) => ({ performers: onStashDb(1, "A-1", birth_date).performers });

describe("a title with a Performer under 18 on its date, named by its code (ADR-0013)", () => {
  it("is not brought by a Release, whether the index has it or JAVStash alone, and its Release is kept nowhere", withClock(T0, async () => {
    const stashdb = [onStashDb(501, "QXZV-720", MINOR), onStashDb(502, "QXZV-900", null)];
    const w = await install([title(1, "QXZV-718", bornOn(MINOR)), title(2, "QXZV-719"), title(5, "QXZV-720", bornOn(null))], { newer: [title(3, "QXZV-900", bornOn(MINOR)), title(4, "QXZV-901", bornOn(null))], stashdb });
    w.feed.push(...["QXZV-718 x", "QXZV-719 x", "QXZV-720 x", "QXZV-900 x", "QXZV-901 x"].map(cached));
    await readFeed(w);
    assert.deepEqual(w.held(), [javs(2), javs(4)], "720's is known by StashDB alone, 900's by JAVStash alone");
    for (const id of [javs(1), javs(3), javs(5), uuid(501), uuid(502)]) assert.deepEqual(await w.releases(id), [], id);
    assert.deepEqual((await readFeedState(w.h)).queue, []);
    const [said] = await javStashNow(w.h, FakeJavStash.KEY).scenesByCode!(["QXZV-900"], []);
    assert.deepEqual([said!.id, said!.deleted, said!.underAge], [javs(3), true, true], "marked as it is answered");
    // What JAVStash said of 900 keeps StashDB's of it out too.
    const { ids } = await (await sceneIndex(w.h).at()).page({ query: {}, offset: 0, limit: 40 });
    assert.deepEqual([...ids].sort(), [javs(2), javs(4)]);
  }));

  it("is what its Local file is, which is shown nowhere", withClock(T0, async () => {
    const video = (n: number): FakeFile => ({ size: 1_600_000_000 + n, mtime: 1_732_000_000, md5: n.toString(16).padStart(32, "b"), video: { durationSec: 7200, width: 1920, height: 1080 } });
    const files = { "QXZV-718.mp4": video(1), "QXZV-720.mp4": video(2), "QXZV-900.mp4": video(3), "QXZV-719.mp4": video(4), "QXZV-721.mp4": video(5) };
    // Two of a title that JAVStash has too, one source of each knowing the birth date: a code in StashDB's names its Scene first.
    const stashdb = [onStashDb(501, "QXZV-720", MINOR), onStashDb(503, "QXZV-721", null)];
    const w = await install([title(1, "QXZV-718", bornOn(MINOR)), title(2, "QXZV-719"), title(5, "QXZV-720", bornOn(null)), title(6, "QXZV-721", bornOn(MINOR))], { newer: [title(3, "QXZV-900", bornOn(MINOR))], stashdb, files });
    for (let i = 0; i < 2; i++) {
      await scan(w);
      const of = Object.fromEntries((await new LocalFileStore(w.h.kv).all()).map((r) => [r.path, `${r.state} ${r.sceneId}`]));
      assert.deepEqual(of, { "QXZV-718.mp4": `identified ${javs(1)}`, "QXZV-719.mp4": `identified ${javs(2)}`, "QXZV-720.mp4": `identified ${uuid(501)}`, "QXZV-721.mp4": `identified ${uuid(503)}`, "QXZV-900.mp4": `identified ${javs(3)}` });
      assert.deepEqual(w.held(), [javs(2)], "and no Local Scene is made of any");
      const { data } = await localLibraryPage(w.h, {});
      assert.deepEqual([data.matched.length, data.scenes], [1, []]);
      assert.ok(!/QXZV-(?:718|72|900)/.test(JSON.stringify(data)), "nor is any on the Local library's page");
    }
  }));
});

describe("a Local Scene whose file is named by the code of such a title", () => {
  const LONG = 7200;
  const video = (n: number, durationSec: number): FakeFile => ({ size: 1_600_000_000 + n, mtime: 1_732_000_000, md5: n.toString(16).padStart(32, "c"), video: { durationSec, width: 1920, height: 1080 } });
  const find = async (w: Install) => ((await stashGraphQL({ h: w.h }, "FindScenes", "query FindScenes { findScenes { count scenes { title } } }", { filter: { per_page: 40 } })).findScenes as { scenes: { title: string }[] }).scenes.map((s) => s.title).sort();
  const open = async (w: Install, id: string) => (await stashGraphQL({ h: w.h }, "FindScene", "query FindScene($id: ID) { findScene(id: $id) { title } }", { id })).findScene;
  /** Ether's own library lists it. */
  const inEther = (w: Install, name: string) => w.h.storedItems(KIND).some((i) => i.title === name && !isHiddenFromLists(i));
  const local = (w: Install, name: string) => w.h.storedItems(KIND).find((i) => i.id.startsWith("local-") && i.title === name)!;

  it("is in no list though its length is another's, or two titles have the code", withClock(T0, async () => {
    const files = { "QXZV-718.mp4": video(1, 3600), "QXZV-718-A.mp4": video(2, 3600), "QXZV-800.mp4": video(3, LONG), "QXZV-719.mp4": video(4, 3600), "Pier Night.mp4": video(5, LONG) };
    const w = await install([title(1, "QXZV-718", bornOn(MINOR)), title(2, "QXZV-800", bornOn(MINOR)), title(3, "QXZV-800", bornOn(null)), title(4, "QXZV-719")], { files });
    await scan(w);
    assert.deepEqual((await find(w)).filter((t) => /QXZV|Night/.test(t)), ["Pier Night", "QXZV-719"]);
    for (const name of ["QXZV-718", "QXZV-718-A", "QXZV-800"]) {
      assert.equal(await open(w, local(w, name).id), null, name);
      assert.ok(!inEther(w, name), name);
      assert.deepEqual(await resolve(w.h, { item: local(w, name) }), { sources: [], reasons: ["The plugin does not have this Scene."] });
    }
    assert.deepEqual((await localLibraryPage(w.h, {})).data.scenes.map((s) => (s as { title: string }).title).sort(), ["Pier Night", "QXZV-719"]);
  }));

  it("goes once JAVStash says it, stays in Ether hidden, and is back when JAVStash says otherwise", withClock(T0, async () => {
    const w = await install([], { files: { "QXZV-718.mp4": video(1, LONG) } });
    await scan(w);
    assert.deepEqual([await find(w), inEther(w, "QXZV-718")], [["QXZV-718"], true]);
    const say = (birth: string | null) => sceneIndex(w.h).put("javstash", [{ ...title(1, "QXZV-718", bornOn(birth)), id: javs(1) }]);
    const day = async () => {
      mock.timers.setTime(Date.now() + 2 * DAY);
      await runBackgroundWork(w);
    };
    await say(MINOR);
    assert.deepEqual([await find(w), await open(w, local(w, "QXZV-718").id)], [[], null]);
    await day();
    assert.deepEqual([await find(w), inEther(w, "QXZV-718"), local(w, "QXZV-718") !== undefined], [[], false, true]);
    await say(null);
    await day();
    assert.ok(inEther(w, "QXZV-718"));
    assert.ok((await find(w)).includes("QXZV-718"));
  }));

  it("stays where another source alone has the code so: only JAVStash's are one title's each", withClock(T0, async () => {
    const w = await install([title(3, "QXZV-999")], { stashdb: [onStashDb(501, "EP-10", MINOR)], files: { "EP-10 holiday.mp4": video(1, 60) } });
    await scan(w);
    assert.ok((await find(w)).includes("EP-10 holiday"));
  }));
});

describe("a Local file named by a product code", () => {
  let contents = 0;
  const video = (durationSec = 7200): FakeFile => ({ size: 1_500_000_000 + ++contents, mtime: 1_732_000_000, md5: contents.toString(16).padStart(32, "a"), video: { durationSec, width: 1920, height: 1080 } });
  const localTo = (w: Install) => w.held().filter((id) => !id.startsWith("local-"));

  it("is its title's, by its name or its folder's, found in the index or on JAVStash", withClock(T0, async () => {
    const files = { "QXZV-718.mp4": video(), "site800.com@qxzv00719.mp4": video(7300), "QXZV-900/video.mp4": video(), "10musume.com_021415_01.mp4": video() };
    const w = await install([title(1, "QXZV-718"), title(2, "QXZV-719"), title(4, "021415_01-10mu")], { newer: [title(3, "QXZV-900")], files });
    await scan(w);
    assert.deepEqual(localTo(w), [javs(1), javs(2), javs(3), javs(4)]);
    assert.deepEqual(w.asked(), [{ codes: ["QXZV-900"], ids: 3 }], "all of them in one request");
  }));

  it("is a Local Scene's when its length is another's, or it is a neighbour's, a part's or a set's", withClock(T0, async () => {
    const files = { "QXZV-718.mp4": video(600), "QXZV-720.mp4": video(), "QXZV-719-A.mp4": video(), "QXZV-718 QXZV-719.mp4": video() };
    const w = await install([title(1, "QXZV-718"), title(2, "QXZV-719")], { files });
    await scan(w);
    assert.deepEqual(localTo(w), []);
    assert.equal(w.held().length, 4);
  }));

  it("is StashDB's Scene where StashDB's name Match finds one", withClock(T0, async () => {
    const theirs = { ...FakeStashDB.scene(5, T0), id: uuid(500), title: "Harbour Lights", code: "QXZV-718", duration: 7200, studio: { id: uuid(501), name: "Harbour", parent: null } } as unknown as StashScene;
    const w = await install([title(1, "QXZV-718")], { stashdb: [theirs], files: { "QXZV-718 Harbour Lights.mp4": video() } });
    await scan(w);
    assert.deepEqual(localTo(w), [uuid(500)]);
    assert.deepEqual(w.asked(), []);
  }));

  it("stays its Local Scene's when it is read again after JAVStash has the title", withClock(T0, async () => {
    const file = video();
    const w = await install([], { files: { "QXZV-718.mp4": file } });
    await scan(w);
    const [local] = w.held();
    assert.match(local!, /^local-/);
    const late = title(1, "QXZV-718");
    w.site.db.scenes.push(late);
    await sceneIndex(w.h).put("javstash", [{ ...late, id: javs(1) }]);
    file.mtime! += 60_000;
    mock.timers.setTime(Date.now() + DAY);
    await scan(w);
    assert.deepEqual(w.held(), [local]);
  }));

  it("is its title's by fingerprint before any code is read", withClock(T0, async () => {
    const file = { ...video(1800), oshash: "00000000000000aa" } as FakeFile;
    const theirs = { ...harbour(1), fingerprints: [{ hash: "00000000000000aa", algorithm: "OSHASH", duration: 1800, submissions: 5, reports: 0 }] } as unknown as StashScene;
    const w = await install([title(1, "QXZV-718", { duration: 1800 })], { stashdb: [theirs], files: { "QXZV-718.mp4": file } });
    await scan(w);
    assert.deepEqual([localTo(w), w.asked()], [[theirs.id], []]);
  }));

  const SURELY = Array.from({ length: 20 }, (_, i) => `QXZV-${200 + i}.mp4`);
  const OTHERS = [...Array.from({ length: 20 }, (_, i) => `Lydia-Harbour-Video-${100 + i}.mp4`), ...Array.from({ length: 20 }, (_, i) => `Harbour305.16.06.${10 + i}.mp4`), "plain.mp4", "HARBOUR-305.16.06.24.mp4"];
  const many = () => Object.fromEntries([...SURELY, ...OTHERS].map((name) => [name, video()]));

  it("is a Local Scene's with a rejected key, as with none, after one request", withClock(T0, async () => {
    const w = await install([title(1, "QXZV-200")], { files: many(), stashdb: [] });
    w.instead.answer = FAILS["its key rejected"];
    await scan(w);
    assert.equal(w.held().length, 62);
    assert.equal(w.at.length, 1);
  }));

  for (const failure of ["no connection", "asked too often"] as const) {
    it(`waits a day at most with ${failure} when its name is surely a code, and no other file does`, withClock(T0, async () => {
      const w = await install([title(1, "QXZV-200")], { files: many(), stashdb: [] });
      w.instead.answer = FAILS[failure];
      await scan(w);
      assert.equal(w.held().length, OTHERS.length);
      assert.equal(w.at.length, 1);
      for (let hour = 1; hour <= 23; hour++) {
        mock.timers.setTime(T0 + hour * 3_600_000);
        await scan(w);
      }
      assert.equal(w.held().length, OTHERS.length);
      assert.ok(w.at.length <= 24, `${w.at.length} requests in a day`);
      mock.timers.setTime(T0 + 25 * 3_600_000);
      await scan(w);
      assert.equal(w.held().length, 62);
    }));
  }

  it("is tried again at the next scan when JAVStash cannot be reached", withClock(T0, async () => {
    const w = await install([title(1, "QXZV-718")], { files: { "QXZV-718.mp4": video() } });
    w.site.down = true;
    await scan(w);
    assert.deepEqual(w.held(), []);
    w.site.down = false;
    mock.timers.setTime(Date.now() + DAY);
    await scan(w);
    assert.deepEqual(w.held(), [javs(1)]);
  }));
});
