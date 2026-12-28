// The Trending list of the sources that have one, StashDB and JAVStash (`src/catalogue/trending.ts`): the Group, the built-in
// saved filter, the word "trending", the VR list and what is Prepared ahead, with either key or both. Driven as Ether drives the
// plugin, over both sites' fakes; JAVStash's fails the test when a rule of JAVStash's is broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { KEPT_FOR_OTHERS } from "../src/catalogue/index-keeping.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_GAP_MS } from "../src/javstash/client.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { queueTrending, TRENDING_PREWARM } from "../src/playback/prewarm.ts";
import { readQueue } from "../src/playback/prewarm-queue.ts";
import { handle, VR_ADAPTER_PREFIX } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

const T0 = Date.parse("2026-12-28T10:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;
const uuid = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const VR = { id: uuid(8001), name: "VR専用" };
const OUTDOORS = { id: uuid(8002), name: "Outdoors" };

/** Scene `n` of a source, `n` days old; an even one was made outdoors. */
const scene = (n: number, title: string): StashScene =>
  ({ ...FakeStashDB.scene(n, T0 - 400 * DAY - n * 60_000), id: uuid(n), title: `${title} ${n}`, code: `PIER-${n}`, release_date: new Date(T0 - n * DAY).toISOString().slice(0, 10), duration: 3600, tags: n % 2 === 0 ? [VR, OUTDOORS] : [VR] }) as StashScene;
/** A source's Scenes from number `from` on, and what it answers when asked which are trending: `list`, by number. */
function sourceOf(title: string, from: number, count: number, list: number[]) {
  const scenes = Array.from({ length: count }, (_, i) => scene(from + i, title));
  return { scenes, list };
}

/** What a site says is trending, and how often it was asked. */
interface Trends {
  list: number[];
  down: boolean;
  /** When it was asked, and for how many. */
  asked: [at: number, most: number][];
}

/** StashDB's Scenes are 1 to 60 and JAVStash's 101 to 160, all in the index but those `unread` of JAVStash's; each source has a key. */
async function install({ stashdb = [1, 2, 3, 4], javstash = [101, 102, 103], walked = true }: { stashdb?: number[]; javstash?: number[]; walked?: boolean } = {}) {
  const [ours, theirs] = [sourceOf("Lamp", 1, 60, stashdb), sourceOf("Pier", 101, 60, javstash)];
  const db = new FakeStashDB();
  db.scenes = ours.scenes;
  const site = new FakeJavStash(theirs.scenes);
  const trends = (of: FakeStashDB, list: number[]): Trends => {
    const it: Trends = { list, down: false, asked: [] };
    Object.assign(of, {
      trending: async (most: number) => {
        it.asked.push([Date.now(), most]);
        if (it.down) throw new Error("connection refused");
        return it.list.slice(0, most).map((n) => of.scenes.find((s) => s.id === uuid(n))!);
      },
    });
    return it;
  };
  const h = new MemoryHost({ sources: {} });
  h.origin = "http://192.168.1.20:32720";
  h.mount = "/deovr";
  h.secrets.set(API_KEY_SECRET, "key");
  h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
  const settings: Record<string, unknown> = { hintProviders: false, recentDays: 0, theporndbRecentDays: 0, prepareAhead: false, vrOnly: false };
  (h as unknown as { settings: unknown }).settings = { get: () => settings };
  /** Every request to JAVStash, and when. */
  const sent: { at: number; request: HostFetchRequest }[] = [];
  const wire = stashdbFetch(db);
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    if (!site.owns(request)) return wire(request);
    sent.push({ at: Date.now(), request });
    return site.fetch(request);
  });
  // StashDB's walk is over, so its hourly sync runs.
  await sceneIndex(h).put("stashdb", ours.scenes);
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 60, total: 60, caughtUp: true }, upkept: { at: Date.now(), rows: 0 } }));
  const w = { h, db, site, settings, sent, stashdb: trends(db, stashdb), javstash: trends(site.db, javstash), work: () => runBackgroundWork(w), later: (ms: number) => mock.timers.setTime(Date.now() + ms) };
  if (walked) await w.work();
  return w;
}
type Install = Awaited<ReturnType<typeof install>>;

const only = (w: Install, source: "stashdb" | "javstash" | "none") => {
  if (source !== "stashdb") w.h.secrets.delete(API_KEY_SECRET);
  if (source !== "javstash") w.h.secrets.delete(JAVSTASH_KEY_SECRET);
};

const FOUND = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id } } }";
const number = (id: string) => Number(id.slice(-12));
const IN_GROUP = { groups: { value: ["trending"], modifier: "INCLUDES", depth: 0 } };
async function find(w: Install, filter: Record<string, unknown>, scene_filter: Record<string, unknown> = {}): Promise<{ count: number; found: number[] }> {
  const { count, scenes } = (await stashGraphQL(w, "FindScenes", FOUND, { filter: { page: 1, per_page: 40, ...filter }, scene_filter })).findScenes as { count: number; scenes: { id: string }[] };
  return { count, found: scenes.map((s) => number(s.id)) };
}
const inGroup = async (w: Install) => (await find(w, {}, IN_GROUP)).found;
const byWord = async (w: Install) => (await find(w, { q: "trending" })).found;

/** The Trending Group as StashFlow's Groups tab has it; undefined when it is not there. */
async function group(w: Install): Promise<{ name: string; synopsis: string; scene_count: number } | undefined> {
  const { groups } = (await stashGraphQL(w, "FindGroups", "query FindGroups($filter: FindFilterType) { findGroups(filter: $filter) { count groups { id name synopsis scene_count } } }", { filter: {} })).findGroups as { groups: { id: string; name: string; synopsis: string; scene_count: number }[] };
  return groups.find((g) => g.id === "trending");
}
/** The built-in saved filter's name; undefined when it is not there. */
async function savedFilter(w: Install): Promise<string | undefined> {
  const list = (await stashGraphQL(w, "FindSavedFiltersByMode", "query FindSavedFiltersByMode($mode: FilterMode) { findSavedFilters(mode: $mode) { id name } }", { mode: "SCENES" })).findSavedFilters as { id: string; name: string }[];
  return list.find((f) => f.id === "trending")?.name;
}
/** A VR player's Trending list, once Background work fetched what it shows. */
async function vrList(w: Install): Promise<number[] | undefined> {
  const library = async () => {
    const reply = await handle({ method: "GET", path: `${VR_ADAPTER_PREFIX}/`, headers: { "X-Ether-Viewer": "12", "X-Ether-Origin": w.h.origin! } }, w.h);
    return (reply.body as unknown as { scenes: { name: string; list: { video_url: string }[] }[] }).scenes;
  };
  await library();
  w.later(60_000);
  await w.work();
  return (await library()).find((l) => l.name === "Trending")?.list.map((s) => number(s.video_url));
}

const MIXED = [1, 101, 2, 102, 3, 103, 4];
const TEXT = (where: string) => `What is trending on ${where} this week, most trending first, refreshed daily.`;

describe("Trending, with either key or both", () => {
  it("is JAVStash's with its key alone, everywhere", withClock(T0, async () => {
    const w = await install();
    only(w, "javstash");
    assert.deepEqual(await inGroup(w), [101, 102, 103]);
    assert.deepEqual(await byWord(w), [101, 102, 103]);
    const { name, synopsis, scene_count } = (await group(w))!;
    assert.deepEqual([name, synopsis, scene_count], ["Trending on JAVStash", TEXT("JAVStash"), 3]);
    assert.equal(await savedFilter(w), "Trending on JAVStash");
    assert.deepEqual(await vrList(w), [101, 102, 103]);
  }));

  it("is StashDB's with its key alone", withClock(T0, async () => {
    const w = await install();
    only(w, "stashdb");
    assert.deepEqual(await inGroup(w), [1, 2, 3, 4]);
    assert.deepEqual(await byWord(w), [1, 2, 3, 4]);
    const { name, synopsis, scene_count } = (await group(w))!;
    assert.deepEqual([name, synopsis, scene_count], ["Trending on StashDB", TEXT("StashDB"), 4]);
    assert.equal(await savedFilter(w), "Trending on StashDB");
    assert.deepEqual(await vrList(w), [1, 2, 3, 4]);
  }));

  it("takes a Scene of each in turn with both, StashDB's first", withClock(T0, async () => {
    const w = await install();
    assert.deepEqual(await inGroup(w), MIXED);
    assert.deepEqual(await byWord(w), MIXED);
    assert.deepEqual((await find(w, { sort: "trending" })).found, MIXED, "as Kodi asks for it");
    const { name, synopsis, scene_count } = (await group(w))!;
    assert.deepEqual([name, synopsis, scene_count], ["Trending", TEXT("StashDB and JAVStash"), 7]);
    assert.equal(await savedFilter(w), "Trending");
    assert.deepEqual(await vrList(w), MIXED);
  }));

  it("has a title of both lists once, as JAVStash's, at the better of its places, and as StashDB's without JAVStash", withClock(T0, async () => {
    /** StashDB's second is JAVStash's third, and its fourth one that is not trending on JAVStash. */
    const paired = async () => {
      const w = await install();
      const again = (n: number, code: string) => ({ ...w.db.scenes.find((s) => s.id === uuid(n))!, code, release_date: "2026-09-10", duration: 7200 }) as StashScene;
      await sceneIndex(w.h).put("stashdb", [again(2, "pier00103"), again(4, "PIER-0120")]);
      return w;
    };
    const w = await paired();
    const once = [1, 101, 103, 102, 3, 120];
    assert.deepEqual([await inGroup(w), await byWord(w), (await group(w))!.scene_count], [once, once, 6]);
    assert.deepEqual(await vrList(w), once);
    // JAVStash's are an hour long: too short, so the two are there as StashDB's.
    w.settings.minMinutes = 90;
    assert.deepEqual(await inGroup(w), [2, 4]);
    const without = await paired();
    only(without, "stashdb");
    assert.deepEqual([await inGroup(without), await byWord(without)], [[1, 2, 3, 4], [1, 2, 3, 4]]);
  }));

  it("is not there with neither", withClock(T0, async () => {
    const w = await install();
    only(w, "none");
    assert.equal(await group(w), undefined);
    assert.equal(await savedFilter(w), undefined);
    assert.deepEqual([await inGroup(w), await byWord(w)], [[], []]);
  }));

  it("loses a source's Scenes with its key or its card, and has them again once it is back", withClock(T0, async () => {
    const w = await install();
    for (const [secret, key, card, left, name] of [[JAVSTASH_KEY_SECRET, FakeJavStash.KEY, "javstash", [1, 2, 3, 4], "Trending on StashDB"], [API_KEY_SECRET, "key", "stashdb", [101, 102, 103], "Trending on JAVStash"]] as const) {
      const isLeft = async () => {
        assert.deepEqual([await inGroup(w), await byWord(w)], [left, left]);
        assert.deepEqual([(await group(w))!.name, await savedFilter(w)], [name, name]);
      };
      w.h.secrets.delete(secret);
      await isLeft();
      w.h.secrets.set(secret, key);
      assert.deepEqual(await inGroup(w), MIXED);
      w.settings[`integration.${card}.enabled`] = false;
      await isLeft();
      w.settings[`integration.${card}.enabled`] = true;
      assert.deepEqual(await inGroup(w), MIXED);
    }
  }));

  it("goes on past its first page, each Scene once, with one count", withClock(T0, async () => {
    const upTo = (n: number, from: number) => Array.from({ length: n }, (_, i) => from + i);
    const w = await install({ stashdb: upTo(60, 1), javstash: upTo(30, 101) });
    // One that JAVStash has since deleted: no gap is left where it was.
    w.site.db.scenes = w.site.db.scenes.filter((s) => s.id !== uuid(105));
    await sceneIndex(w.h).remove([`javs-${uuid(105)}`]);
    const want = upTo(60, 1).flatMap((n) => (n <= 30 ? [n, 100 + n] : [n])).filter((n) => n !== 105);
    for (const [filter, criteria] of [[{ q: "trending" }, {}], [{}, IN_GROUP]] as const) {
      const pages = [];
      for (const page of [1, 2, 3, 4]) pages.push(await find(w, { ...filter, page, per_page: 25 }, criteria));
      assert.deepEqual(pages.map((p) => p.count), [89, 89, 89, 89]);
      assert.deepEqual(pages.map((p) => p.found.length), [25, 25, 25, 14]);
      assert.deepEqual(pages.flatMap((p) => p.found), want);
    }
    assert.equal((await group(w))!.scene_count, 89);
  }));

  it("is narrowed by the other words and criteria", withClock(T0, async () => {
    const w = await install();
    assert.deepEqual((await find(w, { q: "trending outdoors" })).found, [2, 102, 4]);
    assert.deepEqual(await find(w, { q: "trending" }, { ...IN_GROUP, title: { value: "Pier", modifier: "INCLUDES" } }), { count: 3, found: [101, 102, 103] });
  }));
});

describe("JAVStash's trending Scenes, as they are fetched", () => {
  it("take a turn of its pace, with the Owner's username, once a day", withClock(T0, async () => {
    const w = await install();
    const [[, most]] = w.javstash.asked as [[number, number]];
    assert.equal(most, 500);
    const mine = w.sent.filter(({ request }) => /TRENDING/.test(String(request.body)));
    assert.equal(mine.length, 1);
    assert.match(mine[0]!.request.headers!["User-Agent"]!, /^ether-adult-scenes\/.* \(user: someone\)$/);
    w.sent.forEach(({ at }, i) => i > 0 && assert.ok(at - w.sent[i - 1]!.at >= JAVSTASH_GAP_MS, `request ${i}`));
    for (let hour = 0; hour < 22; hour++) {
      w.later(HOUR);
      await w.work();
    }
    assert.equal(w.javstash.asked.length, 1, "not again the same day");
    w.javstash.list = [105, 101];
    w.later(3 * HOUR);
    await w.work();
    assert.equal(w.javstash.asked.length, 2);
    only(w, "javstash");
    assert.deepEqual(await inGroup(w), [105, 101]);
  }));

  it("are in the lists before the walk has come to them, and with no room for the walk", withClock(T0, async () => {
    const w = await install({ javstash: [160, 101], walked: false });
    only(w, "javstash");
    w.h.durableQuotaBytes = KEPT_FOR_OTHERS;
    await w.work();
    assert.equal(w.site.db.askedByDate.length, 0, "the walk stands still");
    assert.deepEqual(await inGroup(w), [160, 101]);
  }));

  it("leave the last list, and StashDB's, when JAVStash fails or has none, and are asked for again within the hour", withClock(T0, async () => {
    const w = await install();
    for (const fail of [() => void (w.javstash.down = true), () => void (w.javstash.list = [])]) {
      w.javstash.asked.length = 0;
      fail();
      w.later(DAY + HOUR);
      await w.work();
      assert.equal(w.javstash.asked.length, 1);
      await w.work();
      assert.equal(w.javstash.asked.length, 1, "not every call");
      assert.deepEqual(await inGroup(w), MIXED);
      restartInstanceForTest(w.h);
      w.later(HOUR + 60_000);
      await w.work();
      assert.equal(w.javstash.asked.length, 2);
      w.javstash.down = false;
      w.javstash.list = [103, 102, 101];
      w.later(HOUR + 60_000);
      await w.work();
      assert.deepEqual(await inGroup(w), [1, 103, 2, 102, 3, 101, 4]);
      w.javstash.list = [101, 102, 103];
      w.later(DAY + HOUR);
      await w.work();
    }
    assert.ok(w.h.logs.some((l) => /JAVStash's trending Scenes could not be fetched/.test(l)));
  }));

  it("stay when StashDB fails", withClock(T0, async () => {
    const w = await install();
    w.stashdb.down = true;
    w.javstash.list = [104, 105];
    w.later(DAY + HOUR);
    await w.work();
    assert.deepEqual(await inGroup(w), [1, 104, 2, 105, 3, 4]);
  }));

  it("never come from JAVStash: a first ask that fails lists StashDB's alone", withClock(T0, async () => {
    const w = await install({ walked: false });
    w.javstash.down = true;
    await w.work();
    assert.deepEqual(await inGroup(w), [1, 2, 3, 4]);
    only(w, "javstash");
    assert.deepEqual([await inGroup(w), (await group(w))!.scene_count], [[], 0]);
  }));
});

describe("Trending Scenes Prepared ahead", () => {
  const upTo = (n: number, from: number) => Array.from({ length: n }, (_, i) => from + i);
  const queued = async (w: Install) => (await readQueue(w.h.kv)).ids.map(number);

  it("are the top of the mix, no more of them than with one source", withClock(T0, async () => {
    const w = await install({ stashdb: upTo(30, 1), javstash: upTo(30, 101) });
    w.later(60_000);
    const { length } = w.sent;
    assert.equal(await queueTrending(w.h, Date.now()), TRENDING_PREWARM);
    assert.deepEqual(await queued(w), [1, 101, 2, 102, 3, 103, 4, 104, 5, 105]);
    assert.equal(w.sent.length, length + 1, "JAVStash's in one request");
    assert.equal(await queueTrending(w.h, Date.now()), 0, "once a day");
  }));

  it("are none of a source whose key is gone", withClock(T0, async () => {
    for (const [source, want] of [["javstash", upTo(10, 101)], ["stashdb", upTo(10, 1)]] as const) {
      const w = await install({ stashdb: upTo(30, 1), javstash: upTo(30, 101) });
      only(w, source);
      w.later(60_000);
      assert.equal(await queueTrending(w.h, Date.now()), TRENDING_PREWARM);
      assert.deepEqual(await queued(w), want);
    }
  }));
});
