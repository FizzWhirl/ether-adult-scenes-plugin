// A key JAVStash rejects (`src/javstash/rejected-key.ts`): found out once, whoever asks, and then nothing is sent with it for a day but the
// Owner's own test of it. Driven as Ether drives the plugin: Background work, an app's requests and the Owner's pages, over JAVStash's fake.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { readFilters } from "../src/catalogue/filters.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { writeScenes } from "../src/catalogue/write-scenes.ts";
import type { HostFetchRequest, HostFetchResponse } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { JAVSTASH_KEY_SECRET, JAVSTASH_TEST_ROUTE, javStashFor, javStashNow, javStashPictures } from "../src/javstash/key.ts";
import type { Candidate } from "../src/playback/search.ts";
import { handle } from "../src/plugin.ts";
import { statusPage } from "../src/status/page.ts";
import { noteLookedUp } from "../src/rolling-window/seen.ts";
import { type StashScene, StashDBError } from "../src/stashdb/client.ts";
import type { FakeFile } from "../src/testing/fake-folders.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { STASH_GRAPHQL, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { WORK_JOB } from "../src/work/job.ts";

const T0 = Date.parse("2026-12-28T10:00:00Z");
const MINUTE = 60_000;
const DAY = 1_440 * MINUTE;
const ROOT = "/Volumes/media/scenes";
const VIEWER = { "X-Ether-Viewer": "12" };
const uuid = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const javs = (n: number) => `javs-${uuid(n)}`;
const OTHER_KEY = "another JAVStash key";
const TITLES = 3_000;
const COVERS = 40;

/** Title `n`, whose picture only JAVStash has. */
const title = (n: number): StashScene =>
  ({ ...FakeStashDB.scene(n, T0 - n * DAY), id: uuid(n), title: `港の灯り その${n}`, code: `QXZV-${1_000 + n}`, duration: 7200, release_date: "2026-11-20", images: [{ url: `https://javstash.org/images/${uuid(10_000 + n)}`, width: 800, height: 538 }] }) as unknown as StashScene;

function install() {
  const site = new FakeJavStash(Array.from({ length: TITLES }, (_, i) => title(i + 1)));
  const files: Record<string, FakeFile> = {};
  const h = new MemoryHost({ sources: {}, folders: { [ROOT]: files } });
  h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 0 }) };
  const w = {
    h, site, files,
    /** The key JAVStash takes; null: none. */
    takes: FakeJavStash.KEY as string | null,
    refusal: { status: 401, headers: {}, body: "Unauthorized" } as HostFetchResponse,
    /** When JAVStash was asked something; and how many pictures it was asked for. */
    asked: [] as number[],
    pictures: 0,
    feed: [] as Candidate[],
  };
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    assert.ok(site.owns(request), request.url);
    if (request.method !== "POST") {
      w.pictures++;
      return site.fetch(request);
    }
    w.asked.push(Date.now());
    if (request.headers?.ApiKey !== w.takes) return w.refusal;
    return site.fetch({ ...request, headers: { ...request.headers, ApiKey: FakeJavStash.KEY } });
  });
  (h as unknown as { sources: unknown }).sources = { resolve: (q: { kind: string }) => ({ candidates: q.kind === "indexer_search" ? w.feed : [] }) };
  return w;
}
type Install = ReturnType<typeof install>;

const post = async (w: Install, path: string) => (await handle({ method: "POST", path }, w.h)).body as unknown as { ok: boolean; message?: string };
const get = async (w: Install, path: string) => JSON.stringify((await handle({ method: "GET", path }, w.h)).body);
const LIST = "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { scenes { id paths { screenshot } } } }";
/** Whether an app that asks for this picture is given one. */
async function shows(w: Install, link: string): Promise<boolean> {
  const reply = await handle({ method: "GET", path: `/ether/v1/frontend${link.split("?")[0]}`, query: Object.fromEntries(new URLSearchParams(link.split("?")[1])), headers: VIEWER }, w.h);
  return (reply as { blob?: unknown }).blob !== undefined;
}
const video = (n: number): FakeFile => ({ size: 1_500_000_000 + n, mtime: T0 / 1000 - 86_400, video: { durationSec: 7200, width: 1920, height: 1080 } });

/** Background work until `until`, a call at a time as Ether drives it. */
function worker(w: Install): (until: () => boolean) => Promise<void> {
  let continuation: unknown;
  return async (until) => {
    while (!until()) {
      const reply = (await handle({ method: "POST", path: WORK_JOB, body: continuation === undefined ? {} : { continuation } }, w.h)).body as unknown as Record<string, unknown>;
      continuation = reply.done === true ? undefined : reply.continuation;
      mock.timers.setTime(Date.now() + Math.max(100, Number(reply.continueInMs ?? MINUTE)));
    }
  };
}

/** Everything that asks JAVStash, for `ms`: Background work, 40 covers a minute, and each half hour a new Release, a file, both named by a code, and a Scene looked up. Answers the first of each. */
async function goOn(w: Install, ms: number, links: string[]) {
  const end = Date.now() + ms;
  const work = worker(w);
  let first: { released: string; file: string; lookedUp: string } | undefined;
  for (let minute = 0; Date.now() < end; minute++) {
    const next = Date.now() + MINUTE;
    for (const link of links) await shows(w, link);
    if (minute % 30 === 0) {
      const n = 200 + Math.floor((Date.now() - T0) / (30 * MINUTE));
      w.feed.splice(0, w.feed.length, { title: `QXZV-${1_000 + n} x`, infoHash: n.toString(16).padStart(40, "0"), seeders: 5, indexer: "x", cached: true });
      w.files[`QXZV-${1_500 + n}.mp4`] = video(n);
      const lookedUp = javs(1_000 + n);
      first ??= { released: javs(n), file: javs(500 + n), lookedUp };
      // The one that finds the key rejected is told to try again.
      await handle({ method: "POST", path: STASH_GRAPHQL, headers: VIEWER, body: JSON.stringify({ operationName: "FindScenes", query: LIST, variables: { filter: { page: 1, per_page: COVERS, q: lookedUp } } }) }, w.h);
    }
    await work(() => Date.now() >= next);
  }
  return first!;
}

/** Ether holds 40 Scenes whose pictures are not fetched, the index's walk is under way, and then JAVStash takes the key no longer. */
async function rejectedMidway() {
  const w = install();
  const scenes = Array.from({ length: COVERS }, (_, i) => ({ ...title(i + 1), id: javs(i + 1) }));
  await writeScenes(w.h, scenes, { filters: await readFilters(w.h) });
  // Else they leave Ether at the next removal.
  await noteLookedUp(w.h, scenes.map((s) => s.id), T0);
  const shown = (await stashGraphQL(w, "FindScenes", LIST, { filter: { page: 1, per_page: COVERS, sort: "date", direction: "DESC" } })).findScenes as { scenes: { paths: { screenshot: string } }[] };
  const links = shown.scenes.map((s) => s.paths.screenshot);
  assert.equal(links.length, COVERS);
  await worker(w)(() => w.site.db.askedByDate.length === 2);
  assert.ok((await rows(w)) < TITLES, "the walk is under way");
  w.takes = null;
  w.asked.length = 0;
  return { w, links };
}
const rows = async (w: Install) => (await sceneIndex(w.h).status()).rows.javstash ?? 0;
const failure = (caught: unknown) => (caught instanceof StashDBError ? caught.failure : assert.fail(String(caught)));

/** All that asks JAVStash has gone on: the walk, the covers, New releases, the folder scan and what is looked up. */
async function allGoesOn(w: Install, links: string[]): Promise<void> {
  const { released, file, lookedUp } = await goOn(w, 2 * 60 * MINUTE, links);
  assert.equal(await rows(w), TITLES);
  assert.deepEqual((await Promise.all(links.map((link) => shows(w, link)))).filter((shown) => !shown), []);
  const held = w.h.storedItems(KIND).map((i) => i.id);
  assert.deepEqual([released, file, lookedUp].filter((id) => !held.includes(id)), []);
}

describe("a key JAVStash rejects", () => {
  it("costs a few requests in three days of all that asks, and all goes on once a test of it is accepted", withClock(T0, async () => {
    const { w, links } = await rejectedMidway();
    await goOn(w, 3 * DAY, links);
    assert.ok(w.asked.length <= 5, `${w.asked.length} requests`);
    assert.equal((await post(w, JAVSTASH_TEST_ROUTE)).ok, false);
    const [asked, pictures] = [w.asked.length, w.pictures];
    w.takes = FakeJavStash.KEY;
    await goOn(w, 60 * MINUTE, links);
    assert.deepEqual([w.asked.length, w.pictures], [asked, pictures], "nobody asks before the day is over");
    assert.equal((await post(w, JAVSTASH_TEST_ROUTE)).ok, true);
    await allGoesOn(w, links);
  }));

  it("keeps no other key from being asked with", withClock(T0, async () => {
    const { w, links } = await rejectedMidway();
    await goOn(w, 60 * MINUTE, links);
    w.takes = OTHER_KEY;
    w.h.secrets.set(JAVSTASH_KEY_SECRET, OTHER_KEY);
    await allGoesOn(w, links);
  }));

  it("is said on the Status page and by health, with what to do, until it is accepted", withClock(T0, async () => {
    const { w } = await rejectedMidway();
    const says = /JAVStash rejected the API key; correct it on JAVStash's card on Ether's Integrations page, or press Test connection there to ask again/;
    const status = async () => (await statusPage(w.h, Date.now())).data;
    assert.doesNotMatch(await get(w, "/ether/health"), says);
    assert.equal((await post(w, JAVSTASH_TEST_ROUTE)).ok, false);
    assert.match(await get(w, "/ether/health"), says);
    assert.match((await status()).attention.find((r) => r.key === "javstash-key-rejected")?.value ?? "", says);
    assert.match((await status()).catalogue.find((r) => r.key === "index")?.value ?? "", says);
    w.takes = FakeJavStash.KEY;
    await post(w, JAVSTASH_TEST_ROUTE);
    assert.doesNotMatch(JSON.stringify(await status()) + (await get(w, "/ether/health")), says);
  }));

  const forms: [string, HostFetchResponse][] = [
    ["a 401", { status: 401, headers: {}, body: "Unauthorized" }],
    ["an error in its answer", { status: 200, headers: {}, body: JSON.stringify({ errors: [{ message: "not authorized" }], data: null }) }],
    ["no user of the key", { status: 200, headers: {}, body: JSON.stringify({ data: { version: { version: "v0.10.3" }, me: null } }) }],
  ];
  for (const [form, refusal] of forms) {
    it(`is known by ${form}: whoever asks next is refused, its pictures too, and only a test is sent`, withClock(T0, async () => {
      const w = install();
      w.takes = null;
      w.refusal = refusal;
      assert.equal(failure(await javStashNow(w.h, FakeJavStash.KEY).scenesByUpdated(1, 25).catch((e: unknown) => e)), "key_rejected");
      assert.equal(failure(await javStashFor(w.h, FakeJavStash.KEY).scenesByUpdated(1, 25).catch((e: unknown) => e)), "key_rejected");
      assert.deepEqual((await javStashPictures(w.h, FakeJavStash.KEY)([uuid(1), uuid(2)])).map(failure), ["key_rejected", "key_rejected"]);
      assert.deepEqual([w.asked.length, w.pictures], [1, 0]);
      assert.equal((await post(w, JAVSTASH_TEST_ROUTE)).ok, false);
      assert.equal(w.asked.length, 2);
    }));
  }

  it("is not one whose pictures alone are refused", withClock(T0, async () => {
    const w = install();
    w.site.picture = () => ({ status: 401, bodyBase64: "" });
    await javStashPictures(w.h, FakeJavStash.KEY, { waitedOn: true })([uuid(1)]);
    assert.equal(w.pictures, 1);
    await javStashNow(w.h, FakeJavStash.KEY).scenesByUpdated(1, 25);
  }));
});
