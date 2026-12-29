// All Scenes, the plugin's own screen in Vela (`src/vela/screen.ts`, `screens/scenes.json`): its two sources as Ether asks
// them, a POST for a Viewer with 4 s to answer, and an install whose Scene index has every Scene and Ether none.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";

import { INDEX_FILLING_KEY } from "../src/catalogue/index-filling.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { HostFetchRequest, KindBrowseQuery, KindItemInput } from "../src/host.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import { MOST_A_MINUTE } from "../src/javstash/minute.ts";
import { handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { sentTogether } from "../src/testing/javstash-install.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { javStashIndexFilled, listsMade, thePornDBIndexFilled } from "../src/testing/work.ts";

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

/** `filled`: how many of the Scenes StashDB's walk has put in the index, when it goes on. `javstash`: Scenes of JAVStash's, in the index too. */
async function install(scenes: StashScene[], settings: Record<string, unknown> = {}, { filled, javstash }: { filled?: number; javstash?: StashScene[] } = {}) {
  const db = new FakeStashDB();
  db.scenes = scenes;
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 0, ...settings }) };
  const w = {
    h, db, down: false, sent: 0,
    jav: new FakeJavStash(javstash),
    /** StashDB answers no request that asks for this Scene. */
    failing: undefined as string | undefined,
    /** Milliseconds each Scene of an answer takes to come. */
    slow: 0,
    /** The Viewer's Rules, or their having no access to the library: what Ether leaves them. */
    rule: undefined as ((item: KindItemInput) => boolean) | undefined,
    held: () => h.storedItems(KIND).map((i) => i.title).sort(),
  };
  h.kinds.browse = (kind, q) => Object.assign(etherBrowse(h.storedItems(kind)), { rule: w.rule }).browse(kind, q as KindBrowseQuery);
  const wire = stashdbFetch(db);
  (h as unknown as { http: unknown }).http = sentTogether(httpOf(async (request: HostFetchRequest) => {
    w.sent += 1;
    if (w.jav.owns(request)) return w.jav.fetch(request);
    if (w.down || (w.failing && String(request.body).includes(w.failing))) throw new Error("connection refused");
    const reply = await wire(request);
    const ms = w.slow * Object.keys((JSON.parse(reply.body) as { data?: object }).data ?? {}).length;
    mock.timers.setTime(Date.now() + Math.min(ms, request.timeoutMs ?? Infinity));
    if (ms > (request.timeoutMs ?? Infinity)) throw new Error("context deadline exceeded");
    return reply;
  }));
  await sceneIndex(h).put("stashdb", scenes.slice(0, filled));
  const walk = filled === undefined ? { cursor: null, walked: 1, total: 1, caughtUp: true } : { cursor: "c", walked: filled, total: scenes.length };
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), tail: [], ...walk } }));
  await thePornDBIndexFilled(h);
  if (javstash) {
    h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
    await sceneIndex(h).put("javstash", javstash.map((s) => ({ ...s, id: `javs-${s.id}` })));
    await javStashIndexFilled(h);
  }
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
const titlesOf = (w: Install, value: Value) => value.items.map(({ $item }) => w.h.storedItems(KIND).find((i) => i.id === $item.id)?.title ?? `${$item.id}, not held`);
const first = async (w: Install, args: Record<string, string> = {}) => {
  const { value, status } = await ask<Value>(w, "scenes", args);
  assert.equal(status, 200);
  return { value, titles: titlesOf(w, value) };
};
/** The list as someone who scrolls to its end sees it: every page until there is no cursor, none of which comes twice. */
async function whole(w: Install, args: Record<string, string> = {}, { most = 60, between }: { most?: number; between?: (asks: number) => unknown } = {}) {
  const shown: string[] = [];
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
    await between?.(asks);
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

describe("All Scenes, scrolled to its end", () => {
  const add = async (w: Install, scenes: StashScene[]) => {
    (w.db.scenes as StashScene[]).push(...scenes);
    await sceneIndex(w.h).put("stashdb", scenes);
  };

  it("has the Scenes indexed since it was last scrolled", withClock(T0, async () => {
    const w = await install(many(30, (n) => scene(n)));
    await whole(w);
    await add(w, many(5, (n) => scene(n, { release_date: dayOf(T0 - (100 - n) * DAY) }), 31));
    assert.deepEqual([...(await whole(w)).shown].sort(), titles(35));
  }));

  it("shows each Scene once, in one order, though some are indexed or go meanwhile", withClock(T0, async () => {
    const w = await install([...many(29, (n) => scene(n)), scene(30, { performers: [credit(5001, "Wren Alder")] })]);
    // The index has a Performer without the birth date their source has now.
    Object.assign(w.db.scenes[4]!, { performers: [credit(5002, "Rook Alder", "2012-01-01")] });
    const between = (asks: number) => (asks === 1 ? add(w, many(2, (n) => scene(n, { release_date: dayOf(T0 - DAY) }), 31)) : undefined);
    assert.deepEqual((await whole(w, {}, { between })).shown, titles(30).filter((t) => t !== "Harbour 005"));
  }));

  it("goes on where it was after Vela asked for the first page again, however often", withClock(T0, async () => {
    const w = await install(many(60, (n) => scene(n)));
    const between = async (asks: number) => {
      if (asks !== 3) return;
      for (let n = 0; n < 5; n++) {
        await add(w, [scene(61 + n)]);
        await first(w);
      }
    };
    assert.deepEqual((await whole(w, {}, { between })).shown, titles(60));
  }));

  for (const args of [{ q: "harbour" }, { by: `studio:${uuid(9001)}` }] as Record<string, string>[]) {
    for (const filled of [12, 15, 24]) {
      it(`has what StashDB has while the index is filled up to ${filled} of 45 (${Object.keys(args)[0]})`, withClock(T0, async () => {
        const w = await install(many(45, (n) => scene(n)), {}, { filled });
        const { shown } = await whole(w, args);
        assert.deepEqual([...shown].sort(), titles(45), "each once");
      }));
    }
  }

  it("does not mix its places up with a Stash app's list of the same", withClock(T0, async () => {
    const vr = { tags: [tag(7002, "Virtual Reality")] };
    const settings: Record<string, unknown> = { vrOnly: false };
    const w = await install([scene(1, vr), ...many(29, (n) => scene(n), 2)], settings);
    await whole(w);
    settings.vrOnly = true;
    await whole(w);
    const page = async (n: number) => (await stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { count scenes { title } } }", { filter: { sort: "date", direction: "DESC", page: n, per_page: 12 } })).findScenes as { count: number; scenes: { title: string }[] };
    assert.deepEqual([(await page(2)).scenes[0]?.title, (await page(2)).count], ["Harbour 014", 29]);
  }));
});

describe("All Scenes while a source is slow", () => {
  it("answers in time with the Scenes that came, and goes on with the rest of the page", withClock(T0, async () => {
    const w = await install(many(15, (n) => scene(n)));
    await first(w, { q: "015" });
    w.slow = 600;
    const { shown, asks } = await whole(w);
    assert.deepEqual([...shown].sort(), titles(15), "each once");
    assert.ok(asks > 2, `in ${asks} parts`);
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
    assert.equal(value.count, "30");
    w.down = true;
    assert.deepEqual((await first(w)).titles, titles(12));
    let last = await ask<Value>(w, "scenes", { after: value.next! });
    for (let asks = 0; last.status === 200 && asks < 10; asks++) last = await ask<Value>(w, "scenes", { after: last.value.next! });
    assert.deepEqual([last.status, last.body.error?.code], [502, "not_answered"], "which does not count against the plugin's health");
  }));

  for (const n of [1, 5, 15, 30]) {
    it(`passes over Scene ${n} of 30, which always fails`, withClock(T0, async () => {
      const w = await install([scene(40, { title: "Held" }), ...many(30, (k) => scene(k))]);
      await first(w, { q: "held" });
      w.failing = uuid(n);
      assert.deepEqual([...(await whole(w)).shown].sort(), [...titles(30).filter((t) => t !== `Harbour ${n3(n)}`), "Held"]);
    }));
  }

  /** JAVStash's Scenes among StashDB's: every third. */
  const both = async () => {
    const [ours, theirs] = [many(30, (n) => n).filter((n) => n % 3 !== 0), many(10, (n) => 3 * n)];
    const w = await install(ours.map((n) => scene(n)), {}, { javstash: theirs.map((n) => scene(n)) });
    await first(w);
    return { w, ours: ours.map((n) => `Harbour ${n3(n)}`) };
  };

  it("lists the other sources' Scenes while one is down", withClock(T0, async () => {
    const { w, ours } = await both();
    w.jav.down = true;
    const shown: string[] = [];
    let last = await ask<Value>(w, "scenes");
    for (let asks = 0; last.status === 200 && asks < 40; asks++) {
      shown.push(...titlesOf(w, last.value));
      if (!last.value.next) break;
      last = await ask<Value>(w, "scenes", { after: last.value.next });
    }
    for (const title of ours) assert.ok(shown.includes(title), title);
    assert.equal(last.status, 502, "and then says that some did not come");
  }));

  it("does not end while JAVStash has no room for its Scenes, and has them once it has", withClock(T0, async () => {
    const { w } = await both();
    const { value, titles: page } = await first(w);
    const shown = [...page];
    const at = Date.now();
    for (let n = 0; n < MOST_A_MINUTE; n++) await w.h.kv.put(`javstash/sent/${at}_${n}`, "1");
    let after = value.next!;
    let last = await ask<Value>(w, "scenes", { after });
    for (let asks = 0; last.status === 200 && asks < 40; asks++) {
      shown.push(...titlesOf(w, last.value));
      assert.ok(last.value.next, "it does not end");
      last = await ask<Value>(w, "scenes", { after: (after = last.value.next!) });
    }
    assert.equal(last.status, 502);
    mock.timers.setTime(at + 70_000);
    for (let next: string | undefined = after; next; ) {
      const { titles: page, value }: Awaited<ReturnType<typeof first>> = await first(w, { after: next });
      shown.push(...page);
      next = value.next;
    }
    assert.deepEqual([...shown].sort(), titles(30));
  }));

  it("answers in time after a restart with StashDB hanging, whatever it is narrowed by", withClock(T0, async () => {
    const w = await install([scene(1), scene(2, { tags: [tag(7001, "Outdoor")] })]);
    await first(w, { q: "001" });
    for (const [key] of (w.h.kv as unknown as { data?: Map<string, string> }).data ?? []) if (key.startsWith("stash/")) await w.h.kv.delete(key);
    w.slow = 60_000;
    for (const by of [`tag:${uuid(7001)}`, `studio:${uuid(9002)}`, `performer:${uuid(5001)}`]) {
      restartInstanceForTest(w.h);
      const { took, status } = await ask<Value>(w, "scenes", { by });
      assert.ok(took < 4_000 && (status === 200 || status === 502), `${by}: ${status} after ${took} ms`);
      const choices = await ask<Choices>(w, "choices", { by });
      assert.ok(choices.took < 4_000 && choices.status === 200, `${by}: choices ${choices.status} after ${choices.took} ms`);
    }
  }));

  it("offers the sorts and what names it has when a source refuses, or none can be asked", withClock(T0, async () => {
    const w = await install([scene(1), scene(2, { studio: QUAY })]);
    await first(w);
    const offered = async () => {
      restartInstanceForTest(w.h);
      const { status, value } = await ask<Choices>(w, "choices", { by: `studio:${uuid(9999)}` });
      return [status, value.sorts?.length, value.kinds?.length];
    };
    w.down = true;
    assert.deepEqual(await offered(), [200, 4, 3]);
    await listsMade(w.h);
    assert.deepEqual(await offered(), [200, 4, 3]);
    w.h.secrets.delete(API_KEY_SECRET);
    assert.deepEqual(await offered(), [200, 4, 3]);
    assert.deepEqual((await ask<Choices>(w, "choices", { by: `studio:${uuid(9999)}` })).value.rows.map(({ name }) => name), ["Harbour Pictures", "Quay Films"]);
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
    assert.deepEqual([page, value.count], [titles(13).filter((t) => t !== "Harbour 003"), undefined]);
    assert.equal((await whole(w)).shown.length, 29);
  }));

  it("has every Scene a Rule allows, those that come after many hidden too", withClock(T0, async () => {
    const w = await install([...many(130, (n) => scene(n)), ...many(20, (n) => scene(n, { studio: QUAY, title: `Quay ${n3(n)}` }), 131)]);
    await whole(w, { by: `studio:${uuid(9002)}` });
    w.rule = (item) => item.title.startsWith("Quay");
    w.slow = 100;
    assert.deepEqual((await whole(w)).shown, many(20, (n) => `Quay ${n3(n)}`, 131));
  }));

  it("gives no count with a part of a page, as a Rule may hide one of the rest", withClock(T0, async () => {
    const w = await install(many(15, (n) => scene(n)));
    await first(w, { q: "001" });
    w.rule = (item) => item.title !== "Harbour 012";
    w.slow = 900;
    for (let asks = 0, after = ""; asks < 10; asks++) {
      const { value } = await ask<Value>(w, "scenes", { after });
      assert.equal(value.count, undefined);
      if (!value.next) break;
      after = value.next;
    }
  }));

  it("names nobody whom the list has no Scene of", withClock(T0, async () => {
    const w = await install([scene(1), scene(2, { performers: [credit(5001, "Wren Alder", "2012-01-01")] })]);
    await listsMade(w.h);
    await first(w);
    const { value } = await ask<Choices>(w, "choices", { by: `performer:${uuid(5001)}` });
    assert.deepEqual(value.rows.map(({ name }) => name), ["Harbour Pictures"]);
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
