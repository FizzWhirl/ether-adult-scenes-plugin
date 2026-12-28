// JAVStash's pictures (docs/javstash/spec.md, "Pictures"): a title's cover shows on the first look. The shop's own is an address Ether fetches;
// JAVStash's own only the plugin fetches, named and counted, and no app and no page of Ether's is given its
// address. Driven as Ether drives the plugin; JAVStash is a fake that fails the test when its rules are broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { readFilters } from "../src/catalogue/filters.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { rewriteHeld, writeScenes } from "../src/catalogue/write-scenes.ts";
import type { HostFetchRequest, HostFetchResponse, KindItemInput } from "../src/host.ts";
import { FILL_BYTES, picturesTask } from "../src/javstash/covers-task.ts";
import { checkJavStashKey, javStashNow, JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { handle, VR_ADAPTER_PREFIX } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, STASH_GRAPHQL, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { indexFilled, javStashIndexFilled } from "../src/testing/work.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";

const T0 = Date.parse("2026-12-28T10:00:00Z");
const uuid = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const javs = (n: number) => `javs-${uuid(n)}`;
const VIEWER = { "X-Ether-Viewer": "12" };
/** The page of the shop that sells Scene `n`, and its picture there. */
const sold = (n: number): Partial<StashScene> => ({ urls: [{ url: `https://video.dmm.co.jp/av/content/?id=pier0${n}`, site: { name: "Studio" } }] }) as Partial<StashScene>;
const shopPictureOf = (n: number) => `https://pics.dmm.co.jp/digital/video/pier0${n}/pier0${n}pl.jpg`;
/** The address JAVStash gives of Scene `n`'s picture, and the one asked for. */
const pictureOf = (n: number) => `https://javstash.org/images/${uuid(10_000 + n)}`;
const small = (n: number) => `${pictureOf(n)}?size=600`;
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);

const wren = { as: null, performer: { id: javs(700), name: "Wren Alder", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], images: [{ url: `https://javstash.org/images/${uuid(70)}` }], birth_date: null } };
/** Scene `n` as the plugin has it from JAVStash. */
const scene = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 86_400_000), id: javs(n), title: `Harbour Night ${n}`, code: `PIER-${n}`, release_date: "2026-12-10", duration: 1800,
  studio: { id: javs(900), name: "Pier Pictures", aliases: [], parent: null }, performers: [wren], tags: [{ id: javs(800), name: "VR専用" }, { id: javs(801), name: "Virtual Reality" }],
  images: [{ url: pictureOf(n), width: 800, height: 538 }, { url: `https://javstash.org/images/${uuid(61)}`, width: 700, height: 400 }], ...over,
}) as unknown as StashScene;

function install() {
  const site = new FakeJavStash();
  const h = new MemoryHost({ sources: {} });
  h.origin = "https://ether.example";
  h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 0, vrOnly: false }) };
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    if (site.owns(request)) return site.fetch(request);
    assert.fail(`asked ${request.url}`);
  });
  const item = (n: number) => h.storedItems(KIND).find((i) => i.id === javs(n))! as KindItemInput;
  return { h, site, item };
}
type Install = ReturnType<typeof install>;

/** Scenes 1 to `n` are in Ether, as JAVStash's sync or a lookup writes them; the Owner tested the key some minutes ago, so whose it is is known. */
async function holding(n: number, over: (n: number) => Partial<StashScene> = () => ({}), walked = true): Promise<Install> {
  const w = install();
  mock.timers.setTime(T0 - 5 * 60_000);
  await checkJavStashKey(w.h);
  mock.timers.setTime(T0);
  await indexFilled(w.h);
  if (walked) await javStashIndexFilled(w.h);
  await write(w, Array.from({ length: n }, (_, i) => scene(i + 1, over(i + 1))));
  return w;
}
const write = async (w: Install, scenes: StashScene[]) => writeScenes(w.h, scenes, { filters: await readFilters(w.h) });

const LIST = "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { count scenes { id files { width height } paths { screenshot } performers { id image_path } } } }";
interface Shown { id: string; files: { width: number; height: number }[]; paths: { screenshot: string } }
const list = async (w: Install) => ((await stashGraphQL(w, "FindScenes", LIST, { filter: { page: 1, per_page: 40, sort: "title", direction: "ASC" } })).findScenes as { scenes: Shown[] }).scenes;
const kodiList = async (w: Install) => {
  const reply = await handle({ method: "POST", path: STASH_GRAPHQL, headers: VIEWER, body: JSON.stringify({ query: LIST.replace("FindScenes", "findScenes"), operationName: "findScenes", variables: { filter: { page: 1, per_page: 40 } } }) }, w.h);
  return ((typeof reply.body === "string" ? JSON.parse(reply.body) : reply.body) as unknown as { data: { findScenes: { scenes: Shown[] } } }).data.findScenes.scenes;
};
type Reply = Awaited<ReturnType<typeof handle>> & { blob?: { ref: string } };
/** A picture asked for by the link a list gave. */
const open = async (w: Install, link: string, headers = {}) => (await handle({ method: "GET", path: `/ether/v1/frontend${link.split("?")[0]}`, query: Object.fromEntries(new URLSearchParams(link.split("?")[1])), headers: { ...VIEWER, ...headers } }, w.h)) as Reply;
/** A list's pictures, all asked for at once. */
const openAll = (w: Install, shown: Shown[]) => Promise.all(shown.map((s) => open(w, s.paths.screenshot)));
const own = (w: Install, reply: Reply, n: number) => assert.match(shownBy(w, reply), new RegExp(uuid(10_000 + n)));
const numberOf = (s: Shown) => Number(s.id.slice(-4));
const vr = async (w: Install, path: string) => {
  w.h.mount = "/deovr";
  const reply = (await handle({ method: "GET", path: `${VR_ADAPTER_PREFIX}${path}`, headers: { ...VIEWER, "X-Ether-Origin": w.h.origin! } }, w.h)) as Reply;
  w.h.mount = "/stash";
  return reply;
};
const shownBy = (w: Install, reply: Reply) => text(w.h.blob(reply.blob!.ref));
/** The plugin's task alone, stepped as the job steps it; the clock moves as each step asks. */
async function fetched(w: Install, steps = 500): Promise<string> {
  let carry: unknown;
  for (let i = 0; i < steps; i++) {
    const step = await picturesTask.step(w.h, Date.now(), carry);
    if (step.done) return step.progress;
    carry = step.carry;
    mock.timers.setTime(Date.now() + (step.continueInMs ?? 0));
  }
  return "";
}
const wanted = (w: Install) => picturesTask.wanted(w.h, Date.now());

describe("the picture of the shop that sells a title", () => {
  const picture = "https://pics.dmm.co.jp";
  const cases: [string, string[], string | null][] = [
    ["its page of the download", ["https://video.dmm.co.jp/av/content/?id=pier00718"], `${picture}/digital/video/pier00718/pier00718pl.jpg`],
    ["the same with more in the address", ["https://video.dmm.co.jp/av/content/?i3_ref=list&id=h_086pier12&dmmref=x"], `${picture}/digital/video/h_086pier12/h_086pier12pl.jpg`],
    ["the database's page of the download", ["https://r18.dev/videos/vod/movies/detail/-/id=1pier718/"], `${picture}/digital/video/1pier718/1pier718pl.jpg`],
    ["its page of the disc", ["https://www.dmm.co.jp/mono/dvd/-/detail/=/cid=pier718/"], `${picture}/mono/movie/adult/pier718/pier718pl.jpg`],
    ["its page among the shop's amateur titles", ["https://r18.dev/videos/vod/movies/detail/-/id=pier718/", "https://video.dmm.co.jp/amateur/content/?id=pier718"], `${picture}/digital/amateur/pier718/pier718jp.jpg`],
    ["the disc's page before the download's, for which the shop may have none", ["https://r18.dev/videos/vod/movies/detail/-/id=n_12pier718/", "https://video.dmm.co.jp/av/content/?id=h_12pier00718", "https://www.dmm.co.jp/mono/dvd/-/detail/=/cid=n_12pier718/"], `${picture}/mono/movie/adult/n_12pier718/n_12pier718pl.jpg`],
    ["the shop's own page before the database's, whose id may be another", ["https://r18.dev/videos/vod/movies/detail/-/id=n_12pier718/", "https://video.dmm.co.jp/av/content/?id=h_12pier00718"], `${picture}/digital/video/h_12pier00718/h_12pier00718pl.jpg`],
    ["another shop's page, which does not say where the picture is", ["https://www.mgstage.com/product/product_detail/261PIER-027/"], null],
    ["a like address elsewhere", ["https://video.dmm.co.jp.example.com/av/content/?id=pier1", "https://example.com/?to=https://video.dmm.co.jp/av/content/?id=pier1", "https://video.dmm.co.jp/av/content/?id=../../x", "https://video.dmm.co.jp/av/list/?id=pier1"], null],
    ["no page", [], null],
  ];
  for (const [name, urls, url] of cases) {
    it(`is found by ${name}`, withClock(T0, async () => {
      const w = await holding(1, () => ({ urls: urls.map((u) => ({ url: u, site: { name: "Studio" } })) }) as Partial<StashScene>);
      assert.deepEqual(w.item(1).art, url === null ? undefined : [{ role: "poster", url, width: 800, height: 538 }, { role: "thumb", url, width: 800, height: 538 }]);
    }));
  }

  it("shows in every app on the first look, with no request to JAVStash", withClock(T0, async () => {
    const w = await holding(40, sold);
    const shown = await list(w);
    assert.equal(shown.length, 40);
    for (const [i, reply] of (await openAll(w, shown)).entries()) {
      assert.deepEqual((reply as { art?: unknown }).art, { itemRef: `pk:community.fizzwhirl.adult-scenes:scene:${shown[i]!.id}`, role: "poster" }, "Ether serves the item's artwork");
    }
    assert.deepEqual([shown[0]!.files[0]!.width, shown[0]!.files[0]!.height], [149, 100]);
    for (const s of await kodiList(w)) assert.equal(s.paths.screenshot, shopPictureOf(numberOf(s)));
    assert.equal(((await vr(w, `/scene/${javs(1)}`)).body as unknown as { thumbnailUrl: string }).thumbnailUrl, shopPictureOf(1));
    assert.equal(await wanted(w), null, "nothing to fetch ahead");
    assert.deepEqual([w.site.pictured.length, w.site.asked.length], [0, 0]);
  }));
});

describe("JAVStash's own picture, where no shop's is known", () => {
  it("shows in StashFlow on the first look, a whole screen at once, and stays at its address", withClock(T0, async () => {
    const w = await holding(40);
    const shown = await list(w);
    const replies = await openAll(w, shown);
    for (const [i, reply] of replies.entries()) own(w, reply, numberOf(shown[i]!));
    assert.deepEqual([w.site.pictured.length, Date.now()], [40, T0], "all in the same moment");
    assert.deepEqual([shown[0]!.files[0]!.width, shown[0]!.files[0]!.height], [149, 100]);
    assert.deepEqual((await list(w)).map((s) => s.paths.screenshot), shown.map((s) => s.paths.screenshot));
    await openAll(w, shown);
    assert.equal(w.site.pictured.length, 40, "kept");
    assert.equal(await picturesTask.step(w.h, Date.now(), undefined).then((s) => s.done), true, "nothing is left to fetch ahead");
  }));

  it("is given to no app and no item by its address, before it is kept or after", withClock(T0, async () => {
    const w = await holding(3);
    for (const _ of ["before", "after"]) {
      const shown = await list(w);
      const pages = [shown, (await vr(w, "/")).body, (await vr(w, `/scene/${javs(1)}`)).body, w.h.storedItems(KIND), await openAll(w, shown), await kodiList(w), w.h.storedItems(KIND)];
      assert.doesNotMatch(JSON.stringify(pages), /javstash\.org\/images/);
    }
    assert.equal(w.site.pictured.length, 3);
  }));

  it("comes for most of a screen while the Scene index is being read from JAVStash, and for the rest within half a minute", withClock(T0, async () => {
    const w = await holding(0, undefined, false);
    w.site.db.scenes = Array.from({ length: 20_000 }, (_, i) => FakeStashDB.scene(i + 100_000, T0 - i * 60_000));
    await runBackgroundWork(w, 38);
    const walked = w.site.asked.length;
    assert.ok(Date.now() - T0 >= 65_000 && walked >= 25, `the walk is under way: ${walked} requests in ${Date.now() - T0} ms`);
    await write(w, Array.from({ length: 40 }, (_, i) => scene(i + 1)));
    const shown = await list(w);
    const first = await openAll(w, shown);
    const came = first.filter((r) => r.blob).length;
    assert.ok(came >= 27, `${came} of 40 at once`);
    for (const reply of first.filter((r) => !r.blob)) assert.deepEqual([reply.status, reply.headers!["Cache-Control"]], [504, "no-store"], "an app keeps no error");
    const looked = Date.now();
    while (Date.now() < looked + 30_000) await runBackgroundWork(w, 1);
    // The last call may have asked for a wait past it.
    mock.timers.setTime(looked + 30_000);
    for (const [i, reply] of (await openAll(w, shown)).entries()) own(w, reply, numberOf(shown[i]!));
    assert.equal(w.site.pictured.length, 40);
  }));

  it("asked for by several apps at once is one request", withClock(T0, async () => {
    const w = await holding(1);
    const link = (await list(w))[0]!.paths.screenshot;
    const replies = await Promise.all([open(w, link), open(w, link), vr(w, `/scene/${javs(1)}/picture`), kodiList(w).then(() => open(w, link))]);
    for (const reply of replies) own(w, reply, 1);
    assert.equal(w.site.pictured.length, 1);
    restartInstanceForTest(w.h);
    own(w, await open(w, link), 1);
    assert.equal(w.site.pictured.length, 1);
  }));

  it("is the item's own artwork once it is kept, for Ether's pages and Vela; until then the item has none", withClock(T0, async () => {
    const w = await holding(1);
    assert.equal(w.item(1).art, undefined);
    await openAll(w, await list(w));
    const art = w.item(1).art!;
    assert.deepEqual(art.map((a) => [a.role, a.width, a.height]), [["poster", 800, 538], ["thumb", 800, 538]]);
    for (const a of art) assert.match(text(w.h.blob(a.blobRef!)), new RegExp(uuid(10_001)));
  }));

  it("is in Kodi's first list, as a link that needs no sign-in, several fetched at once", withClock(T0, async () => {
    const w = await holding(40);
    const links = async () => (await kodiList(w)).map((s) => s.paths.screenshot);
    for (const link of await links()) assert.match(link, /^https:\/\/ether\.example\//);
    assert.equal(w.site.pictured.length, 40);
    await links();
    assert.equal(w.site.pictured.length, 40);
    w.h.evictCache();
    mock.timers.setTime(Date.now() + 65_000);
    for (const link of await links()) assert.match(link, /^https:\/\/ether\.example\//);
    assert.equal(w.site.pictured.length, 80);
  }));

  it("does not hold up Kodi's list past the time it gives pictures", withClock(T0, async () => {
    const w = await holding(40);
    let asked = 0;
    // Six at a time, each six taking 0.9 s.
    w.site.picture = () => (++asked % 6 === 0 && mock.timers.setTime(Date.now() + 900), {});
    const links = (await kodiList(w)).map((s) => s.paths.screenshot);
    assert.ok(Date.now() - T0 <= 3_000);
    assert.equal(links.filter(Boolean).length, 18, "the first ones");
  }));

  it("is served to a VR player from the plugin's address", withClock(T0, async () => {
    const w = await holding(1);
    const shown = (await vr(w, `/scene/${javs(1)}`)).body as unknown as { thumbnailUrl: string };
    assert.match(shown.thumbnailUrl, new RegExp(`^https://ether\\.example/deovr/scene/${javs(1)}/picture`));
    own(w, await vr(w, `/scene/${javs(1)}/picture`), 1);
  }));

  it("is shown only to a Viewer Ether lists the Scene for", withClock(T0, async () => {
    const w = await holding(1);
    const link = (await list(w))[0]!.paths.screenshot;
    await w.h.kinds!.delete(KIND, [javs(1)]);
    assert.equal((await open(w, link)).status, 404);
    assert.equal(w.site.pictured.length, 0);
  }));

  it("at any address but JAVStash's own pictures' is not fetched, and is none", withClock(T0, async () => {
    const w = await holding(0);
    const elsewhere = ["https://example.com/images/a.jpg", `http://javstash.org/images/${uuid(1)}`, `https://javstash.org.example.com/images/${uuid(1)}`, `https://javstash.org/images/${uuid(1)}/../../graphql`, `https://javstash.org/images/${uuid(1)}?to=x`];
    await write(w, elsewhere.map((url, i) => scene(i + 1, { images: [{ url, width: 800, height: 538 }] })));
    assert.deepEqual((await list(w)).map((s) => s.paths.screenshot), elsewhere.map(() => null));
    assert.equal(await wanted(w), null);
    assert.doesNotMatch(JSON.stringify(w.h.storedItems(KIND)), /example\.com|javstash\.org\/images/);
  }));
});

describe("a picture of JAVStash's that cannot be had now", () => {
  const refusedNow = (reply: Reply) => assert.deepEqual([reply.status, reply.headers!["Cache-Control"], reply.blob], [504, "no-store", undefined]);

  it("is an error no app keeps, and nobody waits for others that would not come either", withClock(T0, async () => {
    const w = await holding(3);
    const links = (await list(w)).map((s) => s.paths.screenshot);
    w.site.down = true;
    refusedNow(await open(w, links[0]!));
    refusedNow(await open(w, links[1]!));
    assert.equal(w.site.pictured.length, 1);
    w.site.down = false;
    mock.timers.setTime(Date.now() + 65_000);
    for (const [i, link] of links.entries()) own(w, await open(w, link), i + 1);
  }));

  it("is given up in time: it waits 8 seconds, and not at all when it waited long to be taken", withClock(T0, async () => {
    const w = await holding(2);
    const [first, second] = (await list(w)).map((s) => s.paths.screenshot);
    const given: number[] = [];
    const { fetch } = w.h.http;
    (w.h as unknown as { http: unknown }).http = httpOf((r: HostFetchRequest) => (given.push(r.timeoutMs!), fetch(r)));
    refusedNow(await open(w, first!, { "X-Ether-Deadline": new Date(T0 + 14_000).toISOString() }));
    assert.deepEqual(given, []);
    own(w, await open(w, second!, { "X-Ether-Deadline": new Date(T0 + 16_000).toISOString() }), 2);
    assert.ok(given[0]! <= 8_000 && given[0]! > 7_000, String(given));
  }));

  it("as the minute is used up, comes by itself at the same address when there is room", withClock(T0, async () => {
    const w = await holding(60);
    const links = Array.from({ length: 60 }, (_, i) => `/stash/scene/${javs(i + 1)}/screenshot?c=7a7a0000`);
    const first = await Promise.all(links.map((link) => open(w, link)));
    assert.equal(first.filter((r) => r.blob).length, 54);
    assert.equal(w.site.pictured.length, 54);
    mock.timers.setTime(Date.now() + 65_000);
    for (const [i, link] of links.entries()) own(w, await open(w, link), i + 1);
    assert.equal(w.site.pictured.length, 60);
  }));

  it("is not asked for without the key, or while the card is off", withClock(T0, async () => {
    const w = await holding(2);
    w.h.secrets.delete(JAVSTASH_KEY_SECRET);
    assert.equal(await wanted(w), null);
    refusedNow(await open(w, (await list(w))[0]!.paths.screenshot));
    await fetched(w);
    assert.equal(w.site.pictured.length, 0);
  }));

  const useless: [string, Partial<HostFetchResponse>][] = [
    ["none", { status: 404, bodyBase64: "" }],
    ["no picture", { body: "<html>", bodyBase64: "" }],
    ["one too large", { bodyBase64: `/9j/${"A".repeat(3 * 1024 * 1024)}` }],
  ];
  for (const [name, answer] of useless) {
    it(`as JAVStash has ${name}, is not asked for at each look, nor again for a week`, withClock(T0, async () => {
      const w = await holding(2);
      w.site.picture = (url) => (url === small(1) ? answer : {});
      refusedNow((await openAll(w, await list(w)))[0]!);
      assert.equal(w.item(1).art, undefined);
      mock.timers.setTime(Date.now() + 3_600_000);
      await write(w, [scene(1)]);
      assert.deepEqual((await list(w)).map((s) => s.paths.screenshot === null), [true, false]);
      await fetched(w);
      assert.equal(w.site.pictured.length, 2);
      w.site.picture = () => ({});
      mock.timers.setTime(Date.now() + 7 * 86_400_000);
      own(w, (await openAll(w, await list(w)))[0]!, 1);
    }));
  }

  const refusals: [string, Partial<HostFetchResponse>, number][] = [
    ["429", { status: 429 }, 60_000],
    ["403", { status: 403 }, 60_000],
    ["Retry-After", { status: 503, headers: { "Retry-After": "120" } }, 120_000],
  ];
  for (const [name, answer, ms] of refusals) {
    it(`rests every request to JAVStash (${name})`, withClock(T0, async () => {
      const w = await holding(5);
      const links = (await list(w)).map((s) => s.paths.screenshot);
      w.site.picture = () => answer;
      refusedNow(await open(w, links[0]!));
      refusedNow(await open(w, links[1]!));
      assert.equal(w.site.pictured.length, 1);
      const step = await picturesTask.step(w.h, Date.now(), undefined);
      assert.deepEqual([step.done, step.continueInMs], [false, ms]);
      const db = javStashNow(w.h, FakeJavStash.KEY);
      mock.timers.setTime(Date.now() + ms - 1);
      await assert.rejects(db.scenesByUpdated(1, 25));
      assert.deepEqual([w.site.pictured.length, w.site.asked.length], [1, 0]);
      mock.timers.setTime(Date.now() + 1);
      await db.scenesByUpdated(1, 25);
    }));
  }
});

describe("JAVStash's pictures fetched ahead", () => {
  it("are those of the Scenes Ether holds that no shop has, so that a look waits for none", withClock(T0, async () => {
    const w = await holding(12, (n) => (n % 2 === 0 ? sold(n) : {}));
    assert.equal(await wanted(w), 3);
    await fetched(w);
    assert.deepEqual(w.site.pictured.map((p) => p.url), [1, 3, 5, 7, 9, 11].map(small));
    for (const [i, { at }] of w.site.pictured.entries()) if (i > 0) assert.ok(at - w.site.pictured[i - 1]!.at >= 2_400);
    await openAll(w, await list(w));
    assert.equal(w.site.pictured.length, 6);
  }));

  it("are fetched once: not again for one written again", withClock(T0, async () => {
    const w = await holding(12);
    await fetched(w);
    assert.equal(w.site.pictured.length, 12);
    assert.equal(await wanted(w), null);
    const ref = w.item(3).art![0]!.blobRef;
    mock.timers.setTime(Date.now() + 1_000);
    await write(w, [scene(3, { title: "Harbour Dawn" })]);
    assert.deepEqual([w.item(3).title, w.item(3).art![0]!.blobRef], ["Harbour Dawn", ref]);
    await rewriteHeld(w.h, javs(3), { available: true });
    assert.equal(w.item(3).art![0]!.blobRef, ref);
    assert.equal(await wanted(w), null);
    await write(w, [scene(3, { images: [{ url: pictureOf(99), width: 800, height: 538 }] })]);
    assert.equal(w.item(3).art, undefined, "another picture is not the one kept");
    assert.equal(await wanted(w), 3);
    await fetched(w);
    assert.deepEqual(w.site.pictured.slice(12).map((p) => p.url), [small(99)]);
    await write(w, [scene(3, sold(3))]);
    assert.equal(w.item(3).art![0]!.url, shopPictureOf(3), "a shop's picture found since goes before the copy");
  }));

  it("are written ten at a time, and cost storage nothing of their own", withClock(T0, async () => {
    const w = await holding(40);
    const upserts = w.h.calls.upserts;
    const puts: string[] = [];
    const put = w.h.kv.put.bind(w.h.kv);
    w.h.kv.put = (key, value, ...rest) => (puts.push(key), put(key, value, ...rest));
    await fetched(w);
    assert.equal(w.h.calls.upserts - upserts, 4);
    assert.ok(puts.filter((k) => k.startsWith("javstash/covers")).length <= 6, puts.filter((k) => k.startsWith("javstash/covers")).join(" "));
  }));

  it("stop at a limit, past which only a picture somebody looks at is fetched", withClock(T0, async () => {
    const w = await holding(6);
    // Pictures of a quarter of the limit's size each, as their items say.
    const step = FILL_BYTES / 4;
    await fetched(w);
    for (const n of [1, 2, 3, 4]) {
      const item = structuredClone(w.item(n)) as KindItemInput & { hints: { stash: { cover: { bytes: number } } } };
      item.hints.stash.cover.bytes = step;
      await w.h.kinds!.upsert(KIND, [item]);
    }
    const before = w.site.pictured.length;
    mock.timers.setTime(Date.now() + 1_000);
    await write(w, [scene(7), scene(8)]);
    assert.match(await fetched(w), /enough/);
    assert.equal(w.site.pictured.length, before);
    own(w, await open(w, `/stash/scene/${javs(8)}/screenshot?c=7a7a0000`), 8);
  }));

  it("are not fetched again when Ether has let them go, until one is looked at", withClock(T0, async () => {
    const w = await holding(3);
    await fetched(w);
    const link = (await list(w))[1]!.paths.screenshot;
    w.h.evictCache();
    mock.timers.setTime(Date.now() + 3_600_000);
    assert.equal(await wanted(w), null);
    own(w, await open(w, link), 2);
    assert.equal(w.site.pictured.length, 4);
  }));

  it("go on later when JAVStash cannot be reached, and lose none of what came before", withClock(T0, async () => {
    const w = await holding(5);
    let carry: unknown;
    for (let i = 0; i < 3; i++) {
      const step = await picturesTask.step(w.h, Date.now(), carry);
      carry = step.carry;
      mock.timers.setTime(Date.now() + step.continueInMs!);
    }
    const before = w.site.pictured.length;
    w.site.down = true;
    const down = await picturesTask.step(w.h, Date.now(), carry);
    assert.deepEqual([down.done, down.failed], [false, undefined]);
    assert.ok(down.continueInMs! >= 60_000);
    w.site.down = false;
    mock.timers.setTime(Date.now() + 15 * 60_000);
    await picturesTask.runNow(w.h, Date.now());
    await fetched(w);
    assert.deepEqual([1, 2, 3, 4, 5].map((n) => w.item(n).art?.length), [2, 2, 2, 2, 2]);
    assert.equal(w.site.pictured.length, before + 1 + (5 - before));
  }));
});
