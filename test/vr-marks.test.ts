// What DeoVR is told of a Scene with nothing to play yet, and what pressing it does (docs/vr-players/spec.md, "A Scene"): through the
// player's own requests, and `resolve` and the prepare job as Ether calls them. How long Ether holds a request is Ether's own.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import type { KindItemInput } from "../src/host.ts";
import { PREPARE_JOB, resolve } from "../src/playback/resolve.ts";
import type { Candidate } from "../src/playback/search.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { DEOVR_ADAPTER_PREFIX as PREFIX, handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { indexItems } from "../src/testing/work.ts";

const HOME = "http://192.168.1.20:32720";
const ID = "0193a6c2-6a4f-7c11-9e0a-000000000001";
const MIN = 60_000;
const hash = "a".repeat(40);
const release: Candidate = { title: "Lake.VR180.2880p.MP4", infoHash: hash, cached: true };
const usenet: Candidate = { title: "Lake.VR180.2880p.MP4", nzbRef: "https://nzb.example/1" };

const itemOf = (available: boolean): KindItemInput =>
  sceneToItem({ ...FakeStashDB.scene(1, T0), id: ID, title: "Lake", tags: [{ id: "vr", name: "Virtual Reality" }] } as unknown as StashScene, available);

/** An Ether holding the VR Scene "Lake". The library lists what the index says is Available, so there the Scene is that from the start. */
async function ether(available: boolean, record?: Parameters<ReleaseStore["searched"]>[1]) {
  const host = new MemoryHost();
  await indexItems(host, [itemOf(true)]);
  const held = [itemOf(available)];
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: etherBrowse(held).browse };
  host.origin = HOME;
  host.mount = "/deovr";
  if (record) await new ReleaseStore(host).searched(ID, record);
  const get = async (path: string) => (await handle({ method: "GET", path: PREFIX + path, headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": HOME } }, host)).body;
  return {
    host,
    /** Its title, the same in the library and in the Scene. */
    title: async () => {
      const { title } = (await get(`/scene/${ID}`)) as unknown as { title: string };
      const { scenes } = (await get("/")) as unknown as { scenes: { list: { title: string }[] }[] };
      assert.deepEqual(scenes.flatMap((l) => l.list.map((s) => s.title)), [title]);
      return title;
    },
    /** Ether wrote the Scene Available, as the end of a search has it do. */
    becomesAvailable: () => (held[0] = itemOf(true)),
    press: async (now = Date.now()) => (await resolve(host, { item: held[0]!, source: "vr" } as never, now)) as { pending?: boolean; job?: string; sources?: unknown[]; reasons?: string[] },
  };
}
const found = (releases: Candidate[], at: number, more = {}) => ({ releases, checkedAt: at, searchedAt: at, ...more });

describe("a Scene's title in DeoVR", () => {
  it("says that it is not Available yet, until it is", async () => {
    const e = await ether(false);
    assert.equal(await e.title(), "Lake (not Available yet)");
    await new ReleaseStore(e.host).searched(ID, found([release], Date.now()));
    e.becomesAvailable();
    // DeoVR keeps what it first took for a title, so the file is not played under the one it saw with nothing there.
    assert.equal(await e.title(), "Lake");
  });

  it("says for an hour that nothing was found", async () => {
    const now = Date.now();
    assert.equal(await (await ether(false, found([], now - 59 * MIN))).title(), "Lake (nothing found)");
    assert.equal(await (await ether(false, found([], now - 61 * MIN))).title(), "Lake (not Available yet)");
  });

  it("does not say so when no indexer could be reached, or something may yet play", async () => {
    const now = Date.now();
    assert.equal(await (await ether(false, found([], now, { failed: true }))).title(), "Lake (not Available yet)");
    assert.equal(await (await ether(false, found([usenet], now))).title(), "Lake (not Available yet)");
  });

  it("says nothing of an Available one, whatever a search found since", async () => {
    // A Scene with a Local file is Available too (ADR-0005).
    assert.equal(await (await ether(true, found([], Date.now()))).title(), "Lake");
    assert.equal(await (await ether(true)).title(), "Lake");
  });
});

describe("pressing a Scene with nothing to play", () => {
  it("searches, as a Play in StashFlow does, but not within an hour of finding nothing", async () => {
    const now = Date.now();
    const e = await ether(false);
    assert.deepEqual(await e.press(now), { pending: true, retryInMs: 1000, job: PREPARE_JOB, allowStereo: true });
    await new ReleaseStore(e.host).searched(ID, found([], now));
    const soon = await e.press(now + 59 * MIN);
    assert.deepEqual([soon.sources, soon.pending, soon.job], [[], undefined, undefined]);
    assert.match(soon.reasons![0]!, /Try again in 1 minute/);
    assert.equal((await e.press(now + 61 * MIN)).job, PREPARE_JOB);
  });

  it("plays at the second press what the search found, without another", async () => {
    const now = Date.now();
    const e = await ether(false);
    await e.press(now);
    await new ReleaseStore(e.host).searched(ID, found([release], now + 30_000));
    const again = await e.press(now + 40_000);
    assert.deepEqual([again.pending, again.sources?.length], [undefined, 1]);
  });
});
