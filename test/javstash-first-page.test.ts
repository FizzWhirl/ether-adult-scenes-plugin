// The first look at a page of JAVStash's Scenes that Ether does not hold (#341): one request, for a stretch of the list where the page's Scenes
// lie together in one, and by id where they do not. The same Scenes, order and count either way.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { asJobHost } from "../src/job-host.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { fetchById } from "../src/lookups/by-id.ts";
import { handle } from "../src/plugin.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { credit, DAY, ids, javs, javStashInstall, list, maker, many, T0, tag, theirs, upTo, uuid, type JavStashInstall } from "../src/testing/javstash-install.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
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
    assert.deepEqual(words.asked.map((a) => [a.kind, Object.keys(a.variables).length]), [["ScenesById", 9], ["ScenesById", 9], ["ScenesById", 7]], "some ten a request");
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

  it("shows a page with a title whose cast is longer than a field of Ether's may be", withClock(T0, async () => {
    const crowd = Array.from({ length: 300 }, (_, i) => credit(2000 + i, `Extra ${i}`));
    const w = await walked(many(60).map((s, i) => (i === 3 ? { ...s, performers: crowd } : s)));
    assert.deepEqual(ids(await list(w, { per_page: 25 })), upTo(25));
    // Whoever is past them is found all the same.
    assert.deepEqual(ids(await list(w, { per_page: 25 }, { performers: oneOf(javs(2299)) })), [javs(4)]);
  }));

  it("asks by id beside it for those with no date", withClock(T0, async () => {
    const w = await walked(many(80).map((s, i) => (i >= 12 ? s : { ...s, performers: [wren], ...(i >= 10 ? { release_date: null } : {}) })));
    const { got, asked } = await asking(w, () => list(w, { per_page: 25 }, { performers: oneOf(javs(700)) }));
    assert.deepEqual([ids(got).sort(), got.count], [upTo(12).sort(), 12]);
    assert.deepEqual(asked.map((a) => a.kind), ["ScenesInStretch", "ScenesById"]);
    assert.deepEqual(Object.values(asked[1]!.variables).sort(), [11, 12].map(uuid));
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

  /** What JAVStash takes, by the clock: `list`, ms or an answer of a stretch; `byId`, of some Scenes by their ids. */
  const slow = (w: JavStashInstall, { list = 1_600, byId = (n: number) => 1_000 + 75 * n }: { list?: number | { status: number }; byId?: (n: number, nth: number) => number } = {}) => {
    const kinds: string[] = [];
    let nth = 0;
    w.instead.answer = (request) => {
      if (request.method !== "POST") return;
      const { query, variables } = JSON.parse(String(request.body)) as { query: string; variables: object };
      const kind = /^query (\w+)/.exec(query)![1]!;
      kinds.push(kind);
      const status = kind === "ScenesInStretch" && typeof list === "object" ? list.status : undefined;
      const takes = kind === "ScenesById" ? byId(Object.keys(variables).length, nth++) : kind === "ScenesInStretch" && typeof list === "number" ? list : 100;
      mock.timers.setTime(Date.now() + Math.min(takes, request.timeoutMs!));
      if (takes > request.timeoutMs!) throw new Error("host call timed out");
      if (status) return { status, headers: {}, body: "Internal Server Error" };
    };
    return kinds;
  };
  const RESTING = "javstash/lists-rest";
  const BY_ID = (n: number) => Array.from({ length: n }, () => "ScenesById");

  describe("when JAVStash's lists hang", () => {
    it("shows a page of 40 all the same, and asks by id alone for some minutes, whatever instance answers", withClock(T0, async () => {
      const w = await walked(many(200));
      const kinds = slow(w, { list: Infinity });
      const began = Date.now();
      assert.deepEqual(ids(await list(w, { per_page: 40 })), upTo(40));
      assert.ok(Date.now() - began < 10_000, `${Date.now() - began} ms`);
      assert.deepEqual(kinds.splice(0), ["ScenesInStretch", ...BY_ID(4)]);
      restartInstanceForTest(w.h);
      assert.deepEqual(ids(await list(w, { per_page: 40, page: 2 })), upTo(40, 41));
      assert.deepEqual(kinds.splice(0), BY_ID(4));
      mock.timers.setTime(Date.now() + 15 * 60_000);
      delete w.instead.answer;
      const { asked } = await asking(w, () => list(w, { per_page: 40, page: 3 }));
      assert.deepEqual(asked.map((a) => a.kind), ["ScenesInStretch"]);
    }));

    it("does so after one that failed too", withClock(T0, async () => {
      const w = await walked(many(200));
      const kinds = slow(w, { list: { status: 500 } });
      for (const page of [1, 2]) assert.deepEqual(ids(await list(w, { per_page: 25, page })), upTo(25, 25 * page - 24));
      assert.deepEqual(kinds, ["ScenesInStretch", ...BY_ID(3), ...BY_ID(3)]);
    }));

    it("asks for none where the time left is not enough for both", withClock(T0, async () => {
      const w = await walked(many(60));
      const kinds = slow(w, { list: Infinity });
      const got = await fetchById(w.h, upTo(40), Date.now() + 6_000);
      assert.deepEqual([got.size, kinds], [40, BY_ID(4)]);
    }));

    it("keeps nothing of one that comes", withClock(T0, async () => {
      const w = await walked(many(60));
      const kept = async () => (await w.h.kv.list("javstash/")).filter((key) => !key.startsWith("javstash/sent/"));
      const before = await kept();
      const { asked } = await asking(w, () => list(w, { per_page: 25 }));
      assert.deepEqual([asked.map((a) => a.kind), await kept()], [["ScenesInStretch"], before]);
    }));
  });

  describe("when JAVStash is slow", () => {
    it("waits for a stretch that takes its time, and goes on asking for them", withClock(T0, async () => {
      const w = await walked(many(200));
      const kinds = slow(w, { list: 4_500 });
      for (const page of [1, 2]) assert.deepEqual(ids(await list(w, { per_page: 40, page })), upTo(40, 40 * page - 39));
      assert.deepEqual(kinds, ["ScenesInStretch", "ScenesInStretch"]);
      assert.equal(await w.h.kv.get(RESTING), null);
    }));

    it("does not take its lists to hang where those asked for by id do not come either, nor where one was given less time", withClock(T0, async () => {
      const w = await walked(many(200));
      slow(w, { list: 9_000, byId: () => 9_000 });
      await list(w, { per_page: 40 }).catch(() => undefined);
      assert.equal(await w.h.kv.get(RESTING), null);
      const kinds = slow(w, { list: 4_000 });
      const got = await fetchById(w.h, upTo(40, 81), Date.now() + 7_000);
      assert.deepEqual([got.size, kinds], [40, ["ScenesInStretch", ...BY_ID(4)]]);
      assert.equal(await w.h.kv.get(RESTING), null);
    }));

    it("keeps what came as the time ran out, so that the next ask goes on from it", withClock(T0, async () => {
      const w = await walked(many(300).map((s, i) => (i % 5 === 0 ? { ...s, title: `Lantern ${i}` } : s)));
      const wanted = Array.from({ length: 40 }, (_, i) => javs(1 + 5 * i));
      const kinds = slow(w, { byId: (_, nth) => (nth < 2 ? 1_800 : 30_000) });
      const ask = () => list(w, { q: "lantern", per_page: 40 });
      await assert.rejects(ask(), /not found yet|took too long|again/i);
      assert.deepEqual(w.held().sort(), wanted.slice(0, 20).sort(), "the two requests that came");
      kinds.length = 0;
      slow(w);
      const { got, asked } = await asking(w, ask);
      assert.deepEqual(ids(got), wanted);
      assert.deepEqual(asked.flatMap((a) => Object.values(a.variables)).sort(), wanted.slice(20).map((id) => id.slice(5)).sort(), "and no more than the others");
    }));

    /** A call of Ether's own app. */
    const vela = async (w: JavStashInstall, route: "search" | "expand", body: object) => {
      const reply = await handle({ method: "POST", path: `/ether/v1/kinds/scene/${route}`, headers: {}, body: JSON.stringify(body) }, asJobHost(w.h));
      return reply.status === 200 ? (reply.body as unknown as { items: { id: string }[] }).items.map((i) => i.id) : [];
    };
    for (const [what, n, ask] of [
      ["a list", 40, async (w: JavStashInstall) => ids(await list(w, { q: "lantern", per_page: 40 }).catch(() => ({ count: 0, scenes: [] })))],
      ["a search in Vela, which waits for 4 s", 40, (w: JavStashInstall) => vela(w, "search", { query: "lantern", limit: 40 })],
      ["a Performer opened in Vela", 20, (w: JavStashInstall) => vela(w, "expand", { facet: "performers", value: "Wren Alder" })],
    ] as const) {
      it(`leaves what did not come to Background work: ${what}`, withClock(T0, async () => {
        const w = await walked(many(400).map((s, i) => (i % 5 === 0 ? { ...s, title: `Lantern ${i}`, performers: [wren] } : s)));
        const wanted = Array.from({ length: n }, (_, i) => javs(1 + 5 * i));
        slow(w, { byId: (_, nth) => (nth === 0 ? 1_100 : 30_000) });
        const began = Date.now();
        await ask(w);
        assert.deepEqual(w.held().sort(), wanted.slice(0, 10).sort(), "the ten that came");
        assert.ok(Date.now() - began <= 13_000);
        delete w.instead.answer;
        await w.workUntil(() => wanted.every((id) => w.held().includes(id)));
        const { got, asked } = await asking(w, () => ask(w));
        // Ether's own page of a Performer has those held, and is given the ones after.
        assert.deepEqual(got.filter((id) => wanted.includes(id)).sort(), n === 20 ? [] : [...wanted].sort());
        assert.ok(!asked.some((a) => Object.values(a.variables).some((id) => wanted.includes(`javs-${String(id)}`))), "none is asked for again");
      }));
    }
  });
});

describe("when JAVStash answers a page in part", () => {
  const MIN = 60_000;
  /** `n` Scenes far apart that a search finds, of `all`. */
  const lanterns = (n: number, over: object = {}) => many(5 * n).map((s, i) => (i % 5 === 0 ? { ...s, title: `Lantern ${i}`, ...over } : s));
  const wanted = (n: number, from = 0) => Array.from({ length: n }, (_, i) => javs(1 + 5 * (from + i)));
  const search = (w: JavStashInstall, page = 1, per_page = 40) => list(w, { q: "lantern", per_page, page });
  const kindOf = (request: HostFetchRequest) => /^query (\w+)/.exec((JSON.parse(String(request.body)) as { query: string }).query)![1]!;
  /** The page as an app that asks again gets it, and how often it did; each answer that is no page says so. */
  const askedUntil = async (ask: () => Promise<Awaited<ReturnType<typeof list>>>, between = () => {}) => {
    for (let asks = 1; asks <= 6; asks++) {
      const got = await ask().catch((caught: unknown) => (assert.match(String(caught), /PAGE_NOT_FOUND_YET/), null));
      if (got) return { got, asks };
      between();
    }
    throw new Error("no page in six asks");
  };
  /** So many requests are in this minute already, as of the covers of what was scrolled past. */
  const taken = async (w: JavStashInstall, n: number) => {
    for (const key of await w.h.kv.list("javstash/sent/")) await w.h.kv.delete(key);
    for (let i = 0; i < n; i++) await w.h.kv.put(`javstash/sent/${Date.now()}_cover${i}_${i}`, "1");
  };

  for (const status of [429, 403]) {
    it(`asks nothing after a ${status} but what was on its way, whichever of four requests it answers, though one refused before`, withClock(T0, async () => {
      const parent = { id: uuid(901), name: "Pier", aliases: [], parent: null };
      for (let nth = 0; nth < 4; nth++) {
        const w = await walked(lanterns(60, { studio: maker(902, "Pier - Lanterns", parent) }));
        const refusal = { status, headers: {}, body: "" };
        w.instead.answer = () => refusal;
        await search(w).catch(() => undefined);
        mock.timers.setTime(Date.now() + 2 * MIN);
        const kinds: string[] = [];
        w.instead.answer = (request) => (kinds.push(kindOf(request)) === nth + 1 ? refusal : undefined);
        await search(w).catch(() => undefined);
        assert.deepEqual(kinds, Array(4).fill("ScenesById"), `the ${nth + 1}. refused`);
        restartInstanceForTest(w.h);
        for (const page of [1, 2]) await search(w, page).catch(() => undefined);
        mock.timers.setTime(Date.now() + 1.5 * MIN);
        await search(w).catch(() => undefined);
        assert.equal(kinds.length, 4, "for two minutes, as it was the second in a row");
      }
    }));
  }

  for (const [all, size, room] of [[180, 40, 2], [750, 40, 2], [750, 40, 5], [750, 100, 2], [180, 40, 0]] as const) {
    it(`shows no page with a hole where the minute has room for ${room} requests: ${size} of ${all} Scenes`, withClock(T0, async () => {
      const w = await walked(lanterns(all));
      await taken(w, 54 - room);
      const { got, asks } = await askedUntil(() => search(w, 1, size), () => mock.timers.setTime(Date.now() + 35_000));
      assert.deepEqual(ids(got), wanted(size));
      assert.ok(asks <= 3, `${asks} asks`);
      if (size === 40 && room > 0) assert.equal(asks, 1, "asked for in as few requests as there is room for");
      assert.deepEqual(ids((await askedUntil(() => search(w, 2, size), () => mock.timers.setTime(Date.now() + 35_000))).got), wanted(size, size));
    }));
  }

  it("goes on at the next ask from the first Scene that did not come, and has each once", withClock(T0, async () => {
    for (let nth = 0; nth < 4; nth++) {
      const w = await walked(lanterns(180));
      let sent = 0;
      w.instead.answer = () => (sent++ === nth ? { status: 500, headers: {}, body: "Internal Server Error" } : undefined);
      const { got, asks } = await askedUntil(() => search(w));
      assert.deepEqual([ids(got), asks, sent], [wanted(40), 2, 5], `the ${nth + 1}. failed`);
      assert.deepEqual(ids((await askedUntil(() => search(w, 2))).got), wanted(40, 40));
    }
  }));

  it("shows the others after some asks where some never come, and those first as soon as they do", withClock(T0, async () => {
    const w = await walked(lanterns(180));
    const never = new Set(wanted(10, 10).map((id) => id.slice(5)));
    w.instead.answer = (request) => (Object.values((JSON.parse(String(request.body)) as { variables: object }).variables).some((id) => never.has(String(id))) ? { status: 500, headers: {}, body: "" } : undefined);
    const { got } = await askedUntil(() => search(w));
    assert.deepEqual(ids(got).slice(0, 30), [...wanted(10), ...wanted(20, 20)]);
    delete w.instead.answer;
    assert.deepEqual(ids((await askedUntil(() => search(w, 2))).got).slice(0, 10), wanted(10, 10));
  }));

  it("shows Vela's search what came, as no page is asked for after it", withClock(T0, async () => {
    const w = await walked(lanterns(180));
    let sent = 0;
    w.instead.answer = () => (sent++ === 0 ? { status: 500, headers: {}, body: "" } : undefined);
    const ask = async () => ((await handle({ method: "POST", path: "/ether/v1/kinds/scene/search", headers: {}, body: JSON.stringify({ query: "lantern", limit: 40 }) }, asJobHost(w.h))).body as unknown as { items: { id: string }[] }).items.map((i) => i.id);
    assert.ok((await ask()).length >= 30);
    assert.match(String(await w.h.kv.get("scene-index/ahead")), /"hides":true/, "one that a Rule hides is not noted as looked up");
    await w.workUntil(() => wanted(40).every((id) => w.held().includes(id)));
    assert.deepEqual(await ask(), wanted(40));
  }));

  it("asks once a page for the Studios beside one named after its parent", withClock(T0, async () => {
    const parent = { id: uuid(901), name: "Pier", aliases: [], parent: null };
    const w = await walked(lanterns(60, { studio: maker(902, "Pier - Lanterns", parent) }));
    const { got, asked } = await asking(w, () => search(w));
    assert.deepEqual([ids(got), asked.map((a) => a.kind)], [wanted(40), [...Array(4).fill("ScenesById"), "SisterStudios"]]);
  }));

  it("leaves Background work no more than a page of what did not come at all", withClock(T0, async () => {
    const w = await walked(lanterns(750));
    // Some far down the list are held.
    assert.deepEqual(ids(await search(w, 8, 45)), wanted(45, 315));
    await w.h.kv.delete("scene-index/ahead");
    w.instead.answer = () => ({ status: 500, headers: {}, body: "" });
    const shown = await search(w).catch(() => null);
    const ahead = (JSON.parse((await w.h.kv.get("scene-index/ahead")) ?? "[]") as { ids: string[] }[])[0]!;
    assert.deepEqual([shown?.scenes.length, ahead.ids], [40, wanted(40)]);
  }));

  /** Scene `n` of the search fails every request it is in, until it is let go. */
  const failing = (w: JavStashInstall, ...ns: number[]) => {
    const bad = new Set(ns.map((n) => uuid(1 + 5 * (n - 1))));
    w.instead.answer = (request) => {
      const those = Object.values((JSON.parse(String(request.body)) as { variables: object }).variables);
      return those.some((id) => bad.has(String(id))) ? { status: 500, headers: {}, body: "" } : undefined;
    };
  };
  const numbersOf = (some: string[]) => some.map((id) => (Number(id.slice(-12)) - 1) / 5 + 1);
  const numbers = (to: number, from = 1) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const kodi = async (w: JavStashInstall, page: number) => {
    const query = "query findScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title } } }";
    const variables = { filter: { q: "lantern", page, per_page: 40, sort: "date", direction: "DESC" }, scene_filter: {} };
    const { scenes } = (await stashGraphQL(w, "findScenes", query, variables)).findScenes as { scenes: { id: string }[] };
    return numbersOf(scenes.map((s) => s.id));
  };

  for (const [bad, between] of [[15, "nothing"], [15, "Background work"], [55, "nothing"], [55, "Background work"]] as const) {
    it(`goes on through the whole list where Scene ${bad} always fails, ${between} done between the asks`, withClock(T0, async () => {
      const w = await walked(lanterns(180));
      failing(w, bad);
      const shown: number[] = [];
      const asks: number[] = [];
      for (const page of [1, 2, 3]) {
        const got = await askedUntil(() => search(w, page));
        asks.push(got.asks);
        shown.push(...numbersOf(ids(got.got)));
        if (between === "Background work") await w.work();
        mock.timers.setTime(Date.now() + 70_000);
      }
      const ten = numbers(bad + 5, bad - 4);
      assert.equal(shown.length, 120);
      assert.equal(new Set(shown).size, 120, "each once");
      assert.deepEqual(numbers(130).filter((n) => !shown.includes(n)), ten, "all but those asked for along with it");
      assert.ok(asks.reduce((a, b) => a + b) <= 6, `${asks} asks`);
      delete w.instead.answer;
      assert.deepEqual(numbersOf(ids((await askedUntil(() => search(w, 4))).got)), [...ten, ...numbers(160, 131)]);
      // Opened again, page 1 is not waited for as at first.
      failing(w, bad);
      restartInstanceForTest(w.h);
      assert.equal((await askedUntil(() => search(w))).asks, 1);
    }));
  }

  it("goes on past several that always fail, in one page and in those after", withClock(T0, async () => {
    const w = await walked(lanterns(300));
    failing(w, 15, 35, 75);
    const shown: number[] = [];
    let asks = 0;
    for (const page of [1, 2, 3, 4]) {
      const got = await askedUntil(() => search(w, page));
      asks += got.asks;
      shown.push(...numbersOf(ids(got.got)));
      mock.timers.setTime(Date.now() + 70_000);
    }
    assert.equal(new Set(shown).size, 160);
    assert.ok(asks <= 12, `${asks} asks`);
  }));

  it("goes on where a Scene is always too slow, whose request takes all the time there is", withClock(T0, async () => {
    const w = await walked(lanterns(180));
    w.instead.answer = (request) => {
      const isSlow = Object.values((JSON.parse(String(request.body)) as { variables: object }).variables).includes(uuid(71));
      if (!isSlow) return;
      mock.timers.setTime(Date.now() + request.timeoutMs!);
      throw new Error("host call timed out");
    };
    const shown: number[] = [];
    for (const page of [1, 2, 3]) shown.push(...numbersOf(ids((await askedUntil(() => search(w, page))).got)));
    assert.deepEqual([shown.length, new Set(shown).size, shown.some((n) => n > 10 && n <= 20)], [120, 120, false]);
  }));

  it("leaves Background work the Scenes after those that fail, which are asked for by themselves", withClock(T0, async () => {
    const w = await walked(lanterns(180));
    failing(w, 15);
    await askedUntil(() => search(w));
    await w.work();
    const held = numbersOf(w.held()).sort((a, b) => a - b);
    assert.deepEqual(numbers(90, 51).filter((n) => !held.includes(n)), []);
  }));

  it("shows Kodi what came, and what did not come first on the next page", withClock(T0, async () => {
    for (const what of ["fails", "is slow"] as const) {
      const w = await walked(lanterns(180));
      let sent = 0;
      w.instead.answer = (request) => {
        if (sent++ !== 0) return;
        if (what === "fails") return { status: 500, headers: {}, body: "" };
        mock.timers.setTime(Date.now() + request.timeoutMs!);
        throw new Error("host call timed out");
      };
      const first = await kodi(w, 1);
      assert.ok(first.length >= 30, `${what}: ${first.length} shown`);
      const pages = [first, await kodi(w, 2), await kodi(w, 3)];
      assert.deepEqual(pages[1]!.slice(0, 10), numbers(10), what);
      const all = pages.flat();
      assert.deepEqual([...all].sort((a, b) => a - b), numbers(all.length), `${what}: each once, and none left out`);
    }
  }));

  it("goes on in Kodi through the whole list where a Scene always fails", withClock(T0, async () => {
    const w = await walked(lanterns(180));
    failing(w, 15);
    const all: number[] = [];
    for (const page of [1, 2, 3]) {
      all.push(...(await kodi(w, page)));
      mock.timers.setTime(Date.now() + 70_000);
    }
    assert.deepEqual([...all].sort((a, b) => a - b), numbers(130).filter((n) => n < 11 || n > 20));
  }));

  it("shows Kodi no Scene from far down the list where the minute is full", withClock(T0, async () => {
    const w = await walked(lanterns(750));
    await search(w, 8, 45);
    await taken(w, 53);
    let sent = 0;
    w.instead.answer = () => (sent++ === 0 ? undefined : { status: 500, headers: {}, body: "" });
    const [first, second] = [await kodi(w, 1), (mock.timers.setTime(Date.now() + 70_000), delete w.instead.answer, await kodi(w, 2))];
    assert.deepEqual([...first, ...second], numbers(first.length + second.length));
  }));
});
