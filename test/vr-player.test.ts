// The stand-in for DeoVR (`compat/vr-player.ts`): what it refuses, on made-up servers that do what the player was seen
// to choke on; then the plugin's own library, Scenes and files in it, through its requests as Ether hands them over (`src/testing/deovr-door.ts`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { vrBundle } from "../compat/vr-bundle.ts";
import { VrPlayer, type PlayerRequest, type Reach, type Tile } from "../compat/vr-player.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import type { KindItemInput } from "../src/host.ts";
import type { ResolveRequest } from "../src/playback/resolve.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { ViewerState } from "../src/stash/viewer-state.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { deovrDoor, etherLimit } from "../src/testing/deovr-door.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { prepare } from "../src/testing/job-clock.ts";
import { MemoryHost, type FakeSourcesOptions } from "../src/testing/memory-host.ts";
import { indexItems } from "../src/testing/work.ts";

const HOME = "http://192.168.1.20:32720";
const NOW = Date.parse("2026-12-27T00:00:00Z");
const uuid = (n: number) => `0193a6c2-6a4f-7c11-9e0a-${String(n).padStart(12, "0")}`;

// The tests' time: nothing waits, and what waits lets it go by.
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
afterEach(() => mock.timers.reset());
const now = () => Date.now();
const pass = (ms: number) => mock.timers.tick(ms);
const wait = async (ms: number) => pass(ms);

// ---- Made-up servers ----------------------------------------------------------------------------

const reply = (value: unknown, status = 200, headers: Record<string, string> = {}) => ({ status, headers, body: value instanceof Uint8Array ? value : new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)) });
const tile = (n: number, more: object = {}) => ({ title: `Scene ${n}`, videoLength: 1800, thumbnailUrl: "https://pictures.example/a.jpg", video_url: `${HOME}/deovr/scene/${n}`, ...more });
const libraryOf = (...list: object[]) => ({ authorized: "1", scenes: [{ name: "Ready to play", list }] });
const encoding = (name: string) => ({ name, videoSources: [{ resolution: 2880, url: `${HOME}/deovr/file/${name}` }] });
const sceneOf = (more: object = {}) => ({ authorized: "1", fullAccess: true, id: 7, title: "Scene 1", videoLength: 1800, is3d: false, screenType: "", stereoMode: "", skipIntro: 0, thumbnailUrl: "", encodings: [encoding("Play")], ...more });

/** A server with these answers by path, each asked for noted. */
function server(paths: Record<string, unknown | ((request: PlayerRequest) => ReturnType<typeof reply> | null)>) {
  const asked: PlayerRequest[] = [];
  const reach: Reach = async (request) => {
    asked.push(request);
    const at = paths[new URL(request.url).pathname];
    return typeof at === "function" ? at(request) : at === undefined ? reply("", 404) : reply(at);
  };
  return { reach, asked };
}
const VIDEO = (() => {
  const bytes = new Uint8Array(2 << 20);
  bytes.set([0, 0, 0, 24, ...[..."ftypisom"].map((c) => c.charCodeAt(0))]);
  return bytes;
})();
const ranged = (file: Uint8Array) => ({ headers }: PlayerRequest) => {
  const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range!)!.map(Number);
  const piece = file.slice(from, to! + 1);
  return reply(piece, 206, { "content-range": `bytes ${from}-${from! + piece.length - 1}/${file.length}`, "content-type": "video/mp4" });
};
const player = (reach: Reach, how: ConstructorParameters<typeof VrPlayer>[2] = {}, address = HOME) => new VrPlayer(reach, address, { wait, now, ...how });

describe("the stand-in for DeoVR", () => {
  it("shows no Scene at all for one value it cannot take", async () => {
    for (const [wrong, said] of [
      [libraryOf(tile(1), tile(2, { thumbnailUrl: "file:///pictures/a.jpg" })), /list\[1\]\.thumbnailUrl is string "file:.*not an http or https picture/],
      [libraryOf(tile(1), tile(2, { thumbnailUrl: null })), /thumbnailUrl is null/],
      [libraryOf(tile(1, { videoLength: "1800" })), /videoLength is string "1800", not a whole number/],
      [libraryOf(tile(1, { video_url: "/deovr/scene/1" })), /video_url is string/],
      [libraryOf(tile(1, { date: "2026-01-01" })), /date is a field it does not know/],
      [{ authorized: "1", scenes: [{ name: "Recent", list: null }] }, /scenes\[0\]\.list is null, not a list/],
      [{ authorized: "1", scenes: null }, /scenes is null/],
      [{ scenes: [] }, /authorized is missing/],
      ["<!doctype html>", /not JSON, so it is shown as a web page/],
    ] as const) {
      const p = player(server({ "/deovr": wrong }).reach);
      assert.deepEqual(await p.open(), []);
      assert.equal(p.troubles.length, 1, p.report().join("; "));
      assert.match(p.report()[0]!, said);
    }
  });

  it("takes a Scene's preview over https or none at all, and no preview in the library", async () => {
    const PREVIEW = "https://previews.example/a.mp4";
    const opens = async (more: object) => {
      const p = player(server({ "/deovr/scene/1": sceneOf(more), "/deovr/file/Play": ranged(VIDEO) }).reach);
      return (await p.press({ list: "", title: "Scene 1", picture: "", link: `${HOME}/deovr/scene/1` })) || p.report().join("; ");
    };
    assert.deepEqual([await opens({}), await opens({ videoPreview: PREVIEW })], [true, true]);
    for (const wrong of [null, "", 7, "http://previews.example/a.mp4", "/a.mp4"]) assert.match(String(await opens({ videoPreview: wrong })), /videoPreview is .*not an https address/);
    const p = player(server({ "/deovr": libraryOf(tile(1, { videoPreview: PREVIEW })) }).reach);
    assert.deepEqual(await p.open(), []);
    assert.match(p.report()[0]!, /videoPreview is a field it does not know/);
  });

  it("asks with HEAD, GET and, given a name and password, POST, as DeoVR names itself", async () => {
    const { reach, asked } = server({ "/deovr": libraryOf(tile(1)) });
    const p = player(reach, { signIn: { login: "somebody", password: "a & b" } }, `${HOME}/`);
    assert.equal((await p.open()).length, 1);
    assert.deepEqual(asked.map((a) => [a.method, a.url, a.body]), [["HEAD", `${HOME}/deovr`, undefined], ["GET", `${HOME}/deovr`, undefined], ["POST", `${HOME}/deovr`, "login=somebody&password=a+%26+b"]]);
    assert.ok(asked.every((a) => /HMD\/0 \[DEO13\.17\]$/.test(a.headers["User-Agent"]!)));
  });

  it("shows an error page for a refusal, and says when nothing answers", async () => {
    const refused = player(async () => reply("", 401));
    await refused.open();
    assert.deepEqual(refused.report(), ["The library: an error page, 401", "The library is empty: an error page, 401"]);
    const slow = player(async () => null, { giveUpMs: 5_000 });
    await slow.open();
    assert.deepEqual(slow.report(), ["The library: no answer in 5 s"]);
  });

  it("counts a picture over http as blank, but from this machine", async () => {
    const at = async (address: string, ...pictures: string[]) => {
      const p = player(async () => reply("", 200, { "content-type": "image/jpeg" }), {}, address);
      return p.showPictures(pictures.map((picture) => ({ list: "", title: "", link: "", picture }) satisfies Tile));
    };
    assert.deepEqual(await at(HOME, `${HOME}/a.jpg`, "http://pictures.example/a.jpg", "https://pictures.example/a.jpg", ""), { shown: 0, blank: 2, elsewhere: 1, none: 1 });
    assert.deepEqual(await at("http://localhost:32720", "http://localhost:32720/a.jpg"), { shown: 1, blank: 0, elsewhere: 0, none: 0 });
  });

  it("starts the first version or the last, as told", async () => {
    for (const [start, file] of [["first", "/deovr/file/A"], ["last", "/deovr/file/C"]] as const) {
      const { reach, asked } = server({ "/deovr/scene/1": sceneOf({ encodings: ["A", "B", "C"].map(encoding) }), [file]: ranged(VIDEO) });
      assert.equal(await player(reach).press({ list: "", title: "Scene 1", picture: "", link: `${HOME}/deovr/scene/1` }, { start }), true);
      // The head, on from there, the end, and two jumps.
      const pieces = asked.slice(1).map((a) => Number(/bytes=(\d+)/.exec(a.headers.Range!)![1]));
      assert.deepEqual([pieces[0], pieces.length, new Set(pieces).size], [0, 5, 5]);
    }
  });

  it("does not play what is no video, cannot be moved about in, or turns into another file", async () => {
    const other = VIDEO.slice();
    other[100] = 1;
    let asked = 0;
    for (const [file, said] of [
      [ranged(new Uint8Array(2 << 20)), /Unsupported format/],
      [() => reply(VIDEO), /cannot be moved about in/],
      [() => reply("", 503), /"Error playing video file", 503/],
      [(r: PlayerRequest) => ranged(asked++ < 3 ? VIDEO : VIDEO.slice(1))(r), /another file: 2097151 bytes long/],
      [(r: PlayerRequest) => ranged(now() < NOW + 60_000 ? VIDEO : other)(r), /after a pause: another file/],
    ] as const) {
      const p = player(server({ "/deovr/scene/1": sceneOf(), "/deovr/file/Play": file }).reach);
      assert.equal(await p.press({ list: "", title: "Scene 1", picture: "", link: `${HOME}/deovr/scene/1` }, { pauseMs: 3_600_000 }), false);
      assert.match(p.report().join(), said);
    }
  });

  it("keeps the Projection a title was first opened with, and says when a later answer differs", async () => {
    let screen: object = { is3d: true, screenType: "dome", stereoMode: "sbs" };
    const { reach } = server({ "/deovr/scene/1": () => reply(sceneOf(screen)), "/deovr/file/Play": ranged(VIDEO) });
    const p = player(reach);
    const press = () => p.press({ list: "", title: "Scene 1", picture: "", link: `${HOME}/deovr/scene/1` });
    await press();
    await press();
    assert.deepEqual(p.report(), []);
    screen = { is3d: true, screenType: "sphere", stereoMode: "tb" };
    await press();
    assert.deepEqual(p.report(), ['"Scene 1" is shown as it was first opened (dome sbs), though the answer now says sphere tb']);
    // A corrected answer under a new title is a new title.
    screen = { is3d: true, screenType: "sphere", stereoMode: "tb", title: "Scene 1 [360 TB]" };
    await press();
    assert.equal(p.troubles.length, 1);
  });
});

// ---- The plugin ---------------------------------------------------------------------------------

/** StashDB Scene `n` as Ether holds it: a VR Scene. */
const held = (n: number, available = true): KindItemInput =>
  sceneToItem({ ...FakeStashDB.scene(n, NOW), id: uuid(n), title: `Vale House ${n}`, release_date: "2026-03-15", duration: 1800, studio: { id: "s1", name: "Vale Pictures", parent: null }, tags: [{ id: "t1", name: "Virtual Reality" }], images: [{ id: "i1", url: "https://stashdb.org/images/5b3a1c2d-0e9f-4a8b-9c7d-6e5f4a3b2c1d", width: 1280, height: 720 }] } as unknown as StashScene, available);

const RELEASE = { title: "ValePictures.26.03.15.Vale.House.1.VR180.2880p.MP4", infoHash: "ab".repeat(20), size: 9e9, indexer: "made-up", score: 5 };

/** An Ether holding these Scenes, whose indexers find `found`, and DeoVR in front of it. */
async function ether(items: KindItemInput[], found: object[] = []) {
  const calls: Record<string, unknown>[] = [];
  const host = new MemoryHost({ sources: { calls, search: () => found as Record<string, unknown>[], cached: [RELEASE.infoHash] } as FakeSourcesOptions });
  await host.kinds!.upsert("scene", items);
  await indexItems(host, items);
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: etherBrowse(items).browse };
  const search = async (request: ResolveRequest) => {
    for (let i = 0; i < 50 && !((await prepare(host, request, now())) as { done?: boolean }).done; i++) pass(1000);
  };
  return { host, calls, search };
}
const storedRelease = (host: MemoryHost, n: number) => new ReleaseStore(host).update(uuid(n), () => ({ releases: [{ ...RELEASE, cached: true, resolution: 2880 }], checkedAt: now(), searchedAt: now() }));

describe("the plugin in the stand-in for DeoVR", () => {
  it("opens its library by HEAD, GET and POST, with a list of tiles and their pictures", async () => {
    const { host } = await ether([1, 2, 3].map((n) => held(n)));
    const p = player(deovrDoor(host, { now, pass }), { signIn: { login: "somebody", password: "made-up" } });
    const tiles = await p.open();
    assert.deepEqual(["Ready to play", "Recent", "Not watched yet"].map((list) => tiles.filter((t) => t.list === list).length), [3, 3, 3]);
    assert.deepEqual(await p.showPictures(tiles), { shown: 0, blank: 0, elsewhere: tiles.length, none: 0 });
    assert.deepEqual(p.report(), []);
  });

  it("answers for every Scene of a full library, asked at once and twice, and again 40 s after it was opened, refuses none and starts no search", async () => {
    const { host, calls } = await ether(Array.from({ length: 60 }, (_, i) => held(i + 1)), [RELEASE]);
    // Saved filters enough for as many Scenes as a library has at most.
    for (let i = 1; i <= 11; i++) await new ViewerState(host.kv, "7").savePreset({ id: String(i), mode: "SCENES", name: `Filter ${i}`, find_filter: {}, object_filter: {}, ui_options: {} });
    const door = deovrDoor(host, { now, pass });
    for (const opened of [NOW, NOW + 40_000]) {
      pass(opened - now());
      const p = player(door);
      const tiles = await p.open();
      assert.ok(tiles.length > 230 && tiles.length <= 250, `${tiles.length}`);
      await p.askForEach(tiles);
      assert.deepEqual(p.report(), []);
    }
    assert.deepEqual([calls, host.requests], [[], []]);
  });

  it("plays a Scene from one press, moves about in it, and on after an hour", async () => {
    const { host } = await ether([held(1)]);
    await storedRelease(host, 1);
    const door = deovrDoor(host, { now, pass });
    for (const start of ["first", "last"] as const) {
      const p = player(door);
      const [first] = await p.open();
      assert.equal(await p.press(first!, { start, pauseMs: 3_600_000 }), true, p.report().join());
      assert.deepEqual(p.report(), []);
    }
  });

  it("plays the file a PC can from its first version and its last, though the menu has another", async () => {
    const { host } = await ether([held(1)]);
    const releases = ["MKV", "MP4"].map((type, i) => ({ ...RELEASE, title: RELEASE.title.replace("MP4", type), infoHash: `${i}a`.repeat(20), cached: true, resolution: 2880 }));
    await new ReleaseStore(host).update(uuid(1), () => ({ releases, checkedAt: now(), searchedAt: now() }));
    const door = deovrDoor(host, { now, pass });
    const p = player(door);
    const [first] = await p.open();
    const read = JSON.parse(new TextDecoder().decode((await door({ method: "GET", url: first!.link, headers: {}, giveUpMs: 1000 }))!.body)) as { encodings: { name: string }[] };
    assert.deepEqual(read.encodings.map((e) => e.name), ["MP4 2880p 8.4 GB", "MKV 2880p 8.4 GB", "MP4 2880p 8.4 GB"]);
    for (const start of ["first", "last"] as const) assert.equal(await p.press(first!, { start, pauseMs: 3_600_000 }), true, p.report().join());
    assert.deepEqual(p.report(), []);
  });

  it("knows every Projection it is told", async () => {
    const names = ["VR180_LR", "VR180_TB", "360_SBS", "360_TB", "360_MONO", "FISHEYE190_LR", "MKX200", "MKX220", "RF52", "VRCA220", ""];
    const { host } = await ether(names.map((_, i) => held(i + 1)));
    for (const [i, name] of names.entries()) {
      await new ReleaseStore(host).update(uuid(i + 1), () => ({ releases: [{ ...RELEASE, title: `Vale_House_${i + 1}_${name}.mp4`, cached: true, resolution: 2880 }], checkedAt: now(), searchedAt: now() }));
    }
    const p = player(deovrDoor(host, { now, pass }));
    await p.askForEach(await p.open());
    assert.deepEqual(p.report(), []);
    assert.match(p.story.at(-1)!, /33 of 33/);
  });

  it("searches at a press, and plays at the next one what was found after the player gave up", async () => {
    for (const [searchMs, giveUpMs, first] of [[12_000, 10_000, "given up after 10 s"], [25_000, 30_000, '"Error playing video file", 503']] as const) {
      const { host, calls, search } = await ether([held(1, false)], [RELEASE]);
      const p = player(deovrDoor(host, { now, pass, search, searchMs }), { giveUpMs });
      const pressed = await p.press({ list: "", title: "", picture: "", link: `${HOME}/deovr/scene/${uuid(1)}` }, { presses: 2, betweenMs: 10_000 });
      assert.equal(pressed, true, p.report().join());
      assert.deepEqual([p.story.length, p.story[0]!.includes(first), p.report()], [2, true, []]);
      assert.ok(calls.length > 0, "a press searches");
    }
  });

  it("is refused at a public address", async () => {
    const { host } = await ether([held(1)]);
    const p = player(deovrDoor(host, { now, pass }), {}, "http://203.0.113.9:32720");
    assert.deepEqual(await p.open(), []);
    assert.match(p.report().join(), /an error page, 403/);
  });
});

it("the plugin of the stand-in's throwaway Ether builds, of modules a plugin may have", async () => {
  assert.match(await vrBundle([]), /findScenes/);
});

describe("Ether's limit on a player's requests", () => {
  /** A library of `n` made-up Scenes behind Ether's limit for one Viewer. */
  async function refused(n: number): Promise<number> {
    const allowed = etherLimit();
    const list = Array.from({ length: n }, (_, i) => tile(i));
    const p = player(async ({ url }) => (!allowed(now()) ? reply("", 429) : reply(url.endsWith("/deovr") ? libraryOf(...list) : sceneOf())));
    await p.askForEach(await p.open());
    return p.troubles.find((t) => /429/.test(t.words))?.times ?? 0;
  }

  it("lets in a library of 375 Scenes asked for twice, 16 s apart, and not one of 500", async () => {
    assert.equal(await refused(375), 0);
    assert.equal(await refused(500), 242);
  });
});
