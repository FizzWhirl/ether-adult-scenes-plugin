// A list shows Scenes Ether does not hold and writes none of them while somebody waits (`src/lookups/listed-scenes.ts`): each is
// held once it is opened, or its picture or file is asked for, or Background work has kept it. What no list may show is out all the
// same: a Performer under 18, a Tag that says so, VR Scenes while they are for VR players, a source whose key is gone, and what a Rule hides.
// Driven as StashFlow and Kodi do, StashDB and JAVStash answering over the host's HTTP.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { markedHeld } from "../src/catalogue/index-held.ts";
import { indexStep } from "../src/catalogue/index-task.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { upsertScenes } from "../src/catalogue/scene-writes.ts";
import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import type { HostFetchRequest, KindItemInput } from "../src/host.ts";
import { ENABLED_SETTING } from "../src/catalogue/integration.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { stashRoute } from "../src/stash/routes.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { javStashInstall, theirs } from "../src/testing/javstash-install.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

const T0 = Date.parse("2027-01-01T10:00:00Z");
const DAY = 86_400_000;
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const LOGO = "https://stashdb.org/images/aaaaaaaa-0000-4000-8000-000000000001";
const HARBOUR = { id: uuid(9001), name: "Harbour Pictures", parent: null, images: [{ url: LOGO, width: 600 }] };
const born = (date: string | null) => [{ as: null, performer: { id: uuid(9100), name: "Wren Alder", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: date } }] as unknown as StashScene["performers"];
const SEVENTEEN = "2009-06-01";

/** StashDB's Scene `n`, `n` days before T0. */
const scene = (n: number, over: Partial<StashScene> = {}): StashScene =>
  ({ ...FakeStashDB.scene(n, T0 - n * DAY), id: uuid(n), title: `Harbour ${n}`, release_date: dayOf(T0 - n * DAY), duration: 1800, tags: [], performers: born(null), studio: HARBOUR, ...over }) as StashScene;
const many = (n: number) => Array.from({ length: n }, (_, i) => scene(i + 1));
const upTo = (n: number, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => from + i);
const number = (id: string) => Number(id.slice(-12));

/** An install whose index has StashDB's Scenes and whose Ether holds one of a year ago, which no list below comes to. `walking`: StashDB's walk is not over. */
async function install(scenes: StashScene[], { walking = false, settings = {} }: { walking?: boolean; settings?: Record<string, unknown> } = {}) {
  const db = new FakeStashDB();
  const old = scene(365);
  db.scenes = [...scenes, old];
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  const set: Record<string, unknown> = { recentDays: 0, prepareAhead: false, ...settings };
  (h as unknown as { settings: unknown }).settings = { get: () => set };
  const wire = stashdbFetch(db);
  const w = {
    h, db, set, old,
    /** What StashDB was asked for: each request's name. */
    sent: [] as string[],
    rule: undefined as ((item: KindItemInput) => boolean) | undefined,
    held: () => h.storedItems(KIND).map((i) => number(i.id)).filter((n) => n !== 365).sort((a, b) => a - b),
  };
  (h as unknown as { http: unknown }).http = httpOf((request: HostFetchRequest) => {
    w.sent.push(/query (\w+)/.exec(request.body ?? "")?.[1] ?? request.url);
    return wire(request);
  });
  (h.kinds as { browse?: unknown }).browse = (kind: string, q: never) => {
    const ether = etherBrowse(h.storedItems(KIND));
    if (w.rule) ether.rule = w.rule;
    return ether.browse(kind, q);
  };
  await sceneIndex(h).put("stashdb", db.scenes);
  await upsertScenes(h, [sceneToItem(old, false)]);
  const cursor = walking ? { page: 2, before: db.scenes.at(-1)!.release_date } : null;
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor, tail: [], walked: db.scenes.length, total: db.scenes.length, caughtUp: !walking } }));
  return w;
}
type Install = Awaited<ReturnType<typeof install>>;

const FIELDS = "query NAME($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title studio { image_path } } } }";
type Found = { count: number; scenes: { id: string; studio: { image_path: string | null } | null }[] };
const found = async (w: Install, filter: Record<string, unknown> = {}, scene_filter: Record<string, unknown> = {}, name = "FindScenes") =>
  (await stashGraphQL(w, name, FIELDS.replace("NAME", name), { filter: { page: 1, per_page: 40, sort: "date", direction: "DESC", ...filter }, scene_filter })).findScenes as Found;
const list = async (...asked: Parameters<typeof found>) => (await found(...asked)).scenes.map((s) => number(s.id));
const opened = async (w: Install, id: string) => ((await stashGraphQL(w, "FindScene", "query FindScene($id: ID!) { findScene(id: $id) { id title } }", { id })).findScene as { id: string } | null) !== null;
const streams = async (w: Install, id: string) => ((await stashGraphQL(w, "SceneStreams", "query SceneStreams($id: ID!) { findScene(id: $id) { id sceneStreams { url } } }", { id })).findScene as { id: string } | null) !== null;
const route = (path: string, query: Record<string, string> = {}, headers: Record<string, string> = {}) => async (w: Install, id: string) =>
  // 503: a Scene to be searched for first, whose player then asks itself.
  [200, 503].includes((await stashRoute(w.h, { method: "GET", path: `/scene/${id}/${path}`, headers, query } as never)).status!);
/** The ways an app asks for a Scene a list showed it. */
const WAYS: [string, (w: Install, id: string) => Promise<boolean>][] = [
  ["its page", opened],
  ["its streams", streams],
  // Ether itself gives no file of a Scene it does not hold (`playback/play-reply.ts`).
  ["its file, by StashFlow's player", async (w, id) => (await route("stream.video", {}, { "user-agent": "libmpv", range: "bytes=0-", "x-ether-viewer": "12" })(w, id)) && w.held().includes(number(id))],
  ["its file, by another app", async (w, id) => (await route("stream", {}, { "user-agent": "Lavf/60.3.100", "x-ether-viewer": "12" })(w, id)) && w.held().includes(number(id))],
  ["the end of its file first", async (w, id) => (await route("stream", {}, { "user-agent": "Dart/3.11 (dart:io)", range: "bytes=-131072", "x-ether-viewer": "12" })(w, id)) && w.held().includes(number(id))],
];
const byId = (w: Install) => w.sent.filter((name) => name === "ScenesById").length;

for (const [app, name] of [["StashFlow", "FindScenes"], ["Kodi", "findScenes"]] as const)
  describe(`a list in ${app}`, () => {
    it("shows the Scenes Ether does not hold, and writes none", withClock(T0, async () => {
      const w = await install(many(60));
      assert.deepEqual(await list(w, {}, {}, name), upTo(40));
      assert.deepEqual([w.held(), byId(w)], [[], 1]);
      assert.deepEqual(await list(w, {}, {}, name), upTo(40), "again");
      restartInstanceForTest(w.h);
      assert.deepEqual(await list(w, { sort: "title" }, {}, name).then((ids) => ids.length), 40);
      assert.deepEqual(await list(w, {}, {}, name), upTo(40), "on another instance");
      assert.ok(byId(w) <= 2, "none is asked for twice");
    }));
  });

describe("a Scene a list showed", () => {
  for (const [what, ask] of WAYS)
    it(`is held once an app asks for ${what}, and its source is not asked again`, withClock(T0, async () => {
      const w = await install(many(60));
      await list(w);
      restartInstanceForTest(w.h);
      w.sent.length = 0;
      assert.equal(await ask(w, uuid(7)), true);
      assert.deepEqual([w.held(), byId(w)], [[7], 0]);
    }));

  it("is kept by Background work, as the list was given it, but for a random list's", withClock(T0, async () => {
    for (const sort of ["date", "random_7", "random"]) {
      const w = await install(many(60));
      const shown = await list(w, { sort, per_page: 24 });
      assert.ok(shown.length >= 12);
      const asked = byId(w);
      await runBackgroundWork(w, 60);
      assert.deepEqual(w.held(), sort === "date" ? upTo(24) : [], sort);
      assert.equal(byId(w), asked, sort);
    }
  }));

  it("is in the index as held a moment after it was written, and is not fetched or written again before", withClock(T0, async () => {
    const w = await install(many(60));
    await list(w);
    await opened(w, uuid(7));
    assert.equal((await markedHeld(w.h, [uuid(7)])).size, 0);
    const asked = byId(w);
    const upsert = w.h.kinds!.upsert.bind(w.h.kinds);
    let writes = 0;
    (w.h.kinds as { upsert: unknown }).upsert = (kind: string, items: KindItemInput[]) => ((writes += items.length), upsert(kind, items));
    await list(w);
    await opened(w, uuid(7));
    assert.deepEqual([byId(w), writes], [asked, 0]);
    mock.timers.setTime(Date.now() + 60_000);
    await indexStep(w.h, Date.now());
    assert.equal((await markedHeld(w.h, [uuid(7)])).size, 1);
  }));
});

describe("a Viewer with a Rule", () => {
  const odd = (i: KindItemInput) => number(i.id) % 2 === 1;
  // Of a file Ether asks itself whether the Viewer may see its Scene.
  const SEEN = WAYS.slice(0, 2);

  it("is shown no Scene it hides: each is written first, and read as that Viewer", withClock(T0, async () => {
    const w = await install(many(60));
    // Ether holds one it hides.
    await upsertScenes(w.h, [sceneToItem(scene(2), false)]);
    w.rule = odd;
    assert.deepEqual(await list(w, { per_page: 20 }), upTo(39).filter((n) => n % 2));
    assert.deepEqual(w.held().slice(0, 20), upTo(20));
    for (const [what, ask] of SEEN) assert.deepEqual([await ask(w, uuid(4)), await ask(w, uuid(50))], [false, false], what);
  }));

  it("that shows Available Scenes alone is shown no other, though all Ether holds are Available", withClock(T0, async () => {
    const w = await install(many(60));
    await upsertScenes(w.h, [w.old, scene(3)].map((s) => sceneToItem(s, true)));
    w.rule = (i) => i.fields?.availability === "yes";
    assert.deepEqual(await list(w, { per_page: 20 }), [3, 365]);
  }));

  it("that hides none of what Ether holds yet opens none it hides, and is shown none from then on", withClock(T0, async () => {
    for (const [what, ask] of SEEN) {
      const w = await install(many(60));
      w.rule = odd;
      await list(w, { per_page: 20 });
      assert.equal(await ask(w, uuid(4)), false, what);
      assert.ok((await list(w, { per_page: 20 })).every((n) => n % 2), what);
    }
  }));
});

describe("what no list may show, of Scenes Ether does not hold", () => {
  const isOut = async (w: Install, n: number, what: string) => {
    for (const filter of [{}, { sort: "title" }, { sort: "random_7" }, { q: `Harbour ${n}` }, { q: uuid(n) }]) assert.ok(!(await list(w, filter)).includes(n), `${what}: ${JSON.stringify(filter)}`);
    for (const [way, ask] of [...WAYS, ["its picture", route("screenshot", { i: "1" })] as const]) assert.equal(await ask(w, uuid(n)), false, `${what}: ${way}`);
    assert.ok(!w.held().includes(n), what);
    await runBackgroundWork(w, 60);
    assert.ok(!w.held().includes(n), `${what}: nor does Background work keep it`);
  };

  it("is out once it is said of one a list showed: of itself, or of its copy on another source", withClock(T0, async () => {
    const theirAge = { performers: born(SEVENTEEN) };
    const theirTag = { tags: [{ id: uuid(8000), name: "Loli" }] };
    for (const [what, more] of [["a Performer under 18", theirAge], ["a Tag", theirTag]] as const) {
      for (const source of ["stashdb", "javstash"] as const) {
        const coded = many(30).map((s) => ({ ...s, code: `HARB-${100 + number(s.id)}` }));
        const w = await install(coded);
        assert.ok((await list(w)).includes(7));
        const said = { ...coded[6]!, ...more };
        if (source === "stashdb") w.db.scenes = w.db.scenes.map((s) => (s.id === said.id ? said : s));
        await sceneIndex(w.h).put(source, [source === "stashdb" ? said : { ...said, id: `javs-${uuid(207)}` }]);
        await isOut(w, 7, `${what}, ${source}`);
      }
    }
  }));

  it("is out where its source says it as the list fetches it, which the index did not know", withClock(T0, async () => {
    for (const more of [{ performers: born(SEVENTEEN) }, { tags: [{ id: uuid(8000), name: "shota" }] }]) {
      const w = await install(many(30));
      w.db.scenes = w.db.scenes.map((s) => (s.id === uuid(7) ? { ...s, ...more } : s));
      assert.deepEqual(await list(w, { per_page: 20 }), upTo(21).filter((n) => n !== 7));
      await isOut(w, 7, Object.keys(more)[0]!);
    }
  }));

  it("is not on the next page of a scroll begun before, nor on a page gone on with", withClock(T0, async () => {
    const w = await install(many(60));
    await list(w, { per_page: 20 });
    await list(w, { per_page: 20, page: 2, sort: "title" });
    await sceneIndex(w.h).put("stashdb", [scene(27, { performers: born(SEVENTEEN) })]);
    assert.ok(!(await list(w, { per_page: 20, page: 2 })).includes(27));
    assert.ok(!(await list(w, { per_page: 20, page: 2, sort: "title" })).includes(27));
  }));

  it("is StashDB's while its key is gone or its card off, and all of it once it is back", withClock(T0, async () => {
    for (const way of ["key", "card"]) {
      const w = await install(many(30));
      assert.ok((await list(w)).includes(7));
      if (way === "key") w.h.secrets.delete(API_KEY_SECRET);
      else w.set[ENABLED_SETTING] = false;
      assert.ok(!(await list(w)).includes(7), way);
      for (const [what, ask] of WAYS) assert.equal(await ask(w, uuid(7)), false, `${way}: ${what}`);
      await runBackgroundWork(w, 60);
      assert.deepEqual(w.held(), [], way);
      if (way === "key") w.h.secrets.set(API_KEY_SECRET, "key");
      else w.set[ENABLED_SETTING] = true;
      assert.ok((await list(w)).includes(7), `${way}: back`);
    }
  }));

  it("is VR Scenes while they are for VR players alone", withClock(T0, async () => {
    const vr = { tags: [{ id: uuid(8001), name: "Virtual Reality" }] };
    const w = await install([...many(6), scene(7, vr)], { settings: { vrOnly: false } });
    assert.ok((await list(w)).includes(7));
    w.set.vrOnly = true;
    for (const filter of [{}, { sort: "title" }, { sort: "random_7" }, { q: "Harbour 7" }]) assert.ok(!(await list(w, filter)).includes(7), JSON.stringify(filter));
  }));
});

describe("what keeps nobody waiting", () => {
  it("is a random strip of a Scene's page: half as many Scenes as StashFlow asks for, with the count of all, and each once in the list it opens", withClock(T0, async () => {
    const w = await install(many(60));
    const asks = (page: number, per_page: number, sort: string) => found(w, { page, per_page, sort });
    const strip = await asks(1, 24, "random_7");
    assert.equal(strip.scenes.length, 12);
    assert.equal(strip.count, 61);
    const after = [...(await asks(2, 24, "random_7")).scenes, ...(await asks(3, 24, "random_7")).scenes];
    assert.equal(new Set([...strip.scenes, ...after].map((s) => s.id)).size, 12 + after.length);
    assert.equal(after.length, 48);
    assert.equal((await asks(1, 24, "date")).scenes.length, 24);
  }));

  it("is a strip whose turn comes late after its page was opened: of the Scenes at hand, no source asked", withClock(T0, async () => {
    const w = await install(many(60));
    for (const n of [5, 6]) assert.equal(await opened(w, uuid(n)), true);
    const strip = async (sort: string) => {
      w.sent.length = 0;
      const { scenes, count } = await found(w, { per_page: 24, sort });
      return { shown: scenes.map((s) => number(s.id)).sort((a, b) => a - b), count, asked: w.sent.includes("ScenesById") };
    };
    mock.timers.setTime(Date.now() + 2_000);
    const late = await strip("random_7");
    assert.deepEqual({ ...late, shown: late.shown.filter((n) => n !== 365) }, { shown: [5, 6], count: 61, asked: false });
    mock.timers.setTime(Date.now() + 10_000);
    const later = await strip("random_8");
    assert.deepEqual([later.shown.length, later.asked], [12, true]);
    // A Performer's own page has no video to hurry for.
    await opened(w, uuid(5));
    await stashGraphQL(w, "FindPerformer", "query FindPerformer($id: ID!) { findPerformer(id: $id) { id name } }", { id: uuid(900) });
    mock.timers.setTime(Date.now() + 2_000);
    assert.equal((await strip("random_9")).asked, true);
  }));

  it("is a random strip of Scenes, for which no source is asked what more there is", withClock(T0, async () => {
    const w = await install(many(10), { walking: true });
    const strip = (sort: string) => list(w, { sort, per_page: 24 }, { studios: { value: [HARBOUR.id], modifier: "INCLUDES", depth: 0 } });
    assert.equal((await strip("random_7")).length, 11);
    assert.deepEqual(w.sent.filter((name) => name !== "ScenesById" && name !== "Names"), []);
  }));

  it("is a Studio's logo, known to every instance for a week", withClock(T0, async () => {
    const w = await install(many(10));
    const logos = async () => (await found(w, { per_page: 5 })).scenes.map((s) => s.studio?.image_path ?? "");
    assert.ok((await logos()).every((path) => path.includes("aaaaaaaa-0000-4000-8000-000000000001")));
    await runBackgroundWork(w, 60);
    for (const days of [0, 6]) {
      mock.timers.setTime(Date.now() + days * DAY);
      restartInstanceForTest(w.h);
      w.sent.length = 0;
      assert.ok((await logos()).every((path) => path.includes("aaaaaaaa-0000-4000-8000-000000000001")));
      assert.deepEqual(w.sent, [], `after ${days} days`);
    }
  }));
});

describe("a picture of JAVStash's", () => {
  it("has its Scene held as an app asks for it, but for one left out since, one a Rule hides, and any while the key is gone", withClock(T0, async () => {
    const w = javStashInstall(Array.from({ length: 30 }, (_, i) => theirs(i + 1)));
    await w.work();
    await upsertScenes(w.h, [sceneToItem({ ...theirs(900), id: `javs-${theirs(900).id}` }, false)]);
    const picture = (n: number) => route("screenshot", { v: "1" })(w as never, `javs-${theirs(n).id}`);
    const isHeld = (n: number) => w.held().includes(`javs-${theirs(n).id}`);
    assert.equal((await list(w as never)).length, 31);
    const { length } = w.at;
    assert.deepEqual([await picture(3), isHeld(3), w.at.length], [true, true, length]);
    await sceneIndex(w.h).put("javstash", [{ ...theirs(4), id: `javs-${theirs(4).id}`, performers: born("2026-01-01") }]);
    assert.deepEqual([await picture(4), isHeld(4)], [false, false]);
    w.h.secrets.delete(JAVSTASH_KEY_SECRET);
    assert.deepEqual([await picture(5), isHeld(5), await picture(3)], [false, false, true]);
    w.h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
    (w.h.kinds as { browse?: unknown }).browse = (kind: string, q: never) => {
      const ether = etherBrowse(w.h.storedItems(KIND));
      ether.rule = (i) => i.id !== `javs-${theirs(6).id}`;
      return ether.browse(kind, q);
    };
    assert.deepEqual([await picture(6), await picture(7)], [false, true]);
  }));
});

describe("a picture of JAVStash's in Kodi, which asks for none itself", () => {
  it("is fetched by the list, of a Scene Ether does not hold too, and not again", withClock(T0, async () => {
    const pictures = Array.from({ length: 4 }, (_, i) => theirs(i + 1, { images: [{ id: uuid(700 + i), url: `https://javstash.org/images/${uuid(700 + i)}`, width: 800, height: 538 }] } as never));
    const w = javStashInstall([...pictures, theirs(900)]);
    await w.work();
    await upsertScenes(w.h, [sceneToItem({ ...theirs(900), id: `javs-${theirs(900).id}` }, false)]);
    (w.h as unknown as { frontend: unknown }).frontend = { artURL: async ({ blobRef }: { blobRef: string }) => ({ url: `http://ether/art/${blobRef}` }), streamURL: () => ({ url: "http://ether/play" }) };
    const query = "query findScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title paths { screenshot } } } }";
    const ask = async () => ((await stashGraphQL(w, "findScenes", query, { filter: { page: 1, per_page: 4, sort: "date", direction: "DESC" }, scene_filter: {} })).findScenes as { scenes: { paths: { screenshot: string | null } }[] }).scenes.map((s) => s.paths.screenshot ?? "");
    const first = await ask();
    assert.ok(first.length === 4 && first.every((link) => link.startsWith("http://ether/art/")), JSON.stringify(first));
    const { length } = w.at;
    assert.deepEqual(await ask(), first);
    assert.equal(w.at.length, length);
  }));
});
