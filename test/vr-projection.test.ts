// What a VR player is told of a Scene's Projection, and what its title says of it (docs/vr-players/spec.md, "Projection"): the rules
// themselves, then through DeoVR's own requests and `resolve`.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { hasPlayersMark } from "../src/catalogue/vr-marks.ts";
import type { KindItemInput } from "../src/host.ts";
import { withLocalFile } from "../src/local/file-marks.ts";
import { localSceneItem } from "../src/local/scenes.ts";
import { LocalFileStore, type LocalFileRecord } from "../src/local/store.ts";
import { resolve } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { VR_ADAPTER_PREFIX as PREFIX, handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { indexItems } from "../src/testing/work.ts";
import { markOf, noGuessOf, projectionOf } from "../src/vr/projection.ts";

type Shape = [width: number, height: number] | undefined;
const TWO: Shape = [5760, 2880];
const ONE: Shape = [4096, 4096];
const FOUR: Shape = [7680, 1920];
const FLAT: Shape = [1920, 1080];
const said = (name: string, shape: Shape, noGuess = false) => {
  const p = projectionOf({ names: [name], ...(shape ? { width: shape[0], height: shape[1] } : {}) }, noGuess);
  return p === null ? "nothing" : p === "unusual" ? "not the usual one" : markOf(p) || "180 SBS";
};

describe("the Projection of a file", () => {
  const rows: [rule: string, name: string, shape: Shape, says: string][] = [
    ["1 a lens", "Lake_MKX200.mp4", undefined, "MKX200"],
    ["1", "Lake.mkx220.2880p", TWO, "MKX220"],
    ["1", "Lake [VRCA220]", TWO, "VRCA220"],
    ["1", "Lake_RF52_180.mp4", TWO, "RF52"],
    ["1", "Lake_FISHEYE190_SBS.mp4", TWO, "FISHEYE190"],
    ["1", "Lake_180_FISHEYE.mp4", ONE, "FISHEYE"],
    ["2 an angle and a layout", "Lake_180_SBS.mp4", ONE, "180 SBS"],
    ["2", "Lake_LR_180.mp4", undefined, "180 SBS"],
    ["2", "Lake_180x180_LR.mp4", undefined, "180 SBS"],
    ["2", "Lake.VR180.TB.mp4", TWO, "180 TB"],
    ["2", "Lake_360_TB.mp4", undefined, "360 TB"],
    ["2", "Lake 360 sbs", undefined, "360 SBS"],
    ["2", "Lake_360_MONO.mp4", undefined, "360 mono"],
    ["2", "Lake_180_mono.mp4", undefined, "180 mono"],
    ["3 an angle, by shape", "Lake.VR180.2880p", TWO, "180 SBS"],
    ["3", "Lake.VR180.4096p", ONE, "180 TB"],
    ["3", "Lake 360", ONE, "360 TB"],
    ["3", "Lake VR360", TWO, "360 mono"],
    ["3", "Lake 360", FOUR, "360 SBS"],
    ["3, cropped", "Lake.VR180", [5760, 2800], "180 SBS"],
    ["4 180 alone", "Lake.VR180.2880p", undefined, "180 SBS"],
    ["5 a shape alone", "Lake", TWO, "180 SBS"],
    ["5", "Lake", ONE, "360 TB"],
    ["6 nothing", "Lake", undefined, "nothing"],
    ["6 not the usual one", "Lake 360", undefined, "not the usual one"],
    ["6", "Lake", FLAT, "not the usual one"],
    ["6", "Lake", FOUR, "not the usual one"],
    ["6", "Lake 360", FLAT, "not the usual one"],
    ["6", "Lake.VR180", FLAT, "not the usual one"],
  ];
  for (const [rule, name, shape, says] of rows) it(`${rule}: ${name}${shape ? ` at ${shape.join("x")}` : ""} is ${says}`, () => assert.equal(said(name, shape), says));

  for (const name of ["Lake 360p", "Lake 2180p", "Lake 1800p", "Lake 3600p", "Studio 1803 Lake", "Lake 640x360", "Lake 1360", "The Flat Upstairs", "Fisheye", "The Fisheye Lens", "A Flat With LR"]) {
    it(`is not in "${name}"`, () => {
      assert.equal(said(name, undefined), "nothing");
      assert.equal(hasPlayersMark(`${name}.mp4`), false);
    });
  }

  it("is 180° side by side for every VR Release in our fixtures", () => {
    const names = new Set<string>();
    const read = (dir: string) => {
      for (const f of readdirSync(dir, { withFileTypes: true })) {
        if (f.isDirectory()) read(`${dir}/${f.name}`);
        else if (f.name.endsWith(".json")) for (const [, name] of readFileSync(`${dir}/${f.name}`, "utf8").matchAll(/"([^"\\]*VR180[^"\\]*)"/g)) names.add(name!);
      }
    };
    read(new URL("./fixtures", import.meta.url).pathname);
    assert.ok(names.size >= 16, `${names.size} names`);
    for (const name of names) assert.deepEqual([said(name, undefined), hasPlayersMark(name)], ["180 SBS", true], name);
  });

  it("is not stated by a Tag: some only hold back what the shape alone would say", () => {
    for (const tags of [["Virtual Reality", "360°"], ["Fisheye"], ["200°", "Virtual Reality"], ["3D Available"]]) {
      assert.equal(noGuessOf(tags), true, tags.join());
      assert.deepEqual([said("Lake", TWO, true), said("Lake", ONE, true), said("Lake", undefined, true)], ["nothing", "not the usual one", "nothing"]);
    }
    for (const tags of [["Virtual Reality"], ["Virtual Reality", "3D Available"], ["180°"], []]) assert.equal(noGuessOf(tags), false, tags.join());
    assert.equal(said("Lake_360_TB", TWO, true), "360 TB", "a name is not held back");
  });
});

const HOME = "http://192.168.1.20:32720";
const ID = "0193a6c2-6a4f-7c11-9e0a-000000000001";
const LOCAL = `local-${"a1b2c3".repeat(6).slice(0, 32)}`;
const headers = { "X-Ether-Viewer": "7", "X-Ether-Origin": HOME };
let n = 0;
const release = (title: string, more: Partial<Candidate> = {}): Candidate => ({ title, infoHash: (++n).toString(16).padStart(40, "0"), cached: true, ...more });

async function ether(releases: Candidate[], { tags = ["Virtual Reality"], file, fileTitle = "Mine" }: { tags?: string[]; file?: string; fileTitle?: string } = {}) {
  const host = new MemoryHost();
  const probe = { durationSec: 1800, width: 5760, height: 2880 };
  const record = { root: "/media", path: file ?? "", size: 9e9, mtime: 1, md5: LOCAL.slice(6), state: "unmatched", sceneId: LOCAL, seenAt: Date.now(), probe } as LocalFileRecord;
  const items: KindItemInput[] = [
    sceneToItem({ ...FakeStashDB.scene(1, T0), id: ID, title: "Lake", tags: tags.map((name) => ({ id: name, name })) } as unknown as StashScene, true),
    ...(file ? [withLocalFile(localSceneItem(record, { title: fileTitle, performers: [], guessed: [] }))] : []),
  ];
  await indexItems(host, items);
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: etherBrowse(items).browse };
  host.origin = HOME;
  host.mount = "/deovr";
  if (file) await new LocalFileStore(host.kv).put(record);
  await new ReleaseStore(host).update(ID, (latest) => ({ ...latest, releases, checkedAt: Date.now() }));
  return { host, items };
}
type Told = { title: string; is3d: boolean; screenType: string; stereoMode: string };
const get = async (host: MemoryHost, path: string) => handle({ method: "GET", path: PREFIX + path, headers }, host);
const scene = async (host: MemoryHost, id = ID) => (await get(host, `/scene/${id}`)).body as unknown as Told;
/** Each title once: a Scene is in several lists. */
async function titles(host: MemoryHost): Promise<string[]> {
  const { scenes } = (await get(host, "/")).body as unknown as { scenes: { list: { title: string }[] }[] };
  return [...new Set(scenes.flatMap(({ list }) => list.map(({ title }) => title)))];
}

describe("a Scene's Projection in DeoVR", () => {
  /** What DeoVR is told, and that the library has the title the Scene has. */
  const told = async (...releases: Candidate[]) => {
    const { host } = await ether(releases);
    const { title, is3d, screenType, stereoMode } = await scene(host);
    assert.deepEqual(await titles(host), [title]);
    return [title, is3d, screenType, stereoMode];
  };

  it("is in DeoVR's own words, and after the title when it is not the usual one", async () => {
    assert.deepEqual(await told(release("Lake.VR180.2880p")), ["Lake", true, "dome", "sbs"]);
    assert.deepEqual(await told(release("Lake_360_TB")), ["Lake [360 TB]", true, "sphere", "tb"]);
    assert.deepEqual(await told(release("Lake_360_MONO")), ["Lake [360 mono]", false, "sphere", "off"]);
    assert.deepEqual(await told(release("Lake_MKX200")), ["Lake [MKX200]", true, "mkx200", "sbs"]);
    assert.deepEqual(await told(release("Lake_RF52")), ["Lake [RF52]", true, "rf52", "cuv"]);
    assert.deepEqual(await told(release("Lake_FISHEYE190")), ["Lake [FISHEYE190]", true, "fisheye190", "sbs"]);
  });

  it("is left to the player when nothing says it", async () => {
    assert.deepEqual(await told(release("Lake 2880p")), ["Lake", false, "", ""]);
    assert.deepEqual(await told(), ["Lake", false, "", ""]);
  });

  it("is no longer told when a guess is withdrawn, under the title it had", async () => {
    const shape = { probe: { width: 5760, height: 2880 } };
    const { host } = await ether([release("Lake 2880p", shape)]);
    const guessed = await scene(host);
    assert.deepEqual([guessed.title, guessed.screenType], ["Lake", "dome"]);
    await new ReleaseStore(host).update(ID, (latest) => ({ ...latest!, releases: [release("Lake 2880p", shape), release("Lake_360_TB")] }));
    const withdrawn = await scene(host);
    assert.deepEqual([withdrawn.title, withdrawn.screenType], ["Lake", ""]);
  });

  it("is of the file in a Pack or a torrent by its own name first, then by the Release's", async () => {
    assert.deepEqual(await told(release("Lakes VR180", { file: "in/Lake_360_TB.mp4", fileIndex: 1 })), ["Lake [360 TB]", true, "sphere", "tb"]);
    assert.deepEqual(await told(release("Lake_360_TB", { file: "Lake.mp4", fileIndex: 0 })), ["Lake [360 TB]", true, "sphere", "tb"]);
  });

  it("is not stated when the versions differ", async () => {
    const [usual, other, silent] = ["Lake.VR180", "Lake_360_TB", "Lake 2880p"];
    assert.deepEqual(await told(release(usual), release(other)), ["Lake", false, "", ""]);
    assert.deepEqual(await told(release(other), release(silent)), ["Lake", false, "", ""], "one that says nothing is most likely the usual one");
    assert.deepEqual(await told(release(usual), release(silent)), ["Lake", true, "dome", "sbs"]);
    assert.deepEqual(await told(release(other), release(`${other} again`)), ["Lake [360 TB]", true, "sphere", "tb"]);
    const flat = release("Lake.1080p.MP4", { probe: { width: 1920, height: 1080 } });
    assert.deepEqual(await told(flat, release("Lake.VR180.2880p.MP4")), ["Lake", false, "", ""], "a flat one is not the usual one");
    assert.deepEqual(await told(release("Lake 360"), release(usual)), ["Lake", false, "", ""], "nor is one of 360°, whatever its layout");
  });
});

describe("a Local Scene with no VR Tag", () => {
  it("is a VR Scene when its file's name has a player's mark, and may play in 3D", async () => {
    const { host, items } = await ether([], { file: "trips/Boat_360_TB.mp4" });
    const { title, screenType } = await scene(host, LOCAL);
    assert.deepEqual([title, screenType], ["Mine [360 TB]", "sphere"]);
    assert.deepEqual((await titles(host)).sort(), ["Lake", "Mine [360 TB]"]);
    const reply = (await resolve(host, { item: items[1]! })) as { allowStereo?: boolean; sources: unknown[] };
    assert.deepEqual([reply.allowStereo, reply.sources.length], [true, 1]);
  });

  it("has its mark once where its title, made of the file's name, has it already", async () => {
    for (const [file, fileTitle, wanted] of [
      ["Boat_360_TB.mp4", "Boat 360 TB", "Boat 360 TB"],
      ["Boat_MKX200.mp4", "Boat MKX200", "Boat MKX200"],
      ["Boat_360_TB.mp4", "Boat 360", "Boat 360 [360 TB]"],
      ["Boat_360_TB.mp4", "Boat 360 SBS", "Boat 360 SBS [360 TB]"],
    ] as const) {
      const { host } = await ether([], { file: `trips/${file}`, fileTitle });
      assert.equal((await scene(host, LOCAL)).title, wanted);
      assert.ok((await titles(host)).includes(wanted), wanted);
    }
  });

  it("is none without one", async () => {
    const { host, items } = await ether([], { file: "trips/Boat 180.mp4" });
    assert.equal((await get(host, `/scene/${LOCAL}`)).status, 404);
    assert.deepEqual(await titles(host), ["Lake"]);
    assert.equal(((await resolve(host, { item: items[1]! })) as { allowStereo?: boolean }).allowStereo, undefined);
  });
});

describe("many Scenes' Releases read at once", () => {
  it("are each Scene's own, whatever is beside them in storage", async () => {
    const host = new MemoryHost();
    const store = new ReleaseStore(host);
    const ids = Array.from({ length: 600 }, (_, i) => `0193a6c2-6a4f-7c11-9e0a-${String(i).padStart(12, "0")}`);
    // What could be taken for a record's end or for another's beginning.
    for (const [i, id] of ids.entries()) await store.update(id, (r) => ({ ...r, releases: [release(`${i} },"${ids[0]}":{ }} "`, { probe: { width: i } }), release("b")], checkedAt: 1, miss: { searches: i } as never }));
    const writes = host.kv.put;
    let wrote = 0;
    host.kv.put = (...args: Parameters<typeof writes>) => (wrote++, writes.apply(host.kv, args));
    const got = await store.getMany([...ids, "unknown"], Infinity);
    for (const id of ids) assert.deepEqual(got.get(id), await store.get(id));
    assert.equal(got.get("unknown"), null);
    assert.equal(wrote, 0);
    assert.equal((await store.getMany(ids, 0)).size, 0, "none past its time");
  });
});
