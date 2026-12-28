// New Releases Matched against every Scene of the Scene index (`src/playback/feed-scenes.ts`; #226): the feed's
// steps on an install whose StashDB answers over the host's HTTP, so its requests are counted, and the
// Matching of recorded Release names compared with what asking StashDB about each gives.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it, mock } from "node:test";

import { ENABLED_SETTING } from "../src/catalogue/integration.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { leadNames, sceneName, sceneOfRelease, scenesInIndex } from "../src/playback/feed-scenes.ts";
import { FEED_EVERY_MS, FEED_STATE_KEY, feedStep, LATER_MS, readFeedState } from "../src/playback/feed.ts";
import type { Candidate } from "../src/playback/search.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { dayOf } from "../src/rolling-window/seen.ts";
import { lookedUpOn } from "../src/testing/rolling-window.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { stashdbSource } from "../src/stashdb/source.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { withClock } from "../src/testing/theporndb-install.ts";
import { indexFilled } from "../src/testing/work.ts";
import { THEPORNDB_INDEX_KEY } from "../src/theporndb/index-state.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";
import { sceneFromThePornDB } from "../src/theporndb/source.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const daysAgo = (n: number) => new Date(T0 - n * DAY).toISOString().slice(0, 10);

let ids = 100_000;
const performerIds = new Map<string, string>();
/** A Performer credited under `name`, with these aliases; the same name is the same Performer. */
const credit = (name: string, aliases: string[] = []) => {
  if (!performerIds.has(name)) performerIds.set(name, uuid(ids++));
  return { as: null, performer: { id: performerIds.get(name)!, name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases } };
};
const scene = (n: number, title: string, date: string, performers: ReturnType<typeof credit>[], studio = "Brazzers Exxtra", over: Partial<StashScene> = {}): StashScene =>
  ({ ...FakeStashDB.scene(n, T0), id: uuid(n), title, release_date: date, duration: 1800, studio: { id: uuid(50_000 + studio.length), name: studio, parent: null }, performers, ...over }) as unknown as StashScene;

/** A Release's name as an indexer gives it. */
const named = (studio: string, date: string, words: string, tail = "XXX 1080p MP4-WRB") => `${studio} ${date.slice(2).replace(/-/g, " ")} ${words} ${tail}`;
let hashes = 1;
/** A torrent a debrid service holds: its Scene is Available once it is stored. */
const cached = (title: string, over: Partial<Candidate> = {}): Candidate => ({ title, infoHash: (hashes++).toString(16).padStart(40, "0"), seeders: 5, indexer: "x", cached: true, ...over });

interface World {
  settings?: Record<string, unknown>;
  /** Whether the index answers lists. */
  filled?: boolean;
  /** StashDB's Scenes the index has not heard of yet. */
  notIndexed?: StashScene[];
}

async function install(scenes: StashScene[], { settings = {}, filled = true, notIndexed = [] }: World = {}) {
  const db = new FakeStashDB();
  db.scenes = [...scenes, ...notIndexed];
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  const set: Record<string, unknown> = { hintProviders: false, recentDays: 3, ...settings };
  (h as unknown as { settings: unknown }).settings = { get: () => set };
  const wire = stashdbFetch(db);
  const tpdb = new FakeThePornDB(() => Date.now());
  const feed: Candidate[] = [];
  const world = {
    h, db, tpdb, feed,
    /** StashDB's requests by their query's name, and what the indexers were asked. */
    asked: [] as string[],
    byId: [] as number[],
    indexers: [] as unknown[],
    refuses: (_query: string): boolean => false,
    usenet: undefined as Record<string, unknown> | undefined,
    held: () => h.storedItems(KIND).map((i) => i.title).sort(),
    item: (n: number) => h.storedItems(KIND).find((i) => i.id === uuid(n)) as KindItemInput | undefined,
    releases: async (n: number) => (await new ReleaseStore(h).get(uuid(n)))?.releases.length ?? 0,
  };
  (h as unknown as { http: unknown }).http = httpOf((request: HostFetchRequest) => {
    if (new URL(request.url).hostname !== "stashdb.org") return tpdb.fetch(request);
    const { query, variables } = JSON.parse(request.body ?? "{}") as { query: string; variables: Record<string, unknown> };
    world.asked.push(/^query (\w+)/.exec(query)?.[1] ?? "?");
    if (query.startsWith("query ScenesById(")) world.byId.push(Object.keys(variables).length);
    if (world.refuses(query)) return { status: 500, headers: {}, body: "" };
    return wire(request);
  });
  (h as unknown as { sources: unknown }).sources = {
    resolve: (q: { kind: string; infoHashes?: string[]; candidate?: { nzbRef?: string } }) => {
      if (q.kind === "indexer_search") world.indexers.push(q);
      if (q.kind === "usenet_check" && world.usenet) return { candidates: [{ nzbRef: q.candidate!.nzbRef, usenetCheck: world.usenet }] };
      return { candidates: q.kind === "indexer_search" ? feed : [] };
    },
  };
  await sceneIndex(h).put("stashdb", scenes);
  if (filled) await indexFilled(h);
  return world;
}
type Install = Awaited<ReturnType<typeof install>>;

/** The feed's steps until it is done; how many there were. */
async function run(w: Install, now = Date.now()): Promise<number> {
  for (let i = 1; i < 200; i++) if ((await feedStep(w.h, now, () => 0)).done) return i;
  throw new Error("the feed did not finish");
}

describe("a new Release of a Scene Ether does not hold", () => {
  it("makes it held and Available, with its Release, its Rolling window begun", withClock(T0, async () => {
    const w = await install([scene(1, "Corrupting Abstinence", daysAgo(40), [credit("Nomi Carter")]), scene(2, "Another One", daysAgo(41), [credit("Nomi Carter")])]);
    w.feed.push(cached(named("BrazzersExxtra", daysAgo(40), "Nomi Carter Corrupting Abstinence")));
    await run(w);
    assert.deepEqual(w.held(), ["Corrupting Abstinence"]);
    assert.equal((w.item(1)!.fields as Record<string, unknown>).availability, "yes");
    assert.equal(await w.releases(1), 1);
    assert.equal(await lookedUpOn(w.h, uuid(1)), dayOf(T0));
    assert.equal(w.indexers.length, 1, "the feed's one read");
    assert.deepEqual(w.asked, ["ScenesById"], "StashDB's one request");
  }));

  it("keeps it for a Release to be downloaded or checked at Play, not Available yet", withClock(T0, async () => {
    const w = await install([scene(1, "Corrupting Abstinence", daysAgo(5), [credit("Nomi Carter")])]);
    const { infoHash: _, cached: __, ...release } = cached(named("BrazzersExxtra", daysAgo(5), "Nomi Carter Corrupting Abstinence"));
    w.feed.push({ ...release, nzbRef: "https://nzb/1" });
    await run(w);
    assert.equal((w.item(1)!.fields as Record<string, unknown>).availability, "no");
    assert.equal(await w.releases(1), 1);
  }));

  it("does not keep it for an incomplete NZB", withClock(T0, async () => {
    const w = await install([scene(1, "Corrupting Abstinence", daysAgo(5), [credit("Nomi Carter")])]);
    const { infoHash: _, cached: __, ...release } = cached(named("BrazzersExxtra", daysAgo(5), "Nomi Carter Corrupting Abstinence"));
    w.feed.push({ ...release, nzbRef: "https://nzb/1" });
    w.usenet = { available: false, checked: 30, missing: 9 };
    await run(w);
    assert.deepEqual(w.held(), []);
    assert.equal(await lookedUpOn(w.h, uuid(1)), null);
  }));

  it("does not keep one What to import leaves out, held or not", withClock(T0, async () => {
    const scenes = [scene(1, "Corrupting Abstinence", daysAgo(1), [credit("Nomi Carter")]), scene(2, "Poolside", daysAgo(1), [credit("Simone Kitty")], "Evil Angel")];
    const w = await install(scenes, { settings: { excludeStudios: ["Brazzers Exxtra"] } });
    w.feed.push(cached(named("BrazzersExxtra", daysAgo(1), "Nomi Carter Corrupting Abstinence")), cached(named("EvilAngel", daysAgo(1), "Simone Kitty Poolside")));
    await run(w);
    assert.deepEqual(w.held(), ["Poolside"]);
    assert.equal(await w.releases(1), 0);
  }));

  it("finds it by the Performer the Release starts with, and by no other", withClock(T0, async () => {
    const w = await install([
      scene(1, "Corrupting Abstinence", daysAgo(5), [credit("Ana Lee"), credit("Nomi Carter May")]),
      scene(2, "Poolside", daysAgo(6), [credit("Simone Kitty"), credit("Ana Lee")], "Evil Angel"),
    ]);
    w.feed.push(cached(named("BrazzersExxtra", daysAgo(5), "Nomi Carter May Corrupting Abstinence")), cached(named("EvilAngel", daysAgo(6), "Poolside Ana Lee")));
    await run(w);
    assert.deepEqual(w.held(), ["Corrupting Abstinence"], "as when StashDB was asked");
  }));

  it("keeps one dated tomorrow only when it starts at once", withClock(T0, async () => {
    const w = await install([scene(1, "Corrupting Abstinence", daysAgo(-1), [credit("Nomi Carter")]), scene(2, "Poolside", daysAgo(-1), [credit("Simone Kitty")], "Evil Angel")]);
    const { infoHash: _, cached: __, ...release } = cached(named("BrazzersExxtra", daysAgo(-1), "Nomi Carter Corrupting Abstinence"));
    w.feed.push({ ...release, nzbRef: "https://nzb/1" }, cached(named("EvilAngel", daysAgo(-1), "Simone Kitty Poolside")));
    await run(w);
    assert.deepEqual(w.held(), ["Poolside"]);
  }));

  it("does not keep one with a Performer under 18 on its date, found in the index or by asking StashDB (ADR-0013)", withClock(T0, async () => {
    const born = (name: string, birth_date: string) => ({ ...credit(name), performer: { ...credit(name).performer, birth_date } });
    const scenes = [scene(1, "Harbour Lights", daysAgo(40), [born("Ada Quay", "2010-01-01")]), scene(2, "Harbour Morning", daysAgo(41), [born("Eve Shore", "1990-01-01")])];
    for (const filled of [true, false]) {
      const w = await install(scenes, { filled });
      for (const s of scenes) w.feed.push(cached(named("BrazzersExxtra", s.release_date!, `${s.performers[0]!.performer.name} ${s.title}`)));
      await run(w);
      assert.deepEqual([w.held(), await w.releases(1), await w.releases(2)], [["Harbour Morning"], 0, 1], `the index ${filled ? "whole" : "not filled"}`);
    }
    // Only JAVStash has the birth date, for the title of the same code.
    const [ofJavStash, ofStashDb] = ["2010-01-01", ""].map((born_, n) => ({ ...scene(n + 3, "Harbour Night", daysAgo(40), [born("Ada Quay", born_)]), code: "HARB-300" }));
    const w = await install([{ ...ofStashDb!, performers: [credit("Ada Quay")] }]);
    await sceneIndex(w.h).put("javstash", [{ ...ofJavStash!, id: `javs-${uuid(3)}` }]);
    w.feed.push(cached(named("BrazzersExxtra", ofStashDb!.release_date!, "Ada Quay Harbour Night")));
    await run(w);
    assert.deepEqual([w.held(), await w.releases(4)], [[], 0]);
  }));

  it("is as before until the index answers lists: StashDB is asked about each Release", withClock(T0, async () => {
    const w = await install([scene(1, "Corrupting Abstinence", daysAgo(40), [credit("Nomi Carter")])], { filled: false });
    w.feed.push(cached(named("BrazzersExxtra", daysAgo(40), "Nomi Carter Corrupting Abstinence")));
    await run(w);
    assert.deepEqual(w.held(), ["Corrupting Abstinence"]);
    assert.ok(!w.asked.includes("ScenesById"));
    assert.equal(w.db.scenesOnAsked.length, 1);
  }));

  for (const filled of [true, false]) {
    it(`asks StashDB itself while its card is off, the index ${filled ? "whole" : "not filled"}`, withClock(T0, async () => {
      const release = scene(1, "Corrupting Abstinence", daysAgo(40), [credit("Nomi Carter")]);
      const w = await install(filled ? [release] : [], { settings: { [ENABLED_SETTING]: false }, filled, notIndexed: filled ? [] : [release] });
      w.feed.push(cached(named("BrazzersExxtra", daysAgo(40), "Nomi Carter Corrupting Abstinence")));
      await run(w);
      assert.deepEqual(w.held(), ["Corrupting Abstinence"]);
      assert.equal(await w.releases(1), 1);
    }));
  }
});

describe("names that nearly fit an indexed Scene", () => {
  const FTV = "FTV Girls";
  it("are refused, each for the one thing that differs", withClock(T0, async () => {
    const date = "2026-12-11";
    const w = await install([scene(1, "Sapphic Morning", date, [credit("Nomi Carter")], "TeamSkeet Selects", { studio: { id: uuid(50_001), name: "TeamSkeet Selects", parent: { id: uuid(50_002), name: "TeamSkeet" } } as never })]);
    w.feed.push(
      ...[
        named("EvilAngel", date, "Nomi Carter Late Swim"),
        // It starts as the Studio does.
        named("TeamSpirit", date, "Nomi Carter Late Swim"),
        // A word of the title only in the tech tail.
        named("EvilAngel", date, "Nomi Carter Late Swim", "XXX 1080p MP4-MORNING"),
        // The date the other way round: 26 12 11 is 2026-12-11, 11 12 26 is 2011-12-26.
        "TeamSkeetSelects 11 12 26 Nomi Carter Sapphic Morning XXX 1080p MP4-WRB",
        named("TeamSkeetSelects", "2026-12-12", "Nomi Carter Sapphic Morning"),
        named("TeamSkeetSelects", date, "Simone Kitty Sapphic Morning"),
        named("TeamSkeetSelects", date, "Nomi Carter Sapphic Morning SiteRip"),
        named("TeamSkeetSelects", date, "Nomi Carter Sapphic Morning", "XXX IMAGESET-FuGLi"),
        named("TeamSkeetSelects", date, "Nomi Carter Sapphic Morning BTS"),
      ].map((title) => cached(title)),
    );
    await run(w);
    assert.deepEqual(w.held(), []);
    w.feed.push(cached(named("TeamSkeetSelects", date, "Nomi Carter Sapphic Morning")));
    await run(w, T0 + FEED_EVERY_MS);
    assert.deepEqual(w.held(), ["Sapphic Morning"]);
  }));

  it("never go to a Scene of the day in place of one the index has not heard of", withClock(T0, async () => {
    const date = daysAgo(2);
    for (const [indexed, newer] of [["Poolside", "Sunrise"], ["First Anal", "First Date"], ["Poolside", "Poolside Sunrise"]] as const) {
      const w = await install([scene(1, indexed, date, [credit("Lily Lane")], FTV)], { notIndexed: [scene(2, newer, date, [credit("Lily Lane")], FTV)] });
      w.feed.push(cached(named("FTVGirls", date, `Lily Lane ${newer}`)));
      await run(w);
      assert.deepEqual(w.held(), [newer]);
    }
  }));

  it("do not go by the day a Scene was made, nor by a month alone", withClock(T0, async () => {
    const her = [credit("Lily Lane")];
    const w = await install([scene(1, "Poolside", null as never, her, FTV, { production_date: daysAgo(3) }), scene(2, "Sunrise", "2026-12", her, FTV)]);
    w.feed.push(cached(named("FTVGirls", daysAgo(3), "Lily Lane Poolside")), cached(named("FTVGirls", "2026-12-01", "Lily Lane Sunrise")));
    await run(w);
    assert.deepEqual(w.held(), []);
  }));

  it("go to the Scene of the day whose title they carry, also one the index has not heard of", withClock(T0, async () => {
    const date = daysAgo(2);
    const her = [credit("Lily Lane")];
    const w = await install([scene(1, "Beautifully Flexible - Unique Spreads", date, her, FTV), scene(2, "Beautifully Flexible - More Please", date, her, FTV)], {
      notIndexed: [scene(3, "White Princess", date, her, FTV)],
    });
    w.feed.push(cached(named("FTVGirls", date, "Lily Lane More Please")), cached(named("FTVGirls", date, "Lily Lane White Princess")));
    await run(w);
    assert.deepEqual(w.held(), ["Beautifully Flexible - More Please", "White Princess"], "never Unique Spreads");
  }));

  it("that fit two Scenes of the day are StashDB's to answer, as before", withClock(T0, async () => {
    const date = daysAgo(2);
    const her = [credit("Lily Lane")];
    const scenes = [scene(1, "Unique Spreads", date, her, FTV), scene(2, "More Please", date, her, FTV)];
    const release = named("FTVGirls", date, "Lily Lane");
    const w = await install(scenes);
    w.feed.push(cached(`${release} And More`));
    const before = await install(scenes, { filled: false });
    before.feed.push(cached(`${release} And More`));
    await run(w);
    await run(before);
    assert.deepEqual(w.held(), before.held());
  }));
});

describe("what the feed asks for", () => {
  it("a few requests of StashDB for hundreds of Releases, and one read of the indexers", withClock(T0, async () => {
    const LETTERS = "abcdefghijklmnopqrstuvwxyz";
    const woman = (i: number) => `Woman ${LETTERS[Math.floor(i / 26)]}${LETTERS[i % 26]}x`;
    const scenes = Array.from({ length: 100 }, (_, i) => scene(i + 1, `Harbour Title ${LETTERS[i % 26]}${i}`, daysAgo(4 + (i % 10)), [credit(woman(i))]));
    const w = await install(scenes);
    w.feed.push(
      ...scenes.map((s, i) => cached(named("BrazzersExxtra", s.release_date!, `${woman(i)} ${s.title}`))),
      ...Array.from({ length: 150 }, (_, i) => cached(named("SomeOther", daysAgo(4), `${woman(i + 200)} Unknown Clip`))),
    );
    const steps = await run(w);
    assert.equal(w.held().length, 100);
    assert.ok(w.byId.length <= 7, `${w.byId.length} requests by id`);
    assert.deepEqual([...new Set(w.asked)], ["ScenesById"], "and no other request");
    assert.ok(steps <= 12, `${steps} steps`);
    assert.equal(w.indexers.length, 1);
  }));

  it("a step does a bounded part of a feed, and the next goes on from there", withClock(T0, async () => {
    const scenes = Array.from({ length: 60 }, (_, i) => scene(i + 1, `Harbour Title ${i}`, daysAgo(4), [credit(`Bounded ${"abcdefghij"[i % 10]}${"abcdef"[Math.floor(i / 10)]}x`)]));
    const w = await install(scenes);
    w.feed.push(...scenes.map((s) => cached(named("BrazzersExxtra", s.release_date!, `${s.performers[0]!.performer.name} ${s.title}`))));
    await feedStep(w.h, T0, () => 0);
    assert.equal(w.held().length, 40);
    assert.equal((await readFeedState(w.h)).queue.length, 20);
    // Storing one takes all of a step's time: each step still does one.
    let at = 0;
    await feedStep(w.h, T0, () => (at += 3_000));
    assert.equal(w.held().length, 41);
  }));

  it("fetches the Scenes found once, though storing them takes many steps", withClock(T0, async () => {
    const scenes = Array.from({ length: 30 }, (_, i) => scene(i + 1, `Harbour Title ${i}`, daysAgo(4), [credit(`Slow ${"abcdefghij"[i % 10]}${"abc"[Math.floor(i / 10)]}x`)]));
    const w = await install(scenes);
    w.feed.push(...scenes.map((s) => cached(named("BrazzersExxtra", s.release_date!, `${s.performers[0]!.performer.name} ${s.title}`))));
    let at = 0;
    for (let i = 0; i < 40 && w.held().length < 30; i++) await feedStep(w.h, T0, () => (at += 3_000));
    assert.equal(w.held().length, 30);
    assert.deepEqual(w.asked, ["ScenesById"]);
  }));

  it("asks StashDB one by one about Scenes it does not give together", withClock(T0, async () => {
    const w = await install([scene(1, "Corrupting Abstinence", daysAgo(1), [credit("Nomi Carter")])]);
    w.refuses = (query) => query.startsWith("query ScenesById(");
    w.feed.push(cached(named("BrazzersExxtra", daysAgo(1), "Nomi Carter Corrupting Abstinence")));
    await run(w);
    assert.deepEqual(w.held(), ["Corrupting Abstinence"]);
  }));

  it("looks once more for a Release whose Scene a sync brings later, without a request of an indexer for it", withClock(T0, async () => {
    const late = scene(1, "Corrupting Abstinence", daysAgo(1), [credit("Nomi Carter")]);
    const w = await install([], { notIndexed: [late] });
    w.feed.push(cached(named("BrazzersExxtra", daysAgo(1), "Nomi Carter Corrupting Abstinence")), cached(named("BrazzersExxtra", daysAgo(1), "Nobody Known Some Title")));
    await run(w);
    assert.deepEqual(w.held(), []);
    await sceneIndex(w.h).put("stashdb", [late]);
    await run(w, T0 + FEED_EVERY_MS);
    assert.deepEqual(w.held(), [], "not before its time");
    await run(w, T0 + LATER_MS);
    assert.deepEqual(w.held(), ["Corrupting Abstinence"]);
    assert.ok(w.indexers.every((q) => (q as { query: string }).query === ""), "no search");
    assert.deepEqual((await readFeedState(w.h)).later, [], "looked for once more, not again");
  }));
});

describe("a new Release of a ThePornDB Scene", () => {
  const her = { id: tpdbUuid(7, 2), _id: 7, name: "SiSi Rose", disambiguation: null, aliases: [], extras: { gender: "Female", birthday: null } };
  const theirs = { ...tpdbScene(1, daysAgo(5), T0 - DAY), title: "Behind The Booty", site: { uuid: tpdbUuid(9, 1), id: 9, parent_id: null, network_id: null, name: "Only BBC", url: null }, performers: [{ id: tpdbUuid(1001, 3), _id: 1001, name: "Sisi Rose", parent: her }] };
  const asScene = () => sceneFromThePornDB(theirs as never);
  const setUp = async (walked: boolean) => {
    const w = await install([]);
    w.h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
    w.tpdb.scenes = [theirs as never];
    w.tpdb.performers = [her as never];
    await sceneIndex(w.h).put("theporndb", [asScene()]);
    if (!walked) await w.h.kv.delete(THEPORNDB_INDEX_KEY);
    w.feed.push(cached(named("OnlyBBC", daysAgo(5), "Sisi Rose Behind The Booty")));
    return w;
  };
  const paced = async (w: Install) => {
    for (let i = 0; i < 40; i++) {
      if ((await feedStep(w.h, Date.now(), () => 0)).done) return;
      mock.timers.setTime(Date.now() + 4_000);
    }
    throw new Error("the feed did not finish");
  };

  it("makes it held and Available, without asking ThePornDB who the Performer is", withClock(T0, async () => {
    const w = await setUp(true);
    await paced(w);
    assert.deepEqual(w.held(), ["Behind The Booty"]);
    assert.equal((w.h.storedItems(KIND)[0]!.fields as Record<string, unknown>).availability, "yes");
    assert.deepEqual(w.tpdb.received.map((r) => new URL(r.url).pathname), ["/graphql"], "one request, for its Scenes by id");
  }));

  it("asks ThePornDB as before while its walk goes on, or its Scenes are not answered by id", withClock(T0, async () => {
    for (const walked of [false, true]) {
      const w = await setUp(walked);
      w.tpdb.graphqlMost = 0;
      await paced(w);
      assert.deepEqual(w.held(), ["Behind The Booty"]);
      const asked = w.tpdb.received.map((r) => new URL(r.url).pathname);
      assert.ok(asked.includes("/performers"));
      assert.equal(asked.includes("/graphql"), walked);
    }
  }));

  it("asks for the Scenes of many Releases in one request", withClock(T0, async () => {
    const w = await setUp(true);
    const woman = (i: number) => `Rosa ${"abcdefghijklmnopqrstuvwxyz"[i % 26]}${i < 26 ? "ella" : "inda"}`;
    const more = Array.from({ length: 30 }, (_, i) => {
      const performer = { ...her, id: tpdbUuid(100 + i, 2), _id: 100 + i, name: woman(i) };
      return { ...tpdbScene(i + 2, daysAgo(5), T0 - DAY), title: `Late Swim ${i}`, site: theirs.site, performers: [{ id: tpdbUuid(1100 + i, 3), _id: 1100 + i, name: woman(i), parent: performer }] };
    });
    w.tpdb.scenes.push(...(more as never[]));
    await sceneIndex(w.h).put("theporndb", more.map((s) => sceneFromThePornDB(s as never)));
    w.feed.push(...more.map((s, i) => cached(named("OnlyBBC", daysAgo(5), `${woman(i)} ${s.title}`))));
    await paced(w);
    assert.equal(w.held().length, 31);
    assert.deepEqual(w.tpdb.received.map((r) => new URL(r.url).pathname), ["/graphql"]);
  }));

  it("stores the Releases of the Scenes it has fetched, though ThePornDB answers badly from then on", withClock(T0, async () => {
    const w = await setUp(true);
    const second = { ...theirs, ...tpdbScene(2, daysAgo(6), T0 - DAY), title: "Late Swim", site: theirs.site, performers: theirs.performers };
    w.tpdb.scenes.push(second as never);
    await sceneIndex(w.h).put("theporndb", [sceneFromThePornDB(second as never)]);
    w.feed.push(cached(named("OnlyBBC", daysAgo(6), "Sisi Rose Late Swim")));
    let at = 0;
    const step = () => feedStep(w.h, Date.now(), () => (at += 3_000));
    for (let i = 0; i < 10 && w.held().length === 0; i++) await step();
    assert.equal(w.held().length, 1);
    await w.h.kv.put(FEED_STATE_KEY, JSON.stringify({ ...(await readFeedState(w.h)), bad: { release: "x", waits: 1, until: T0 + 60_000 } }));
    for (let i = 0; i < 10 && w.held().length === 1; i++) await step();
    assert.deepEqual(w.held(), ["Behind The Booty", "Late Swim"]);
  }));

  it("asks ThePornDB itself about a Scene only held, a creator site's say", withClock(T0, async () => {
    const w = await setUp(true);
    await sceneIndex(w.h).remove([asScene().id]);
    await sceneIndex(w.h).put("held", [asScene()]);
    await paced(w);
    assert.deepEqual(w.held(), ["Behind The Booty"]);
    assert.ok(!w.tpdb.received.some((r) => new URL(r.url).pathname === "/graphql"));
  }));

  it("asks nothing of ThePornDB while it answers badly, and fetches the Scene when it is asked again", withClock(T0, async () => {
    const w = await setUp(true);
    const state = await readFeedState(w.h);
    await w.h.kv.put(FEED_STATE_KEY, JSON.stringify({ ...state, bad: { release: "x", waits: 1, until: T0 + 60_000 } }));
    await paced(w);
    assert.deepEqual([w.held(), w.tpdb.received.length], [[], 0]);
    const waiting = await readFeedState(w.h);
    assert.deepEqual([waiting.putBack?.length, waiting.later?.length ?? 0], [1, 0], "it waits in one place");
    mock.timers.setTime(T0 + 2 * 60_000);
    await paced(w);
    assert.deepEqual(w.held(), ["Behind The Booty"]);
    assert.deepEqual(w.tpdb.received.map((r) => new URL(r.url).pathname), ["/graphql"]);
  }));
});

describe("recorded Release names", () => {
  interface Facts { title: string; studio: string | null; date: string | null; performers: string[]; credited?: string[]; studioAliases?: string[]; code?: string | null }
  const json = async (name: string) => JSON.parse(await readFile(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

  it("Match through the index the Scenes that asking StashDB about each Matches", async () => {
    const harvest = (await json("search-harvest-2026-11-21")) as { names: string[]; scenes: { facts: Facts }[] };
    const studios = [...(await json("studio-naming-harvest-2026-11-28")), ...(await json("studio-naming-harvest-selects-2026-11-28"))] as { scene: Facts; results: { t: string }[] }[];
    const names = (await json("release-names-2026-11-18")) as { name: string; studio: string; date: string; torrent: string; performers: string[] }[];
    const facts: Facts[] = [...harvest.scenes.map((s) => s.facts), ...studios.map((s) => s.scene), ...names.filter((n) => n.date).map((n) => ({ title: n.name, studio: n.studio, date: n.date, performers: n.performers }))];
    // The lists share some Scenes.
    const once = [...new Map(facts.map((f) => [`${f.date} ${f.title.toLowerCase()}`, f])).values()];
    const scenes = once.map((f, i) => {
      // Each credited Performer with the names that follow theirs, their aliases (`performerNames`).
      const credited = new Set(f.credited ?? f.performers);
      const performers: [string, string[]][] = [];
      for (const name of f.performers) credited.has(name) || performers.length === 0 ? performers.push([name, []]) : performers.at(-1)![1].push(name);
      return scene(i + 1, f.title, f.date!, performers.map(([name, aliases]) => credit(name, aliases)), f.studio ?? "None", { code: f.code ?? null, studio: { id: uuid(60_000 + i), name: f.studio ?? "None", aliases: f.studioAliases ?? [], parent: null } as never });
    });
    const titles = [...new Set([...harvest.names, ...studios.flatMap((s) => s.results.map((r) => r.t)), ...names.map((n) => n.torrent)])];
    const w = await install(scenes);
    // The same with every other Scene not in the index yet.
    const behind = await install(scenes.filter((_, i) => i % 2 === 0), { notIndexed: scenes.filter((_, i) => i % 2 === 1) });
    const source = stashdbSource(w.db as never);
    // StashDB finds a Performer by a part of their name alone (stash-box, `internal/service/performer/query.go`).
    const performers = w.db.performers.bind(w.db);
    w.db.performers = async (input) => performers({ ...input, names: input.name });
    const ids = new Map<string, string[]>();
    const releases = [];
    for (const title of titles) {
      const name = sceneName(title, T0, Infinity);
      if (name) releases.push({ title, date: name.date, names: leadNames(name.words) });
    }
    const tally = { same: 0, none: 0, asked: 0 };
    for (let i = 0; i < releases.length; i += 40) {
      const some = releases.slice(i, i + 40);
      const found = await scenesInIndex(w.h, "stashdb", some);
      const foundBehind = await scenesInIndex(behind.h, "stashdb", some);
      for (const [k, { title }] of some.entries()) {
        const before = await sceneOfRelease(source, title, T0, Infinity, ids, {});
        if (foundBehind[k]) assert.equal(foundBehind[k].title, before?.title, title);
        if (found[k] === undefined) tally.asked++;
        else {
          assert.equal(found[k]?.title ?? null, before?.title ?? null, title);
          tally[found[k] ? "same" : "none"]++;
        }
      }
    }
    assert.ok(tally.same > 950 && tally.none > 5_000, JSON.stringify(tally));
    assert.ok(tally.asked <= 130, `${tally.asked} of ${releases.length} left to StashDB`);
  });
});
