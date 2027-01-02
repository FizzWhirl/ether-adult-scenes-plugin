// The lists of Scenes of the plugin's own screen in Vela (`src/vela/scene-lists.ts`): a grid of them, a page at a time. Its other pages: `test/vela-pages.test.ts`.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { TRENDING_KEY } from "../src/catalogue/trending.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { MOST_A_MINUTE } from "../src/javstash/minute.ts";
import { writeReleases } from "../src/playback/availability.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { ask, credit, DAY, dayOf, first, HARBOUR, type Install, install, many, n3, QUAY, scene, T0, tag, titles, titlesOf, uuid, type Value } from "../src/testing/vela-install.ts";
import { listsMade } from "../src/testing/work.ts";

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

/** Something ready to play is found for a Scene, as a search finds it. */
const madeAvailable = (w: Install, one: StashScene) => {
  const store = new ReleaseStore(w.h);
  const found = { title: "Harbour.1080p", infoHash: "a".repeat(40), cached: true };
  return writeReleases(w.h, one.id, { cause: "search", scene: { item: sceneToItem(one, false) } }, () => store.update(one.id, () => ({ releases: [found], checkedAt: Date.now() })));
};

describe("Scenes in Vela", () => {
  it("lists every Scene of the index, those Ether does not hold too, a page at a time", withClock(T0, async () => {
    const w = await install(many(30, (n) => scene(n)));
    const { value, titles: page } = await first(w);
    assert.deepEqual([page, value.count, value.shows], [titles(12), "30 Scenes", [value.items[0]]]);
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

  it("is cut down to the Available ones, in every order, for words and for a Studio, a Performer or a Tag", withClock(T0, async () => {
    const at = (n: number) => scene(n, { ...(n % 2 ? { studio: QUAY, performers: [credit(5001, "Wren Alder")], tags: [tag(7001, "Outdoor")] } : {}) });
    const w = await install(many(40, at));
    for (const n of [5, 20, 33]) await madeAvailable(w, at(n));
    await w.h.kv.put(TRENDING_KEY, JSON.stringify({ at: T0, tried: T0, ids: [33, 7, 5].map(uuid) }));
    const listed = async (args: Record<string, string>) => (await whole(w, { only: "available", ...args })).shown;
    const [five, twenty, other] = ["Harbour 005", "Harbour 020", "Harbour 033"];
    for (const sort of ["date", "title"]) assert.deepEqual(await listed({ sort }), [five, twenty, other], sort);
    assert.deepEqual(await listed({ sort: "duration" }), [other, twenty, five]);
    assert.deepEqual(await listed({ sort: "trending" }), [other, five], "of the trending Scenes, in their order");
    assert.deepEqual(await listed({ by: "trending" }), [other, five], "in the Group's own order");
    for (const by of [`studio:${uuid(9002)}`, `performer:${uuid(5001)}`, `tag:${uuid(7001)}`]) assert.deepEqual(await listed({ by }), [five, other], by);
    assert.deepEqual(await listed({ q: "quay films" }), [five, other]);
    assert.equal((await first(w, { only: "available" })).value.count, "3 Scenes");
    assert.equal((await listed({ only: "all" })).length, 40);
  }));

  it("offers Available where a list has others, and says so when there is none", withClock(T0, async () => {
    const w = await install([scene(1)]);
    await first(w);
    const offered = async (args: Record<string, string>) => (await ask<Value & { filters: { id: string }[]; empty?: string }>(w, "scenes", args)).value;
    for (const by of ["", "latest", "trending", `studio:${uuid(9001)}`]) assert.deepEqual((await offered({ by })).filters.map(({ id }) => id), ["all", "available"], by);
    for (const by of ["ready", "files", "unmatched"]) assert.deepEqual((await offered({ by })).filters, [], by);
    assert.equal((await offered({ only: "available" })).empty, "available");
    assert.equal((await offered({ only: "available", q: "harbour" })).empty, "available");
    assert.equal((await offered({ only: "available", by: "ready" })).empty, "none");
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

  it("keeps to What to import, and leaves out a Scene with a Performer under 18", withClock(T0, async () => {
    const w = await install([scene(1), scene(2, { duration: 60 }), scene(3, { performers: [credit(5001, "Wren Alder", "2012-01-01")] })], { minMinutes: 5 });
    const { value, titles: page } = await first(w);
    assert.deepEqual([page, value.count], [["Harbour 001"], "1 Scene"]);
    assert.deepEqual(w.held(), ["Harbour 001"]);
  }));

  it("has the VR Scenes Ether holds, as the library's page has, and brings in no more while they are for VR players alone", withClock(T0, async () => {
    const vr = { tags: [tag(7002, "Virtual Reality")] };
    const settings: Record<string, unknown> = { vrOnly: false };
    const w = await install([scene(1), scene(2, vr)], settings);
    await first(w);
    mock.timers.setTime(Date.now() + 60_000);
    await runBackgroundWork(w, 60);
    (w.db.scenes as StashScene[]).push(scene(3, vr));
    await sceneIndex(w.h).put("stashdb", [scene(3, vr)]);
    settings.vrOnly = true;
    assert.deepEqual((await whole(w)).shown, ["Harbour 001", "Harbour 002"]);
    settings.vrOnly = false;
    assert.deepEqual((await whole(w)).shown, titles(3));
  }));
});

describe("A list of Scenes in Vela, scrolled to its end", () => {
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

describe("A list of Scenes in Vela while a source is slow", () => {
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
    assert.equal(value.count, "30 Scenes");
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
    }
  }));

});

describe("Scenes in Vela and who asks", () => {
  it("gives nothing away to a Viewer whom Ether shows no Scene, whatever they look for", withClock(T0, async () => {
    const w = await install([scene(1), scene(2, { studio: QUAY })]);
    await listsMade(w.h);
    await first(w);
    w.rule = () => false;
    const { sent } = w;
    for (const args of [{}, { q: "harbour" }, { q: "nobody at all" }, { by: `studio:${uuid(9002)}` }, { after: "2" }] as Record<string, string>[]) assert.deepEqual((await ask<Value>(w, "scenes", args)).value, { items: [], shows: [] });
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

  it("asks for more Scenes a request again once an ask got further, though a Rule hides all it brought", withClock(T0, async () => {
    const w = await install(many(300, (n) => scene(n)));
    w.rule = (item) => item.title === "Harbour 300";
    await first(w, { q: "300" });
    w.slow = 300;
    const requests: number[] = [];
    for (let asks = 0, after = "2.0.0.1"; asks < 3; asks++) {
      const { sent } = w;
      const { value } = await ask<Value>(w, "scenes", { after });
      assert.deepEqual(value.items, []);
      requests.push(w.sent - sent);
      after = value.next!;
    }
    assert.ok(requests[2]! * 3 < requests[0]!, `${requests.join(", ")} requests`);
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

});

describe("Scenes the screen in Vela brought", () => {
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
