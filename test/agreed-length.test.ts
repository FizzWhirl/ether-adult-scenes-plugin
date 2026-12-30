// A Scene no Catalogue source gives a length (`src/playback/agreed-length.ts`): the length its copies
// agree on, when they settle one and when they do not; and through the prepare job and Play, what
// that length then leaves out.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import type { KindItemInput } from "../src/host.ts";
import { agreedLength } from "../src/playback/agreed-length.ts";
import type { PrepareStep } from "../src/playback/prepare.ts";
import { resolve } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { prepare } from "../src/testing/job-clock.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const T = 1_800_000_000_000;
const HOUR = 3_600_000;

/** A copy read: `size` tells one file from another. */
const copy = (n: number, seconds: number, size = n): Candidate => ({ title: `copy ${n}`, nzbRef: `https://nzb/${n}`, probe: { seconds, sizeBytes: size } });

describe("the length a Scene's copies agree on", () => {
  it("is that of two different copies within 2% of each other, whatever else was read", () => {
    assert.equal(agreedLength([copy(1, 95), copy(2, 1800), copy(3, 1808)]), 1808);
    assert.equal(agreedLength([copy(1, 1800), copy(2, 5400), copy(3, 1810), copy(4, 1805)]), 1805);
  });
  it("is not known from one copy, from copies further apart, or from one file posted twice", () => {
    assert.equal(agreedLength([]), undefined);
    assert.equal(agreedLength([copy(1, 1800)]), undefined);
    assert.equal(agreedLength([copy(1, 1800), copy(2, 1840)]), undefined);
    assert.equal(agreedLength([copy(1, 1800, 77), copy(2, 1800, 77)]), undefined, "the same size to the byte");
    assert.equal(agreedLength([{ ...copy(1, 1800), file: "a.mp4" }, { ...copy(1, 1800, 2), file: "b.mp4" }]), undefined, "two files of one Release");
  });
  it("is not known when as many copies agree on another", () => {
    assert.equal(agreedLength([copy(1, 1800), copy(2, 1801), copy(3, 2400), copy(4, 2401)]), undefined);
    assert.equal(agreedLength([copy(1, 1800), copy(2, 1801), copy(3, 2400), copy(4, 2401), copy(5, 2402)]), 2401);
  });
  it("is the one most of them are near, of copies each a little longer than the last", () => {
    assert.equal(agreedLength([copy(1, 1800), copy(2, 1836), copy(3, 1872)]), 1836);
  });
  it("is not known from copies under five minutes: trailers agree too", () => {
    assert.equal(agreedLength([copy(1, 95), copy(2, 95), copy(3, 1800)]), undefined);
  });
});

const item = sceneToItem({
  ...FakeStashDB.scene(1, T), id: "01a1ed63-d704-70ef-8609-fa13dadd57ea", title: "Corrupting Abstinence", release_date: "2026-11-17", duration: null, fingerprints: [],
  studio: { id: "s1", name: "Brazzers Exxtra", parent: null },
  performers: [{ as: null, performer: { id: "p1", name: "Nomi Carter", disambiguation: null, gender: null, deleted: false, merged_into_id: null } }],
} as StashScene, true);
const named = (n: number, score: number): Candidate => ({
  title: `BrazzersExxtra 26 11 17 Nomi Carter Corrupting Abstinence XXX 1080p MP4-GRP${n}`, nzbRef: `https://nzb/${n}`, indexer: "i", score,
});
const TRAILER = named(1, 30);
const FULL = named(2, 20);
const OTHER_FULL = named(3, 10);
const read = (durationSec: number, sizeBytes: number) => ({ durationSec, sizeBytes, container: "mp4", width: 1920, height: 1080 });
const PROBES = { [TRAILER.nzbRef!]: read(95, 9e7), [FULL.nzbRef!]: read(1800, 1.6e9), [OTHER_FULL.nzbRef!]: read(1806, 8e8) };

/** Torrents of the same Scene: the first four held by the debrid service, the last by none. */
const torrent = (n: number, score: number): Candidate => ({ title: named(n, score).title, infoHash: String(n).repeat(40), indexer: "i", score, seeders: 9 } as Candidate);
const TORRENTS = [4, 5, 6, 7, 8].map((n) => torrent(n, 40 - n));

/** The job over these results, Ether's `media.probe` answering a running time by info hash; `asked`: the hashes probed. */
async function searchedTorrents(found: Candidate[], seconds: Record<string, number>) {
  const host = new MemoryHost({ sources: { search: () => found.map((c) => ({ ...c })) as unknown as Record<string, unknown>[], cached: TORRENTS.slice(0, 4).map((c) => c.infoHash!), debridEnabled: true, usenet: { probe: PROBES } } });
  const asked: string[] = [];
  (host as unknown as { media: unknown }).media = {
    probe: async (source: { release: { infoHash: string } }) => {
      const hash = source.release.infoHash;
      asked.push(hash);
      if (!seconds[hash]) throw new Error("plugins: host_error");
      return read(seconds[hash], asked.length * 1e8);
    },
  };
  return { asked, ...(await searched(found, host)) };
}
const hashes = (list: Candidate[]) => list.map((c) => c.infoHash);

/** The prepare job run to its end over an indexer that has `found`. */
async function searched(found: Candidate[], host = new MemoryHost({ sources: { search: () => found.map((c) => ({ ...c })) as unknown as Record<string, unknown>[], usenet: { probe: PROBES } } }), start = T) {
  let step: PrepareStep | undefined;
  let now = start;
  for (let calls = 0; !step?.done; calls++) {
    assert.ok(calls < 30, "the job ends");
    step = await prepare(host, { item }, now);
    now += step.continueInMs ?? 1000;
  }
  return { host, now, record: (await new ReleaseStore(host).get(item.id))! };
}
const links = (list: Candidate[]) => list.map((c) => c.nzbRef);
type Answer = { sources: { release: { nzbRef: string }; durationSec?: number }[] };
const handed = (answer: object) => (answer as Answer).sources.map((s) => [s.release.nzbRef, s.durationSec]);

describe("a Scene with no length, searched and played", () => {
  it("leaves out the trailer once two copies agree, and holds Play to their length", async () => {
    const { host, now, record } = await searched([TRAILER, FULL, OTHER_FULL]);
    assert.equal(record.agreedSec, 1806);
    assert.deepEqual(links(record.releases), links([FULL, OTHER_FULL]));
    assert.equal(record.putAside!.has(TRAILER, now + 365 * 24 * HOUR), true);
    assert.match(host.logs.at(-1)!, /1 release of the wrong length left out\./);
    assert.deepEqual(handed(await resolve(host, { item }, now)), [[FULL.nzbRef, 1806], [OTHER_FULL.nzbRef, 1806]]);
  });

  it("plays what there is, as before, with one copy or none that agree", async () => {
    const alone = await searched([FULL]);
    assert.deepEqual(handed(await resolve(alone.host, { item }, alone.now)), [[FULL.nzbRef, undefined]]);
    const two = await searched([TRAILER, FULL]);
    assert.equal(two.record.agreedSec, undefined);
    assert.deepEqual(links(two.record.releases), links([TRAILER, FULL]), "nothing says which is the Scene");
  });

  it("counts torrents as Usenet Releases, and leaves out the one of another length", async () => {
    const [a, b, c] = TORRENTS as [Candidate, Candidate, Candidate];
    const both = await searchedTorrents([a, FULL], { [a.infoHash!]: 1806 });
    assert.equal(both.record.agreedSec, 1806);
    const three = await searchedTorrents([a, b, c], { [a.infoHash!]: 95, [b.infoHash!]: 1800, [c.infoHash!]: 1806 });
    assert.equal(three.record.agreedSec, 1806);
    assert.deepEqual(hashes(three.record.releases), hashes([b, c]));
    assert.equal(three.record.putAside!.has(a, three.now + 365 * 24 * HOUR), true);
  });

  it("reads no torrent with none to agree with, none no debrid service holds, and three at most", async () => {
    const [a, b, c, d, notHeld] = TORRENTS as [Candidate, Candidate, Candidate, Candidate, Candidate];
    assert.deepEqual((await searchedTorrents([a], { [a.infoHash!]: 1800 })).asked, []);
    assert.deepEqual((await searchedTorrents([a, notHeld], { [a.infoHash!]: 1800, [notHeld.infoHash!]: 1800 })).asked, []);
    const apart = await searchedTorrents([a, b, c, d], { [a.infoHash!]: 900, [b.infoHash!]: 1800, [c.infoHash!]: 2700, [d.infoHash!]: 2701 });
    assert.deepEqual(apart.asked, hashes([a, b, c]));
    assert.equal(apart.record.agreedSec, undefined);
    assert.equal(apart.record.releases.length, 4, "nothing left out");
  });

  it("reads no torrent until the Play that waits has had half a minute to open one", async () => {
    const [a, b] = TORRENTS as [Candidate, Candidate];
    const host = new MemoryHost({ sources: { search: () => [{ ...a }, { ...b }] as unknown as Record<string, unknown>[], cached: [a.infoHash!, b.infoHash!], debridEnabled: true } });
    let now = T;
    const askedAt: number[] = [];
    (host as unknown as { media: unknown }).media = { probe: async () => (askedAt.push(now), read(1800 + askedAt.length, askedAt.length)) };
    let handedAt = Infinity;
    for (let step: PrepareStep | undefined; !step?.done; now += step.continueInMs ?? 1000) {
      step = await prepare(host, { item }, now);
      if ((await new ReleaseStore(host).get(item.id))?.releases.length) handedAt = Math.min(handedAt, now);
    }
    assert.equal(askedAt.length, 2);
    assert.ok(askedAt[0]! - handedAt >= 30_000, `${askedAt[0]! - handedAt} ms`);
  });

  it("holds a copy a later search finds to the length known", async () => {
    const found = [FULL, OTHER_FULL];
    const { host } = await searched(found);
    await new ReleaseStore(host).update(item.id, (latest) => ({ ...latest!, releases: [], checkedAt: 0, searchedAt: undefined }));
    found.splice(0, 2, TRAILER);
    const { record } = await searched(found, host, T + 2 * HOUR);
    assert.deepEqual(record.releases, []);
    assert.equal(record.agreedSec, 1806);
  });

  it("goes by a Catalogue source's length once it has one", async () => {
    const { host, now } = await searched([FULL, OTHER_FULL]);
    const known = { ...item, fields: { ...item.fields, duration: 1795 } } as KindItemInput;
    assert.deepEqual(handed(await resolve(host, { item: known }, now)).map(([, sec]) => sec), [1795, 1795]);
  });
});
