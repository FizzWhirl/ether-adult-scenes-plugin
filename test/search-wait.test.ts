// StashFlow's player gives up on a request that has had no byte for 5 s, and follows 8 redirects. A Play
// that is searched for first is kept within both (`src/playback/search-wait.ts`). Through the stream
// route and `resolve` on the memory host; the player below follows redirects as ffmpeg does.

import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { LocalFileStore } from "../src/local/store.ts";
import { prepare, prepareCall } from "../src/playback/prepare.ts";
import { PutAside } from "../src/playback/put-aside.ts";
import { PREPARE_JOB, resolve } from "../src/playback/resolve.ts";
import { factsFromItem, FIRST_WAVE, gatherWave, startSearch, type Candidate } from "../src/playback/search.ts";
import { answer } from "../src/stash/graphql.ts";
import { stashRoute } from "../src/stash/routes.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { MemoryHost, type FakeSourcesOptions } from "../src/testing/memory-host.ts";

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
const TORRENT: Candidate = { title: "BrazzersExxtra 26 11 17 Nomi Carter Corrupting Abstinence XXX 1080p MP4", infoHash: HASH, seeders: 9, indexer: "Indexer 1" };
const PLAYER = { "user-agent": "libmpv", range: "bytes=0-", "x-ether-viewer": "7" };

/** An Ether whose indexer takes `ms` over a search and finds `found`. */
function ether(ms: number, found: Candidate[], more: FakeSourcesOptions = {}) {
  const calls: Array<Record<string, unknown>> = [];
  const host = new MemoryHost({ sources: { calls, cached: [HASH], search: () => found.map((c) => ({ ...c })) as never, slow: { ms, pass: (by) => mock.timers.tick(by) }, ...more } });
  host.kinds!.upsert(KIND, [item]);
  const h = host as unknown as Record<string, unknown>;
  h.kinds = { ...host.kinds, browse: etherBrowse([item]).browse };
  h.frontend = { streamURL: () => ({ url: "/stash/.ether-media/a-ticket" }) };
  return { host, calls };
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
    assert.equal(to.pathname, `/stash/scene/${ID}/stream.video`);
    query = Object.fromEntries(to.searchParams);
  }
}
const MEDIA = { itemRef: `pk:community.fizzwhirl.adult-scenes:scene:${ID}` };
const played = async (host: MemoryHost) => (await resolve(host, { item } as never, Date.now())) as { sources?: Array<{ release?: { infoHash?: string } }>; pending?: boolean; job?: string };
const searchesFor = (calls: Array<Record<string, unknown>>) => calls.filter((c) => c.kind === "indexer_search");

describe("a Play in StashFlow that is searched for first", () => {
  beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: T });
  });

  it("is sent round until the search is over, then has a Release to open at once", async () => {
    const { host, calls } = ether(9000, [TORRENT]);
    const { reply, redirects, ms } = await open(host);
    assert.deepEqual([reply.status, reply.media], [200, MEDIA]);
    assert.ok(redirects > 2 && ms >= 9000, `${redirects} redirects, ${ms} ms`);
    assert.equal((await played(host)).sources?.[0]?.release?.infoHash, HASH);
    assert.equal(new Set(searchesFor(calls).map((c) => c.query)).size, FIRST_WAVE, "the job's first searches and no others: each joined, then answered from Ether's cache");
  });

  it("plays what the other indexers found while one takes too long", async () => {
    const { host } = ether(0, [TORRENT], { indexers: [{ indexerId: "1", indexer: "Quick", status: "answered", results: 1, ms: 1 }, { indexerId: "2", indexer: "Slow", status: "pending", ms: 1 }] as never });
    const { reply } = await open(host);
    assert.deepEqual(reply.media, MEDIA);
    assert.equal((await played(host)).sources?.[0]?.release?.infoHash, HASH);
  });

  it("is handed to Ether's own wait when the indexers take longer than redirects can", async () => {
    const { host } = ether(60_000, [TORRENT]);
    const { reply, redirects } = await open(host);
    assert.deepEqual(reply.media, MEDIA);
    assert.ok(redirects <= 7);
    assert.deepEqual(await played(host), { pending: true, retryInMs: 1000, job: PREPARE_JOB });
  });

  it("leaves the later searches to the job, which carries on from there", async () => {
    const { host, calls } = ether(1000, []);
    assert.deepEqual((await open(host)).reply.media, MEDIA);
    assert.equal((await played(host)).job, PREPARE_JOB);
    const first = new Set(searchesFor(calls).map((c) => c.query));
    const before = calls.length;
    await prepare(host, { item } as never, Date.now());
    const next = searchesFor(calls.slice(before)).map((c) => c.query);
    assert.ok(next.length > 0 && next.every((q) => !first.has(q as string)), "nothing is searched twice");
  });

  it("asks an indexer that answered or failed no more, while another is at it", async () => {
    const { host, calls } = ether(0, [], { indexers: [{ indexerId: "1", indexer: "Failing", status: "error", ms: 1 }, { indexerId: "2", indexer: "Slow", status: "pending", ms: 1 }] as never });
    await open(host);
    const again = searchesFor(calls).slice(FIRST_WAVE);
    assert.ok(again.length > 0 && again.every((c) => (c.onlyIndexers as string[]).join() === "2"));
  });

  it("keeps what an indexer found though Ether does not keep its answer", async () => {
    let asked = 0;
    const { host } = ether(0, [], { search: () => (asked++ === 0 ? [{ ...TORRENT }] : []) as never });
    await open(host);
    assert.equal((await played(host)).sources?.[0]?.release?.infoHash, HASH);
  });

  it("waits for the slower indexers where no later search would find what they bring", async () => {
    const code: Candidate = { title: "MIDA-139 1080p", infoHash: "cd".repeat(20), seeders: 1, indexer: "Quick" };
    const slow: Candidate = { title: "MIDA-139 FHD", infoHash: HASH, seeders: 1, indexer: "Slow" };
    const jav = { ...item, id: `javs-${ID}`, title: "MIDA-139", hints: { ...(item.hints as object), code: "MIDA-139" } };
    const { host } = ether(0, []);
    const state = startSearch(factsFromItem(jav as never));
    const from = Date.now();
    (host.sources as { resolve: unknown }).resolve = async (q: { kind: string; timeoutMs?: number; onlyIndexers?: string[] }) => {
      if (q.kind !== "indexer_search") return { candidates: [] };
      if (Date.now() - from < 6000) mock.timers.tick(q.timeoutMs ?? 0);
      const over = Date.now() - from >= 6000;
      return { candidates: [...(q.onlyIndexers ? [] : [{ ...code }]), ...(over ? [{ ...slow }] : [])], indexers: [{ indexerId: "1", indexer: "Quick", status: "answered" }, { indexerId: "2", indexer: "Slow", status: over ? "answered" : "pending" }] };
    };
    for (let i = 0; i < 6 && !state.wave?.over; i++) await gatherWave(host, factsFromItem(jav as never), state, PutAside.none.at(T), Date.now() + 3000, Date.now);
    assert.deepEqual(state.wave?.found.map((c) => c.indexer).sort(), ["Quick", "Slow"]);
  });

  it("leaves a run free for the next Play soon after the player hangs up", async () => {
    const { host } = ether(0, [TORRENT]);
    const resolveAsked = host.sources!.resolve;
    (host.sources as { resolve: unknown }).resolve = (q: { kind: string }) => (q.kind === "debrid_check" ? new Promise(() => undefined) : resolveAsked(q as never));
    const item2 = { item } as never;
    await prepareCall(host, item2, Date.now(), Date.now, false, true);
    void prepareCall(host, item2, Date.now(), Date.now, false, true);
    await new Promise((done) => setImmediate(done));
    (host.sources as { resolve: unknown }).resolve = resolveAsked;
    assert.match((await prepare(host, item2, Date.now() + 1000)).progress, /Another call/);
    assert.doesNotMatch((await prepare(host, item2, Date.now() + 10_000)).progress, /Another call/);
  });

  it("is not sent round when nothing was found lately, or a Local file plays", async () => {
    const { host, calls } = ether(1000, []);
    for (let i = 0, done = false; i < 50 && !done; i++) done = (await prepare(host, { item } as never, Date.now() + i)).done;
    const made = calls.length;
    assert.equal((await open(host)).redirects, 0);
    assert.equal(calls.length, made);
    const other = ether(1000, [TORRENT]);
    await new LocalFileStore(other.host.kv).put({ root: "/v", path: "a.mp4", size: 1, state: "identified", sceneId: ID, seenAt: T });
    assert.equal((await open(other.host)).redirects, 0);
  });

  it("answers Kodi, a browser and the relay in StashFlow as before", async () => {
    const { host, calls } = ether(1000, [TORRENT]);
    for (const agent of ["Kodi/21.2", "Mozilla/5.0", "Dart/3.14 (dart:io)"]) assert.equal((await open(host, { ...PLAYER, "user-agent": agent })).redirects, 0, agent);
    assert.equal((await open(host, { ...PLAYER, range: "bytes=5000000-" })).redirects, 0, "a seek");
    assert.equal(calls.length, 0);
  });

  it("plays as before when Ether refuses another search at once", async () => {
    const { host } = ether(1000, [TORRENT], { search: () => { throw new Error("unused"); } });
    (host.sources as { resolve: unknown }).resolve = () => { throw new Error("plugins: rate limited"); };
    assert.deepEqual((await open(host)).reply.media, MEDIA);
  });

  it("has the plugin's own address on the Scene's page, and Ether's ticket once found", async () => {
    const { host } = ether(1000, [TORRENT]);
    const plays = async () => ((await answer(host, { operationName: "FindScene", variables: { id: ID } }, { viewer: "7" })).data as { findScene: { paths: { stream: string } } }).findScene.paths.stream;
    assert.equal(await plays(), `/stash/scene/${ID}/stream.video`);
    await open(host);
    assert.equal(await plays(), "/stash/.ether-media/a-ticket");
  });
});
