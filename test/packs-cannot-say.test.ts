// Torrent Packs with a debrid service that cannot say what it has cached (issue 345): only adding a
// Pack to the account tells whether it is there and what is in it, so a Play reads a few so, after
// everything else. Whether a service cannot say is learned in the schedule's own call, which adds
// nothing. Through the schedule's route, `prepare` and `resolve` on the memory host.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { ReleaseFile } from "../src/host.ts";
import { ASK_AGAIN_MS, ASK_EVERY_MS, askWhetherDebridSays, debridCannotSay, NOT_THERE_MS } from "../src/playback/cannot-say.ts";
import { MAX_ADDED_PACKS } from "../src/playback/pack-leads.ts";
import { PackStore } from "../src/playback/pack-store.ts";
import { prepare, prepareCall } from "../src/playback/prepare.ts";
import { PREPARE_JOB, resolve } from "../src/playback/resolve.ts";
import { checkDescriptors, releaseKey, type Candidate } from "../src/playback/search.ts";
import { NOTHING_FOUND_TTL_MS, ReleaseStore } from "../src/playback/store.ts";
import { handle } from "../src/plugin.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { fakeSources, MemoryHost, type FakeSourcesOptions } from "../src/testing/memory-host.ts";
import { WORK_SCHEDULE } from "../src/work/routes.ts";

const T = Date.parse("2026-12-28T10:00:00Z");
const MIN = 60_000;
const scene = (n: number, title: string, date: string) => sceneToItem({
  ...FakeStashDB.scene(n, T),
  id: `a3f0c2d4-0000-4000-8000-00000000034${n}`,
  title,
  release_date: date,
  duration: 0,
  studio: { id: "s1", name: "WowGirls", parent: null },
  performers: [{ as: null, performer: { id: "p1", name: "Ann Example", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null } }],
}, false);
const item = scene(5, "Sunny Smile", "2023-05-01");
const other = scene(6, "Garden Party", "2023-06-12");

const hashOf = (n: number) => n.toString(16).padStart(2, "0").repeat(20);
/** The `n`th torrent Pack in the order they are read: the largest first. */
const pack = (n: number): Candidate => ({ title: `Ann Example 2023 MegaPACK ${"abcdefgh"[n]}`, infoHash: hashOf(n), size: (50 - n) * 1e9, seeders: 9, indexer: "Indexer 1" });
const packs = (count: number) => Array.from({ length: count }, (_, i) => pack(i + 1));
const FILE = "WowGirls.23.05.01.Sunny.Smile.mp4";
const OTHER_FILE = "WowGirls.23.06.12.Garden.Party.mp4";
const files = (...paths: string[]): ReleaseFile[] => paths.map((path, index) => ({ index, path, size: 1e9 }));
const WHOLE: Candidate = { title: "WowGirls 23 05 01 Ann Example Sunny Smile XXX 1080p MP4", infoHash: hashOf(90), indexer: "Indexer 1" };

interface World {
  found?: Candidate[];
  /** Whether the schedule has learned that a service cannot say. */
  learned?: boolean;
}

/** An Ether with "Cached torrents only" on whose Pack searches find `list`, and the Scene's own searches `found`. */
async function ether(list: Candidate[], sources: FakeSourcesOptions, { found = [], learned = true }: World = {}) {
  const world = { play: true, calls: [] as Array<Record<string, unknown>>, added: [] as string[] };
  const search = (q: string) => (/pack|siterip/.test(q) ? list : found).map((c) => ({ ...c })) as unknown as Array<Record<string, unknown>>;
  const options: FakeSourcesOptions = { cachedOnly: true, calls: world.calls, added: world.added, background: () => !world.play, saved: search("pack"), search, ...sources };
  const host = new MemoryHost({ sources: options });
  host.kinds!.upsert(KIND, [item, other]);
  const debridNow = (more: FakeSourcesOptions) => void ((host as unknown as { sources: unknown }).sources = fakeSources({ ...options, ...more }));
  if (learned) {
    world.play = false;
    await askWhetherDebridSays(host, T - 2 * ASK_AGAIN_MS);
    await askWhetherDebridSays(host, T - ASK_AGAIN_MS);
    world.play = true;
    world.calls.length = 0;
  }
  return { host, world, debridNow };
}

const listed = (world: { calls: Array<Record<string, unknown>> }) => world.calls.filter((c) => c.kind === "release_files").map((c) => c.infoHash ?? (c.candidate as Candidate).nzbRef ?? (c.candidate as Candidate).torrentRef);
const recordOf = (host: MemoryHost, id = item.id) => new ReleaseStore(host).get(id);
const availability = (host: MemoryHost, id = item.id) => (host.storedItems(KIND).find((i) => i.id === id)!.fields as { availability?: string }).availability ?? "no";

/** The prepare job to its end from `now`, each reading of the clock `tick` ms on; answers the time after. */
async function search(host: MemoryHost, from: number, of = item, tick = 100): Promise<number> {
  let now = from;
  for (let i = 0; i < 60; i++) {
    let t = now;
    const step = await prepare(host, { item: of }, now, () => (t += tick));
    now = t;
    if (step.done) return now + 1000;
    now += step.continueInMs ?? 1000;
  }
  assert.fail("the job does not end");
}
const play = async (host: MemoryHost, now: number, of = item) => (await resolve(host, { item: of }, now)) as { sources?: Array<{ tier?: number; release: { infoHash?: string; file?: string } }>; pending?: boolean; job?: string };

describe("whether a debrid service cannot say what it has cached", () => {
  it("is learned in the schedule's own call, adding nothing, once it could not say twice running", async () => {
    const { host, world } = await ether([], { cannotSay: [] }, { learned: false });
    world.play = false;
    assert.equal(await debridCannotSay(host), false, "not known yet");
    await askWhetherDebridSays(host, T);
    assert.equal(await debridCannotSay(host), false, "a service that failed once can say");
    await askWhetherDebridSays(host, T + ASK_AGAIN_MS - 1);
    assert.equal(listed(world).length, 1, "not asked again so soon");
    await askWhetherDebridSays(host, T + ASK_AGAIN_MS);
    assert.equal(await debridCannotSay(host), true);
    assert.deepEqual(world.added, []);
  });

  it("is known within two hours of connecting such a service", async () => {
    const { host, world, debridNow } = await ether([], { cached: [] }, { learned: false });
    world.play = false;
    await askWhetherDebridSays(host, T);
    debridNow({ cannotSay: [] });
    // The schedule comes every 15 minutes.
    for (let i = 1; i <= 8; i++) await askWhetherDebridSays(host, T + i * 15 * MIN);
    assert.equal(await debridCannotSay(host), true);
  });

  it("is no for a service that answers, asked again every hour, and no again at its first answer", async () => {
    const { host, world, debridNow } = await ether([], { cached: [] }, { learned: false });
    world.play = false;
    for (const at of [T, T + ASK_AGAIN_MS, T + ASK_EVERY_MS - 1]) await askWhetherDebridSays(host, at);
    assert.equal(listed(world).length, 1);
    assert.equal(await debridCannotSay(host), false);
    debridNow({ cannotSay: [] });
    for (const at of [1, 2]) await askWhetherDebridSays(host, T + at * ASK_EVERY_MS);
    assert.equal(await debridCannotSay(host), true, "the Owner changed the service");
    debridNow({});
    await askWhetherDebridSays(host, T + 3 * ASK_EVERY_MS);
    assert.equal(await debridCannotSay(host), false);
  });

  it("is not asked again at once when the call ended before the answer", async () => {
    const { host } = await ether([], {}, { learned: false });
    let asked = 0;
    (host as unknown as { sources: { resolve: () => unknown } }).sources.resolve = () => (asked++, new Promise(() => undefined));
    void askWhetherDebridSays(host, T);
    await new Promise((done) => setImmediate(done));
    await askWhetherDebridSays(host, T + 15 * MIN);
    assert.equal(asked, 1);
  });

  it("is asked by the schedule's route, which Ether always runs in the background", async () => {
    const { host, world } = await ether([], { cannotSay: [] }, { learned: false });
    world.play = false;
    await handle({ method: "POST", path: WORK_SCHEDULE }, host);
    assert.equal(listed(world).length, 1);
  });
});

describe("a Play's Pack search with a debrid service that cannot say", () => {
  it("reads a Pack by adding it, and plays the Scene's file of one that is there", async () => {
    const { host, world } = await ether(packs(2), { cannotSay: [hashOf(2)], torrentFiles: { [hashOf(2)]: files(OTHER_FILE, FILE) } });
    const at = await search(host, T);
    assert.deepEqual(world.added, [hashOf(1), hashOf(2)]);
    const { sources, pending } = await play(host, at);
    assert.deepEqual(sources!.map((s) => [s.release.infoHash, s.release.file, Math.floor(s.tier! / 100)]), [[hashOf(2), FILE, 1]]);
    assert.equal(pending, undefined);
    assert.equal(availability(host), "yes");
    assert.match(host.logs.at(-1)!, /2 added to your debrid account to read/);
  });

  it("adds none until a service is known to be unable to say, nor for Background work", async () => {
    const cannotSay = { cannotSay: [hashOf(1)], torrentFiles: { [hashOf(1)]: files(FILE) } };
    const unlearned = await ether(packs(2), cannotSay, { learned: false });
    await search(unlearned.host, T);
    assert.deepEqual(listed(unlearned.world), []);
    const { host, world } = await ether(packs(2), cannotSay);
    world.play = false;
    let step = await prepareCall(host, { item }, T, () => T, true);
    for (let i = 1; !step.done && i < 50; i++) step = await prepareCall(host, { item }, T + i * 1000, () => T + i * 1000, true);
    assert.deepEqual([step.done, listed(world), world.added], [true, [], []]);
    // Nor in a Run now's calls, which are foreground ones.
    const ref = `r1:${hashOf(1)}${"0".repeat(24)}`;
    const pressed = await ether([{ title: pack(1).title, torrentRef: ref, indexer: "Indexer 1" }], { ...cannotSay, descriptors: { [ref]: hashOf(1) } });
    step = await prepareCall(pressed.host, { item }, T, () => T, true);
    for (let i = 1; !step.done && i < 50; i++) step = await prepareCall(pressed.host, { item }, T + i * 1000, () => T + i * 1000, true);
    assert.deepEqual([step.done, listed(pressed.world), pressed.world.added], [true, [], []]);
  });

  it("lists no more than before with a service that says, and adds nothing", async () => {
    const { host, world } = await ether(packs(5), { cached: [] });
    await search(host, T);
    assert.deepEqual(listed(world), []);
    assert.match(host.logs.at(-1)!, /5 found, 0 could play now \(5 not known to be cached/);
  });

  it("reads those known to be cached and the Usenet ones first, and none once one of them has the Scene", async () => {
    const NZB: Candidate = { title: "Ann Example 2023 MegaPACK z", nzbRef: "https://indexer.example/nzb/1", size: 1e9, indexer: "Indexer 1" };
    const nzbFiles = { [NZB.nzbRef!]: files(OTHER_FILE) };
    const sources: FakeSourcesOptions = { cannotSay: [hashOf(1)], cached: [hashOf(4)], nzbFiles, torrentFiles: { [hashOf(1)]: files(FILE), [hashOf(4)]: files(OTHER_FILE) } };
    const { host, world } = await ether([pack(1), NZB, pack(4)], sources);
    await search(host, T);
    assert.deepEqual(listed(world), [hashOf(4), NZB.nzbRef, hashOf(1)]);
    const held = await ether([pack(1), NZB, pack(4)], { ...sources, nzbFiles: { [NZB.nzbRef!]: files(FILE) } });
    await search(held.host, T);
    assert.deepEqual(held.world.added, []);
  });

  it("adds three a Play at most, and goes on with the next at the next one, less those found not cached", async () => {
    const { host, world, debridNow } = await ether(packs(5), { cannotSay: [hashOf(5)], torrentFiles: { [hashOf(5)]: files(FILE) } });
    const at = await search(host, T);
    assert.deepEqual(world.added, [1, 2, 3].map(hashOf));
    assert.equal(MAX_ADDED_PACKS, 3);
    assert.equal(availability(host), "no");
    const again = await search(host, at + NOTHING_FOUND_TTL_MS + MIN);
    assert.deepEqual(world.added, [1, 2, 3, 4, 5].map(hashOf));
    assert.equal((await play(host, again)).sources![0]!.release.infoHash, hashOf(5));
    // The next Scene does not ask about them again, until a week has passed.
    world.added.length = 0;
    debridNow({ cannotSay: [], torrentFiles: {} });
    await search(host, again, other);
    assert.deepEqual(world.added, []);
    await search(host, T + NOT_THERE_MS + 3 * NOTHING_FOUND_TTL_MS, other);
    assert.deepEqual(world.added, [1, 2, 3].map(hashOf));
  });

  it("adds no second Pack once the Packs have had 20 seconds, and none after 30", async () => {
    for (const [each, expected] of [[4_000, 3], [12_000, 2], [21_000, 1]] as const) {
      const { host, world } = await ether(packs(4), { cannotSay: [] });
      let now = T;
      for (let i = 0, done = false; !done && i < 60; i++) {
        const [start, before] = [now, world.added.length];
        ({ done } = await prepare(host, { item }, now, () => start + (world.added.length - before) * each));
        now = start + (world.added.length - before) * each + 100;
      }
      assert.equal(world.added.length, expected, `${each / 1000} s a Pack`);
    }
    const slow = await ether(packs(4), { cannotSay: [] });
    const sources = (slow.host as unknown as { sources: { resolve: (q: Record<string, unknown>) => unknown } }).sources;
    const base = sources.resolve;
    let clock = T;
    // Each Pack search takes 31 s.
    sources.resolve = (q) => {
      if (q.kind === "indexer_search" && /pack|siterip/.test(String(q.query))) clock += 31_000;
      return base(q);
    };
    for (let i = 0, done = false; !done && i < 60; i++) ({ done } = await prepare(slow.host, { item }, (clock += 100), () => clock));
    assert.deepEqual(slow.world.added, []);
  });

  it("adds Packs in the same Play once the Usenet Releases it found turn out incomplete", async () => {
    const NZB: Candidate = { title: WHOLE.title, nzbRef: "https://indexer.example/nzb/2", indexer: "Indexer 1" };
    const { host, world } = await ether(packs(1), { cannotSay: [hashOf(1)], torrentFiles: { [hashOf(1)]: files(FILE) }, usenet: { bad: [NZB.nzbRef!] } }, { found: [NZB] });
    const at = await search(host, T);
    assert.deepEqual(world.added, [hashOf(1)]);
    assert.deepEqual((await play(host, at)).sources!.map((s) => s.release.infoHash), [hashOf(1)]);
    const good = await ether(packs(1), { cannotSay: [hashOf(1)], usenet: {} }, { found: [NZB] });
    await search(good.host, T);
    assert.deepEqual(good.world.added, []);
  });

  it("tries a torrent that played yesterday again before it adds any Pack", async () => {
    const { host, world } = await ether(packs(1), { cannotSay: [hashOf(1)], torrentFiles: { [hashOf(1)]: files(FILE) } }, { found: [WHOLE] });
    const at = await search(host, T);
    await play(host, at);
    const end = await search(host, at + 24 * 60 * MIN);
    assert.deepEqual(world.added, []);
    assert.deepEqual((await play(host, end)).sources!.map((s) => s.release.infoHash), [WHOLE.infoHash]);
  });

  it("does not remember a Pack that could not be read as not cached", async () => {
    const { host, world } = await ether(packs(1), { cannotSay: [hashOf(1)], torrentFiles: { [hashOf(1)]: files(FILE) } });
    const sources = (host as unknown as { sources: { resolve: (q: Record<string, unknown>) => unknown } }).sources;
    const base = sources.resolve;
    sources.resolve = (q) => {
      if (q.kind === "release_files") throw new Error("plugins: host service unavailable");
      return base(q);
    };
    const at = await search(host, T);
    assert.match(host.logs.at(-1)!, /1 could not be read/);
    sources.resolve = base;
    await search(host, at + NOTHING_FOUND_TTL_MS + MIN);
    assert.deepEqual(world.added, [hashOf(1)]);
    assert.equal(availability(host), "yes");
  });

  it("counts a torrent known by Ether's descriptor alone among them: listing it adds it too", async () => {
    const refs = [1, 2, 3, 4, 5].map((n) => `r1:${hashOf(n)}${"0".repeat(24)}`);
    const list = refs.map((torrentRef, i): Candidate => ({ title: pack(i + 1).title, torrentRef, size: 1e9, indexer: "Indexer 1" }));
    const { host, world } = await ether(list, { cannotSay: [], descriptors: Object.fromEntries(refs.map((r, i) => [r, hashOf(i + 1)])) });
    await search(host, T);
    assert.equal(world.added.length, 3);
  });

  it("tries the torrents of the Scene itself first, and adds Packs once a Play of those has come to nothing", async () => {
    const { host, world } = await ether(packs(1), { cannotSay: [hashOf(1)], torrentFiles: { [hashOf(1)]: files(FILE) } }, { found: [WHOLE] });
    const at = await search(host, T);
    assert.deepEqual(world.added, []);
    assert.deepEqual((await play(host, at)).sources!.map((s) => s.release.infoHash), [WHOLE.infoHash]);
    // Ether asks the plugin again once it has forgotten the list, after 15 minutes.
    const later = at + 16 * MIN;
    assert.equal((await play(host, later)).job, PREPARE_JOB);
    const end = await search(host, later);
    assert.deepEqual(world.added, [hashOf(1)]);
    assert.deepEqual((await play(host, end)).sources!.map((s) => s.release.infoHash), [hashOf(1)]);
  });
});

describe("a Pack read by adding it", () => {
  const sources: FakeSourcesOptions = { cannotSay: [hashOf(1)], torrentFiles: { [hashOf(1)]: files(FILE, OTHER_FILE) } };

  it("gives the next Scene its file without being listed again, cached while Ether remembers it", async () => {
    const { host, world } = await ether(packs(1), sources);
    const at = await search(host, T);
    const end = await search(host, at, other);
    assert.deepEqual(world.added, [hashOf(1)]);
    assert.deepEqual((await play(host, end, other)).sources!.map((s) => [s.release.infoHash, s.release.file]), [[hashOf(1), OTHER_FILE]]);
    assert.equal(availability(host, other.id), "yes");
  });

  it("is tried at Play for a later Scene once Ether no longer says that it is there, and not marked Available", async () => {
    const { host, world, debridNow } = await ether(packs(2), sources);
    const at = await search(host, T);
    debridNow({});
    const end = await search(host, at + 24 * 60 * MIN, other);
    assert.deepEqual(world.added, [hashOf(1)], "neither it nor the next one");
    const [release] = (await recordOf(host, other.id))!.releases;
    assert.deepEqual([release!.infoHash, release!.file, release!.cached === true, release!.seeders], [hashOf(1), OTHER_FILE, false, 9]);
    const handed = await play(host, end, other);
    assert.deepEqual([handed.sources!.length, handed.pending], [1, undefined], "tried, not one Ether may download");
    assert.equal(availability(host, other.id), "no");
  });
});

describe("a Pack known by Ether's descriptor alone", () => {
  const refOf = (n: number) => `r1:${hashOf(n)}${"0".repeat(24)}`;
  const described = (n: number, title = pack(n).title): Candidate => ({ title, torrentRef: refOf(n), size: 1e9, indexer: "Indexer 1" });
  const descriptors = Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [refOf(n), hashOf(n)]));
  /** These Packs read before, each with both Scenes in it. */
  const readBefore = async (host: MemoryHost, ns: number[]) => {
    for (const n of ns) await new PackStore(host).put(releaseKey(described(n)), files(FILE, OTHER_FILE), T - 60 * MIN, described(n));
  };

  it("read by a Play gives the next Scene its file with nothing added, and is tried once Ether no longer says that it is there", async () => {
    const { host, world, debridNow } = await ether([described(1)], { cannotSay: [hashOf(1)], descriptors, torrentFiles: { [hashOf(1)]: files(FILE, OTHER_FILE) } });
    let at = await search(host, T);
    assert.equal((await play(host, at)).sources![0]!.release.file, FILE);
    assert.deepEqual(world.added, [hashOf(1)]);
    at = await search(host, at, other);
    assert.deepEqual((await play(host, at, other)).sources!.map((s) => [s.release.file, Math.floor(s.tier! / 100)]), [[OTHER_FILE, 1]]);
    assert.equal(availability(host, other.id), "yes");
    assert.deepEqual(world.added, [hashOf(1)]);
    debridNow({});
    await new ReleaseStore(host).update(other.id, () => ({ releases: [], checkedAt: 0 }));
    at = await search(host, at + 24 * 60 * MIN, other);
    const handed = await play(host, at, other);
    assert.deepEqual([handed.sources!.map((s) => [s.release.file, Math.floor(s.tier! / 100)]), handed.pending], [[[OTHER_FILE, 3]], undefined]);
    assert.deepEqual(world.added, [hashOf(1)]);
  });

  it("sends Ether nothing of the plugin's own notes about it", async () => {
    const { host } = await ether([described(1)], { cannotSay: [hashOf(1)], descriptors, torrentFiles: { [hashOf(1)]: files(FILE) } });
    const at = await search(host, T);
    assert.ok(!JSON.stringify(await play(host, at)).includes("refHash"));
  });

  it("is added within the three a Play may add, though six were read before", async () => {
    const all = [1, 2, 3, 4, 5, 6];
    const { host, world } = await ether(all.map((n) => described(n)), { cannotSay: [], descriptors });
    await readBefore(host, all);
    await search(host, T);
    assert.deepEqual(world.added, [1, 2, 3].map(hashOf));
  });

  it("is not added by Prepared ahead, nor is a torrent of the Scene itself, though a Run now's calls are foreground ones", async () => {
    const own: Candidate = { title: WHOLE.title, torrentRef: refOf(2), indexer: "Indexer 1" };
    const { host, world } = await ether([described(1)], { cannotSay: [], descriptors }, { found: [own] });
    await readBefore(host, [1]);
    let step = await prepareCall(host, { item }, T, () => T, true);
    for (let i = 1; !step.done && i < 50; i++) step = await prepareCall(host, { item }, T + i * 1000, () => T + i * 1000, true);
    assert.deepEqual([step.done, listed(world), world.added], [true, [], []]);
  });

  it("is asked about for nobody but a Play where a service cannot say (New releases, Recheck), and as before where each can", async () => {
    const { host, world } = await ether([], { cannotSay: [], descriptors });
    assert.equal(await checkDescriptors(host, [described(1)], 1), 0);
    assert.deepEqual(world.added, []);
    const says = await ether([], { cached: [hashOf(1)], descriptors }, { learned: false });
    const asked = described(1);
    assert.equal(await checkDescriptors(says.host, [asked], 1), 1);
    assert.equal(asked.cached, true);
  });

  it("is added in the press whose torrents to download were not there", async () => {
    // A torrent of the Scene known by its descriptor alone is handed over with `pending`: Ether starts the job once it failed.
    const own: Candidate = { title: WHOLE.title, torrentRef: refOf(2), indexer: "Indexer 1" };
    const { host, world } = await ether(packs(1), { cannotSay: [hashOf(1)], descriptors, torrentFiles: { [hashOf(1)]: files(FILE) } }, { found: [own] });
    let at = await search(host, T);
    world.added.length = 0;
    const handed = await play(host, at + MIN);
    assert.deepEqual([handed.sources!.length, handed.pending], [1, true]);
    at = await search(host, at + 2 * MIN);
    assert.ok(world.added.includes(hashOf(1)));
    assert.equal((await play(host, at)).sources![0]!.release.infoHash, hashOf(1));
  });
});
