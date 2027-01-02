// The pages of the plugin's own screen in Vela beside its lists of Scenes (`src/vela/`, `screens/`): Home and its rows, the Performers, Studios and Tags,
// the head of a list opened from them, and the documents that draw them. Its lists of Scenes: `test/vela-screen.test.ts`.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { upsertScenes } from "../src/catalogue/scene-writes.ts";
import { TRENDING_KEY } from "../src/catalogue/trending.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { localSceneId } from "../src/catalogue/scene-id.ts";
import { localSceneItem } from "../src/local/scenes.ts";
import { PREPARED_KEY } from "../src/playback/prepared.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { ViewerState } from "../src/stash/viewer-state.ts";
import type { NameKind } from "../src/catalogue/kind.ts";
import { javStashInstall } from "../src/testing/javstash-install.ts";
import { isoDay } from "../src/catalogue/upcoming.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import type { TpdbPerformer, TpdbScene } from "../src/theporndb/client.ts";
import { runBackgroundWork, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import { ask, credit, first, HARBOUR, type Install, install, many, QUAY, scene, T0, tag, titles, titlesOf, uuid, type Value } from "../src/testing/vela-install.ts";
import { listsMade } from "../src/testing/work.ts";

type Named = { id: string; name: string; count: string; image: { $image: string } | null; favourite?: true };
interface Browse extends Omit<Value, "items"> {
  view: string;
  find: string;
  of?: string;
  sorts?: { id: string; label: string }[];
  empty?: string;
  items: Named[];
}
interface Row extends Value {
  name?: string;
  empty?: string;
}
const ROWS = ["latest", "trending", "favourites", "ready", "files", "unmatched"];
const WREN = credit(5001, "Wren Alder");
const ROOK = credit(5002, "Rook Alder");

const browse = async (w: Install, args: Record<string, string>) => {
  const { value, status, took } = await ask<Browse>(w, "browse", args);
  assert.equal(status, 200);
  assert.ok(took < 4_000, `an answer after ${took} ms`);
  return value;
};
const row = async (w: Install, of: string) => {
  const { value, status, took, body } = await ask<Row>(w, "row", { of });
  assert.equal(status, 200);
  assert.ok(took < 4_000, `an answer after ${took} ms`);
  return { ...value, titles: titlesOf(w, value), again: (body as { nextRefreshSec?: number }).nextRefreshSec };
};
const star = (w: Install, kind: NameKind, id: string) => new ViewerState(w.h.kv, "12").setFavourite(kind, id, true);
const listed = (value: Browse) => value.items.map(({ name, count }) => `${name}, ${count}`);
/** Its lists of names made, and a Scene held. */
async function installed(...given: Parameters<typeof install>) {
  const w = await install(...given);
  await listsMade(w.h);
  await first(w);
  return w;
}

/** Counts what the index's reads cost at Ether's price (`DefaultCosts`, v0.4.2): over 40,000 units an answer, Ether closes the plugin. */
function pricedReads({ h }: Install) {
  const cost = { units: 0 };
  const { read } = h.cache;
  h.cache.read = (...given: Parameters<typeof read>) => {
    cost.units += 20;
    return read.apply(h.cache, given);
  };
  return cost;
}

describe("Vela's page over an index of many parts, asked of an instance with nothing in memory", () => {
  const PARTS = 130;
  async function inParts() {
    const w = await installed([]);
    w.db.scenes = many(PARTS, (n) => scene(n, { tags: [tag(1, "Harbour")], performers: [WREN] }));
    for (const one of w.db.scenes) await sceneIndex(w.h).put("stashdb", [one]);
    await listsMade(w.h);
    return w;
  }
  /** Asks until `isDone`, and says how often; no answer may come near what Ether allows. */
  async function asksUntil(w: Install, of: () => Promise<boolean>): Promise<number> {
    const cost = pricedReads(w);
    for (let asks = 1; asks <= 6; asks++) {
      cost.units = 0;
      const isDone = await of();
      assert.ok(cost.units <= 34_000, `${cost.units} units`);
      if (isDone) return asks;
    }
    return Infinity;
  }

  it("reads no more at once than Ether allows, and has the row when Ether asks again", withClock(T0, async () => {
    const w = await inParts();
    restartInstanceForTest(w.h);
    const asks = await asksUntil(w, async () => {
      const { titles: shown, empty, again } = await row(w, "latest");
      if (shown.length > 0) assert.deepEqual(shown.slice(0, 2), titles(2));
      else assert.deepEqual([empty, again], ["soon", 10]);
      return shown.length > 0;
    });
    assert.ok(asks > 1 && asks < 4, `${asks} asks`);
  }));

  it("has the row as it was last while it cannot be listed in time, whichever instance is asked", withClock(T0, async () => {
    const w = await inParts();
    restartInstanceForTest(w.h);
    await asksUntil(w, async () => (await row(w, "latest")).titles.length > 0);
    const { titles: had, name } = await row(w, "latest");
    assert.equal(had.length, 16);
    restartInstanceForTest(w.h);
    const put = mock.method(w.h.kv, "put");
    const again = await row(w, "latest");
    assert.deepEqual([again.titles, again.name, again.empty, again.again], [had, name, undefined, 10]);
    await asksUntil(w, async () => (await row(w, "latest")).again === undefined);
    assert.deepEqual(put.mock.calls.filter(({ arguments: [key] }) => key.startsWith("vela/")), [], "nothing is written for the same Scenes");
    put.mock.restore();
    mock.timers.setTime(T0 + 25 * 3_600_000);
    restartInstanceForTest(w.h);
    assert.deepEqual((await row(w, "latest")).titles, [], "a day later it is listed anew");
  }));

  it("goes on with a list and a view of names the same way", withClock(T0, async () => {
    const w = await inParts();
    for (const args of [{ view: "scenes" }, { view: "scenes", q: "harbour" }, { view: "performers" }] as Record<string, string>[]) {
      restartInstanceForTest(w.h);
      let after = "";
      const asks = await asksUntil(w, async () => {
        const { status, value } = await ask<Browse>(w, "browse", { ...args, after });
        if (status === 502) return false;
        after = value.next ?? "";
        return value.items.length > 0;
      });
      assert.ok(asks < 5, `${JSON.stringify(args)}: ${asks} asks`);
    }
  }));
});

describe("Home in Vela", () => {
  it("has the views to choose from, and leaves its rows to their own sources", withClock(T0, async () => {
    const w = await installed([scene(1)]);
    const { sent } = w;
    const { view, find, items, shows } = await browse(w, {});
    const { views } = (await ask<{ views: { id: string; label: string }[] }>(w, "views")).value;
    assert.deepEqual([view, find, views.map((v) => v.label), items, shows?.length], ["home", "Search Scenes", ["Home", "Scenes", "Performers", "Studios", "Tags"], [], 1]);
    assert.equal(w.sent, sent);
  }));

  it("finds Scenes when words are typed there, as the Scenes view does", withClock(T0, async () => {
    const w = await installed([scene(1), scene(2, { studio: QUAY })]);
    const found = async (args: Record<string, string>) => {
      const { of, items, count, empty } = (await browse(w, args)) as unknown as Value & { of: string; empty?: string };
      return [of, titlesOf(w, { items }), count, empty];
    };
    for (const view of ["home", "scenes"]) {
      assert.deepEqual(await found({ view, q: "quay films" }), ["scene", ["Harbour 002"], "1 Scene", undefined]);
      assert.deepEqual(await found({ view, q: "nobody at all" }), ["scene", [], undefined, "words"]);
    }
  }));

  it("has the latest Scenes, and a row of each Group that has any for the Viewer", withClock(T0, async () => {
    const local = localSceneId("0123456789abcdef0123456789abcdef");
    const w = await installed(many(30, (n) => scene(n, n === 25 ? { performers: [WREN] } : {})));
    const names = async () => (await Promise.all(ROWS.map((of) => row(w, of)))).flatMap(({ name, titles }) => (titles.length > 0 ? [`${name}: ${titles.slice(0, 3).join(", ")}`] : []));
    assert.deepEqual(await names(), ["Latest Scenes: Harbour 001, Harbour 002, Harbour 003"]);
    await w.h.kv.put(TRENDING_KEY, JSON.stringify({ at: T0, tried: T0, ids: [uuid(20), uuid(3), uuid(11)] }));
    await w.h.kv.put(PREPARED_KEY, JSON.stringify({ entries: [{ id: uuid(4), at: 1 }, { id: uuid(9), at: 2 }] }));
    await upsertScenes(w.h, [sceneToItem(scene(4), true), sceneToItem(scene(9), true)]);
    await upsertScenes(w.h, [{ ...localSceneItem({ root: "/media", path: "Pier walk.mp4", size: 1, mtime: 1, md5: local.slice(6), state: "unmatched", sceneId: local, seenAt: T0 }), id: local }]);
    await w.h.kv.put("local/picked", JSON.stringify({ roots: ["/media"] }));
    await star(w, "performer", uuid(5001));
    mock.timers.setTime(Date.now() + 10 * 60_000);
    assert.deepEqual(await names(), [
      "Latest Scenes: Harbour 001, Harbour 002, Harbour 003", "Trending on StashDB: Harbour 020, Harbour 003, Harbour 011", "New from your favourites: Harbour 025", "Ready to play: Harbour 009, Harbour 004",
      "Your files without a match: Pier walk",
    ]);
  }));

  it("has the VR Scenes Ether holds among the favourites' newest too, whatever a Stash app's list of them has", withClock(T0, async () => {
    const settings: Record<string, unknown> = { vrOnly: false };
    const w = await installed([scene(1, { performers: [WREN] }), scene(2, { performers: [WREN], tags: [tag(7002, "Virtual Reality")] })], settings);
    await star(w, "performer", uuid(5001));
    mock.timers.setTime(Date.now() + 60_000);
    await runBackgroundWork(w, 60);
    settings.vrOnly = true;
    const inStash = await stashGraphQL(w, "FindScenes", "query FindScenes($scene_filter: SceneFilterType) { findScenes(scene_filter: $scene_filter) { scenes { title } } }", { scene_filter: { groups: { value: ["fav-newest"], modifier: "INCLUDES" } } });
    assert.deepEqual((inStash as { findScenes: { scenes: { title: string }[] } }).findScenes.scenes.map((s) => s.title), titles(1));
    assert.deepEqual((await row(w, "latest")).titles, titles(2));
    assert.deepEqual((await row(w, "favourites")).titles, titles(2));
    assert.deepEqual(titlesOf(w, (await ask<Value>(w, "scenes", { by: "favourites" })).value), titles(2), "nor does its \"See all\" leave them out");
  }));

  it("shows what is there while a source is slow, asks again soon, and is full once Background work brought the rest", withClock(T0, async () => {
    const w = await install(many(40, (n) => scene(n)));
    await first(w, { q: "001" });
    w.slow = 900;
    const { titles: some, again } = await row(w, "latest");
    assert.ok(some.includes("Harbour 001") && some.length < 16, `${some.length} Scenes`);
    assert.equal(again, 10);
    w.slow = 0;
    await runBackgroundWork(w, 60);
    const full = await row(w, "latest");
    assert.deepEqual([full.titles, full.again], [titles(16), undefined]);
    const { sent } = w;
    assert.deepEqual((await row(w, "latest")).titles, titles(16));
    assert.equal(w.sent, sent, "asked again, it asks no source");
    await runBackgroundWork(w, 60);
    assert.ok(w.held().length <= 28, "nor does it have the pages after brought, which a row has not");
  }));

  it("says the first Scenes are on their way while none are there, and passes over one that always fails", withClock(T0, async () => {
    const w = await install(many(20, (n) => scene(n)));
    w.down = true;
    const { items, empty, again } = await row(w, "latest");
    assert.deepEqual([items, empty, again], [[], "soon", 10]);
    const performers = await browse(w, { view: "performers" });
    assert.deepEqual([performers.items, performers.empty], [[], "soon"], "nor are there names while no Scene says that the Viewer may see any");
    w.down = false;
    w.failing = uuid(3);
    for (let n = 0; n < 6; n++) await row(w, "latest");
    const { titles: shown } = await row(w, "latest");
    assert.deepEqual(shown, titles(17).filter((t) => t !== "Harbour 003"));
  }));

  it("shows no Scene a Rule hides, and nothing at all to a Viewer whom Ether shows none", withClock(T0, async () => {
    const w = await installed(many(20, (n) => scene(n)));
    w.rule = (item) => item.title !== "Harbour 002";
    assert.deepEqual((await row(w, "latest")).titles, titles(17).filter((t) => t !== "Harbour 002"));
    w.rule = () => false;
    const { sent } = w;
    for (const view of ["", "home", "scenes", "performers", "studios", "tags"]) assert.deepEqual(await browse(w, { view }), { view, items: [], shows: [] });
    for (const of of ROWS) assert.deepEqual((await ask<Row>(w, "row", { of })).value, { items: [], shows: [] });
    for (const by of ["trending", `studio:${uuid(9001)}`]) assert.deepEqual((await ask<object>(w, "head", { by })).value, { items: [], shows: [] });
    assert.equal(w.sent, sent, "no source is asked for them");
  }));

  it("goes further back for its latest Scenes where a Rule hides most of the last days", withClock(T0, async () => {
    const w = await installed([...many(20, (n) => scene(n, { release_date: isoDay(T0 - 3 * 86_400_000) })), ...many(40, (n) => scene(100 + n))]);
    assert.ok((await row(w, "latest")).titles.every((t) => t <= "Harbour 020"));
    w.rule = (item) => item.title! > "Harbour 012";
    assert.deepEqual((await row(w, "latest")).titles, [...titles(20).slice(12), ...many(8, (n) => `Harbour ${100 + n}`)]);
  }));

  it("says why there is nothing yet: no key, or Scenes still to come", withClock(T0, async () => {
    const w = await install([], {}, { filled: 0 });
    const why = async () => [(await row(w, "latest")).empty, ...(await Promise.all(["scenes", "performers", "studios", "tags"].map(async (view) => (await browse(w, { view })).empty)))];
    assert.deepEqual(await why(), ["soon", "soon", "soon", "soon", "soon"]);
    w.h.secrets.delete(API_KEY_SECRET);
    assert.deepEqual(await why(), ["key", "key", "key", "key", "key"]);
  }));

  it("does not ask for a key while What to import leaves out all there is", withClock(T0, async () => {
    const w = await install([scene(1)], { excludeStudios: "Harbour Pictures" });
    assert.equal((await browse(w, { view: "scenes" })).empty, "none");
    assert.equal((await row(w, "latest")).empty, "none");
  }));
});

describe("Performers, Studios and Tags in Vela", () => {
  const scenes = [scene(1, { performers: [WREN], tags: [tag(7001, "Outdoor")] }), scene(2, { performers: [WREN, ROOK] }), scene(3, { studio: QUAY, performers: [ROOK], tags: [tag(7001, "Outdoor")] }), scene(4, { performers: [WREN] })];

  it("list those with most Scenes first, or by name, or the Viewer's favourites first when there are any", withClock(T0, async () => {
    const w = await installed(scenes);
    const performers = await browse(w, { view: "performers" });
    assert.deepEqual([performers.find, performers.of, performers.count, listed(performers)], ["Search Performers", "performer", "2 Performers", ["Wren Alder, 3 Scenes", "Rook Alder, 2 Scenes"]]);
    assert.deepEqual(performers.sorts!.map((s) => s.label), ["Most Scenes", "Name"]);
    assert.deepEqual(listed(await browse(w, { view: "performers", sort: "name" })), ["Rook Alder, 2 Scenes", "Wren Alder, 3 Scenes"]);
    assert.deepEqual(listed(await browse(w, { view: "studios" })), ["Harbour Pictures, 3 Scenes", "Quay Films, 1 Scene"]);
    const tags = await browse(w, { view: "tags" });
    assert.deepEqual([listed(tags), tags.count], [["Outdoor, 2 Scenes"], "1 Tag"]);
    await star(w, "performer", uuid(5002));
    const starred = await browse(w, { view: "performers", sort: "favourites" });
    assert.deepEqual(starred.sorts!.map((s) => s.label), ["Most Scenes", "Name", "Favourites first"]);
    assert.deepEqual(starred.items.map(({ name, favourite }) => [name, favourite]), [["Rook Alder", true], ["Wren Alder", undefined]]);
  }));

  it("find a name, the best first, and say when there is none", withClock(T0, async () => {
    const w = await installed([...scenes, scene(5, { performers: [credit(5003, "Alder")] })]);
    const found = await browse(w, { view: "performers", q: "alder" });
    assert.deepEqual([found.items[0]?.name, found.items.length, found.sorts], ["Alder", 3, []]);
    const none = await browse(w, { view: "performers", q: "zzz" });
    assert.deepEqual([none.items, none.empty, none.count], [[], "words", undefined]);
  }));

  it("go on to their end, each once", withClock(T0, async () => {
    const w = await installed(many(100, (n) => scene(n, { performers: [credit(5000 + n, `Wren ${String(n).padStart(3, "0")}`)] })));
    const names: string[] = [];
    for (let after = "", asks = 0; asks < 9; asks++) {
      const { items, next, count, find } = await browse(w, { view: "performers", sort: "name", after });
      assert.deepEqual([count, find === undefined], after === "" ? ["100 Performers", false] : [undefined, true], "the first answer alone has the head");
      names.push(...items.map((i) => i.name));
      if (!next) break;
      after = next;
    }
    assert.deepEqual(names, many(100, (n) => `Wren ${String(n).padStart(3, "0")}`));
  }));

  it("name their pictures as Ether can fetch them, an SVG logo too, however many there are", withClock(T0, async () => {
    const image = (n: number) => `https://stashdb.org/images/${uuid(n)}`;
    const studios = many(10, (n) => ({ ...HARBOUR, id: uuid(9100 + n), name: `Pier ${n}` }) as typeof HARBOUR);
    const w = await install([...scenes, ...studios.map((studio, i) => scene(10 + i, { studio }))]);
    w.db.details = {
      performer: (p) => (p.id === uuid(5001) ? { images: [{ url: image(1), width: 300 }] } : {}) as never,
      studio: (s) => (s.name.startsWith("Pier") ? { images: [{ url: image(Number(s.id.slice(-4))), width: -1 }] } : {}) as never,
    };
    await listsMade(w.h);
    await first(w);
    assert.deepEqual((await browse(w, { view: "performers" })).items.map((i) => i.image), [{ $image: `${image(1)}?size=600` }, null]);
    const logos = (await browse(w, { view: "studios" })).items.filter((i) => i.name.startsWith("Pier"));
    assert.deepEqual(logos.map((i) => i.image?.$image).sort(), many(10, (n) => image(9100 + n)).sort());
    const { value } = await ask<{ name: string; image: object }>(w, "head", { by: `studio:${uuid(9101)}` });
    assert.deepEqual([value.name, value.image], ["Pier 1", { $image: image(9101) }]);
  }));

  it("ask JAVStash nothing, whose Performers are drawn by name", withClock(T0, async () => {
    const w = await installed([scene(1, { performers: [WREN] })], {}, { javstash: [scene(2, { performers: [credit(5005, "Kaede Mori")] })] });
    const { asked, pictured } = w.jav;
    const [before, drawn] = [asked.length, pictured.length];
    const { items } = await browse(w, { view: "performers", sort: "name" });
    assert.deepEqual(items.map(({ name, image }) => [name, image]), [["Kaede Mori", null], ["Wren Alder", null]]);
    assert.equal((await ask<{ name: string }>(w, "head", { by: items[0]!.id })).value.name, "Kaede Mori");
    assert.equal(asked.length, before);
    await runBackgroundWork(w, 20);
    assert.deepEqual([asked.slice(before).filter(({ query }) => /(find|query)Performer/i.test(query)), pictured.length], [[], drawn], "nor is it for the pages after, or their pictures");
  }));

  it("have another source's picture for one JAVStash has too, whichever's row is shown", withClock(T0, async () => {
    const drawn = async (w: Pick<Install, "h">) => {
      await ask(w, "scenes");
      return (await ask<Browse>(w, "browse", { view: "performers" })).value.items.map(({ id, image }) => [id, image?.$image]);
    };
    const theirs = () => [scene(2, { performers: [credit(5005, "Kaede Mori")] })];
    const born = { birth_date: "1990-01-01" };
    const stashdb = new FakeStashDB();
    stashdb.scenes = [scene(1, { performers: [credit(5001, "Kaede Mori")] })];
    stashdb.details.performer = () => ({ ...born, images: [{ url: `https://stashdb.org/images/${uuid(1)}`, width: 300 }] });
    const beside = javStashInstall(theirs(), { stashdb });
    beside.db.details.performer = () => ({ ...born, images: [{ url: `https://javstash.org/images/${uuid(2)}`, width: 300 }] });
    await beside.work();
    assert.deepEqual(await drawn(beside), [[`performer:${uuid(5001)}`, `https://stashdb.org/images/${uuid(1)}?size=600`]]);

    const kaede: TpdbPerformer = { id: tpdbUuid(7, 2), _id: 7, name: "Kaede Mori", disambiguation: null, aliases: [], image: "https://cdn.theporndb.net/performer/7.jpg", extras: { gender: "Female", birthday: "1990-01-01", birthday_type: null, links: {} } } as TpdbPerformer;
    const theporndb = new FakeThePornDB(() => Date.now());
    theporndb.performers = [kaede];
    const site = { uuid: tpdbUuid(30, 1), id: 30, parent_id: null, network_id: null, name: "Pier Lounge", url: "https://lounge.example" };
    theporndb.sites = [site];
    theporndb.scenes = [{ ...tpdbScene(1, "2026-12-10"), site, performers: [{ id: tpdbUuid(1001, 3), _id: 1001, name: kaede.name, image: kaede.image, parent: kaede }] } as TpdbScene];
    const alone = javStashInstall(theirs(), { theporndb });
    alone.db.details.performer = beside.db.details.performer;
    await alone.work();
    assert.deepEqual(await drawn(alone), [[`performer:javs-${uuid(5005)}`, kaede.image]], "JAVStash's own row");
  }));

  it("are listed in time with StashDB down or hanging, without its pictures", withClock(T0, async () => {
    const w = await installed(scenes);
    for (const trouble of [{ down: true, slow: 0 }, { down: false, slow: 60_000 }]) {
      Object.assign(w, trouble);
      for (const view of ["performers", "studios", "tags"]) assert.ok((await browse(w, { view, q: "" })).items.length > 0, view);
      assert.ok((await ask<{ name: string }>(w, "head", { by: `performer:${uuid(5001)}` })).value.name, "Wren Alder");
    }
  }));

  it("are the ones a Stash app lists for the Viewer, those with every Scene hidden by a Rule too", withClock(T0, async () => {
    const w = await installed(scenes);
    w.rule = (item) => item.title === "Harbour 003";
    for (const [view, list] of [["performers", "findPerformers"], ["studios", "findStudios"], ["tags", "findTags"]] as const) {
      const data = await stashGraphQL(w, `F${list.slice(1)}`, `query F${list.slice(1)}($filter: FindFilterType) { ${list}(filter: $filter) { ${view} { name } } }`, { filter: { sort: "scenes_count", direction: "DESC", page: 1, per_page: 40 } });
      const inStash = (data[list] as Record<string, { name: string }[]>)[view]!.map((r) => r.name);
      assert.deepEqual((await browse(w, { view })).items.map((i) => i.name), inStash);
      assert.ok(inStash.length > 0, view);
    }
    assert.ok(listed(await browse(w, { view: "performers" })).includes("Wren Alder, 3 Scenes"));
  }));

  it("never have a barred Tag, nor who is only in its Scenes", withClock(T0, async () => {
    const w = await installed([scene(1), scene(2, { studio: QUAY, performers: [WREN], tags: [tag(7003, "Loli")] })]);
    assert.deepEqual([(await browse(w, { view: "performers" })).items, (await browse(w, { view: "tags" })).items, listed(await browse(w, { view: "studios" }))], [[], [], ["Harbour Pictures, 1 Scene"]]);
    assert.deepEqual((await ask<object>(w, "head", { by: `tag:${uuid(7003)}` })).value, { of: "tag" });
  }));

  it("have nobody whose Scenes are left out for an age", withClock(T0, async () => {
    const w = await installed([scene(1), scene(2, { performers: [credit(5009, "Lark Alder", "2012-01-01")] })]);
    const { items, empty } = await browse(w, { view: "performers" });
    assert.deepEqual([items, empty], [[], "none"]);
    assert.deepEqual((await ask<object>(w, "head", { by: `performer:${uuid(5009)}` })).value, { of: "performer" });
  }));
});

describe("a list opened in Vela", () => {
  const opened = async (w: Install, by: string, args: Record<string, string> = {}) => {
    const { value } = await ask<Value & { sorts: { id: string }[] }>(w, "scenes", { by, ...args });
    const { value: head } = await ask<{ name?: string; of?: string }>(w, "head", { by });
    return { name: head.name, of: head.of, titles: titlesOf(w, value), count: value.count, sorts: value.sorts.length };
  };

  it("is of whom or what was chosen, by name", withClock(T0, async () => {
    const w = await installed([scene(1), scene(2, { studio: QUAY, performers: [WREN], tags: [tag(7001, "Outdoor")] })]);
    const quay = { titles: ["Harbour 002"], count: "1 Scene", sorts: 4 };
    assert.deepEqual(await opened(w, `studio:${uuid(9002)}`), { name: "Quay Films", of: "studio", ...quay });
    assert.deepEqual(await opened(w, `performer:${uuid(5001)}`), { name: "Wren Alder", of: "performer", ...quay });
    assert.deepEqual(await opened(w, `tag:${uuid(7001)}`), { name: "Outdoor", of: "tag", ...quay });
    assert.deepEqual(await opened(w, "latest"), { name: "Latest Scenes", of: undefined, titles: titles(2), count: "2 Scenes", sorts: 4 });
  }));

  it("has all the Scenes of a row, in the Group's own order", withClock(T0, async () => {
    const w = await installed(many(30, (n) => scene(n)));
    const ids = many(25, (n) => 31 - n);
    await w.h.kv.put(TRENDING_KEY, JSON.stringify({ at: T0, tried: T0, ids: ids.map(uuid) }));
    const { name, titles: page, count, sorts } = await opened(w, "trending", { sort: "title" });
    assert.deepEqual([name, page, count, sorts], ["Trending on StashDB", ids.slice(0, 12).map((n) => titles(1, n)[0]), "25 Scenes", 0]);
    assert.deepEqual((await opened(w, "trending", { q: "Harbour 007" })).titles, ["Harbour 007"], "searched within");
    assert.deepEqual((await opened(w, "favourites")).titles, [], "a Viewer with no favourites has none new of them");
  }));

  it("goes on past Scenes looked at in a row, and does not mix up its place with a Stash app's", withClock(T0, async () => {
    const w = await installed(many(40, (n) => scene(n)));
    const { value } = await ask<Value>(w, "scenes", { by: "latest" });
    await row(w, "latest");
    await sceneIndex(w.h).put("stashdb", [scene(41)]);
    await stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { count scenes { title } } }", { filter: { sort: "date", direction: "DESC", page: 1, per_page: 12 } });
    assert.deepEqual(titlesOf(w, (await ask<Value>(w, "scenes", { by: "latest", after: value.next! })).value), titles(12, 13));
  }));
});

describe("the documents of the screen in Vela", () => {
  type Node = { [key: string]: unknown };
  interface Document {
    params: Record<string, { type: string }>;
    sources: Record<string, { from: string; kind?: string; route: string; scope: string; lazy?: boolean; args: Record<string, string> }>;
    strings: Record<string, string>;
    tree: Node;
  }
  const at = (path: string) => new URL(`../${path}`, import.meta.url);
  const manifest = JSON.parse(readFileSync(at("manifest.json"), "utf8")) as { ether: { contributes: { screens: { default?: boolean; contentRating: string; libraryKind?: string; pages: Record<string, string> }[]; mediaKinds: { key: string }[] } } };
  const [screen] = manifest.ether.contributes.screens;
  const pages = Object.entries(screen!.pages).map(([page, path]) => ({ page, path, document: JSON.parse(readFileSync(at(path), "utf8")) as Document }));
  const text = (path: string) => readFileSync(at(path), "utf8");

  it("take the library's place once the Owner turns the screen on", () => {
    assert.deepEqual([screen!.default, screen!.contentRating, screen!.libraryKind], [false, "XXX", manifest.ether.contributes.mediaKinds[0]!.key]);
  });

  it("are in the package, and ask sources the plugin has with params they have", withClock(T0, async () => {
    const w = await installed([scene(1)]);
    assert.deepEqual(pages.map((p) => p.page), ["index", "scenes"]);
    for (const { path, document } of pages) {
      assert.ok(existsSync(at(path)) && text("scripts/package.mjs").includes(`"${path}"`), path);
      for (const { from, kind, route, scope, args } of Object.values(document.sources)) {
        // Ether's own, of the library's Scenes.
        if (from === "items") {
          assert.equal(kind, screen!.libraryKind);
          continue;
        }
        assert.equal(scope, "viewer", "one Viewer's answer is no other's");
        assert.equal((await ask(w, route, Object.fromEntries(Object.entries(args).map(([k, v]) => [k, v.startsWith("{") ? "" : v])))).status, 200, route);
        for (const [, param] of JSON.stringify(args).matchAll(/\{param\.(\w+)\}/g)) assert.ok(param! in document.params, param);
      }
      const used = [...text(path).matchAll(/\bs:(\w+)/g)].map(([, name]) => name!);
      assert.deepEqual([...new Set(used)].sort(), Object.keys(document.strings).sort(), "every text is one of its strings, and each is used");
      for (const [, source] of text(path).matchAll(/\bsrc\.(\w+)/g)) assert.ok(source! in document.sources, source);
    }
  }));

  it("read a row's source only as Home draws it", () => {
    const { document, path } = pages[0]!;
    const rows = Object.entries(document.sources).filter(([, { route }]) => route === "row");
    assert.deepEqual(rows.map(([name, { args }]) => [name, args.of]), ROWS.map((of) => [of, of]));
    for (const [name, { lazy }] of rows) assert.ok(lazy && text(path).includes(`"needs": ["${name}"]`), name);
  });

  it("know a view by the answer, not by a param nobody chose", () => {
    for (const { document, path } of pages) {
      for (const [, tested] of text(path).matchAll(/"test": "param\.(\w+)"/g)) assert.equal(document.params[tested!]!.type === "string", true, `${path}: a param with a default, ${tested}`);
      for (const [, param, after] of text(path).matchAll(/"value": "\{param\.(\w+)([^}]*)\}"/g)) assert.equal(after, `|or:${(document.params[param!] as { default?: string }).default}`, `${path}: ${param}`);
    }
  });

  it("say that a first answer failed, and leave the tabs to choose another view", () => {
    const shownWhen = (node: Node, found: Node[] = []): Node[] => {
      if (node.template === "vela:failure") found.push(node);
      for (const child of (node.children ?? []) as Node[]) shownWhen(child, found);
      return found;
    };
    for (const [n, source] of [[0, "browse"], [1, "list"]] as const) {
      const { document } = pages[n]!;
      const failures = shownWhen(document.tree).filter(({ when }) => (when as { test: string }[]).some(({ test }) => test === `src.${source}.$error`));
      assert.ok(failures.length > 0, source);
      for (const { with: said } of failures) assert.deepEqual(said, { text: "{s:unavailable}", retry: "{s:retry}" });
    }
    assert.match(text(pages[0]!.path), /"over": "src\.views\.views"/, "the tabs are of a source of their own");
  });

  it("say so where Ether drops every Scene of Home's first row, as it does while Vela does not show the library", () => {
    const { document, path } = pages[0]!;
    assert.match(text(path), /"with": \{ "text": "\{s:closed\}" \},\s+"when": \[[^\]]*"src\.latest\.name" \},\s+\{ "test": "src\.latest\.empty", "not": true \},\s+\{ "test": "src\.latest\.items\.length", "is": "eq", "value": "0" \}/);
    assert.match(document.strings.closed!, /The Owner can show this library in Vela/);
  });

  it("have one left edge, their own, and let a shelf run to the window's", () => {
    for (const { path, document } of pages) {
      const { style, children } = document.tree as { style: Record<string, string>; children: Node[] };
      assert.deepEqual([style["padding-left"], style["padding-right"]], ["0px", "0px"], path);
      const padded = (node: Node) => / \$gutter$/.test(String((node.style as Record<string, string> | undefined)?.padding));
      const strips = [...children, ...children.flatMap((c) => (c.children ?? []) as Node[]), ...children.flatMap((c) => (c.children ?? []) as Node[]).flatMap((c) => (c.children ?? []) as Node[])];
      const lists = strips.filter(({ type }) => type === "grid" || type === "tabs");
      assert.ok(lists.length > 1 && lists.every(padded), path);
    }
  });

  it("keep the chosen tab's colour under the pointer, where its words can be read", () => {
    for (const { path, document } of pages) {
      const chip = (document as unknown as { templates: { chip: { states: { when: { test: string }[]; hover?: Record<string, string> }[] } } }).templates.chip;
      const chosen = chip.states.filter(({ when }) => when.some(({ test }) => test === "arg.on"));
      assert.ok(chosen.length === 2 && chosen.every(({ hover }) => hover?.["background-color"] === "$ui.accent"), path);
    }
  });

  it("keep the sheet within the window: Vela's Index theme sets a sheet side by side, as wide as its widest list", () => {
    const { document } = pages.find(({ path }) => path.endsWith("scenes.json"))!;
    const grids = ((document.tree as { children: Node[] }).children).filter(({ type }) => type === "grid");
    assert.ok(grids.length > 0 && grids.every(({ style }) => (style as Record<string, string>)["max-width"] === "100vw"));
  });

  it("have no colour of their own, and never the words that are not a Viewer's", () => {
    for (const { path, document } of pages) {
      assert.doesNotMatch(text(path), /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, path);
      for (const said of Object.values(document.strings)) assert.doesNotMatch(said, /\b(index|catalogue|held|source|add-on)\b/i);
    }
  });
});
