// A key JAVStash rejects (`src/javstash/rejected-key.ts`): found out once, whoever asks, and then nothing is sent with it for a day but the
// Owner's own test of it. Driven as Ether drives the plugin: Background work, an app's requests and the Owner's pages, over JAVStash's fake.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { readState } from "../src/catalogue/state.ts";
import { readFilters } from "../src/catalogue/filters.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { writeScenes } from "../src/catalogue/write-scenes.ts";
import type { HostFetchRequest, HostFetchResponse } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { JAVSTASH_KEY_SECRET, JAVSTASH_TEST_ROUTE, javStashFor, javStashNow, javStashPictures } from "../src/javstash/key.ts";
import type { Candidate } from "../src/playback/search.ts";
import { handle } from "../src/plugin.ts";
import { statusPage } from "../src/status/page.ts";
import { readSetup, SETUP_KEY } from "../src/status/setup.ts";
import { noteLookedUp } from "../src/rolling-window/seen.ts";
import { type StashScene, StashDBError } from "../src/stashdb/client.ts";
import type { FakeFile } from "../src/testing/fake-folders.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { STASH_GRAPHQL, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { WORK_JOB } from "../src/work/job.ts";
import { RUN_NOW_JOB } from "../src/work/routes.ts";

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
/** The titles of the days to import, and those of a Favourite maker. */
const RECENT = 2_001;
const FAVOURITE = 1_901;
const MAKER = uuid(900);

/** Title `n`, whose picture only JAVStash has. */
const title = (n: number): StashScene =>
  ({ ...FakeStashDB.scene(n, T0 - n * DAY), id: uuid(n), title: `港の灯り その${n}`, code: `QXZV-${1_000 + n}`, duration: 7200, release_date: n >= RECENT ? "2026-12-10" : "2026-11-20", studio: n >= FAVOURITE && n < RECENT ? { id: MAKER, name: "波止場映像", aliases: [], parent: null } : null, images: [{ url: `https://javstash.org/images/${uuid(10_000 + n)}`, width: 800, height: 538 }] }) as unknown as StashScene;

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

/** Background work until `until`, a call at a time as Ether drives it; or the job a button answered. */
function worker(w: Install, path = WORK_JOB): (until: () => boolean) => Promise<void> {
  let continuation: unknown;
  return async (until) => {
    while (!until()) {
      const reply = (await handle({ method: "POST", path, body: continuation === undefined ? {} : { continuation } }, w.h)).body as unknown as Record<string, unknown>;
      continuation = reply.done === true ? undefined : reply.continuation;
      mock.timers.setTime(Date.now() + Math.max(100, Number(reply.continueInMs ?? MINUTE)));
    }
  };
}

/** Everything that asks JAVStash, for `ms`: Background work (the sync, the histories, the walk), four covers a minute, and each half hour a new Release, a file, both named by a code, and a Scene looked up. Answers the first of each. */
async function goOn(w: Install, ms: number, links: string[]) {
  const end = Date.now() + ms;
  const work = worker(w);
  let first: { released: string; file: string; lookedUp: string } | undefined;
  for (let minute = 0; Date.now() < end; minute++) {
    const next = Date.now() + MINUTE;
    // Four of the 40 at a time: each asks the test for as much as an app's list does.
    for (let i = minute % 10; i < links.length; i += 10) await shows(w, links[i]!);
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

/** Ether holds 40 Scenes whose pictures are not fetched, the index's walk and the first import are under way, a maker was made a Favourite, and then JAVStash takes the key no longer. */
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
  assert.equal((await post(w, "/ether/action/start-import")).ok, true);
  await stashGraphQL(w, "UpdateStudioFavorite", "mutation UpdateStudioFavorite($id: ID!, $favorite: Boolean!) { studioUpdate(input: { id: $id, favorite: $favorite }) { id } }", { id: `javs-${MAKER}`, favorite: true });
  await worker(w, RUN_NOW_JOB)(() => heldFrom(w, RECENT, TITLES) > 0);
  assert.ok((await rows(w)) < TITLES, "the walk is under way");
  assert.ok(heldFrom(w, RECENT, TITLES) <= TITLES - RECENT, "the import is");
  assert.equal(heldFrom(w, FAVOURITE, RECENT - 1), 0, "and the history is to come");
  w.takes = null;
  w.asked.length = 0;
  return { w, links };
}
const rows = async (w: Install) => (await sceneIndex(w.h).status()).rows.javstash ?? 0;
/** How many of titles `from` to `to` Ether holds. */
function heldFrom(w: Install, from: number, to: number): number {
  const held = new Set(w.h.storedItems(KIND).map((i) => i.id));
  return Array.from({ length: to - from + 1 }, (_, i) => javs(from + i)).filter((id) => held.has(id)).length;
}
const importRun = async (w: Install) => (await readState(w.h, "javstash")).run;
const failure = (caught: unknown) => (caught instanceof StashDBError ? caught.failure : assert.fail(String(caught)));

/** All that asks JAVStash has gone on: the import from the page it was at, the Favourite's history, the walk, the covers, New releases, the folder scan and what is looked up. */
async function allGoesOn(w: Install, links: string[]): Promise<void> {
  const days = w.site.db.daysAsked.length;
  const { released, file, lookedUp } = await goOn(w, 2 * 60 * MINUTE, links);
  assert.deepEqual([heldFrom(w, RECENT, TITLES), heldFrom(w, FAVOURITE, RECENT - 1)], [TITLES - RECENT + 1, RECENT - FAVOURITE]);
  assert.ok(!w.site.db.askedByDate.slice(days).some(([page], i) => page === 1 && w.site.db.daysAsked[days + i] !== undefined), "the days are not read from their first page again");
  assert.equal(await rows(w), TITLES);
  assert.deepEqual((await Promise.all(links.map((link) => shows(w, link)))).filter((shown) => !shown), []);
  const held = w.h.storedItems(KIND).map((i) => i.id);
  assert.deepEqual([released, file, lookedUp].filter((id) => !held.includes(id)), []);
}

describe("a key JAVStash rejects", () => {
  it("costs a few requests in three days of all that asks, and all goes on once a test of it is accepted", withClock(T0, async () => {
    const { w, links } = await rejectedMidway();
    const at = (await importRun(w))!;
    await goOn(w, 3 * DAY, links);
    assert.deepEqual([(await importRun(w))?.startedAt, (await importRun(w))?.cursor], [at.startedAt, at.cursor], "the import stays where it was");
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
    assert.match(await get(w, "/ether/health"), /JAVStash rejected/);
    w.h.secrets.set(JAVSTASH_KEY_SECRET, OTHER_KEY);
    assert.doesNotMatch(await get(w, "/ether/health"), /JAVStash rejected/);
    await allGoesOn(w, links);
  }));

  for (const finished of [false, true]) {
    it(`is said in one sentence by Status, health, Test and set-up, until one is accepted, ${finished ? "once set-up is finished" : "during set-up"}`, withClock(T0, async () => {
      const { w } = await rejectedMidway();
      if (finished) await w.h.kv.put(SETUP_KEY, JSON.stringify({ ...(await readSetup(w.h.kv)), finished: T0 }));
      const sentence = "JAVStash rejected the API key; correct it on JAVStash's card on Ether's Integrations page, or press Test connection there to ask again.";
      const status = async () => (await statusPage(w.h, Date.now())).data;
      const said = async () => {
        const { setup, attention } = await status();
        const [onStatus, times] = [(finished ? attention : setup)[0]?.value === sentence, JSON.stringify([finished ? [] : setup, attention]).split(sentence).length - 1];
        return [onStatus, times, (await get(w, "/ether/health")).includes(sentence)];
      };
      assert.deepEqual(await said(), [false, 0, false]);
      assert.equal(((await post(w, "/ether/v1/setup/catalogue")) as unknown as { detail: string }).detail, sentence);
      assert.deepEqual(await said(), [true, 1, true]);
      const test = await post(w, "/ether/test");
      assert.deepEqual([test.ok, test.message], [false, sentence]);
      const row = async (key: string) => (await status()).catalogue.find((r) => r.key === key)?.value ?? "";
      assert.match(await row("index"), /\. JAVStash rejected the API key$/);
      assert.match(await row("javstash-next"), /^Waits for an API key JAVStash accepts/);
      // Nobody asks for two days: it is still rejected.
      mock.timers.setTime(Date.now() + 2 * DAY);
      assert.deepEqual(await said(), [true, 1, true]);
      w.takes = FakeJavStash.KEY;
      await post(w, JAVSTASH_TEST_ROUTE);
      assert.deepEqual(await said(), [false, 0, false]);
      assert.doesNotMatch(JSON.stringify(await status()), /JAVStash (rejected|accepts)/);
    }));
  }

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
