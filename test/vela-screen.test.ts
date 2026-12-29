// All Scenes, the plugin's own screen in Vela (`src/vela/screen.ts`, `screens/scenes.json`): its two sources as Ether asks
// them, a POST for a Viewer with 4 s to answer, and an install whose Scene index has every Scene and Ether none.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { HostFetchRequest, KindBrowseQuery, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { listsMade, thePornDBIndexFilled } from "../src/testing/work.ts";

const T0 = Date.parse("2026-12-26T10:00:00Z");
const DAY = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Told apart by their ends, as StashDB's are. */
const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const n3 = (n: number) => String(n).padStart(3, "0");
const many = <T>(count: number, make: (n: number) => T, from = 1): T[] => Array.from({ length: count }, (_, i) => make(from + i));
const titles = (count: number, from = 1) => many(count, (n) => `Harbour ${n3(n)}`, from);

const tag = (n: number, name: string) => ({ id: uuid(n), name });
const credit = (n: number, name: string, birth_date = "1990-01-01") => ({ as: null, performer: { id: uuid(n), name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date } }) as unknown as StashScene["performers"][number];
const HARBOUR = { id: uuid(9001), name: "Harbour Pictures", parent: null } as unknown as StashScene["studio"];
const QUAY = { id: uuid(9002), name: "Quay Films", parent: null } as unknown as StashScene["studio"];
/** StashDB's Scene `n`, released 100 + n days ago. */
const scene = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - (100 + n) * DAY), id: uuid(n), title: `Harbour ${n3(n)}`, release_date: dayOf(T0 - (100 + n) * DAY), duration: 600 + n, tags: [], performers: [], studio: HARBOUR, ...over,
});

interface Value {
  items: { $item: { kind: string; id: string } }[];
  shows?: { $item: { kind: string; id: string } }[];
  count?: string;
  next?: string;
}
interface Choices {
  sorts: { id: string }[];
  kinds: { id: string }[];
  rows: { id: string; name: string; count: string }[];
}

async function install(scenes: StashScene[], settings: Record<string, unknown> = {}) {
  const db = new FakeStashDB();
  db.scenes = scenes;
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 0, ...settings }) };
  const w = {
    h, db, down: false, sent: 0,
    /** Milliseconds each Scene of an answer takes to come. */
    slow: 0,
    /** The Viewer's Rules, or their having no access to the library: what Ether leaves them. */
    rule: undefined as ((item: KindItemInput) => boolean) | undefined,
    held: () => h.storedItems(KIND).map((i) => i.title).sort(),
  };
  h.kinds.browse = (kind, q) => Object.assign(etherBrowse(h.storedItems(kind)), { rule: w.rule }).browse(kind, q as KindBrowseQuery);
  const wire = stashdbFetch(db);
  (h as unknown as { http: unknown }).http = httpOf(async (request: HostFetchRequest) => {
    w.sent += 1;
    if (w.down) throw new Error("connection refused");
    const reply = await wire(request);
    const ms = w.slow * Object.keys((JSON.parse(reply.body) as { data?: object }).data ?? {}).length;
    mock.timers.setTime(Date.now() + Math.min(ms, request.timeoutMs ?? Infinity));
    if (ms > (request.timeoutMs ?? Infinity)) throw new Error("context deadline exceeded");
    return reply;
  });
  await sceneIndex(h).put("stashdb", scenes);
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), cursor: null, tail: [], walked: 1, total: 1, caughtUp: true } }));
  await thePornDBIndexFilled(h);
  return w;
}
type Install = Awaited<ReturnType<typeof install>>;

/** A source asked as Ether does (`CallScreen`, internal/app/plugin_screens.go, v0.4.2). */
async function ask<T>(w: Install, route: string, args: Record<string, string> = {}, headers: Record<string, string> = { "X-Ether-Viewer": "12" }) {
  const began = Date.now();
  const reply = await handle({ method: "POST", path: `/ether/v1/screens/scenes/sources/${route}`, headers: { ...headers, "X-Ether-Deadline": new Date(began + 4_000).toISOString() }, body: JSON.stringify({ args }) }, w.h);
  const body = reply.body as unknown as { value: T; maxAgeSec: number; error?: { code: string } };
  return { status: reply.status, body, value: body.value, took: Date.now() - began };
}
const titlesOf = (w: Install, value: Value) => value.items.map(({ $item }) => w.h.storedItems(KIND).find((i) => i.id === $item.id)?.title);
const first = async (w: Install, args: Record<string, string> = {}) => {
  const { value, status } = await ask<Value>(w, "scenes", args);
  assert.equal(status, 200);
  return { value, titles: titlesOf(w, value) };
};
/** The list as someone who scrolls to its end sees it: every page until there is no cursor, none of which comes twice. */
async function whole(w: Install, args: Record<string, string> = {}, most = 60) {
  const shown: (string | undefined)[] = [];
  const cursors = new Set<string>();
  for (let after = "", asks = 1; ; asks++) {
    const { value, status, took } = await ask<Value>(w, "scenes", { ...args, after });
    assert.equal(status, 200);
    assert.ok(took < 4_000, `an answer after ${took} ms`);
    shown.push(...titlesOf(w, value));
    if (!value.next) return { shown, asks };
    assert.ok(!cursors.has(value.next) && asks < most, `asked again with ${value.next}`);
    assert.ok(value.next.length <= 100, "the cursor fits the screen's param");
    cursors.add((after = value.next));
  }
}

describe("All Scenes in Vela", () => {
  it("lists every Scene of the index, those Ether does not hold too, a page at a time", withClock(T0, async () => {
    const w = await install(many(30, (n) => scene(n)));
    const { value, titles: page } = await first(w);
    assert.deepEqual([page, value.count, value.shows], [titles(12), "30", [value.items[0]]]);
    const { value: second } = await ask<Value>(w, "scenes", { after: value.next! });
    assert.deepEqual([second.count, second.shows], [undefined, undefined], "Vela keeps the first answer's");
    assert.deepEqual((await whole(w)).shown, titles(30));
  }));

  it("is in the order asked for", withClock(T0, async () => {
    const w = await install([scene(1, { title: "Wharf", duration: 900 }), scene(2, { title: "Anchor", duration: 300 }), scene(3, { title: "Mooring", duration: 1_800 })]);
    const inOrder = async (sort: string) => (await first(w, { sort })).titles;
    assert.deepEqual(await inOrder("date"), ["Wharf", "Anchor", "Mooring"]);
    assert.deepEqual(await inOrder("title"), ["Anchor", "Mooring", "Wharf"]);
    assert.deepEqual(await inOrder("duration"), ["Mooring", "Wharf", "Anchor"]);
    assert.equal((await inOrder("trending")).length, 3);
  }));

  it("searches as a Stash app does, and is narrowed by a Studio, a Performer or a Tag", withClock(T0, async () => {
    const w = await install([scene(1), scene(2, { studio: QUAY }), scene(3, { performers: [credit(5001, "Wren Alder")] }), scene(4, { tags: [tag(7001, "Outdoor")], studio: QUAY })]);
    const listed = async (args: Record<string, string>) => (await whole(w, args)).shown;
    assert.deepEqual(await listed({ q: "quay films" }), titles(1, 2).concat(titles(1, 4)), "a Studio, not words of a title");
    assert.deepEqual(await listed({ by: `studio:${uuid(9002)}` }), ["Harbour 002", "Harbour 004"]);
    assert.deepEqual(await listed({ by: `performer:${uuid(5001)}` }), ["Harbour 003"]);
    assert.deepEqual(await listed({ by: `tag:${uuid(7001)}` }), ["Harbour 004"]);
    assert.deepEqual(await listed({ by: `studio:${uuid(9002)}`, q: "004" }), ["Harbour 004"]);
    assert.equal((await listed({ by: "other:1" })).length, 4, "anything else narrows nothing");
    const none = await ask<Value>(w, "scenes", { q: "nobody at all" });
    assert.deepEqual([none.value.items, none.value.count, none.value.next], [[], undefined, undefined]);
  }));

  it("offers the names with most Scenes, those looked for, and the one chosen always", withClock(T0, async () => {
    const w = await install([scene(1), scene(2), scene(3, { studio: QUAY, performers: [credit(5001, "Wren Alder")], tags: [tag(7001, "Outdoor")] })]);
    await listsMade(w.h);
    await first(w);
    const rows = async (args: Record<string, string>) => (await ask<Choices>(w, "choices", args)).value.rows.map(({ name, count }) => `${name} ${count}`);
    assert.deepEqual(await rows({}), ["Harbour Pictures 2", "Quay Films 1"]);
    assert.deepEqual(await rows({ kind: "performer" }), ["Wren Alder 1"]);
    assert.deepEqual(await rows({ kind: "tag" }), ["Outdoor 1"]);
    assert.deepEqual(await rows({ find: "quay" }), ["Quay Films 1"]);
    assert.deepEqual(await rows({ kind: "tag", by: `studio:${uuid(9001)}` }), ["Harbour Pictures 2", "Outdoor 1"]);
  }));

  it("keeps to What to import, and leaves out a Scene with a Performer under 18", withClock(T0, async () => {
    const w = await install([scene(1), scene(2, { duration: 60 }), scene(3, { performers: [credit(5001, "Wren Alder", "2012-01-01")] })], { minMinutes: 5 });
    const { value, titles: page } = await first(w);
    assert.deepEqual([page, value.count], [["Harbour 001"], "1"]);
    assert.deepEqual(w.held(), ["Harbour 001"]);
  }));

  it("has the VR Scenes Ether holds, as the library's page has, and brings in no more while they are for VR players alone", withClock(T0, async () => {
    const vr = { tags: [tag(7002, "Virtual Reality")] };
    const settings: Record<string, unknown> = { vrOnly: false };
    const w = await install([scene(1), scene(2, vr)], settings);
    await first(w);
    (w.db.scenes as StashScene[]).push(scene(3, vr));
    await sceneIndex(w.h).put("stashdb", [scene(3, vr)]);
    settings.vrOnly = true;
    assert.deepEqual((await whole(w)).shown, ["Harbour 001", "Harbour 002"]);
    settings.vrOnly = false;
    assert.deepEqual((await whole(w)).shown, titles(3));
  }));
});

describe("All Scenes while a source is slow", () => {
  it("answers in time with the Scenes that came, and goes on with the rest of the page", withClock(T0, async () => {
    const w = await install(many(15, (n) => scene(n)));
    await first(w, { q: "015" });
    w.slow = 600;
    const { shown, asks } = await whole(w);
    assert.deepEqual([...shown].sort(), titles(15), "each once");
    assert.ok(asks > 4, `in ${asks} parts`);
  }));

  it("fails, to be tried again, while Ether holds none and none came", withClock(T0, async () => {
    const w = await install(many(15, (n) => scene(n)));
    w.slow = 600;
    assert.equal((await ask<Value>(w, "scenes")).status, 502);
    await runBackgroundWork(w, 60);
    assert.deepEqual((await first(w)).titles, titles(12), "Background work brought them");
  }));

  it("leaves the pages after to Background work", withClock(T0, async () => {
    const w = await install(many(60, (n) => scene(n)));
    await first(w);
    await runBackgroundWork(w, 60);
    assert.deepEqual(w.held(), titles(48));
  }));

  it("shows what is held while the source is down, and fails when that is nothing", withClock(T0, async () => {
    const w = await install(many(30, (n) => scene(n)));
    const { value } = await first(w);
    w.down = true;
    assert.deepEqual((await first(w)).titles, titles(12));
    let last = await ask<Value>(w, "scenes", { after: value.next! });
    for (let asks = 0; last.status === 200 && asks < 10; asks++) last = await ask<Value>(w, "scenes", { after: last.value.next! });
    assert.deepEqual([last.status, last.body.error?.code], [502, "not_answered"], "which does not count against the plugin's health");
  }));
});

describe("All Scenes and who asks", () => {
  it("gives nothing away to a Viewer whom Ether shows no Scene, whatever they look for", withClock(T0, async () => {
    const w = await install([scene(1), scene(2, { studio: QUAY })]);
    await listsMade(w.h);
    await first(w);
    w.rule = () => false;
    const { sent } = w;
    for (const args of [{}, { q: "harbour" }, { q: "nobody at all" }, { by: `studio:${uuid(9002)}` }, { after: "2" }] as Record<string, string>[]) assert.deepEqual((await ask<Value>(w, "scenes", args)).value, { items: [], shows: [] });
    for (const args of [{}, { find: "quay" }, { by: `studio:${uuid(9002)}` }] as Record<string, string>[]) assert.deepEqual((await ask<Choices>(w, "choices", args)).value, { sorts: [], kinds: [], rows: [] });
    assert.equal(w.sent, sent, "nothing is asked for them");
  }));

  it("shows none a Rule hides, and no count then", withClock(T0, async () => {
    const w = await install(many(30, (n) => scene(n)));
    w.rule = (item) => item.title !== "Harbour 003";
    await whole(w);
    const { value, titles: page } = await first(w);
    assert.deepEqual([page, value.count], [titles(12).filter((t) => t !== "Harbour 003"), undefined]);
    assert.equal((await whole(w)).shown.length, 29);
  }));

  it("names a Scene the Viewer may see with a list that finds none, by which Vela tells whether it shows the library", withClock(T0, async () => {
    const w = await install([scene(1)]);
    await first(w);
    const { value } = await first(w, { q: "nobody at all" });
    assert.deepEqual([value.items, value.shows?.length], [[], 1]);
  }));

  it("answers a Viewer alone, and only its own sources", withClock(T0, async () => {
    const w = await install([scene(1)]);
    assert.equal((await ask(w, "scenes", {}, {})).status, 403);
    assert.equal((await ask(w, "other")).status, 404);
  }));

  it("is off until the Owner turns it on", () => {
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8")) as { ether: { contributes: { screens: { id: string; default?: boolean; contentRating: string; libraryKind?: string }[] } } };
    const [screen] = manifest.ether.contributes.screens;
    assert.deepEqual([screen!.default, screen!.contentRating, screen!.libraryKind], [false, "XXX", undefined]);
  });
});

describe("Scenes All Scenes brought", () => {
  it("leave by the Rolling window, unless a Viewer touched them", withClock(T0, async () => {
    const w = await install(many(5, (n) => scene(n)), { keepUntouchedDays: 10 });
    await first(w);
    await stashGraphQL(w, "SceneAddPlay", "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", { id: uuid(2) });
    const daysOn = async (n: number) => (mock.timers.setTime(Date.now() + n * DAY), runBackgroundWork(w, 400));
    await daysOn(5);
    assert.deepEqual(w.held(), titles(5), "looked up within the window");
    await daysOn(6);
    await daysOn(1);
    assert.deepEqual(w.held(), ["Harbour 002"]);
  }));
});
