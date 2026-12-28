// Torrents to try (`triedAtPlay`, `readiness.ts`; issue 343): with Ether's "Cached torrents only" on, a
// torrent no debrid service says it holds. Some services cannot say, so only a Play finds out: it is
// offered after everything known to play, Background work leaves it alone, and one that was not there
// is put aside for 30 minutes. Through `resolve`, `prepare` and `prewarmStep` on the memory host, and
// `etherPlay` for what Ether does with the answer.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { LocalFileStore } from "../src/local/store.ts";
import { prepare, prepareCall } from "../src/playback/prepare.ts";
import { prewarmStep } from "../src/playback/prewarm.ts";
import { queueItemsForPrewarm } from "../src/playback/prewarm-queue.ts";
import { defaultRelease, PREPARE_JOB, resolve } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { NOTHING_FOUND_TTL_MS, ReleaseStore } from "../src/playback/store.ts";
import { vrStoredOf } from "../src/playback/vr-files.ts";
import { storedReleases } from "../src/stash/stash-scene.ts";
import { etherPlay } from "../src/testing/ether-play.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { fakeSources, MemoryHost, type FakeSourcesOptions } from "../src/testing/memory-host.ts";

const T = Date.parse("2026-12-28T10:00:00Z");
const MIN = 60_000;
const item = sceneToItem({
  ...FakeStashDB.scene(0, T),
  id: "a3f0c2d4-0000-4000-8000-000000000343",
  title: "Corrupting Abstinence",
  release_date: "2026-11-17",
  duration: 0,
  studio: { id: "s1", name: "Brazzers Exxtra", parent: null },
  performers: [{ as: null, performer: { id: "p1", name: "Nomi Carter", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null } }],
}, false);

const NAME = "BrazzersExxtra 26 11 17 Nomi Carter Corrupting Abstinence XXX 1080p MP4";
const hashOf = (n: number) => n.toString(16).padStart(2, "0").repeat(20);
/** The `n`th best matching torrent. */
const torrent = (n: number): Candidate => ({ title: `${NAME}-T${n}`, infoHash: hashOf(n), seeders: 100 - n, indexer: "Indexer 1" });
const torrents = (count: number) => Array.from({ length: count }, (_, i) => torrent(i + 1));
const NZB: Candidate = { title: `${NAME}-NZB`, nzbRef: "https://indexer.example/nzb/1", indexer: "Indexer 1" };

interface Answer {
  sources?: Array<{ tier?: number; path?: string; release?: { infoHash?: string; nzbRef?: string } }>;
  pending?: boolean;
  job?: string;
  reasons?: string[];
}
const PENDING = { pending: true, retryInMs: 1000, job: PREPARE_JOB };

/** An Ether with "Cached torrents only" on, whose indexer finds `found`; `world.play` false while Background work asks. */
function ether(found: Candidate[], sources: FakeSourcesOptions = {}) {
  const world = { play: true, calls: [] as Array<Record<string, unknown>>, added: [] as string[] };
  const list = () => found.map((c) => ({ ...c })) as unknown as Array<Record<string, unknown>>;
  const options: FakeSourcesOptions = { cachedOnly: true, calls: world.calls, added: world.added, background: () => !world.play, saved: list(), search: list, ...sources };
  const host = new MemoryHost({ sources: options });
  host.kinds!.upsert(KIND, [item]);
  /** What the debrid services hold and say from now on. */
  const debridNow = (debrid: Pick<FakeSourcesOptions, "cached" | "cannotSay">) => void ((host as unknown as { sources: unknown }).sources = fakeSources({ ...options, ...debrid }));
  return { host, world, debridNow, store: new ReleaseStore(host) };
}

const ask = async (host: MemoryHost, now: number, more: object = {}) => (await resolve(host, { item, ...more } as never, now)) as Answer;
const handed = (a: Answer) => (a.sources ?? []).map((s) => s.path ?? s.release!.nzbRef ?? s.release!.infoHash);
const hashes = (count: number, from = 1) => Array.from({ length: count }, (_, i) => hashOf(from + i));
const playOf = (a: Answer, held: string[]) => {
  const out = etherPlay(a, { cached: held, cachedOnly: true });
  return "plays" in out ? (out.plays.release?.infoHash ?? out.plays.release?.nzbRef) : Object.keys(out)[0];
};
const availability = (host: MemoryHost) => (host.storedItems(KIND).find((i) => i.id === item.id)!.fields as { availability?: string }).availability ?? "no";
const ticking = () => { let t = T; return () => (t += 4000); };
const countOf = (world: { calls: Array<Record<string, unknown>> }, kind: string) => world.calls.filter((c) => c.kind === kind).length;

/** The prepare job to its end, from `now`; answers the time after. */
async function search(host: MemoryHost, from: number): Promise<number> {
  let now = from;
  for (let i = 0; i < 50; i++) {
    const step = await prepare(host, { item }, now, ticking());
    if (step.done) return now + 1000;
    now += step.continueInMs ?? 1000;
  }
  assert.fail("the job does not end");
}
/** A press on Play that has to search: the answer Ether opens, and when. */
async function press(host: MemoryHost, now: number): Promise<{ answer: Answer; at: number }> {
  const first = await ask(host, now);
  if (first.sources || !first.pending) return { answer: first, at: now };
  const at = await search(host, now);
  return { answer: await ask(host, at), at };
}

describe("a Play with a debrid service that cannot say what it holds", () => {
  it("offers the best five matching torrents, and Ether plays the one that is there", async () => {
    const { host, store } = ether(torrents(7), { cannotSay: [hashOf(3)] });
    const { answer } = await press(host, T);
    assert.deepEqual(handed(answer), hashes(5));
    assert.ok(answer.sources!.every((s) => Math.floor(s.tier! / 100) === 3));
    assert.equal(answer.pending, undefined, "they were found just now: a search beside them would find the same");
    assert.equal(playOf(answer, [hashOf(3)]), hashOf(3));
    assert.equal(availability(host), "no", "nobody has said that one is there");
    assert.equal((await store.get(item.id))!.releases.length, 5);
    assert.match(host.logs.at(-1)!, /; 5 torrents no debrid service is known to hold, for a Play to try/);
    assert.doesNotMatch(host.logs.at(-1)!, /not cached|could download/);
  });

  it("offers the best seeded first, then the best scored, each with an Ether tier of its own, and keeps those five", async () => {
    // As on the test Ether, 2026-12-28: those with a score had no seeders (issue 348).
    const of = (n: number, more: Partial<Candidate>): Candidate => ({ title: `${NAME}-T${n}`, infoHash: hashOf(n), indexer: "Indexer 1", ...more });
    const { host, store } = ether([
      of(1, { score: 900, seeders: 0 }), of(2, { score: 800, seeders: 0 }), of(3, { score: 700 }), of(4, { score: 600, seeders: 0 }),
      of(5, { score: 100, seeders: 3 }), of(6, { seeders: 40 }), of(7, { score: 50, seeders: 3 }),
    ], { cannotSay: [] });
    const { answer } = await press(host, T);
    assert.deepEqual(handed(answer), [6, 5, 7, 1, 2].map(hashOf));
    // Ether reorders only sources that share a tier (`routeTieredSources`).
    assert.deepEqual(answer.sources!.map((s) => s.tier), [300, 301, 302, 303, 304]);
    assert.deepEqual((await store.get(item.id))!.releases.map((c) => c.infoHash), [6, 5, 7, 1, 2].map(hashOf));
  });

  it("counts seeders in groups, as Ether does, so within one the quality decides: two Scenes tried on 2026-12-28 (issue 351)", async () => {
    const order = async (seeders: number[], scored: number) => {
      const list = seeders.map((n, i): Candidate => ({ title: `${NAME}-T${i + 1}`, infoHash: hashOf(i + 1), seeders: n, indexer: "Indexer 1", ...(i === scored ? { score: 100 } : {}) }));
      const { answer } = await press(ether(list, { cannotSay: [] }).host, T);
      return answer.sources!.map((s) => [Number.parseInt(s.release!.infoHash!.slice(0, 2), 16), s.tier]);
    };
    assert.deepEqual(await order([66, 62, 49, 22, 18], 4), [[1, 300], [2, 300], [3, 300], [5, 301], [4, 302]]);
    assert.deepEqual(await order([124, 40, 16, 12, 12], 4), [[1, 300], [2, 300], [5, 301], [3, 302], [4, 302]]);
    assert.deepEqual(await order([124, 40, 12], 1), [[2, 300], [1, 301], [3, 302]], "40 and 124 are one group");
  });

  it("keeps the order of the scores where the indexer gives no seeders", async () => {
    const list = [500, 900, 700].map((score, i): Candidate => ({ title: `${NAME}-T${i + 1}`, infoHash: hashOf(i + 1), score, indexer: "Indexer 1" }));
    assert.deepEqual(handed((await press(ether(list, { cannotSay: [] }).host, T)).answer), [2, 3, 1].map(hashOf));
  });

  it("says in the job's last line that a Play tries them, not that nothing was found", async () => {
    const { host } = ether(torrents(1), { cannotSay: [] });
    let step = await prepare(host, { item }, T, ticking());
    for (let i = 1; !step.done && i < 50; i++) step = await prepare(host, { item }, T + i * 1000, ticking());
    assert.match(step.progress, /1 torrent found that no debrid service is known to hold\. A Play tries it\./);
  });

  it("offers the one Ether has played since alone: Ether then knows that it is there", async () => {
    const { host, debridNow } = ether(torrents(3), { cannotSay: [hashOf(2)] });
    const { at } = await press(host, T);
    debridNow({ cached: [hashOf(2)], cannotSay: [hashOf(2)] });
    assert.deepEqual(handed(await ask(host, at + 20 * MIN)), [hashOf(2)]);
  });

  it("offers them again within the hour of the search, and searches first after it, asking the debrid service once", async () => {
    const { host, world } = ether(torrents(2), { cannotSay: [hashOf(1)] });
    const { at } = await press(host, T);
    assert.deepEqual(handed(await ask(host, at + 20 * MIN)), hashes(2));
    const later = at + NOTHING_FOUND_TTL_MS + MIN;
    const before = countOf(world, "debrid_check");
    for (const wait of [0, 1000, 2000]) assert.deepEqual(await ask(host, later + wait), PENDING);
    assert.equal(countOf(world, "debrid_check"), before + 1);
    const end = await search(host, later + 3000);
    assert.deepEqual(handed(await ask(host, end)), hashes(2));
  });
});

describe("a Play with something known to play", () => {
  it("offers a cached torrent alone, whether or not another service cannot say", async () => {
    for (const cannotSay of [undefined, [hashOf(1)]]) {
      const { host } = ether(torrents(3), { cached: [hashOf(2)], ...(cannotSay ? { cannotSay } : {}) });
      const { answer } = await press(host, T);
      assert.deepEqual(handed(answer), [hashOf(2)]);
      assert.equal(availability(host), "yes");
      assert.deepEqual((await storedReleases(host, item.id, T + MIN)).map((c) => c.infoHash), [hashOf(2)], "nor does the menu list the others");
    }
  });

  it("finds one that plays among any number of better torrents to try", async () => {
    const better = Array.from({ length: 12 }, (_, i) => ({ ...torrent(i + 20), score: 2000 }));
    for (const [plays, sources, tried] of [[{ ...torrent(1), score: 1000 }, { cached: [hashOf(1)] }, 0], [{ ...NZB, score: 1000 }, {}, 2]] as Array<[Candidate, FakeSourcesOptions, number]>) {
      const { host } = ether([...better, plays], { cannotSay: [], ...sources });
      const { answer } = await press(host, T);
      assert.deepEqual(handed(answer), [plays.nzbRef ?? plays.infoHash, ...better.slice(0, tried).map((c) => c.infoHash)]);
    }
  });

  it("offers a Usenet Release found complete alone, and the torrents once that one failed", async () => {
    const { host } = ether([...torrents(3), NZB], { cannotSay: [hashOf(2)], usenet: {} });
    const { answer, at } = await press(host, T);
    assert.deepEqual(handed(answer), [NZB.nzbRef]);
    const rest = await ask(host, at + 5000, { client: { exclude: [`kind:${NZB.nzbRef}`] } });
    assert.deepEqual(handed(rest), hashes(2), "in the same press");
    assert.equal(playOf(rest, [hashOf(2)]), hashOf(2));
  });

  it("offers two after Usenet Releases Ether could not check, for the press in which those fail", async () => {
    const { host } = ether([...torrents(4), NZB], { cannotSay: [hashOf(2)] });
    const { answer } = await press(host, T);
    assert.deepEqual(handed(answer), [NZB.nzbRef, ...hashes(2)]);
  });

  it("offers five once the only Usenet Release is found incomplete", async () => {
    const { host } = ether([...torrents(6), NZB], { cannotSay: [], usenet: { bad: [NZB.nzbRef!] } });
    assert.deepEqual(handed((await press(host, T)).answer), hashes(5));
  });

  it("offers none beside a Local file", async () => {
    const { host } = ether(torrents(2), { cannotSay: [hashOf(1)] });
    await search(host, T);
    await new LocalFileStore(host.kv).put({ root: "/media", path: "a.mp4", size: 1, state: "identified", sceneId: item.id, seenAt: 1 });
    assert.deepEqual(handed(await ask(host, T + MIN)), ["/media/a.mp4"]);
  });

  it("keeps those it left out beside a cached torrent that failed, for the search that follows", async () => {
    const { host, debridNow } = ether(torrents(2), { cached: [hashOf(1)], cannotSay: [hashOf(2)] });
    const { at } = await press(host, T);
    debridNow({ cached: [], cannotSay: [hashOf(2)] });
    assert.deepEqual(await ask(host, at + MIN), PENDING);
    assert.deepEqual(handed(await ask(host, await search(host, at + MIN))), [hashOf(2)]);
  });
});

describe("the versions shown of a Scene with torrents to try", () => {
  it("are those that play or may, without the torrents: a debrid service may just have said that it lacks them", async () => {
    const alone = ether(torrents(3), { cannotSay: [hashOf(1)] });
    const at = await search(alone.host, T);
    assert.deepEqual([await storedReleases(alone.host, item.id, at), await defaultRelease(alone.host, item.id, false, at)], [[], null]);
    const beside = ether([...torrents(3), NZB], { cannotSay: [hashOf(1)] });
    await search(beside.host, T);
    assert.deepEqual((await storedReleases(beside.host, item.id, at)).map((c) => c.nzbRef ?? c.infoHash), [NZB.nzbRef]);
    assert.deepEqual((await vrStoredOf(beside.host, [item], { away: false, now: at })).get(item.id)!.files.length, 3, "a VR player's keep them: their names say its Projection");
  });
});

describe("torrents tried that Ether says were not there", () => {
  it("are put aside for 30 minutes, when it asks again within its memory: it is offered others, until there are none", async () => {
    const { host } = ether(torrents(7), { cannotSay: [] });
    const first = await press(host, T);
    assert.equal(playOf(first.answer, []), "failed", "Ether says that no debrid service has it");
    const second = await press(host, first.at + MIN);
    assert.deepEqual(handed(second.answer), hashes(2, 6));
    const third = await press(host, second.at + MIN);
    assert.deepEqual(third.answer.sources, []);
    assert.match(third.answer.reasons![0]!, /Nothing to play for this Scene yet/);
    const later = await press(host, third.at + NOTHING_FOUND_TTL_MS + MIN);
    assert.deepEqual(handed(later.answer), hashes(5), "one may be there by now");
  });

  it("are not put aside for good when Ether goes on naming them", async () => {
    const { host, store } = ether(torrents(2), { cannotSay: [] });
    const { at } = await press(host, T);
    const client = { exclude: hashes(2).map((h) => `kind:${h}`) };
    for (const wait of [1000, 2000]) assert.equal((await ask(host, at + wait, { client })).pending, true);
    const aside = (await store.get(item.id))!.putAside!;
    assert.ok(aside.has(torrent(1), at + 20 * MIN));
    assert.ok(!aside.has(torrent(1), at + 31 * MIN));
  });
});

describe("Background work with a debrid service that cannot say what it holds", () => {
  it("stores no torrent to try, adds none to the account, and marks nothing Available", async () => {
    const { host, world, store } = ether([...torrents(2), { title: `${NAME}-D`, torrentRef: `r1:${"ab".repeat(32)}`, indexer: "Indexer 1" }], { cannotSay: hashes(2), descriptors: { [`r1:${"ab".repeat(32)}`]: hashOf(1) } });
    world.play = false;
    assert.equal(await queueItemsForPrewarm(host.kv, [item], T), 1);
    let now = T;
    for (let i = 0; i < 100; i++) {
      const step = await prewarmStep(host, now, ticking());
      now += step.continueInMs ?? 1000;
      if (step.done) break;
    }
    assert.deepEqual(world.added, []);
    assert.ok(!(await store.get(item.id))?.releases.some((c) => c.infoHash));
    assert.equal(availability(host), "no");
  });

  it("leaves those a Play's search found", async () => {
    const { host, world, store } = ether(torrents(2), { cannotSay: [] });
    const at = await search(host, T);
    world.play = false;
    for (let i = 0, done = false; i < 50 && !done; i++) done = (await prepareCall(host, { item }, at + 2 * NOTHING_FOUND_TTL_MS + i * 1000, ticking(), true)).done;
    assert.deepEqual((await store.get(item.id))!.releases.map((c) => c.infoHash), hashes(2));
  });
});

describe("a VR player's Play with only torrents to try", () => {
  const vr = { source: "vr" };

  it("is handed one at a time, the next when it was not there, and searches when none was", async () => {
    const { host } = ether(torrents(2), { cannotSay: [hashOf(2)] });
    const at = await search(host, T);
    const first = await ask(host, at, vr);
    assert.deepEqual([handed(first), first.pending], [[hashOf(1)], undefined]);
    assert.deepEqual(handed(await ask(host, at + 5000, vr)), [hashOf(2)]);
    assert.deepEqual(handed(await ask(host, at + 25 * MIN, vr)), [hashOf(2)], "it played: the same file for the whole Play");
    assert.equal((await ask(host, at + 26 * MIN, vr)).pending, true);
  });

  it("searches first for those found more than an hour ago", async () => {
    const { host } = ether(torrents(2), { cannotSay: [hashOf(1)] });
    const at = await search(host, T);
    assert.deepEqual(await ask(host, at + NOTHING_FOUND_TTL_MS + MIN, vr), PENDING);
  });
});
