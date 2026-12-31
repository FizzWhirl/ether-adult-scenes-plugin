// DeoVR's library, a Scene and its file (docs/vr-players/spec.md), asked for as the player does: through
// the plugin's own requests, as Ether hands them over once it let the player in as the picked Viewer.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import type { KindItemInput } from "../src/host.ts";
import { localScanStep } from "../src/local/scan.ts";
import { VR_ADAPTER_PREFIX as PREFIX, handle } from "../src/plugin.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { AWAY_TTL_MS, awayCap } from "../src/playback/away.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { indexItems } from "../src/testing/work.ts";
import { REQUESTS_PREFIX } from "../src/vr/asked.ts";

const HOME = "http://192.168.1.20:32720";
const REF = (id: string) => `pk:community.fizzwhirl.adult-scenes:scene:${id}`;
const uuid = (n: number) => `0193a6c2-6a4f-7c11-9e0a-${String(n).padStart(12, "0")}`;
const IMAGE = "5b3a1c2d-0e9f-4a8b-9c7d-6e5f4a3b2c1d";

interface Made {
  tags?: string[];
  available?: boolean;
  date?: string;
  duration?: number | null;
  title?: string;
  image?: string | null;
}

/** StashDB Scene `n` as Ether holds it: a VR Scene that is Available, unless said otherwise. */
function held(n: number, { tags = ["Virtual Reality"], available = true, date = "2026-03-15", duration = 1800, title = `Scene ${n}`, image = IMAGE }: Made = {}): KindItemInput {
  const scene = {
    ...FakeStashDB.scene(n, T0),
    id: uuid(n),
    title,
    release_date: date,
    duration,
    tags: tags.map((name) => ({ id: `t-${name}`, name })),
    images: image ? [{ id: image, url: `https://stashdb.org/images/${image}`, width: 1280, height: 720 }] : [],
  } as unknown as StashScene;
  return sceneToItem(scene, available);
}

/** An Ether holding these Scenes, their ids hidden from the picked Viewer by a Rule when named. */
async function ether(items: KindItemInput[], { hidden = [] as string[] } = {}) {
  const host = new MemoryHost();
  await indexItems(host, items);
  const browse = etherBrowse(items);
  browse.rule = (item) => !hidden.includes(item.id);
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: browse.browse };
  return at(host, HOME);
}

/** The player used this address (null: one Ether cannot tell). */
function at(host: MemoryHost, origin: string | null): MemoryHost {
  host.origin = origin;
  host.mount = "/deovr";
  return host;
}

async function ask(host: MemoryHost, path = "/", { method = "GET", ...more }: { method?: string; body?: unknown; bodyBase64?: string } = {}) {
  const headers = { "X-Ether-Viewer": "7", ...(host.origin ? { "X-Ether-Origin": host.origin } : {}) };
  return handle({ method, path: PREFIX + path, headers, ...more }, host);
}

type Tile = { title: string; videoLength: number; thumbnailUrl: string; video_url: string };
interface Library {
  authorized: string;
  scenes: { name: string; list: Tile[] }[];
}
const library = async (host: MemoryHost, how?: Parameters<typeof ask>[2]) => {
  const reply = await ask(host, "/", how);
  assert.equal(reply.status, 200);
  return reply.body as Library;
};
/** The first list; the others are in `vr-lists.test.ts`. */
const ready = async (host: MemoryHost) => (await library(host)).scenes[0]!;
const titles = async (host: MemoryHost) => (await ready(host)).list.map((s) => s.title);

/** What a player does with a link: the path under the adapter's mount. */
const pathOf = (link: string) => {
  const url = new URL(link);
  assert.ok(url.pathname.startsWith("/deovr/"), link);
  return url.pathname.slice("/deovr".length);
};

describe("DeoVR's library", () => {
  it("begins with the VR Scenes that are ready to play, newest first", async () => {
    const host = await ether([
      held(1, { date: "2026-01-01" }),
      held(2, { date: "2026-02-01" }),
      held(3, { tags: ["Blonde"] }),
      held(4, { available: false }),
    ]);
    const { scenes, ...rest } = await library(host);
    assert.deepEqual(rest, { authorized: "1" });
    assert.deepEqual(scenes[0], {
      name: "Ready to play",
      list: [2, 1].map((n) => ({ title: `Scene ${n}`, videoLength: 1800, thumbnailUrl: `https://stashdb.org/images/${IMAGE}?size=600`, video_url: `${HOME}/deovr/scene/${uuid(n)}` })),
    });
  });

  it("is the same with and without the last slash, and to GET, HEAD and POST", async () => {
    const host = await ether([held(1)]);
    const got = await library(host);
    for (const method of ["GET", "HEAD", "POST"]) {
      const reply = await handle({ method, path: PREFIX, headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": HOME } }, host);
      assert.deepEqual(reply.body, got, method);
      assert.deepEqual(await library(host, { method }), got, method);
    }
  });

  it("neither reads nor logs the name and password a player posts, where the Owner set none", async () => {
    const host = await ether([held(1)]);
    const got = await library(host);
    const form = "login=somebody&password=hunter2";
    // As a form Ether has no `body`, only its bytes; as JSON both (`proxyHandler`, plugins/frontendadapter/proxy.go, v0.4.2-beta.10).
    const posted = { bodyBase64: Buffer.from(form).toString("base64") };
    const unread = new Proxy({}, { get: () => assert.fail("the posted body was read"), ownKeys: () => assert.fail("the posted body was read") });
    assert.deepEqual(await library(host, { method: "POST", ...posted }), got);
    assert.deepEqual(await library(host, { method: "POST", body: unread }), got);
    (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: () => { throw new Error("out of order"); } };
    await library(host, { method: "POST", body: { login: "somebody", password: "hunter2" } });
    assert.doesNotMatch(host.logs.join("\n"), /somebody|hunter2/);
  });

  it("has at most 50 Scenes, a hidden one's place taken by the next", async () => {
    const all = Array.from({ length: 70 }, (_, i) => held(i + 1, { date: `2026-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, "0")}` }));
    assert.equal((await titles(await ether(all))).length, 50);
    const seen = await titles(await ether(all, { hidden: [uuid(70), uuid(69)] }));
    assert.deepEqual([seen.length, seen[0], seen.at(-1)], [50, "Scene 68", "Scene 19"]);
  });

  it("says that its Scenes are being fetched with one empty list", async () => {
    const reply = await library(await ether([held(2, { tags: [] })]));
    assert.deepEqual(reply, { authorized: "1", scenes: [{ name: "VR Scenes are being fetched: look again in a few minutes", list: [] }] });
  });

  it("says why it cannot be made with one empty list", async () => {
    const host = await ether([held(1)]);
    (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: () => { throw new Error("kinds: context deadline exceeded"); } };
    assert.deepEqual(await library(host), { authorized: "1", scenes: [{ name: "The server took too long to answer. Try again in a minute.", list: [] }] });
  });

  it("leaves out a Scene that cannot be written, and no other", async () => {
    const broken = held(2);
    const host = await ether([held(1), broken]);
    Object.defineProperty(broken, "title", { value: " " });
    assert.deepEqual(await titles(host), ["Scene 1"]);
  });

  it("starts no search, asks no source and writes nothing but the request itself and who asked, for the library or a Scene", async () => {
    const host = await ether([held(1), held(2)]);
    // Noted once a day.
    await library(host);
    const asked: unknown[] = [];
    (host as unknown as Record<string, unknown>).sources = { resolve: (q: unknown) => (asked.push(q), { candidates: [] }) };
    const keys = async () => (await host.kv.list("")).filter((k) => !k.startsWith(REQUESTS_PREFIX));
    const before = await keys();
    const puts = watchPuts(host);
    for (const { list } of (await library(host)).scenes) for (const s of list) assert.equal((await ask(host, pathOf(s.video_url))).status, 200);
    assert.deepEqual([asked, host.requests, puts], [[], [], []]);
    assert.deepEqual(await keys(), before);
  });
});

/** Every key written from now on. */
function watchPuts(host: MemoryHost): string[] {
  const puts: string[] = [];
  const put = host.kv.put.bind(host.kv);
  (host.kv as { put: typeof put }).put = (key, value) => {
    // What a VR player asked for is noted for Diagnostics (test/vr-asked.test.ts).
    if (!key.startsWith(REQUESTS_PREFIX)) puts.push(key);
    return put(key, value);
  };
  return puts;
}

describe("the address in DeoVR's links", () => {
  const linkFrom = async (origin: string | null, published: string | null = null) => {
    const host = at(await ether([held(1)]), origin);
    host.published = published;
    return library(host);
  };

  it("is the one the player used, else the one published in Apps", async () => {
    assert.equal((await linkFrom("https://ether.example.com")).scenes[0]!.list[0]!.video_url, `https://ether.example.com/deovr/scene/${uuid(1)}`);
    assert.equal((await linkFrom("http://10.0.0.5:1234", "https://published.example.com")).scenes[0]!.list[0]!.video_url, `http://10.0.0.5:1234/deovr/scene/${uuid(1)}`);
    // Ether names no address in 172.16.0.0/12 (`requestOrigin`, plugins/frontendadapter/headers.go, v0.4.2-beta.10).
    assert.equal((await linkFrom(null, "https://published.example.com")).scenes[0]!.list[0]!.video_url, `https://published.example.com/deovr/scene/${uuid(1)}`);
  });

  it("asks for the server's name when neither is known", async () => {
    assert.deepEqual(await linkFrom(null), { authorized: "1", scenes: [{ name: "Type this server's name, not its 172 address", list: [] }] });
    assert.equal((await ask(at(await ether([held(1)]), null), `/scene/${uuid(1)}`)).status, 503);
  });

  it("refuses a request made to a public IP address, and none made to a name or a home address", async () => {
    const answer = async (origin: string) => (await ask(at(await ether([held(1)]), origin))).status;
    for (const origin of ["http://8.8.8.8", "https://203.0.113.9:8443", "http://172.32.0.1:32720", "http://[2001:db8::1]:32720"]) assert.equal(await answer(origin), 403, origin);
    for (const origin of [HOME, "http://10.1.2.3", "http://127.0.0.1:32720", "http://169.254.3.4", "http://100.100.1.2:32720", "http://172.20.0.2", "http://[fd00::1]:32720", "http://[::1]:32720", "http://localhost:32720", "http://nas.local:32720", "https://ether.example.com"])
      assert.equal(await answer(origin), 200, origin);
  });

  it("refuses the file there too", async () => {
    const host = at(await ether([held(1)]), "http://8.8.8.8");
    for (const path of [`/scene/${uuid(1)}`, `/scene/${uuid(1)}/play`]) assert.equal((await ask(host, path)).status, 403, path);
  });
});

describe("a Scene in DeoVR", () => {
  const sceneOf = async (host: MemoryHost, id: string) => {
    const reply = await ask(host, `/scene/${id}`);
    assert.equal(reply.status, 200);
    return reply.body as Record<string, unknown> & { id: number };
  };

  it("has the documented fields alone, with no Projection claimed", async () => {
    const host = await ether([held(1)]);
    await new ReleaseStore(host).update(uuid(1), () => ({ releases: [{ title: "Scene 1 2700p VR", infoHash: "aa".repeat(20), cached: true, size: 9e9, resolution: 2700 }], checkedAt: Date.now() }));
    const { id, ...rest } = await sceneOf(host, uuid(1));
    assert.ok(Number.isInteger(id) && id > 0 && id < 2 ** 31, String(id));
    assert.deepEqual(rest, {
      authorized: "1",
      fullAccess: true,
      title: "Scene 1",
      videoLength: 1800,
      is3d: false,
      screenType: "",
      stereoMode: "",
      skipIntro: 0,
      thumbnailUrl: `https://stashdb.org/images/${IMAGE}?size=600`,
      encodings: [{ name: "2700p 8.4 GB", videoSources: [{ resolution: 2700, url: `${HOME}/deovr/scene/${uuid(1)}/play` }] }],
    });
  });

  it("keeps its number, and another Scene has another", async () => {
    const [one, two] = [await ether([held(1), held(2)]), await ether([held(1)])];
    assert.equal((await sceneOf(one, uuid(1))).id, (await sceneOf(two, uuid(1))).id);
    assert.notEqual((await sceneOf(one, uuid(1))).id, (await sceneOf(one, uuid(2))).id);
  });

  it("gives a value of its kind for what is not known", async () => {
    const { id: _id, ...scene } = await sceneOf(await ether([held(1, { duration: null, image: null })]), uuid(1));
    assert.deepEqual([scene.videoLength, scene.thumbnailUrl, (scene.encodings as { videoSources: { resolution: number }[] }[])[0]!.videoSources[0]!.resolution], [0, "", 0]);
  });

  it("is not found when a Rule hides it, when it is no VR Scene, or when there is none", async () => {
    const host = await ether([held(1), held(2, { tags: ["Blonde"] }), held(3)], { hidden: [uuid(1)] });
    assert.deepEqual(await titles(host), ["Scene 3"]);
    for (const id of [uuid(1), uuid(2), uuid(9), "nonsense", "%zz"])
      for (const path of [`/scene/${id}`, `/scene/${id}/play`, `/scene/${id}/picture`]) assert.equal((await ask(host, path)).status, 404, path);
  });

  it("is ThePornDB's with a JPEG or PNG before a WebP", async () => {
    const thePornDB = (n: number, ...urls: string[]) => ({ ...held(n), id: `tpdb-${uuid(n)}`, fields: { ...held(n).fields, stashId: `tpdb-${uuid(n)}` }, hints: {}, art: urls.map((url, i) => ({ role: ["poster", "thumb", "backdrop"][i]!, url })) }) as KindItemInput;
    const picture = async (item: KindItemInput) => (await sceneOf(await ether([item]), item.id)).thumbnailUrl;
    assert.equal(await picture(thePornDB(1, "https://cdn.example/a.webp?x=1", "https://cdn.example/a.webp?x=1", "https://cdn.example/b.jpg")), "https://cdn.example/b.jpg");
    assert.equal(await picture(thePornDB(2, "https://cdn.example/a.webp")), "https://cdn.example/a.webp");
    assert.equal(await picture(thePornDB(3, "http://cdn.example/a.jpg")), "", "DeoVR shows none over http");
  });
});

describe("a Scene's file in DeoVR", () => {
  it("is Ether's own media reply, with no redirect and no ticket", async () => {
    const host = await ether([held(1)]);
    const link = `/scene/${uuid(1)}/play`;
    for (const method of ["GET", "HEAD"]) assert.deepEqual(await ask(host, link, { method }), { status: 200, media: { itemRef: REF(uuid(1)), source: "vr" } }, method);
  });

  it("counts as opening the Scene, and as a Play from away when it is one", async () => {
    const host = at(await ether([held(1)]), "https://ether.example.com");
    const puts = watchPuts(host);
    await ask(host, `/scene/${uuid(1)}/play`);
    assert.ok(puts.some((k) => k.startsWith("rolling-window/seen/")), puts.join());
    assert.ok((await awayCap(host, uuid(1), Date.now() + AWAY_TTL_MS / 2)) > 0);
  });

  it("is looked up once for the many ranges of a Play", async () => {
    const host = await ether([held(1)]);
    let browses = 0;
    const browse = host.kinds!.browse!;
    host.kinds!.browse = (...asked) => (browses++, browse(...asked));
    for (let i = 0; i < 10; i++) assert.ok((await ask(host, `/scene/${uuid(1)}/play`)).media);
    assert.equal(browses, 1);
  });
});

describe("a Local Scene in DeoVR", () => {
  const MD5 = "9e107d9d372bb6826bd81d3542a419d6";
  const LOCAL = `local-${MD5}`;
  const ROOT = "/Volumes/media/own";

  /** A Local Scene the scan made of a video, given a VR Tag as its Owner would. */
  async function withLocalScene(origin: string, files: Record<string, unknown> = {}) {
    const host = new MemoryHost({ folders: { [ROOT]: { "Lake.mp4": { size: 7e8, mtime: 1_732_000_000, md5: MD5, video: { durationSec: 1260, width: 5760, height: 2880 } }, ...files } as never } });
    (host as unknown as Record<string, unknown>).settings = { get: () => ({}) };
    for (let i = 0; i < 50 && !(await localScanStep(host, { stashdb: new FakeStashDB() })).done; i++);
    const [scanned] = host.storedItems("scene");
    const item = { ...scanned!, fields: { ...scanned!.fields, tags: ["Virtual Reality"] } };
    await host.kinds!.upsert("scene", [item]);
    await indexItems(host, [item]);
    return at(host, origin);
  }

  it("is ready to play, with its file's height", async () => {
    const host = await withLocalScene(HOME);
    assert.deepEqual(await ready(host), { name: "Ready to play", list: [{ title: "Lake", videoLength: 1260, thumbnailUrl: "", video_url: `${HOME}/deovr/scene/${LOCAL}` }] });
    const scene = (await ask(host, `/scene/${LOCAL}`)).body as { encodings: unknown };
    assert.deepEqual(scene.encodings, [{ name: "MP4 2880p 668 MB", videoSources: [{ resolution: 2880, url: `${HOME}/deovr/scene/${LOCAL}/play` }] }]);
    assert.deepEqual((await ask(host, `/scene/${LOCAL}/play`)).media, { itemRef: REF(LOCAL), source: "vr" });
  });

  it("has its picture through Ether where the player shows one: over https or localhost", async () => {
    for (const origin of ["https://ether.example.com", "http://localhost:32720", "http://127.0.0.1:32720"]) {
      const host = await withLocalScene(origin, { "Lake.jpg": { size: 80_000, mtime: 1_732_000_000 } });
      const link = (await library(host)).scenes[0]!.list[0]!.thumbnailUrl;
      assert.equal(link, `${origin}/deovr/scene/${LOCAL}/picture`);
      const reply = await ask(host, pathOf(link));
      assert.equal(reply.media?.itemRef, REF(LOCAL));
      assert.match(reply.media?.source ?? "", /^p-/);
    }
  });
});

describe("the adapters beside each other", () => {
  it("send each request to its own routes", async () => {
    const host = await ether([held(1)]);
    const stash = (path: string) => handle({ method: "GET", path: `/ether/v1/frontend/stash${path}`, headers: { "X-Ether-Viewer": "7" } }, host);
    assert.equal((await stash(`/scene/${uuid(1)}/play`)).status, 404);
    assert.equal((await stash(`/scene/${uuid(1)}`)).status, 404);
    assert.equal((await ask(host, `/scene/${uuid(1)}/stream`)).status, 404);
    assert.equal((await ask(host, "/graphql", { method: "POST", body: { query: "{ version { version } }" } })).status, 404);
    assert.equal((await handle({ method: "GET", path: "/ether/v1/frontend/vrx/", headers: { "X-Ether-Viewer": "7" } }, host)).status, 404);
  });

  // Ether relays every path under the mount, `/deovr/ether/configure` too (test/plugin.test.ts has the Stash adapter's).
  for (const route of ["/ether/health", "/ether/configure", "/ether/view/status", "/ether/action/sync-now", "/ether/job/work", "/ether/v1/kinds/scene/resolve"]) {
    it(`never hands a player the owner route ${route}`, async () => {
      const host = await ether([held(1)]);
      const puts = watchPuts(host);
      for (const method of ["GET", "POST"]) assert.equal((await ask(host, route, { method, body: {} })).status, 404, method);
      assert.deepEqual(puts, []);
    });
  }
});
