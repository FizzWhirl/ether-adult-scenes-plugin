// The first look at a page of JAVStash's Scenes that Ether does not hold (#341): one request, for a stretch of the list where the page's Scenes
// lie together in one, and by id where they do not. The same Scenes, order and count either way.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { fetchById } from "../src/lookups/by-id.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { credit, DAY, ids, javs, javStashInstall, list, maker, many, T0, tag, theirs, upTo, uuid, type JavStashInstall } from "../src/testing/javstash-install.ts";
import { withClock } from "../src/testing/theporndb-install.ts";
import { noteFound } from "../src/theporndb/found-pairs.ts";

const HOUSE = maker(900, "Pier Pictures");
const wren = credit(700, "Wren Alder");
const HARBOUR = tag(800, "Harbour");

/** An install whose index has all of these, and none held; `asked`, what a list then asks of JAVStash. */
async function walked(scenes: Parameters<typeof javStashInstall>[0], given?: Parameters<typeof javStashInstall>[1]) {
  const w = javStashInstall(scenes, given);
  await w.workUntil(async () => (await w.rows()).javstash === scenes.length);
  await w.work();
  assert.deepEqual(w.held(), []);
  // The app has opened the Studio or the Tag, which asks for its name once.
  for (const criteria of [{ studios: oneOf(javs(900)) }, { tags: oneOf(javs(800)) }]) await list(w, { per_page: 40, q: "no such words" }, criteria);
  assert.deepEqual(w.held(), []);
  return w;
}
const asking = async <T>(w: JavStashInstall, ask: () => Promise<T>) => {
  const before = w.site.asked.length;
  const got = await ask();
  return { got, asked: w.site.asked.slice(before).map(({ query, variables }) => ({ kind: /^query (\w+)/.exec(query)![1]!, variables: variables as { list: Record<string, unknown> } & Record<string, unknown> })) };
};
const oneOf = (id: string) => ({ value: [id], modifier: "INCLUDES" });
const day = (n: number) => new Date(T0 - n * DAY).toISOString().slice(0, 10);

describe("the first look at a page of JAVStash's Scenes", () => {
  // Every other Scene is of the Studio, the Performer and the Tag.
  const mixed = () => many(120).map((s, i) => (i % 2 === 0 ? { ...s, studio: HOUSE, performers: [wren], tags: [HARBOUR] } : s));
  const own = (n: number) => Array.from({ length: n }, (_, i) => javs(1 + 2 * i));

  for (const [what, criteria, filter] of [
    ["a Studio's", { studios: oneOf(javs(900)) }, { parentStudio: uuid(900) }],
    ["a Performer's", { performers: oneOf(javs(700)) }, { performers: { value: [uuid(700)], modifier: "INCLUDES" } }],
    ["a Tag's", { tags: oneOf(javs(800)) }, { tags: { value: [uuid(800)], modifier: "INCLUDES" } }],
  ] as const) {
    it(`asks for ${what} newest as one stretch of its Scenes`, withClock(T0, async () => {
      const w = await walked(mixed());
      const { got, asked } = await asking(w, () => list(w, { per_page: 25 }, criteria));
      assert.deepEqual([ids(got), got.count], [own(25), 60]);
      assert.deepEqual(asked.map((a) => a.kind), ["ScenesInStretch"]);
      const { per_page, ...input } = asked[0]!.variables.list;
      assert.deepEqual(input, { ...filter, date: { value: day(0), modifier: "LESS_THAN" }, page: 1, sort: "DATE", direction: "DESC" });
      assert.ok(Number(per_page) >= 25 && Number(per_page) <= 35, `${per_page} asked for 25`);
      assert.deepEqual([...w.held()].sort(), own(25).sort(), "no other is kept");
      const later = await asking(w, () => list(w, { per_page: 25 }, criteria));
      assert.deepEqual([ids(later.got), later.asked], [own(25), []]);
    }));
  }

  it("asks for the newest of all as a stretch of all", withClock(T0, async () => {
    const w = await walked(many(120));
    const { got, asked } = await asking(w, () => list(w, { per_page: 25 }));
    assert.deepEqual([ids(got), got.count], [upTo(25), 120]);
    assert.deepEqual(asked.map((a) => a.kind), ["ScenesInStretch"]);
    assert.deepEqual(Object.keys(asked[0]!.variables.list).sort(), ["date", "direction", "page", "per_page", "sort"]);
  }));

  it("asks by id for Scenes that lie far apart, and for a few", withClock(T0, async () => {
    const w = await walked(many(300).map((s, i) => (i % 10 === 0 ? { ...s, title: `Lantern ${i}` } : s)));
    const words = await asking(w, () => list(w, { q: "lantern", per_page: 25 }));
    assert.equal(words.got.scenes.length, 25);
    assert.deepEqual(words.asked.map((a) => a.kind), ["ScenesById"]);
    const few = await asking(w, () => list(w, { per_page: 3 }));
    assert.deepEqual([ids(few.got), few.asked.map((a) => a.kind)], [[1, 2, 3].map(javs), ["ScenesById"]]);
  }));

  it("has a Performer by the same name of a stretch and by id, as both tell the web addresses", withClock(T0, async () => {
    // All in kanji: the addresses alone say which alias is theirs, and which a former name.
    const mio = credit(702, "鈴原澪", { aliases: ["Ai Kitamori", "Mio Suzuhara", "北森愛"], urls: [{ url: "https://names.example/av-actress/suzuhara-mio/" }] });
    const shown = async (per_page: number, kind: string) => {
      const w = await walked(many(40).map((s) => ({ ...s, performers: [mio] })));
      const { got, asked } = await asking(w, () => list(w, { per_page }));
      assert.deepEqual([asked.map((a) => a.kind), ids(got)], [[kind], upTo(per_page)]);
      const item = w.h.storedItems(KIND).find((i) => i.id === javs(1))!;
      return { scene: got.scenes[0], item: [item.title, item.fields, item.hints], asks: /fragment FoundScene on Scene .*/.exec(w.site.asked.filter((a) => a.query.includes("FoundScene")).at(-1)!.query)![0] };
    };
    const [stretch, byId] = [await shown(25, "ScenesInStretch"), await shown(3, "ScenesById")];
    assert.deepEqual((byId.item[1] as { performers: { name: string }[] }).performers.map((p) => p.name), ["Mio Suzuhara"]);
    assert.deepEqual(stretch, byId);
  }));

  it("asks by id in the same request for those with no date", withClock(T0, async () => {
    const w = await walked(many(80).map((s, i) => (i >= 12 ? s : { ...s, performers: [wren], ...(i >= 10 ? { release_date: null } : {}) })));
    const { got, asked } = await asking(w, () => list(w, { per_page: 25 }, { performers: oneOf(javs(700)) }));
    assert.deepEqual([ids(got).sort(), got.count], [upTo(12).sort(), 12]);
    assert.deepEqual(asked.map((a) => a.kind), ["ScenesInStretch"]);
    const { list: _, ...byId } = asked[0]!.variables;
    assert.deepEqual(Object.values(byId).sort(), [11, 12].map(uuid));
  }));

  it("asks by id after it for those that JAVStash's own list lacks", withClock(T0, async () => {
    // Three have no release date, so no list by date has them; the index goes by their production dates.
    const scenes = many(40).map((s, i) => ([4, 9, 14].includes(i) ? { ...s, production_date: s.release_date, release_date: null } : s));
    const w = await walked(scenes);
    const { got, asked } = await asking(w, () => list(w, { per_page: 25 }));
    assert.deepEqual([ids(got), got.count], [upTo(25), 40]);
    assert.deepEqual(asked.map((a) => a.kind), ["ScenesInStretch", "ScenesById"]);
    assert.deepEqual(Object.values(asked[1]!.variables).sort(), [5, 10, 15].map(uuid));
  }));

  it("lists what it would by id: none JAVStash has deleted, none with a Performer under 18, none it was given since", withClock(T0, async () => {
    const w = await walked(many(60).map((s) => ({ ...s, performers: [wren] })));
    // Since the walk: two are gone, a birth date says that one is left out, and one came.
    w.db.scenes = w.db.scenes.map((s) => (s.id === uuid(3) || s.id === uuid(7) ? { ...s, deleted: true } : s.id === uuid(11) ? { ...s, performers: [credit(701, "Fern Dale", { birth_date: "2015-01-01" })] } : s));
    w.db.scenes.push(theirs(200, { release_date: day(2) }));
    const { got, asked } = await asking(w, () => list(w, { per_page: 25 }));
    const shown = Array.from({ length: 28 }, (_, i) => i + 1).filter((n) => ![3, 7, 11].includes(n)).map(javs);
    assert.deepEqual(ids(got), shown);
    assert.equal(asked[0]!.kind, "ScenesInStretch");
    assert.ok(!w.held().some((id) => [3, 7, 11, 200].map(javs).includes(id)));
  }));

  for (const [what, criteria, filter] of [
    ["a Performer's", { performers: oneOf(uuid(5700)) }, { performers: { value: [uuid(700)], modifier: "INCLUDES" } }],
    ["a Studio's", { studios: oneOf(uuid(5900)) }, { parentStudio: uuid(900) }],
  ] as const) {
    it(`asks for ${what} so too who is shown as StashDB's`, withClock(T0, async () => {
      const theirOwn = { ...FakeStashDB.scene(5001, T0 - 9000 * DAY), id: uuid(5001), studio: maker(5900, "Pier Pictures Global"), performers: [credit(5700, "Wren Alder")] };
      const w = await walked(mixed(), { stashdb: Object.assign(new FakeStashDB(), { scenes: [theirOwn] }) });
      await noteFound(w.h.kv, [{ id: javs(700), as: uuid(5700) }, { id: javs(900), as: uuid(5900) }]);
      const { got, asked } = await asking(w, () => list(w, { per_page: 25 }, criteria));
      assert.deepEqual(ids(got), own(25));
      assert.deepEqual(asked.map((a) => a.kind), ["ScenesInStretch"]);
      const { date: _, page: _page, per_page: _most, sort: _sort, direction: _direction, ...input } = asked[0]!.variables.list;
      assert.deepEqual(input, filter);
    }));
  }

  describe("when JAVStash's lists hang", () => {
    /** By id at 350 ms and 135 a Scene, lists never, as `failed` says; the clock goes on by what a request takes. */
    const hanging = (w: JavStashInstall, failed: (timeoutMs: number) => { takes: number; status?: number } = () => ({ takes: Infinity })) => {
      const kinds: string[] = [];
      w.instead.answer = (request) => {
        const { query, variables } = JSON.parse(String(request.body)) as { query: string; variables: object };
        const isList = query.startsWith("query ScenesInStretch");
        kinds.push(/^query (\w+)/.exec(query)![1]!);
        const { takes, status } = isList ? failed(request.timeoutMs!) : { takes: 350 + 135 * Object.keys(variables).length, status: undefined };
        mock.timers.setTime(Date.now() + Math.min(takes, request.timeoutMs!));
        if (takes > request.timeoutMs!) throw new Error("host call timed out");
        if (status) return { status, headers: {}, body: "Internal Server Error" };
      };
      return kinds;
    };

    it("shows a page of 40 all the same, and asks by id alone for some minutes, whatever instance answers", withClock(T0, async () => {
      const w = await walked(many(200));
      const kinds = hanging(w);
      const began = Date.now();
      assert.deepEqual(ids(await list(w, { per_page: 40 })), upTo(40));
      assert.ok(Date.now() - began < 9_000, `${Date.now() - began} ms`);
      assert.deepEqual(kinds.splice(0), ["ScenesInStretch", "ScenesById"]);
      restartInstanceForTest(w.h);
      assert.deepEqual(ids(await list(w, { per_page: 40, page: 2 })), upTo(40, 41));
      assert.deepEqual(kinds.splice(0), ["ScenesById"]);
      mock.timers.setTime(Date.now() + 15 * 60_000);
      delete w.instead.answer;
      const { asked } = await asking(w, () => list(w, { per_page: 40, page: 3 }));
      assert.deepEqual(asked.map((a) => a.kind), ["ScenesInStretch"]);
    }));

    it("does so after one that failed too", withClock(T0, async () => {
      const w = await walked(many(200));
      const kinds = hanging(w, () => ({ takes: 100, status: 500 }));
      for (const page of [1, 2]) assert.deepEqual(ids(await list(w, { per_page: 25, page })), upTo(25, 25 * page - 24));
      assert.deepEqual(kinds, ["ScenesInStretch", "ScenesById", "ScenesById"]);
    }));

    it("asks for none where the time left is not enough for both", withClock(T0, async () => {
      const w = await walked(many(60));
      const kinds = hanging(w);
      const got = await fetchById(w.h, upTo(40), Date.now() + 7_000);
      assert.deepEqual([got.size, kinds], [40, ["ScenesById"]]);
    }));

    it("keeps nothing of one that comes", withClock(T0, async () => {
      const w = await walked(many(60));
      const kept = async () => (await w.h.kv.list("javstash/")).filter((key) => !key.startsWith("javstash/sent/"));
      const before = await kept();
      const { asked } = await asking(w, () => list(w, { per_page: 25 }));
      assert.deepEqual([asked.map((a) => a.kind), await kept()], [["ScenesInStretch"], before]);
    }));
  });
});
