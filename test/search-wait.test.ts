// StashFlow's player gives up on a request that has had no byte for 5 s, and goes on to the next address of a
// playlist. A Play that is searched for first is kept within that (`src/playback/search-wait.ts`). Through the stream
// route, `resolve` and the prepare job on the memory host; the player below opens a playlist as mpv does.

import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import { availabilityFields, NOTHING_FOUND, sceneToItem } from "../src/catalogue/item.ts";
import { LocalFileStore } from "../src/local/store.ts";
import { NOTICE_CLIPS } from "../src/playback/notice-clips.generated.ts";
import { PackRunStore, prepare } from "../src/playback/prepare.ts";
import { PREPARE_JOB, resolve, WAITING_SOURCE } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { startSearches } from "../src/playback/start-searches.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { answer } from "../src/stash/graphql.ts";
import { ViewerState } from "../src/stash/viewer-state.ts";
import { stashRoute } from "../src/stash/routes.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { probeInJob } from "../src/testing/ether-play.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { notePlayWaitedFor } from "../src/work/viewer-asking.ts";

const T = Date.parse("2026-12-28T10:00:00Z");
const ID = "a3f0c2d4-0000-4000-8000-000000000343";
/** The Scene's length. */
const SCENE_SEC = 1800;
const item = sceneToItem({
  ...FakeStashDB.scene(0, T),
  id: ID,
  duration: SCENE_SEC,
  title: "Corrupting Abstinence",
  release_date: "2026-11-17",
  studio: { id: "s1", name: "Brazzers Exxtra", parent: null },
  performers: [{ as: null, performer: { id: "p1", name: "Nomi Carter", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null } }],
}, false);
const HASH = "ab".repeat(20);
const TORRENT: Candidate = { title: "BrazzersExxtra 26 11 17 Nomi Carter Corrupting Abstinence XXX 1080p MP4", infoHash: HASH, seeders: 9 };
const PLAYER = { "user-agent": "libmpv", range: "bytes=0-", "x-ether-viewer": "7" };

/** An indexer: how long it takes over a search, what it finds (`nth`: the how-manieth search), and whether it fails or Ether keeps no answer of it. */
interface Indexer { ms: number; finds?: (query: string, nth: number) => Candidate[]; fails?: true; notKept?: true }

/**
 * An Ether with these indexers. As Ether does (`internal/newznab/search_options.go` at v0.4.2): one not
 * waited for answers `pending` and goes on, the same search joins it, and its answer is kept but for
 * an error or a private torrent. `requests` are what reached an indexer.
 */
function ether(indexers: Record<string, Indexer>, cached = [HASH], of = item, lengths: Record<string, number> = {}) {
  const host = new MemoryHost({ sources: { cached } });
  host.kinds!.upsert(KIND, [of]);
  const h = host as unknown as Record<string, unknown>;
  h.kinds = { ...host.kinds, browse: etherBrowse([of]).browse };
  h.frontend = { streamURL: (_ref: string, options?: { absolute?: boolean; wait?: { maxSeconds: number } }) => ({ url: `${options?.absolute ? "http://ether" : ""}/stash/.ether-media/a-ticket` }) };
  const probed: string[] = [];
  h.media = { probe: probeInJob((hash) => requests.includes(`added|${hash}`), (hash) => (probed.push(hash), lengths[hash] ?? SCENE_SEC)) };
  const base = host.sources!.resolve;
  const overAt = new Map<string, number>();
  const queries: string[] = [];
  const requests: string[] = [];
  const resolveOf = async (q: Record<string, unknown>) => {
    if (q.kind === "debrid_acquire") requests.push(`added|${(q.candidate as Candidate).infoHash}`);
    if (q.kind !== "indexer_search") return base(q as never);
    const query = q.query as string;
    if (!queries.includes(query)) queries.push(query);
    const asked = Object.entries(indexers).map(([id, indexer]) => {
      const key = `${id}|${query}`;
      const before = overAt.get(key);
      const lost = before !== undefined && before <= Date.now() && (indexer.fails || indexer.notKept);
      if (before === undefined || lost) {
        requests.push(key);
        overAt.set(key, Date.now() + indexer.ms);
      }
      return { id, indexer, at: overAt.get(key)! };
    });
    const until = Date.now() + ((q.timeoutMs as number | undefined) ?? 30_000);
    mock.timers.tick(Math.max(0, Math.min(until, Math.max(...asked.map((a) => a.at))) - Date.now()));
    const isOver = (a: { at: number }) => a.at <= Date.now();
    return {
      candidates: asked.filter((a) => isOver(a) && !a.indexer.fails).flatMap(({ id, indexer }) => (indexer.finds?.(query, queries.indexOf(query)) ?? []).map((c) => ({ ...c, indexer: id }))),
      indexers: asked.map((a) => ({ indexerId: a.id, indexer: a.id, status: !isOver(a) ? "pending" : a.indexer.fails ? "error" : "answered" })),
    };
  };
  (host.sources as { resolve: unknown }).resolve = resolveOf;
  return { host, queries, requests, probed };
}

/** Ether's wait on a ticket that only waits, `HOLD_S` at most: it starts the job named, asks again while `pending`, and never opens anything. */
async function hold(host: MemoryHost, of: typeof item, seconds: number) {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const reply = (await resolve(host, { item: of, source: WAITING_SOURCE } as never, Date.now())) as { sources?: unknown[]; pending?: boolean; retryInMs?: number; job?: string };
    if (!reply.pending) return assert.deepEqual(reply.sources, []);
    assert.equal(reply.job, PREPARE_JOB);
    const job = jobs.get(host);
    if (!job || (!job.done && Date.now() >= job.due)) {
      const step = await prepare(host, { item: of } as never, Date.now());
      jobs.set(host, { done: step.done, due: Date.now() + (step.continueInMs ?? 0) });
    } else if (job.done) jobs.delete(host);
    if (Date.now() >= until) return;
    mock.timers.tick(reply.retryInMs!);
  }
}
/** The prepare job of each Ether: whether it ended, and when it is called again. */
const jobs = new WeakMap<MemoryHost, { done: boolean; due: number }>();

/** Opens an address as the player does: a playlist's addresses in its place, each in turn until one plays. Answers the last reply and how long it all took. */
async function open(host: MemoryHost, headers: Record<string, string> = PLAYER, of = item) {
  const from = Date.now();
  let at = `http://ether/stash/scene/${of.id}/stream.video`;
  for (let waits = 0; ; waits++) {
    const asked = Date.now();
    const to = new URL(at);
    const reply = await stashRoute(host, { method: "GET", path: to.pathname.slice("/stash".length), query: Object.fromEntries(to.searchParams), headers });
    assert.ok(Date.now() - asked < 4500, `an answer took ${Date.now() - asked} ms`);
    if (reply.headers?.["Content-Type"] !== "audio/x-mpegurl") return { reply, waits, ms: Date.now() - from };
    assert.ok(waits < 100);
    const [head, ...addresses] = (reply.body as string).trimEnd().split("\n");
    at = addresses.pop()!;
    // So often that the lists of a page just opened are answered before the player needs one of the plugin's places again.
    assert.deepEqual([head, addresses], ["#EXTM3U", Array(4).fill("http://ether/stash/.ether-media/a-ticket")]);
    for (const _ of addresses) await hold(host, of, 3);
  }
}
const MEDIA = { itemRef: `pk:community.fizzwhirl.adult-scenes:scene:${ID}` };
const asked = async (host: MemoryHost, of = item) => (await resolve(host, { item: of } as never, Date.now())) as { sources?: Array<{ release?: { infoHash?: string } }>; pending?: boolean; retryInMs?: number; job?: string };
/** The prepare job to its end. */
async function jobEnds(host: MemoryHost) {
  for (let i = 0; i < 100; i++) {
    const step = await prepare(host, { item } as never, Date.now());
    if (step.done) return;
    mock.timers.tick(step.continueInMs ?? 0);
  }
  assert.fail("never ended");
}
const kept = async (host: MemoryHost) => (await new ReleaseStore(host).get(ID))?.releases.map((c) => c.infoHash ?? c.nzbRef ?? c.torrentRef);

describe("a Play in StashFlow that is searched for first", () => {
  beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: T });
  });

  it("is kept waiting until the search is over and the video opened, then plays", async () => {
    const { host, queries, requests, probed } = ether({ a: { ms: 2500, finds: () => [TORRENT] } });
    const { reply, waits } = await open(host);
    assert.deepEqual([reply.status, reply.media], [200, MEDIA]);
    assert.ok(waits >= 1);
    assert.deepEqual(probed, [HASH]);
    assert.deepEqual((await asked(host)).sources?.map((s) => s.release?.infoHash), [HASH]);
    assert.deepEqual(requests.filter((r) => r.startsWith("added|")), [`added|${HASH}`], "one torrent added to the debrid account, as the Play would");
    assert.equal(requests.length, queries.length + 1, "each search made once");
  });

  it("keeps what the job finds without a player waiting, with the same searches", async () => {
    const other: Candidate = { ...TORRENT, title: `${TORRENT.title} x265`, infoHash: "cd".repeat(20), seeders: 1 };
    const nzb: Candidate = { title: TORRENT.title!, nzbRef: "nzb:1" };
    const found: Array<Record<string, Indexer>> = [
      { quick: { ms: 100, finds: (_q, nth) => (nth === 0 ? [TORRENT] : []) } },
      // Held by nobody, from a later wave's first search; the one that is held comes after it.
      { quick: { ms: 100, finds: (_q, nth) => (nth === 2 ? [other] : nth === 4 ? [TORRENT] : []) }, stuck: { ms: 60_000 } },
      // Debrid is asked about a torrent known by descriptor alone through its files.
      { quick: { ms: 100, finds: (_q, nth) => (nth === 0 ? [{ title: TORRENT.title!, torrentRef: "r1:x", seeders: 9 }, nzb] : []) } },
      { down: { ms: 900, fails: true } },
      { quick: { ms: 100 } },
    ];
    for (const [n, indexers] of found.entries()) {
      const alone = ether(indexers);
      await jobEnds(alone.host);
      const waited = ether(indexers);
      await open(waited.host);
      await jobEnds(waited.host);
      assert.deepEqual(await kept(waited.host), await kept(alone.host), `case ${n}`);
      assert.deepEqual(waited.requests.filter((r) => !r.startsWith("added|")), alone.requests, `case ${n}: the same searches, once each`);
      assert.ok(!alone.requests.some((r) => r.startsWith("added|")), "nothing added to the debrid account with no player waiting");
    }
  });

  it("is over once nothing is found", async () => {
    const { host } = ether({ a: { ms: 300 } });
    const { reply, waits } = await open(host);
    assert.ok(waits >= 1);
    assert.equal(reply.media, undefined);
    assert.deepEqual(Buffer.from(await host.cache!.open(reply.blob!.ref) as Uint8Array), Buffer.from(NOTICE_CLIPS.none, "base64"), "a video that says so");
    assert.deepEqual((await asked(host)).sources, []);
  });

  it("says why nothing plays, in its player, on the Scene's page and in Ether's own apps, and when it is searched for again", async () => {
    const say = async (host: MemoryHost) => ((await asked(host)) as { error?: object }).error;
    const page = async (host: MemoryHost, name = "FindScene") => ((await answer(host, { query: `query ${name}($id: ID!) { findScene(id: $id) { id details resume_time paths { stream } } }`, variables: { id: ID } }, { viewer: "7", now: Date.now })) as { data: { findScene: { details: string | null; resume_time: number | null; paths: { stream: string } } } }).data.findScene;
    const { host } = ether({ a: { ms: 300 } });
    await new ViewerState(host.kv, "7").update(ID, (w) => ({ ...w, resume: 900 }));
    const before = await page(host);
    await open(host);
    mock.timers.tick(12 * 60_000);
    const shown = await page(host);
    assert.equal(shown.details?.split("\n\n")[0], "Nothing that plays was found in the last search, 12 minutes ago. Play searches again in 48 minutes.");
    assert.deepEqual([shown.resume_time, shown.paths.stream], [null, `/stash/scene/${ID}/stream.video`]);
    assert.deepEqual(await say(host), { code: "not_found", message: "Nothing to play for this Scene yet: no matching Release that plays was found. Try again in 48 minutes." });
    assert.equal((await page(host, "findScene")).details, before.details);
    const later = await stashRoute(host, { method: "GET", path: `/scene/${ID}/stream.video`, headers: { ...PLAYER, range: "bytes=9000-" } });
    assert.ok(later.blob, "a part of it");
    assert.deepEqual((await stashRoute(host, { method: "GET", path: `/scene/${ID}/stream`, headers: { ...PLAYER, "user-agent": "Kodi/21.3" } })).media, MEDIA, "no other player's");
    // What StashFlow saves of it is not where the Viewer left the Scene.
    const save = (resume_time: number) => answer(host, { query: "mutation SceneSaveActivity($id: ID!) { sceneSaveActivity(id: $id) }", operationName: "SceneSaveActivity", variables: { id: ID, resume_time, play_duration: 4 } }, { viewer: "7", now: Date.now });
    const count = async (op: string, field: string) => ((await answer(host, { query: `mutation ${op}($id: ID!) { ${field}(id: $id) ${op === "SceneAddPlay" ? "{ count }" : ""} }`, operationName: op, variables: { id: ID } }, { viewer: "7", now: Date.now })) as { data: Record<string, unknown> }).data[field];
    await save(4);
    assert.equal(await count("SceneIncrementPlayCount", "sceneIncrementPlayCount"), 0);
    assert.equal(((await count("SceneAddPlay", "sceneAddPlay")) as { count: number }).count, 0);
    mock.timers.tick(48 * 60_000);
    // The video goes on for longer than a Play waits to search again.
    await save(400);
    assert.equal(await count("SceneIncrementPlayCount", "sceneIncrementPlayCount"), 0);
    assert.deepEqual([(await page(host)).resume_time, (await page(host)).details?.split("\n\n")[0]], [900, "Nothing that plays was found in the last search, 60 minutes ago. Play searches again."]);

    const marked = { ...item, fields: { ...item.fields, ...availabilityFields(NOTHING_FOUND) } };
    const down = ether({ a: { ms: 300, fails: true } }, undefined, marked);
    const { reply } = await open(down.host, PLAYER, marked);
    assert.equal(down.host.storedItems(KIND)[0]!.fields!.unavailable, undefined, "a failed search says nothing of it");
    assert.deepEqual(Buffer.from(await down.host.cache!.open(reply.blob!.ref) as Uint8Array), Buffer.from(NOTICE_CLIPS.failed, "base64"));
    assert.equal((await page(down.host)).details?.split("\n\n")[0], "Your indexers could not be searched. Play tries again in 2 minutes.");
  });

  it("waits for a Usenet Release until one is checked and good", async () => {
    const nzbs = Array.from({ length: 3 }, (_, i): Candidate => ({ title: TORRENT.title!, nzbRef: `nzb:${i}` }));
    const { host } = ether({ a: { ms: 1000, finds: (_q, nth) => (nth === 0 ? nzbs : []) } });
    const resolveOf = host.sources!.resolve;
    const checked: string[] = [];
    (host.sources as { resolve: unknown }).resolve = async (q: { kind: string; candidate?: Candidate }) => {
      if (q.kind !== "usenet_check") return resolveOf(q as never);
      mock.timers.tick(6000);
      checked.push(q.candidate!.nzbRef!);
      const available = checked.length > 1;
      return { candidates: [{ nzbRef: q.candidate!.nzbRef, usenetCheck: { available, checked: 30, missing: available ? 0 : 30 } }] };
    };
    await open(host);
    assert.equal(checked.length, 2);
    assert.equal(((await asked(host)).sources?.[0]?.release as { nzbUrl?: string; candidate?: { nzbRef?: string } } | undefined)?.candidate?.nzbRef, checked[1]);
  });

  it("is handed what was found before once it is opened, with no search, and at once the next time", async () => {
    const { host, requests, probed } = ether({ a: { ms: 1000 } });
    await new ReleaseStore(host).update(ID, () => null);
    await new ReleaseStore(host).searched(ID, { releases: [{ ...TORRENT, cached: true }], checkedAt: T - 3_600_000, searchedAt: T - 3_600_000 });
    assert.ok((await open(host)).waits >= 1);
    assert.deepEqual([probed, requests], [[HASH], [`added|${HASH}`]]);
    assert.equal((await open(host)).waits, 0);
  });

  it("is handed the next Release where the first runs the wrong length", async () => {
    const wrong: Candidate = { ...TORRENT, infoHash: "cd".repeat(20), seeders: 90 };
    const { host, probed } = ether({ a: { ms: 300, finds: () => [wrong, TORRENT] } }, [HASH, wrong.infoHash!], item, { [wrong.infoHash!]: SCENE_SEC * 2 });
    await open(host);
    assert.deepEqual(probed, [wrong.infoHash, HASH]);
    assert.deepEqual((await asked(host)).sources?.map((s) => s.release?.infoHash), [HASH]);
  });

  it("has packs looked in only once no Usenet Release is good", async () => {
    const pack: Candidate = { title: "Nomi Carter Brazzers Exxtra 2026 Pack", nzbRef: "nzb:pack" };
    for (const available of [true, false]) {
      const { host } = ether({ a: { ms: 300, finds: (q) => (/pack|siterip/i.test(q) ? [pack] : [{ title: TORRENT.title!, nzbRef: "nzb:1" }]) } });
      const resolveOf = host.sources!.resolve;
      const order: string[] = [];
      (host.sources as { resolve: unknown }).resolve = async (q: { kind: string; candidate?: Candidate }) => {
        if (q.kind === "release_files" || q.kind === "usenet_check") order.push(`${q.kind} ${q.candidate!.nzbRef}`);
        if (q.kind === "usenet_check") return { candidates: [{ nzbRef: q.candidate!.nzbRef, usenetCheck: { available, checked: 30, missing: available ? 0 : 30 } }] };
        return resolveOf(q as never);
      };
      await jobEnds(host);
      assert.deepEqual(order.slice(0, 2), available ? ["usenet_check nzb:1"] : ["usenet_check nzb:1", "release_files nzb:pack"]);
    }
  });

  it("has the NZB fetched ahead when the day's checks are spent", async () => {
    const { host } = ether({ a: { ms: 300, finds: () => [{ title: TORRENT.title!, nzbRef: "nzb:1" }] } });
    const resolveOf = host.sources!.resolve;
    const fetched: string[] = [];
    (host.sources as { resolve: unknown }).resolve = (q: { kind: string; candidate?: Candidate }) => {
      if (q.kind === "usenet_check") throw new Error("plugins: host service unavailable");
      if (q.kind === "release_files") fetched.push(q.candidate!.nzbRef!);
      return resolveOf(q as never);
    };
    await open(host);
    assert.ok(fetched.includes("nzb:1"));
  });

  it("does not wait for what Ether cannot read ahead for ever", async () => {
    const { host } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    (host as unknown as Record<string, unknown>).media = { probe: () => { throw new Error("plugins: permission denied"); } };
    const { reply, ms } = await open(host);
    assert.deepEqual(reply.media, MEDIA);
    assert.ok(ms < 30_000, `${ms} ms`);
  });

  it("does not wait when nothing was found lately, or a Local file plays", async () => {
    const { host, requests } = ether({ a: { ms: 1000 } });
    await jobEnds(host);
    const made = requests.length;
    assert.equal((await open(host)).waits, 0);
    assert.equal(requests.length, made);
    const other = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    await new LocalFileStore(other.host.kv).put({ root: "/v", path: "a.mp4", size: 1, state: "identified", sceneId: ID, seenAt: T });
    assert.equal((await open(other.host)).waits, 0);
  });

  it("has its job make way for an app in use once something plays, 45 seconds at most", async () => {
    const nzbs = Array.from({ length: 7 }, (_, i): Candidate => ({ title: TORRENT.title!, nzbRef: `nzb:${i}` }));
    /** Checks of 6 s each, as Ether takes, the best NZB's alone first: work the job still has after the Play was handed something. */
    const checking = () => {
      const made = ether({ a: { ms: 1000, finds: (_q, nth) => (nth === 0 ? nzbs : []) } });
      const resolveOf = made.host.sources!.resolve;
      let checks = 0;
      (made.host.sources as { resolve: unknown }).resolve = async (q: { kind: string; candidate?: Candidate }) => {
        if (q.kind !== "usenet_check") return resolveOf(q as never);
        checks++;
        mock.timers.tick(6000);
        return { candidates: [{ nzbRef: q.candidate!.nzbRef, usenetCheck: { available: true, checked: 30, missing: 0 } }] };
      };
      return { host: made.host, checks: () => checks };
    };
    const { host, checks } = checking();
    await open(host);
    assert.equal((await asked(host)).sources?.length, 5);
    const before = checks();
    const browses = () => stashRoute(host, { method: "POST", path: "/graphql", headers: PLAYER, body: { operationName: "GetVersion", query: "query GetVersion { version { version } }" } });
    let waited = 0;
    await browses();
    for (; /in use/.test((await prepare(host, { item } as never, Date.now())).progress); waited += 3) {
      assert.ok(waited < 60);
      assert.equal(checks(), before);
      mock.timers.tick(3000);
      await browses();
    }
    assert.equal(waited, 45);
    assert.equal(checks(), before + 1, "one check a call while an app is in use");
    await jobEnds(host);
    const alone = checking();
    await jobEnds(alone.host);
    assert.deepEqual([await kept(host), checks()], [await kept(alone.host), alone.checks()]);
  });

  it("has the job of a Scene left make way for the one waited for now", async () => {
    const { host } = ether({ a: { ms: 1700 } });
    await prepare(host, { item } as never, Date.now());
    assert.ok(await new PackRunStore(host).get(ID), "the job has more to do");
    await notePlayWaitedFor(host, "another", Date.now());
    assert.match((await prepare(host, { item } as never, Date.now())).progress, /another Scene/);
    await notePlayWaitedFor(host, ID, Date.now());
    assert.doesNotMatch((await prepare(host, { item } as never, Date.now())).progress, /another Scene/);
  });

  it("sends StashFlow's relay away while its player is to wait, as the player then asks itself", async () => {
    const { host } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    const relay = async (range: string) => (await open(host, { ...PLAYER, "user-agent": "Dart/3.14 (dart:io)", range })).reply;
    for (const range of ["bytes=0-", "bytes=-131072"]) assert.equal((await relay(range)).status, 503, range);
    await open(host);
    for (const range of ["bytes=0-", "bytes=-131072"]) assert.deepEqual((await relay(range)).media, MEDIA, range);
  });

  it("answers Kodi, a browser and another ask of StashFlow's as before", async () => {
    const { host, requests } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    for (const agent of ["Kodi/21.2", "Mozilla/5.0"]) assert.equal((await open(host, { ...PLAYER, "user-agent": agent })).waits, 0, agent);
    assert.deepEqual((await open(host, { ...PLAYER, "user-agent": "Dart/3.14 (dart:io)", range: "" })).reply.media, MEDIA);
    assert.equal((await open(host, { ...PLAYER, range: "bytes=5000000-" })).waits, 0, "a seek");
    assert.equal(requests.length, 0);
  });

  it("leaves the wait to Ether when it gives no address of its own", async () => {
    for (const streamURL of [() => { throw new Error("plugins: permission denied"); }, () => ({ url: "/stash/.ether-media/a-ticket" })]) {
      const { host } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
      (host as unknown as Record<string, unknown>).frontend = { streamURL };
      assert.deepEqual((await open(host)).reply.media, MEDIA);
    }
  });

  it("has the plugin's own address on the Scene's page, and Ether's ticket once found", async () => {
    const { host } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    const plays = async () => ((await answer(host, { operationName: "FindScene", variables: { id: ID } }, { viewer: "7" })).data as { findScene: { paths: { stream: string } } }).findScene.paths.stream;
    assert.equal(await plays(), `/stash/scene/${ID}/stream.video`);
    await open(host);
    assert.equal(await plays(), "/stash/.ether-media/a-ticket");
  });
});

describe("searches made side by side", () => {
  it("take as long as the slowest, with the same requests to the indexers", async () => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: T });
    const { host, queries, requests } = ether({ a: { ms: 2000 } });
    const wave = ["one", "two", "three"];
    await startSearches(host, wave, []);
    for (const query of wave) await host.sources!.resolve({ kind: "indexer_search", query, timeoutMs: 3000 } as never);
    assert.ok(Date.now() - T < 2100, `${Date.now() - T} ms`);
    assert.deepEqual([queries, requests.length], [wave, 3]);
  });
});
