// Which of a Scene's files a VR player gets, that it stays the same one, and the versions in its menu (docs/vr-players/spec.md,
// "Which Release on a PC"). Asked as Ether does: the player's request through the adapter, then `resolve` with the source its reply named.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import type { KindItemInput } from "../src/host.ts";
import { withLocalFile } from "../src/local/file-marks.ts";
import { LocalFileStore, type LocalFileRecord } from "../src/local/store.ts";
import { sourceIdOf } from "../src/playback/choice.ts";
import { releaseFacts, versionName } from "../src/playback/pc-order.ts";
import { PutAside } from "../src/playback/put-aside.ts";
import { PREPARE_JOB, resolve } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { DEOVR_ADAPTER_PREFIX as PREFIX, handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { stashRoute } from "../src/stash/routes.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const HOME = "http://192.168.1.20:32720";
const ID = "0193a6c2-6a4f-7c11-9e0a-000000000001";
const T = Date.now();
const MIN = 60_000;
const GB = 1024 ** 3;

let n = 0;
/** A torrent a debrid service holds (Play's first tier), of this name. */
const release = (title: string, more: Partial<Candidate> = {}): Candidate => ({ title, infoHash: (++n).toString(16).padStart(40, "0"), cached: true, size: 4 * GB, ...more });
const unchecked = (title: string): Candidate => ({ title, nzbRef: `https://nzb.example/${++n}`, size: 4 * GB });
const notHeld = (title: string): Candidate => release(title, { cached: false });

async function ether(releases: Candidate[], { tags = ["Virtual Reality"], local = [] as LocalFileRecord[] } = {}) {
  const host = new MemoryHost();
  const scene = sceneToItem({ ...FakeStashDB.scene(1, T0), id: ID, title: "Lake", tags: tags.map((name) => ({ id: name, name })) } as unknown as StashScene, true);
  const item: KindItemInput = local.length > 0 ? withLocalFile(scene) : scene;
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: etherBrowse([item]).browse };
  host.origin = HOME;
  host.mount = "/deovr";
  if (releases.length > 0) await store(host, releases);
  for (const file of local) await new LocalFileStore(host.kv).put(file);
  return { host, item };
}
type Ether = Awaited<ReturnType<typeof ether>>;
const store = (host: MemoryHost, releases: Candidate[], more: { putAside?: PutAside } = {}) => new ReleaseStore(host).update(ID, (latest) => ({ ...latest, releases, checkedAt: T, searchedAt: T, ...more }));

const localFile = (path: string, digits: string, more: Partial<LocalFileRecord> = {}): LocalFileRecord =>
  ({ root: "/media", path, size: 3 * GB, mtime: 1, md5: digits.repeat(6).slice(0, 32), state: "identified", sceneId: ID, seenAt: T, probe: { durationSec: 1800, width: 5760, height: 2880 }, ...more }) as LocalFileRecord;

interface Reply {
  sources: { id: string; path?: string; release?: { candidate: Candidate } }[];
  pending?: boolean;
  job?: string;
  allowStereo?: boolean;
}
const askEther = async ({ host, item }: Ether, source: string | undefined, now: number) => (await resolve(host, { item, ...(source ? { source } : {}) } as never, now)) as Reply;
const nameOf = (s: Reply["sources"][number] | undefined) => s?.release?.candidate.title ?? s?.path;

/** The player's request for the file; the source Ether is told to open. */
async function request(e: Ether, range?: string, path = "play"): Promise<string> {
  const reply = await handle({ method: "GET", path: `${PREFIX}/scene/${ID}/${path}`, headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": HOME, ...(range ? { Range: range } : {}) } }, e.host);
  assert.equal(reply.status, 200);
  return reply.media!.source!;
}
/** What the player is given for that request, when Ether has forgotten what it opened before. */
async function play(e: Ether, range?: string, now = T): Promise<string | undefined> {
  const source = await request(e, range);
  const { sources } = await askEther(e, source, now);
  assert.ok(sources === undefined || sources.length <= 1, "one file");
  // Ether opens the source of the name it asked for and no other (`matchPlayableSource`).
  if (sources?.[0]) assert.equal(sources[0].id, source);
  return nameOf(sources?.[0]);
}

describe("which file a VR player gets", () => {
  const first = async (...releases: Candidate[]) => play(await ether(releases));
  /** `better` plays though `worse` comes first in Play's own order. */
  const before = async (better: string, worse: string, more: { better?: Partial<Candidate>; worse?: Partial<Candidate> } = {}) =>
    assert.equal(await first(release(worse, more.worse), release(better, more.better)), better, `${better} before ${worse}`);

  it("is an MP4 before another type or one not known, and any of those before an MKV", async () => {
    await before("Lake.XXX.VR180.2700p.MP4-A", "Lake.XXX.VR180.2700p-B");
    await before("Lake.XXX.VR180.2700p.MP4-A", "Lake.XXX.VR180.2700p.WMV-B");
    await before("Lake.XXX.VR180.2700p-A", "Lake.XXX.VR180.2700p.MKV-B");
    await before("Lake.XXX.VR180.2700p.WMV-A", "Lake.XXX.VR180.2700p.MKV-B");
    await before("Lake one", "Lake two", { worse: { probe: { container: "matroska,webm" } } });
    await before("Lake one", "Lake two", { better: { probe: { container: "mov,mp4,m4a" } } });
  });

  it("is HEVC before H.264 wider than 4,096, and otherwise as Play ranks them", async () => {
    await before("Lake 2880p HEVC MP4", "Lake 2880p x264 MP4");
    await before("Lake 2880p MP4", "Lake 2880p H.264 MP4");
    await before("Lake MP4 h265", "Lake MP4 h264", { worse: { probe: { width: 5760, height: 2880 } } });
    assert.equal(await first(release("Lake 1920p x264 MP4"), release("Lake 1920p x265 MP4")), "Lake 1920p x264 MP4", "3,840 wide: as ranked");
    assert.equal(await first(release("Lake 2880p x264 MP4", { probe: { width: 3840, height: 2880 } }), release("Lake x265 MP4")), "Lake 2880p x264 MP4", "as measured");
  });

  it("is AV1 or 10-bit H.264 last, after an MKV too", async () => {
    await before("Lake 2700p MKV", "Lake 2700p AV1 MP4");
    await before("Lake 2700p MKV", "Lake 2700p x264 10bit MP4");
    assert.equal(await first(release("Lake 2700p x265 10bit MP4"), release("Lake 2700p MP4")), "Lake 2700p x265 10bit MP4", "10-bit HEVC is as any HEVC");
  });

  it("is of the best tier all the same: what can start at once comes first", async () => {
    assert.equal(await first(unchecked("Lake 2700p HEVC MP4"), release("Lake 1080p AV1 MKV")), "Lake 1080p AV1 MKV");
    assert.equal(await first(notHeld("Lake 2700p HEVC MP4"), unchecked("Lake 1080p MKV")), "Lake 1080p MKV");
  });

  it("is a Local file before any Release, the one a PC decodes first of two", async () => {
    const e = await ether([release("Lake 2700p HEVC MP4")], { local: [localFile("Lake.mkv", "a1b2c3"), localFile("Lake small.mp4", "d4e5f6", { size: GB, probe: { durationSec: 1800, width: 3840, height: 1920 } })] });
    assert.equal(await play(e), "/media/Lake small.mp4");
  });

  it("may be 3D, as in any Play of a VR Scene", async () => {
    assert.equal((await askEther(await ether([release("Lake")]), "vr", T)).allowStereo, true);
  });
});

describe("a Play that no VR player asked for", () => {
  const releases = [release("Lake 2700p MKV"), release("Lake 2700p MP4"), unchecked("Lake HEVC MP4")];

  it("is ordered as before, though a VR player plays the same Scene", async () => {
    const [untouched, both] = [await ether(releases), await ether(releases)];
    assert.equal(await play(both), "Lake 2700p MP4");
    assert.equal(await play(both, "bytes=1000-"), "Lake 2700p MP4");
    // StashFlow and Kodi by the adapter's own route; Vela asks Ether alone.
    for (const e of [untouched, both]) {
      const reply = await stashRoute(e.host, { method: "GET", path: `/scene/${ID}/stream`, headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": HOME } });
      assert.equal(reply?.media?.source, undefined);
    }
    const [as, now] = [await askEther(untouched, undefined, T + MIN), await askEther(both, undefined, T + MIN)];
    assert.deepEqual(now.sources.map(nameOf), ["Lake 2700p MKV", "Lake 2700p MP4", "Lake HEVC MP4"]);
    assert.deepEqual(now, as);
  });

  it("is not taken for one that failed, nor the VR player's for its", async () => {
    // Ether asking twice for a whole Scene within 15 minutes means that what it was given failed (`resolve.ts`).
    const e = await ether(releases);
    await play(e);
    assert.equal((await askEther(e, undefined, T + MIN)).sources.length, 3);
    assert.equal(await play(e, "bytes=5-", T + 2 * MIN), "Lake 2700p MP4");
  });
});

describe("one file for the whole Play", () => {
  it("is the same for a range an hour later, though a better one was found", async () => {
    const [had, better] = [release("Lake 1920p MKV"), release("Lake 2880p HEVC MP4")];
    const e = await ether([had]);
    assert.equal(await play(e), "Lake 1920p MKV");
    await store(e.host, [better, had]);
    for (const minutes of [16, 61, 300]) assert.equal(await play(e, "bytes=1048576-", T + minutes * MIN), "Lake 1920p MKV", `${minutes} minutes`);
    // It was asked for five hours in, so it is held on to for six more.
    assert.equal(await play(e, "bytes=0-", T + 600 * MIN), "Lake 1920p MKV", "from the start again");
  });

  it("is the same when the Scene's list no longer has it", async () => {
    const e = await ether([release("Lake 1920p MP4")]);
    await play(e);
    await store(e.host, [release("Lake 2880p MP4")]);
    assert.equal(await play(e, "bytes=9-", T + 60 * MIN), "Lake 1920p MP4");
  });

  it("stays a Local file when a larger one comes, or a Release", async () => {
    const e = await ether([], { local: [localFile("Lake.mp4", "a1b2c3")] });
    await play(e);
    await new LocalFileStore(e.host.kv).put(localFile("Lake 8K.mp4", "d4e5f6", { probe: { durationSec: 1800, width: 7680, height: 3840 } }));
    await store(e.host, [release("Lake MP4")]);
    assert.equal(await play(e, "bytes=9-", T + 60 * MIN), "/media/Lake.mp4");
  });

  it("is chosen afresh once it was put aside, or 6 hours after it was last asked for", async () => {
    const [had, better] = [release("Lake 1920p MKV"), release("Lake 2880p MP4")];
    const e = await ether([had]);
    await play(e);
    await store(e.host, [better, had]);
    assert.equal(await play(e, undefined, T + 361 * MIN), "Lake 2880p MP4");

    const other = await ether([had]);
    await play(other);
    await store(other.host, [better, had], { putAside: PutAside.none.add(had, "failedToPlay", T) });
    assert.equal(await play(other, undefined, T + 60 * MIN), "Lake 2880p MP4");
    assert.equal(await play(other, "bytes=7-", T + 61 * MIN), "Lake 2880p MP4", "and its rest is of that one");
  });

  it("is noted once for a Play, not once for each range", async () => {
    const e = await ether([release("Lake MP4")]);
    const puts: string[] = [];
    const put = e.host.kv.put.bind(e.host.kv);
    await request(e);
    (e.host.kv as { put: typeof put }).put = (key, value) => (puts.push(key), put(key, value));
    await play(e);
    for (let i = 1; i <= 50; i++) await play(e, `bytes=${i}000-`, T + i * 1000);
    // What a player asked for is noted for Diagnostics under keys of its own (`vr/asked.ts`).
    assert.deepEqual(puts.filter((key) => !key.startsWith("vr/asked/")), ["vr/plays"]);
  });
});

describe("a file that does not open", () => {
  it("gives way to the next when the Viewer presses again, and the rest is of that one", async () => {
    const e = await ether([release("Lake A MP4"), release("Lake B MP4"), release("Lake C MKV")]);
    assert.equal(await play(e), "Lake A MP4");
    // Ether asks again this soon only when what it was given did not open.
    assert.equal(await play(e, "bytes=0-", T + 10_000), "Lake B MP4");
    assert.equal(await play(e, "bytes=100-", T + 11_000), "Lake B MP4");
    assert.equal(await play(e, undefined, T + 30 * MIN), "Lake B MP4", "later, still that one");
    assert.equal(await play(e, undefined, T + 31 * MIN), "Lake C MKV");
    assert.equal((await new ReleaseStore(e.host).get(ID))!.putAside, undefined, "nothing is put aside for other apps");
  });

  it("has the Scene searched afresh when none did, as any Play does", async () => {
    const e = await ether([release("Lake A MP4"), release("Lake B MP4")]);
    await play(e);
    await play(e, undefined, T + 10_000);
    const reply = await askEther(e, "vr", T + 20_000);
    assert.deepEqual([reply.pending, reply.job], [true, PREPARE_JOB]);
    assert.deepEqual((await new ReleaseStore(e.host).get(ID))!.releases, []);
  });

  it("goes from Local files to Releases, and back to the Local file when none opened", async () => {
    const e = await ether([release("Lake MP4")], { local: [localFile("Lake.mp4", "a1b2c3")] });
    const got = [];
    for (let i = 0; i < 3; i++) got.push(await play(e, undefined, T + i * 10_000));
    assert.deepEqual(got, ["/media/Lake.mp4", "Lake MP4", "/media/Lake.mp4"]);
  });

  it("is not taken from two requests of one press", async () => {
    const e = await ether([release("Lake A MP4"), release("Lake B MP4")]);
    await play(e);
    assert.equal(await play(e, undefined, T + 50), "Lake A MP4");
  });

  it("is waited for when it is a torrent nobody holds", async () => {
    const e = await ether([notHeld("Lake A MP4"), notHeld("Lake B MP4")]);
    const [one, two] = [await askEther(e, "vr", T), await askEther(e, "vr", T + 10_000)];
    assert.deepEqual([nameOf(one.sources[0]), nameOf(two.sources[0]), two.pending, two.job], ["Lake A MP4", "Lake A MP4", true, PREPARE_JOB]);
    await store(e.host, [release("Lake C MKV"), notHeld("Lake B MP4")]);
    assert.equal(await play(e, undefined, T + 20_000), "Lake C MKV", "until something better is found");
  });
});

describe("the versions in DeoVR's menu", () => {
  type Encoding = { name: string; videoSources: { resolution: number; url: string }[] };
  async function encodings(e: Ether): Promise<Encoding[]> {
    const reply = await handle({ method: "GET", path: `${PREFIX}/scene/${ID}`, headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": HOME } }, e.host);
    return (reply.body as unknown as { encodings: Encoding[] }).encodings;
  }
  const base = `${HOME}/deovr/scene/${ID}/play`;

  it("are named by what is known, the first sent first and again last", async () => {
    const [mkv, best, other] = [release("Lake.2160p.MKV-A", { size: 6 * GB }), release("Lake.HEVC.3840p.MP4-B", { size: 9.1 * GB }), release("Lake", { size: undefined as never })];
    const e = await ether([mkv, best, other]);
    assert.deepEqual(await encodings(e), [
      { name: "MP4 HEVC 3840p 9.1 GB", videoSources: [{ resolution: 3840, url: base }] },
      { name: "Play", videoSources: [{ resolution: 0, url: `${base}/${sourceIdOf(other)}` }] },
      { name: "MKV 2160p 6.0 GB", videoSources: [{ resolution: 2160, url: `${base}/${sourceIdOf(mkv)}` }] },
      { name: "MP4 HEVC 3840p 9.1 GB", videoSources: [{ resolution: 3840, url: base }] },
    ]);
  });

  it("are one alone when there is one, or nothing found yet", async () => {
    assert.deepEqual((await encodings(await ether([release("Lake 1920p MP4")]))).map((v) => v.name), ["MP4 1920p 4.0 GB"]);
    assert.deepEqual(await encodings(await ether([])), [{ name: "Play", videoSources: [{ resolution: 0, url: base }] }]);
  });

  it("are five at most, two alike told apart", async () => {
    const e = await ether([1, 2, 3, 4, 5].map((i) => release(`Lake ${i} 1920p MP4`)), { local: [localFile("Lake.mp4", "a1b2c3")] });
    assert.deepEqual((await encodings(e)).map((v) => v.name), ["MP4 2880p 3.0 GB", "MP4 1920p 4.0 GB", "MP4 1920p 4.0 GB (2)", "MP4 1920p 4.0 GB (3)", "MP4 1920p 4.0 GB (4)", "MP4 2880p 3.0 GB"]);
  });

  it("begin with the one its Play has", async () => {
    const e = await ether([release("Lake 1920p MKV")]);
    await play(e);
    await store(e.host, [release("Lake 2880p MP4")]);
    assert.deepEqual((await encodings(e)).map((v) => v.name), ["MKV 1920p 4.0 GB", "MP4 2880p 4.0 GB", "MKV 1920p 4.0 GB"]);
  });

  it("are each opened alone, from the start and further in", async () => {
    const [one, two] = [release("Lake MP4"), release("Lake MKV")];
    const e = await ether([one, two], { local: [localFile("Lake.mp4", "a1b2c3")] });
    for (const id of [sourceIdOf(two), "l-a1b2c3"]) {
      for (const range of [undefined, "bytes=5-"]) assert.equal(await request(e, range, `play/${id}`), id);
      assert.deepEqual((await askEther(e, id, T)).sources.map((s) => s.id), [id]);
    }
    for (const id of ["vr", "r-xyz", "p-a1b2c3", "r-a1b2c3d"]) assert.equal((await handle({ method: "GET", path: `${PREFIX}/scene/${ID}/play/${id}`, headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": HOME } }, e.host)).status, 404, id);
  });

  it("claim nothing a name does not say", () => {
    const names: [string, string][] = [
      ["VRBangers.21.08.04.The.Best.Anal.Compilation.XXX.VR180.3072p.MP4-VACCiNE", "MP4 3072p"],
      ["Lake.x265.10bit.mkv", "MKV HEVC 10-bit"],
      ["Lake_5760x2880_h264.mp4", "MP4 H.264 2880p"],
      ["AV1ation x2640 360 pictures", ""],
      ["Lake 8K", ""],
    ];
    for (const [title, name] of names) assert.equal(versionName(releaseFacts({ title })), name, title);
    assert.equal(versionName(releaseFacts({ title: "Pack 2160p HEVC MKV", file: "in/Lake_1920p.mp4", fileSize: GB, size: 90 * GB })), "MP4 HEVC 1920p 1.0 GB", "a Pack's file: its own name first");
  });
});
