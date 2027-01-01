// StashFlow's player gives up on a request that has had no byte for 5 s, and follows 8 redirects. A Play
// that is searched for first is kept within both (`src/playback/search-wait.ts`). Through the stream
// route, `resolve` and the prepare job on the memory host; the player below follows redirects as ffmpeg does.

import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { LocalFileStore } from "../src/local/store.ts";
import { PackRunStore, prepare } from "../src/playback/prepare.ts";
import { PackStore } from "../src/playback/pack-store.ts";
import { playBeingPrepared } from "../src/playback/prewarm.ts";
import { PREPARE_JOB, resolve } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { answer } from "../src/stash/graphql.ts";
import { stashRoute } from "../src/stash/routes.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const T = Date.parse("2026-12-28T10:00:00Z");
const ID = "a3f0c2d4-0000-4000-8000-000000000343";
const item = sceneToItem({
  ...FakeStashDB.scene(0, T),
  id: ID,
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
function ether(indexers: Record<string, Indexer>, cached = [HASH], of = item) {
  const host = new MemoryHost({ sources: { cached } });
  host.kinds!.upsert(KIND, [of]);
  const h = host as unknown as Record<string, unknown>;
  h.kinds = { ...host.kinds, browse: etherBrowse([of]).browse };
  h.frontend = { streamURL: () => ({ url: "/stash/.ether-media/a-ticket" }) };
  const base = host.sources!.resolve;
  const overAt = new Map<string, number>();
  const queries: string[] = [];
  const requests: string[] = [];
  const resolveOf = async (q: Record<string, unknown>) => {
    if (q.kind !== "indexer_search") return base(q as never);
    const query = q.query as string;
    if (!queries.includes(query)) queries.push(query);
    const only = q.onlyIndexers as string[] | undefined;
    const asked = Object.entries(indexers).filter(([id]) => !only || only.includes(id)).map(([id, indexer]) => {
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
  return { host, queries, requests };
}

/** Opens an address as ffmpeg does: each answer within 5 s, at most 8 redirects. Answers the last reply and how long it all took. */
async function open(host: MemoryHost, headers: Record<string, string> = PLAYER, path = `/scene/${ID}/stream.video`) {
  const from = Date.now();
  let query: Record<string, string> = {};
  for (let redirects = 0; ; redirects++) {
    const asked = Date.now();
    const reply = await stashRoute(host, { method: "GET", path, query, headers });
    assert.ok(Date.now() - asked < 4500, `an answer took ${Date.now() - asked} ms`);
    if (reply.status !== 302) return { reply, redirects, ms: Date.now() - from };
    assert.ok(redirects < 8, "ffmpeg follows no more than 8");
    const to = new URL(reply.headers!.Location!, "http://ether");
    assert.equal(to.pathname, `/stash${path}`);
    query = Object.fromEntries(to.searchParams);
  }
}
const MEDIA = { itemRef: `pk:community.fizzwhirl.adult-scenes:scene:${ID}` };
const asked = async (host: MemoryHost, of = item) => (await resolve(host, { item: of } as never, Date.now())) as { sources?: Array<{ release?: { infoHash?: string } }>; pending?: boolean; retryInMs?: number; job?: string };
/** Ether's open: it asks, starts the job named, and asks again until there is something to open or no more to do. */
async function played(host: MemoryHost, of = item) {
  const from = Date.now();
  let jobs = 0;
  let done = false;
  for (let i = 0; i < 100; i++) {
    const reply = await asked(host, of);
    if (!reply.pending) return { first: reply.sources?.[0]?.release?.infoHash, jobs, done, ms: Date.now() - from };
    assert.equal(reply.job, PREPARE_JOB);
    jobs = 1;
    if (!done) done = (await prepare(host, { item: of } as never, Date.now())).done;
    mock.timers.tick(reply.retryInMs!);
  }
  return assert.fail("never ended");
}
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

  it("is sent round until the search is over, then opens a Release", async () => {
    const { host, queries, requests } = ether({ a: { ms: 2500, finds: () => [TORRENT] } });
    const { reply, redirects, ms } = await open(host);
    assert.deepEqual([reply.status, reply.media], [200, MEDIA]);
    assert.ok(redirects > 1 && ms >= 5000, `${redirects} redirects, ${ms} ms`);
    const { first, ms: more } = await played(host);
    assert.equal(first, HASH);
    assert.ok(more < 1000, `${more} ms more`);
    assert.equal(requests.length, queries.length, "each search made once");
  });

  it("is carried on by the job, which ends as if it had done it all", async () => {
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
      const sent = ether(indexers);
      await open(sent.host);
      // None after a failed search: a Play a few minutes later tries again.
      assert.equal((await played(sent.host)).jobs, "down" in indexers ? 0 : 1, `case ${n}: the job starts`);
      await jobEnds(sent.host);
      assert.deepEqual(await kept(sent.host), await kept(alone.host), `case ${n}`);
      assert.equal(await new PackRunStore(sent.host).get(ID), null, `case ${n}: nothing is left of the run`);
      assert.deepEqual(sent.requests, alone.requests, `case ${n}: the same searches, once each`);
    }
  });

  it("keeps what an indexer found though Ether keeps no answer of it, however long it took", async () => {
    for (const ms of [300, 700, 900, 1500, 2900]) {
      const { host, queries, requests } = ether({ private: { ms, notKept: true, finds: () => [TORRENT] } });
      await open(host);
      assert.equal((await played(host)).first, HASH, `${ms} ms`);
      assert.equal(requests.length, queries.length, `${ms} ms`);
    }
  });

  it("waits longer for a title with one wave, in parts, and asks only who has not answered", async () => {
    const jav = { ...item, id: `javs-${ID}`, title: "MIDA-139", hints: { ...(item.hints as object), code: "MIDA-139" } };
    const quick: Candidate = { title: "MIDA-139 1080p", infoHash: "cd".repeat(20), seeders: 1 };
    const { host, queries, requests } = ether({ quick: { ms: 100, notKept: true, finds: () => [quick] }, slow: { ms: 6000, finds: () => [{ title: "MIDA-139 FHD", infoHash: HASH, seeders: 1 }] } }, [HASH], jav);
    await open(host, PLAYER, `/scene/${jav.id}/stream.video`);
    assert.equal((await played(host, jav)).first, HASH);
    assert.equal(requests.length, 2 * queries.length);
  });

  it("is handed to Ether's own wait when no indexer answers", async () => {
    const { host } = ether({ stuck: { ms: 60_000 } });
    const { reply, redirects } = await open(host);
    assert.deepEqual(reply.media, MEDIA);
    assert.ok(redirects > 2 && redirects <= 7, `${redirects} redirects`);
    assert.equal((await asked(host)).job, PREPARE_JOB);
  });

  it("holds neither the next Play nor Background work long when the Viewer leaves", async () => {
    const { host } = ether({ a: { ms: 2500, finds: () => [TORRENT] } });
    const to = await stashRoute(host, { method: "GET", path: `/scene/${ID}/stream.video`, query: {}, headers: PLAYER });
    assert.equal(to.status, 302);
    assert.equal(await playBeingPrepared(host, [], Date.now()), true);
    mock.timers.tick(11_000);
    assert.equal(await playBeingPrepared(host, [], Date.now()), false);
    // The player hangs up in the middle of a call, which Ether then stops.
    const resolveOf = host.sources!.resolve;
    (host.sources as { resolve: unknown }).resolve = () => new Promise(() => undefined);
    void stashRoute(host, { method: "GET", path: `/scene/${ID}/stream.video`, query: { wait: "1" }, headers: PLAYER });
    await new Promise((done) => setImmediate(done));
    (host.sources as { resolve: unknown }).resolve = resolveOf;
    mock.timers.tick(7000);
    await open(host);
    assert.equal((await played(host)).first, HASH);
  });

  it("leaves a run the job has to the job when Play is pressed again", async () => {
    const { host } = ether({ a: { ms: 2500 } });
    await open(host);
    await prepare(host, { item } as never, Date.now());
    assert.equal((await open(host)).redirects, 0);
    assert.equal((await new PackRunStore(host).get(ID))?.unclaimed, undefined);
  });

  it("searches in its next answer when a slow debrid service took this one", async () => {
    const pack: Candidate = { title: "Nomi Carter Brazzers Exxtra 2026 Pack", infoHash: "ef".repeat(20) };
    const { host } = ether({ a: { ms: 100, finds: () => [TORRENT] } });
    await new PackStore(host).put(`h:${pack.infoHash}`, [{ path: "BrazzersExxtra.26.11.17.Nomi.Carter.Corrupting.Abstinence.mp4", size: 1e9, index: 0 }], Date.now(), pack);
    const resolveOf = host.sources!.resolve;
    let slow = 0;
    (host.sources as { resolve: unknown }).resolve = (q: { kind: string }) => {
      if (q.kind === "debrid_check" && slow++ === 0) mock.timers.tick(4200);
      return resolveOf(q as never);
    };
    await open(host);
    assert.ok(slow > 1, "the pack was looked at");
    assert.equal((await played(host)).first, HASH);
  });

  it("is not sent round when nothing was found lately, or a Local file plays", async () => {
    const { host, requests } = ether({ a: { ms: 1000 } });
    await jobEnds(host);
    const made = requests.length;
    assert.equal((await open(host)).redirects, 0);
    assert.equal(requests.length, made);
    const other = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    await new LocalFileStore(other.host.kv).put({ root: "/v", path: "a.mp4", size: 1, state: "identified", sceneId: ID, seenAt: T });
    assert.equal((await open(other.host)).redirects, 0);
  });

  it("is sent round at once when its request queued in Ether, and searched for in the next", async () => {
    const { host, requests } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    const sentAfter = (ms: number) => stashRoute(host, { method: "GET", path: `/scene/${ID}/stream.video`, query: {}, headers: { ...PLAYER, "x-ether-deadline": new Date(Date.now() - ms + 30_000).toISOString() } });
    const reply = await sentAfter(3000);
    assert.deepEqual([reply.status, reply.headers!.Location, requests.length], [302, `/stash/scene/${ID}/stream.video?wait=1q`, 0]);
    await sentAfter(1000);
    assert.ok(requests.length > 0);
    await open(host);
    const busy = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    const headers = () => ({ ...PLAYER, "x-ether-deadline": new Date(Date.now() - 3000 + 30_000).toISOString() });
    let query: Record<string, string> = {};
    for (const expected of ["1q", "2qq", "3qqq", "4qqq"]) {
      const again = await stashRoute(busy.host, { method: "GET", path: `/scene/${ID}/stream.video`, query, headers: headers() });
      query = Object.fromEntries(new URL(again.headers!.Location!, "http://ether").searchParams);
      assert.deepEqual([query.wait, busy.requests.length > 0], [expected, expected === "4qqq"]);
    }
    assert.equal((await sentAfter(3000)).status, 200, "something to open goes to Ether, however long it queued");
  });

  it("has its job make way for an app in use once something plays, 20 seconds at most", async () => {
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
    const job = () => prepare(host, { item } as never, Date.now());
    await open(host);
    assert.equal((await asked(host)).pending, true);
    for (let i = 0; checks() === 0; i++) {
      assert.ok(i < 20);
      assert.doesNotMatch((await job()).progress, /no app is in use/, "a Play waits for it");
    }
    const before = checks();
    await open(host);
    assert.equal((await asked(host)).sources?.length, 5);
    let waited = 0;
    for (; /in use/.test((await job()).progress); waited += 3) {
      assert.ok(waited < 60);
      assert.equal(checks(), before);
      mock.timers.tick(3000);
      // The Viewer browses on.
      await stashRoute(host, { method: "POST", path: "/graphql", headers: PLAYER, body: { operationName: "GetVersion", query: "query GetVersion { version { version } }" } });
    }
    assert.equal(waited, 21);
    assert.ok(checks() > before);
    await jobEnds(host);
    const alone = checking();
    await jobEnds(alone.host);
    assert.deepEqual([await kept(host), checks()], [await kept(alone.host), alone.checks()]);
  });

  it("has its job go on for a Play whose Releases all failed, an app in use or not", async () => {
    const { host } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    await open(host);
    await asked(host);
    const runs = new PackRunStore(host);
    const { unclaimed: _, ...run } = (await runs.get(ID))!;
    await new ReleaseStore(host).update(ID, (r) => ({ ...r, servedAt: Date.now() }));
    await runs.put(ID, run);
    assert.match((await prepare(host, { item } as never, Date.now())).progress, /in use/);
    // Ether asks again: what it was given did not play.
    assert.equal((await asked(host)).pending, true);
    assert.doesNotMatch((await prepare(host, { item } as never, Date.now())).progress, /in use/);
  });

  it("answers Kodi, a browser and the relay in StashFlow as before", async () => {
    const { host, requests } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    for (const agent of ["Kodi/21.2", "Mozilla/5.0", "Dart/3.14 (dart:io)"]) assert.equal((await open(host, { ...PLAYER, "user-agent": agent })).redirects, 0, agent);
    assert.equal((await open(host, { ...PLAYER, range: "bytes=5000000-" })).redirects, 0, "a seek");
    assert.equal(requests.length, 0);
  });

  it("plays as before when Ether refuses another search at once", async () => {
    const { host } = ether({});
    (host.sources as { resolve: unknown }).resolve = () => { throw new Error("plugins: rate limited"); };
    assert.deepEqual((await open(host)).reply.media, MEDIA);
  });

  it("has the plugin's own address on the Scene's page, and Ether's ticket once found", async () => {
    const { host } = ether({ a: { ms: 1000, finds: () => [TORRENT] } });
    const plays = async () => ((await answer(host, { operationName: "FindScene", variables: { id: ID } }, { viewer: "7" })).data as { findScene: { paths: { stream: string } } }).findScene.paths.stream;
    assert.equal(await plays(), `/stash/scene/${ID}/stream.video`);
    await open(host);
    assert.equal(await plays(), "/stash/.ether-media/a-ticket");
  });
});
