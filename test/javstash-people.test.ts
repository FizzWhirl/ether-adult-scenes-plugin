// JAVStash's Performers, Studios and Tags in the apps (docs/javstash/spec.md, "Performers, Studios and Tags"), with JAVStash alone and
// beside StashDB and ThePornDB, driven as an app drives the plugin. JAVStash's fake fails the test when a rule of JAVStash's is broken.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";

import { indexWalked } from "../src/catalogue/index-writes.ts";
import { inGroups } from "../src/http-many.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { handle } from "../src/plugin.ts";
import { withPluginIds } from "../src/javstash/source.ts";
import type { StashPerformer, StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { credit, DAY, javs, type JavStashInstall, javStashInstall, list, maker, T0, tag, theirs, uuid } from "../src/testing/javstash-install.ts";
import { STASH_GRAPHQL, stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbPerformer, TpdbSite } from "../src/theporndb/client.ts";
import { JAV_TAG } from "../src/catalogue/type-tags.ts";

type Kind = "Performers" | "Studios" | "Tags";
interface Row {
  id: string;
  name: string;
  scene_count: number;
  favorite: boolean;
  image_path: string | null;
}
const FIELDS: Record<Kind, string> = { Performers: "performers", Studios: "studios", Tags: "tags" };
const FILTERS: Record<Kind, string> = { Performers: "performer_filter", Studios: "studio_filter", Tags: "tag_filter" };

/** A page of a list, as StashFlow asks for it. */
async function page(w: Pick<JavStashInstall, "h">, kind: Kind, filter: Record<string, unknown> = {}, criteria: Record<string, unknown> = {}, viewer = "7"): Promise<{ count: number; rows: Row[] }> {
  const query = `query Find${kind}($filter: FindFilterType) { find${kind}(filter: $filter) { count ${FIELDS[kind]} { id name scene_count favorite image_path } } }`;
  const found = (await stashGraphQL(w, `Find${kind}`, query, { filter: { page: 1, per_page: 25, ...filter }, [FILTERS[kind]]: criteria }, viewer))[`find${kind}`] as { count: number } & Record<string, Row[]>;
  return { count: found.count, rows: found[FIELDS[kind]]! };
}
const names = ({ rows }: { rows: Row[] }) => rows.map((r) => r.name);
const open = async (w: Pick<JavStashInstall, "h">, kind: "Performer" | "Studio" | "Tag", id: string) =>
  (await stashGraphQL(w, `Find${kind}`, `query Find${kind}($id: ID!) { find${kind}(id: $id) { id name scene_count image_path } }`, { id }, "7"))[`find${kind}`] as Row | null;
const star = async (w: Pick<JavStashInstall, "h">, kind: "Performer" | "Studio" | "Tag", id: string) =>
  stashGraphQL(w, `Update${kind}Favorite`, `mutation Update${kind}Favorite($id: ID!, $favorite: Boolean!) { ${kind.toLowerCase()}Update(input: { id: $id, favorite: $favorite }) { id favorite } }`, { id, favorite: true }, "7");

const person = (n: number, over: object = {}) => credit(5000 + n, `人物${n}`, { aliases: [`Person ${n}`], ...over });
const PERSON = (n: number) => javs(5000 + n);
/** `n` Scenes with a Performer each, the first in every third Scene too; 30 labels and 40 Tags among them. */
const catalogue = (n = 300) =>
  Array.from({ length: n }, (_, i): StashScene => theirs(i + 1, {
    performers: i > 0 && i % 3 === 0 ? [person(i + 1), person(1)] : [person(i + 1)],
    studio: maker(6000 + (i % 30), `Label ${i % 30}`),
    tags: [tag(7000 + (i % 40), `タグ${i % 40}`)],
  }));

const withPictures = (w: JavStashInstall) => {
  w.db.details.performer = (p) => ({ images: [{ url: `https://javstash.org/images/${p.id}`, width: 300 }], created: "2026-01-01T00:00:00Z", updated: "2026-01-02T00:00:00Z" });
  w.db.details.studio = (s) => ({ images: [{ url: `https://javstash.org/images/${s.id}`, width: 300 }], created: "2026-01-01T00:00:00Z", updated: "2026-01-02T00:00:00Z" });
};

/** An install whose Scene index and orders by number of Scenes are made, with nothing of JAVStash's asked yet but for them. Nobody had a picture then, so none is kept. */
async function ready(scenes: StashScene[], over: Parameters<typeof javStashInstall>[1] = {}) {
  const w = javStashInstall(scenes, over);
  await w.work();
  withPictures(w);
  // The minute's requests of the walk are over, and another instance answers.
  mock.timers.setTime(Date.now() + 2 * 60_000);
  restartInstanceForTest(w.h);
  w.site.asked.length = 0;
  return w;
}
/** How many requests JAVStash was sent by `does`. */
async function requests(w: JavStashInstall, does: () => Promise<unknown>): Promise<number> {
  const before = w.site.asked.length;
  await does();
  return w.site.asked.length - before;
}
const scroll = async (w: JavStashInstall, kind: Kind, filter: Record<string, unknown> = {}) => {
  const rows: Row[] = [];
  for (let n = 1; n <= 10; n++) rows.push(...(await page(w, kind, { ...filter, page: n })).rows);
  return rows;
};

describe("JAVStash's Performers, Studios and Tags with JAVStash alone", () => {
  it("are listed with the number of Scenes the index has, for a request a page that nobody asked for before", withClock(T0, async () => {
    const w = await ready(catalogue());
    let first!: Awaited<ReturnType<typeof page>>;
    assert.equal(await requests(w, async () => (first = await page(w, "Performers"))), 1);
    assert.equal(first.rows.length, 25);
    assert.equal(first.count, 300);
    assert.ok(first.rows.every((r) => r.id.startsWith("javs-") && r.scene_count > 0));
    const all = await scroll(w, "Performers");
    assert.equal(new Set(all.map((r) => r.id)).size, 250, "none twice");
    assert.equal(w.site.asked.length, 10, "ten pages of 25 before Background work comes to any");

    assert.equal(await requests(w, async () => assert.equal((await page(w, "Studios")).rows[0]!.scene_count, 10)), 1);
    assert.equal(await requests(w, async () => assert.equal((await page(w, "Tags")).count, 41)), 1);
    assert.equal(await requests(w, async () => {
      for (const kind of ["Studios", "Tags"] as const) await page(w, kind);
    }), 0);
  }));

  it("ask for the page's own rows and nothing that is counted, and leave the rest of a hundred to Background work in one request", withClock(T0, async () => {
    const w = await ready(catalogue());
    const asked = (from: number) => w.site.asked.slice(from).filter(({ query }) => /^query (PerformersListed|Named)/.test(query));
    const rowsOf = ({ variables }: { variables: object }) => Object.keys(variables).length;
    for (const [kind, all] of [["Performers", 300], ["Studios", 30], ["Tags", 40]] as const) {
      let { length } = w.site.asked;
      await page(w, kind);
      assert.deepEqual(asked(length).map(rowsOf), [25], kind);
      assert.doesNotMatch(asked(length)[0]!.query, /count\b/, kind);
      await w.work();
      assert.deepEqual(asked(length).map(rowsOf), [25, Math.min(100, all) - 25], kind);
      ({ length } = w.site.asked);
      restartInstanceForTest(w.h);
      const pages = Math.min(4, Math.ceil(all / 25));
      for (let n = 2; n <= pages; n++) await page(w, kind, { page: n });
      assert.deepEqual(asked(length), [], kind);
      await w.work();
      assert.deepEqual(asked(length).map(rowsOf), all > 100 ? [100] : [], `${kind}: the next hundred, once the last page of these is open`);
    }
  }));

  it("ask nothing again for a list seen again soon, on another instance too, and ask once after ten minutes", withClock(T0, async () => {
    const w = await ready(catalogue(60));
    const seen = await page(w, "Performers");
    restartInstanceForTest(w.h);
    assert.equal(await requests(w, async () => assert.deepEqual(await page(w, "Performers"), seen)), 0);
    mock.timers.setTime(Date.now() + 11 * 60_000);
    assert.equal(await requests(w, () => page(w, "Performers")), 1);
    w.h.evictCache();
    assert.equal(await requests(w, async () => assert.deepEqual(names(await page(w, "Performers")), names(seen))), 1, "Ether's cache dropped it");
  }));

  it("are put in order by their Scenes from the index, a page in one request", withClock(T0, async () => {
    const w = await ready(catalogue());
    const by = { sort: "scenes_count", direction: "DESC" };
    let first!: Awaited<ReturnType<typeof page>>;
    assert.equal(await requests(w, async () => (first = await page(w, "Performers", by))), 1);
    assert.deepEqual([first.rows[0]!.id, first.rows[0]!.scene_count, first.count], [PERSON(1), 100, 300]);
    assert.match(w.site.asked[0]!.query, /^query PerformersListed/);
    const all = await scroll(w, "Performers", by);
    assert.equal(new Set(all.map((r) => r.id)).size, 250);
    assert.equal(w.site.asked.length, 10);
    for (const kind of ["Studios", "Tags"] as const) assert.ok(await requests(w, async () => assert.ok((await page(w, kind, by)).rows.length >= 25)) <= 1);
    assert.equal(await requests(w, async () => assert.equal((await page(w, "Performers", { ...by, q: "人物29" })).rows.length, 11)), 1);
  }));

  it("are none, with nothing asked, until the index has its first Scenes", withClock(T0, async () => {
    const w = javStashInstall(catalogue(60));
    for (const kind of ["Performers", "Studios", "Tags"] as const) assert.deepEqual(await page(w, kind), { count: 0, rows: [] });
    assert.equal(w.site.asked.length, 0);
  }));

  it("are sorted and filtered here, by JAVStash's own list where only it can tell, and what nobody can is refused by name", withClock(T0, async () => {
    const w = await ready(catalogue(60).map((s, i) => ({ ...s, performers: s.performers.map((p) => ({ ...p, performer: { ...p.performer, birth_date: `${1930 + i}-01-01`, ethnicity: i % 2 ? "ASIAN" : "MIXED" } })) }) as StashScene));
    const { count, rows } = await page(w, "Performers", { sort: "birthdate", direction: "DESC" }, { ethnicity: { value: "ASIAN", modifier: "EQUALS" } });
    assert.deepEqual([count, rows[0]!.id, w.db.directoryAsked.length], [30, PERSON(60), 0]);
    assert.equal((await page(w, "Performers", { sort: "debut", direction: "DESC" })).count, 60);
    const { sort, direction, per_page } = w.db.directoryAsked.at(-1)!;
    assert.deepEqual([sort, direction, per_page], ["DEBUT", "DESC", 100]);
    assert.equal((await page(w, "Performers", {}, { scene_count: { value: 5, modifier: "GREATER_THAN" } })).count, 1);
    const random = async (seed: number) => (await page(w, "Performers", { sort: `random_${seed}` })).rows.map((r) => r.id);
    assert.deepEqual(await random(4), await random(4));
    assert.notDeepEqual(await random(4), await random(5));
    for (const [filter, criteria] of [[{ sort: "height" }, {}], [{}, { height_cm: { value: 160, modifier: "GREATER_THAN" } }]] as const) {
      const { body } = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "7" }, body: { operationName: "FindPerformers", query: "query FindPerformers { x }", variables: { filter: { page: 1, per_page: 25, ...filter }, performer_filter: criteria } } }, w.h);
      const { errors } = (typeof body === "string" ? JSON.parse(body) : body) as { errors: { message: string }[] };
      assert.match(errors[0]!.message, /no Catalogue source (has such a sort|filters)/);
      assert.doesNotMatch(errors[0]!.message, /StashDB/);
    }
  }));

  it("are found by a name in Japanese or in Latin letters", withClock(T0, async () => {
    const w = await ready(catalogue(60));
    for (const q of ["人物42", "person 42"]) assert.deepEqual((await page(w, "Performers", { q })).rows.map((r) => r.id), [PERSON(42)]);
    assert.deepEqual(names(await page(w, "Studios", { q: "label 7" })), ["Label 7", "Label 17", "Label 27"], "the whole name first");
    assert.deepEqual(names(await page(w, "Tags", { q: "タグ33" })), ["タグ33"]);
  }));

  it("are found by a Latin name JAVStash has as an alias alone, which its own list does not read", withClock(T0, async () => {
    const sora = credit(1, "空", { aliases: ["Minato Sora"], gender: "FEMALE", birth_date: "1999-01-01" });
    const sota = credit(2, "蒼", { aliases: ["Minato Sota"], gender: "FEMALE", birth_date: "1990-01-01" });
    const together = [credit(3, "陸", { aliases: ["Minato Riku"], birth_date: "1999-01-01" }), credit(4, "海", { aliases: ["Umi Sora"] })];
    const w = await ready([
      ...Array.from({ length: 90 }, (_, i) => theirs(i + 1, { performers: [sora] })), ...Array.from({ length: 50 }, (_, i) => theirs(i + 101, { performers: [sota] })),
      theirs(201, { performers: together }), theirs(202, { performers: [credit(5, "森", { aliases: ["Mori"] })], title: "Minato Sora" }),
    ], { settings: { javstashLanguage: "javstash" } });
    const own = await w.db.performers({ page: 1, per_page: 25, sort: "NAME", direction: "ASC", names: "Minato" });
    assert.equal(own.count, 0, "the fake reads no alias, as stash-box does not");
    const found = async (filter: object, criteria = {}) => (await page(w, "Performers", filter as Record<string, unknown>, criteria)).rows.map((r) => r.name);
    assert.ok(await requests(w, async () => {
      for (const q of ["Minato Sota", "sota minato", "minato sot"]) assert.deepEqual(await found({ q }), ["蒼"]);
    }) <= 1, "the row's details, once");
    assert.deepEqual(await found({ q: "minato sora" }), ["空"], "two people have one of the words each, and one a title");
    assert.deepEqual(await found({ q: "minato" }), ["空", "蒼", "陸"], "most Scenes first");
    assert.deepEqual(await found({ q: "minato", sort: "birthdate", direction: "ASC" }), ["蒼", "空", "陸"]);
    assert.deepEqual(await found({ q: "minato", sort: "scenes_count", direction: "ASC" }), ["陸", "蒼", "空"]);
    assert.deepEqual((await found({ q: "minato", sort: "random_7" })).sort(), ["空", "蒼", "陸"].sort());
    assert.deepEqual(await found({ q: "minato" }, { birthdate: { value: "1995-01-01", modifier: "LESS_THAN" } }), ["蒼"]);
    assert.deepEqual(await found({ q: "minato" }, { scene_count: { value: 60, modifier: "GREATER_THAN" } }), ["空"]);
    assert.deepEqual(await found({}, { aliases: { value: "Minato Riku", modifier: "INCLUDES" } }), ["陸"]);
    assert.deepEqual(await found({ q: "空" }), ["空"], "in Japanese");
    assert.deepEqual(await found({ q: "nobody" }), []);
  }));

  it("open, list their Scenes from the index, and a Tag opens by the bare name a Scene has too", withClock(T0, async () => {
    const w = await ready(catalogue());
    assert.equal(await requests(w, async () => {
      assert.deepEqual([(await open(w, "Performer", PERSON(1)))!.scene_count, (await open(w, "Studio", javs(6003)))!.name], [100, "Label 3"]);
      assert.equal((await open(w, "Tag", javs(7005)))!.name, "タグ5");
    }), 3);
    const of = (criteria: object) => list(w, { per_page: 100 }, criteria as Record<string, unknown>);
    // The Scenes themselves, which Ether does not hold, are asked for once.
    for (const id of ["performers", "studios", "tags"] as const) await of({ [id]: { value: [{ performers: PERSON(1), studios: javs(6003), tags: javs(7005) }[id]], modifier: "INCLUDES" } });
    restartInstanceForTest(w.h);
    assert.equal(await requests(w, async () => {
      assert.equal((await of({ performers: { value: [PERSON(1)], modifier: "INCLUDES" } })).count, 100);
      assert.equal((await of({ studios: { value: [javs(6003)], modifier: "INCLUDES" } })).count, 10);
      assert.equal((await of({ tags: { value: [javs(7005)], modifier: "INCLUDES" } })).count, 8);
    }), 0, "their names are kept");
    assert.equal((await open(w, "Tag", "タグ9"))!.id, javs(7009));
  }));

  it("read a Viewer's Favourites, and those a picker holds, in one request a page", withClock(T0, async () => {
    const w = await ready(catalogue(60));
    for (let n = 2; n <= 31; n++) await star(w, "Performer", PERSON(n));
    for (let n = 0; n < 5; n++) await star(w, "Studio", javs(6000 + n));
    await star(w, "Tag", "タグ3");
    const only = { filter_favorites: true };
    assert.equal(await requests(w, async () => {
      const { count, rows } = await page(w, "Performers", {}, only);
      assert.deepEqual([count, rows.length, rows[0]!.id, rows.every((r) => r.favorite)], [30, 25, PERSON(31), true]);
    }), 1);
    await page(w, "Studios", { q: "label" });
    assert.equal(await requests(w, async () => assert.equal((await page(w, "Studios", {}, { favorite: true })).count, 5)), 1);
    assert.deepEqual(names(await page(w, "Tags", {}, { favorite: true })), ["タグ3"]);
    assert.equal(await requests(w, async () => {
      const query = "query FindPerformers($ids: [ID!]) { findPerformers(ids: $ids) { count performers { id name } } }";
      const asked = [PERSON(40), PERSON(41), PERSON(42)];
      const { performers } = (await stashGraphQL(w, "FindPerformers", query, { ids: asked })).findPerformers as { performers: Row[] };
      assert.deepEqual(performers.map((p) => p.id), asked);
    }), 1);
  }));

  it("are listed in Kodi, by its own requests", withClock(T0, async () => {
    const w = await ready(catalogue(150));
    const { operations } = JSON.parse(readFileSync(new URL("./fixtures/kodi-stash-addon-f2cfe6b.json", import.meta.url), "utf8")) as { operations: { name: string; query: string }[] };
    const counts: number[] = [];
    for (const kind of ["Performers", "Studios", "Tags"] as const) {
      const { query } = operations.find((o) => o.name === `find${kind}`)!;
      const variables = { filter: { per_page: -1, sort: "name" }, [FILTERS[kind]]: { scene_count: { modifier: "GREATER_THAN", value: 0 } } };
      const { body } = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "7" }, body: { query, variables } }, w.h);
      const { data } = (typeof body === "string" ? JSON.parse(body) : body) as { data: Record<string, Record<string, Row[]>> };
      counts.push(data[`find${kind}`]![FIELDS[kind]]!.length);
    }
    assert.deepEqual(counts, [150, 30, 41]);
    assert.ok(w.site.asked.length <= 4, `${w.site.asked.length}: a request a hundred rows`);
  }));

  it("count on the home screen, with nothing asked", withClock(T0, async () => {
    const w = await ready(catalogue(60));
    const home = async () => (await stashGraphQL(w, "GetStats", "query GetStats { stats { performer_count studio_count tag_count } }")).stats as Record<string, number>;
    assert.equal(await requests(w, async () => {
      const { performer_count, studio_count, tag_count } = await home();
      assert.deepEqual([performer_count, studio_count, tag_count], [60, 30, 40]);
    }), 0);
  }));

  it("are listed by what is known here while JAVStash does not answer, and still open", withClock(T0, async () => {
    const w = await ready(catalogue(60));
    w.site.down = true;
    const { count, rows } = await page(w, "Performers", { sort: "name" });
    assert.deepEqual([count, rows[0]!.name, rows[0]!.scene_count, rows[0]!.image_path], [60, "Person 1", 20, null]);
    assert.deepEqual([(await open(w, "Studio", javs(6004)))!.name, (await open(w, "Studio", javs(6004)))!.scene_count], ["Label 4", 2]);
  }));

  it("keep within the minute whatever a Viewer does", withClock(T0, async () => {
    const w = await ready(catalogue());
    for (let n = 0; n < 80; n++) await stashGraphQL(w, "FindPerformer", "query FindPerformer($id: ID!) { findPerformer(id: $id) { id } }", { id: PERSON(n + 1) }).catch(() => undefined);
    assert.ok(w.site.asked.length <= 54, `${w.site.asked.length}`);
  }));
});

type Reply = Awaited<ReturnType<typeof handle>> & { blob?: { ref: string } };
/** A picture asked for by the link a row gave. */
const look = async (w: Pick<JavStashInstall, "h">, link: string, headers = {}) =>
  (await handle({ method: "GET", path: `/ether/v1/frontend${link.split("?")[0]}`, query: Object.fromEntries(new URLSearchParams(link.split("?")[1])), headers: { "X-Ether-Viewer": "7", ...headers } }, w.h)) as Reply;
/** Every picture of these rows as an app draws a grid: asked for at once, and answered by Ether's three instances. */
async function lookAt(w: JavStashInstall, rows: Row[]): Promise<Reply[]> {
  const replies: Reply[] = [];
  for (const some of inGroups(rows, 3)) replies.push(...(await Promise.all(some.map((r) => look(w, r.image_path!)))));
  return replies;
}
const shows = (w: JavStashInstall, reply: Reply, id: string) => assert.match(new TextDecoder().decode(w.h.blob(reply.blob!.ref) as Uint8Array), new RegExp(id.slice(5)));
const refusedNow = (reply: Reply) => assert.deepEqual([reply.status, reply.headers!["Cache-Control"], reply.blob], [504, "no-store", undefined]);
const kodi = async (w: JavStashInstall, kind: Kind) => {
  const query = `query find${kind}($filter: FindFilterType) { find${kind}(filter: $filter) { count ${FIELDS[kind]} { id name image_path } } }`;
  const { body } = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "7" }, body: { query, variables: { filter: { per_page: -1 } } } }, w.h);
  return ((typeof body === "string" ? JSON.parse(body) : body) as { data: Record<string, Record<string, Row[]>> }).data[`find${kind}`]![FIELDS[kind]]!;
};

describe("the pictures of JAVStash's Performers and Studios", () => {
  it("show on the first look, a request each, and ask nothing at the next, on another instance too", withClock(T0, async () => {
    const w = await ready(catalogue());
    for (const kind of ["Performers", "Studios"] as const) {
      const before = w.site.pictured.length;
      const { rows } = await page(w, kind);
      for (const [i, reply] of (await lookAt(w, rows)).entries()) shows(w, reply, rows[i]!.id);
      assert.equal(w.site.pictured.length - before, 25, kind);
      restartInstanceForTest(w.h);
      const again = (await page(w, kind)).rows;
      assert.deepEqual(again.map((r) => r.image_path), rows.map((r) => r.image_path), "an app keeps a picture by its address");
      await lookAt(w, again);
      assert.equal(w.site.pictured.length - before, 25, kind);
      // The next kind has a minute of its own here.
      mock.timers.setTime(Date.now() + 65_000);
    }
    assert.equal(w.site.asked.length, 2, "one request a list");
    w.h.evictCache();
    const { rows } = await page(w, "Studios");
    shows(w, (await lookAt(w, rows.slice(0, 1)))[0]!, rows[0]!.id);
  }));

  it("are given to no app and kept nowhere by their address", withClock(T0, async () => {
    const w = await ready(catalogue(30));
    const shown = [await page(w, "Performers"), await page(w, "Studios"), await page(w, "Tags"), await open(w, "Performer", PERSON(2)), await open(w, "Studio", javs(6002)), await kodi(w, "Performers")];
    await lookAt(w, (await page(w, "Studios")).rows.slice(0, 3));
    assert.doesNotMatch(JSON.stringify(shown), /javstash\.org/);
    assert.doesNotMatch(JSON.stringify(await Promise.all((await w.h.kv.list()).map((key) => w.h.kv.get(key)))), /javstash\.org\/images/);
  }));

  it("leave room in the minute for the page a row is opened on, and come at the same address once there is some", withClock(T0, async () => {
    const w = await ready(catalogue());
    const { rows } = await page(w, "Performers", { per_page: 100 });
    const first = await lookAt(w, rows);
    // The list itself was one of the 45. Of three asked at once for the last place none may have it.
    const came = first.filter((r) => r.blob).length;
    assert.ok(came >= 42 && came <= 44, `${came}`);
    first.filter((r) => !r.blob).forEach(refusedNow);
    const late = rows[first.findIndex((r) => !r.blob)]!;
    const opened = (await open(w, "Performer", late.id))!;
    shows(w, await look(w, opened.image_path!), late.id);
    shows(w, await look(w, late.image_path!), late.id);
    assert.ok(w.site.asked.length + w.site.pictured.length <= 54);
    const missing = rows.filter((_, i) => !first[i]!.blob);
    for (const from of [0, 40]) {
      mock.timers.setTime(Date.now() + 65_000);
      const some = missing.slice(from, from + 40);
      for (const [i, reply] of (await lookAt(w, some)).entries()) shows(w, reply, some[i]!.id);
    }
    assert.equal(w.site.pictured.length, 100, "each once");
  }));

  it("show on a Scene's page at once, a full list's before them, and on cards only where a copy is kept", withClock(T0, async () => {
    const w = await ready(catalogue());
    const PAGE = "query FindScene($id: ID) { findScene(id: $id) { id performers { id image_path birthdate } } }";
    const cards = async () => {
      const LIST = "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { scenes { id performers { id image_path } } } }";
      const { scenes } = (await stashGraphQL(w, "FindScenes", LIST, { filter: { page: 1, per_page: 40, sort: "date", direction: "DESC" } }, "7")).findScenes as { scenes: { id: string; performers: Row[] }[] };
      return scenes;
    };
    const [, , , fourth] = await cards();
    assert.ok((await cards()).every((s) => s.performers.every((p) => p.image_path === null)));
    await lookAt(w, (await page(w, "Performers", { per_page: 100, sort: "name", direction: "DESC" })).rows);
    w.site.asked.length = 0;
    const before = w.site.pictured.length;
    const { performers } = (await stashGraphQL(w, "FindScene", PAGE, { id: fourth!.id }, "7")).findScene as { performers: Row[] };
    assert.equal(performers.length, 2);
    for (const p of performers) shows(w, await look(w, p.image_path!), p.id);
    assert.equal(w.site.asked.length, 1, "their pictures and birthdays together");
    assert.ok(w.site.pictured.length - before <= 2);
    const sent = w.at.length;
    restartInstanceForTest(w.h);
    const shown = new Map((await cards()).flatMap((s) => s.performers.map((p) => [p.id, p.image_path] as const)).filter(([, link]) => link));
    assert.deepEqual([...shown.keys()].sort(), performers.map((p) => p.id).sort());
    for (const [id, link] of shown) shows(w, await look(w, link!), id);
    assert.equal(w.at.length, sent, "nothing asked for a card");
    w.h.evictCache();
    assert.ok((await cards()).every((s) => s.performers.every((p) => p.image_path === null)), "nor once the copies are gone");
  }));

  it("asked for by several apps at once are one request", withClock(T0, async () => {
    const w = await ready(catalogue(30));
    const [row] = (await page(w, "Performers")).rows;
    for (const reply of await Promise.all([look(w, row!.image_path!), look(w, row!.image_path!), look(w, `${row!.image_path}&own=1`)])) shows(w, reply, row!.id);
    assert.equal(w.site.pictured.length, 1);
  }));

  it("are not said to be there where JAVStash has none, for a week after it had not", withClock(T0, async () => {
    const w = await ready(catalogue(10));
    const facts = w.db.details.performer!;
    const images: Record<string, object[]> = { 人物3: [], 人物4: [{ url: "https://example.com/images/a.jpg", width: 300 }], 人物5: [{ url: `https://javstash.org/images/${uuid(1)}`, width: -1 }] };
    w.db.details.performer = (p) => ({ ...facts(p), ...(images[p.name] ? { images: images[p.name] as StashPerformer["images"] } : {}) });
    const without = async () => (await page(w, "Performers", { sort: "name" })).rows.filter((r) => r.image_path === null).map((r) => r.name).sort();
    assert.deepEqual(await without(), ["Person 3", "Person 4", "Person 5"]);
    w.site.picture = () => ({ status: 404, bodyBase64: "" });
    const link = (await open(w, "Performer", PERSON(7)))!.image_path!;
    assert.equal((await look(w, link)).status, 404);
    assert.deepEqual(await without(), ["Person 3", "Person 4", "Person 5", "Person 7"]);
    assert.equal((await open(w, "Performer", PERSON(7)))!.image_path, null);
    w.site.picture = () => ({});
    mock.timers.setTime(Date.now() + 7 * DAY);
    assert.deepEqual(await without(), ["Person 3", "Person 4", "Person 5"]);
  }));

  it("that do not come are an error no app keeps, after which nobody waits for a minute", withClock(T0, async () => {
    const w = await ready(catalogue(30));
    const { rows } = await page(w, "Performers");
    refusedNow(await look(w, rows[0]!.image_path!, { "X-Ether-Deadline": new Date(Date.now() + 14_000).toISOString() }));
    assert.equal(w.site.pictured.length, 0, "it had waited too long to be taken");
    w.site.down = true;
    for (const row of rows.slice(0, 3)) refusedNow(await look(w, row.image_path!));
    assert.equal(w.site.pictured.length, 1);
    w.site.down = false;
    mock.timers.setTime(Date.now() + 65_000);
    shows(w, await look(w, rows[0]!.image_path!), rows[0]!.id);
  }));

  it("are in Kodi's list as links that need no sign-in, as many as come in its time", withClock(T0, async () => {
    const w = await ready(catalogue(30));
    w.h.origin = "https://ether.example";
    for (const kind of ["Performers", "Studios"] as const) {
      const before = w.site.pictured.length;
      const rows = await kodi(w, kind);
      assert.equal(rows.length, 30);
      for (const row of rows) assert.match(row.image_path!, /^https:\/\/ether\.example\//);
      assert.ok((await kodi(w, kind)).every((r) => r.image_path !== ""));
      assert.equal(w.site.pictured.length - before, 30);
      mock.timers.setTime(Date.now() + 65_000);
    }
  }));
});

describe("JAVStash's Performers, Studios and Tags while JAVStash is asked nothing", () => {
  /** A few Scenes of 60 are held in Ether; the rest are the index's alone. */
  async function held() {
    const w = await ready(catalogue(60), { settings: { javstashRecentDays: 6 } });
    await w.post("/ether/action/start-import");
    await w.runNow();
    await w.work();
    mock.timers.setTime(Date.now() + 2 * 60_000);
    assert.ok(w.held().length >= 4 && w.held().length < 10, `${w.held().length}`);
    return w;
  }

  it("are those of the Scenes Ether holds, from the answer on that tells of the key's rejection", withClock(T0, async () => {
    const w = await held();
    const before = await page(w, "Performers");
    assert.equal(before.count, 60);
    await look(w, before.rows[0]!.image_path!);
    w.instead.answer = () => ({ status: 401, headers: {}, body: "Unauthorized" });
    mock.timers.setTime(Date.now() + 11 * 60_000);
    const sent = w.at.length;
    await page(w, "Performers");
    for (const round of ["the first answers", "after the orders are made again"]) {
      for (const [kind, criterion] of [["Performers", "performers"], ["Studios", "studios"], ["Tags", "tags"]] as const) {
        const { count, rows } = await page(w, kind);
        assert.ok(rows.length >= 4 && rows.length <= 12, `${kind}: ${rows.length}, ${round}`);
        assert.equal(count, rows.length, `${kind}, ${round}`);
        for (const row of rows) assert.equal((await list(w, {}, { [criterion]: { value: [row.id], modifier: "INCLUDES" } })).count, row.scene_count, `${row.name}, ${round}`);
      }
      const { rows } = await page(w, "Performers");
      assert.ok((await page(w, "Performers", { q: rows[1]!.name })).rows.some((r) => r.id === rows[1]!.id));
      const byName = names(await page(w, "Studios", { q: "label", sort: "name", direction: "DESC" }));
      assert.ok(byName.length >= 4);
      assert.deepEqual(byName, [...byName].sort().reverse());
      await star(w, "Performer", rows[2]!.id);
      assert.deepEqual((await page(w, "Performers", {}, { filter_favorites: true })).rows.map((r) => r.id), [rows[2]!.id]);
      assert.equal((await page(w, "Performers", {}, { birthdate: { value: "1995-01-01", modifier: "GREATER_THAN" } })).count, rows.length);
      await w.work();
      mock.timers.setTime(Date.now() + 60 * 60_000);
    }
    assert.equal(w.at.length - sent, 1, "the one that found out");
    assert.ok((await look(w, before.rows[0]!.image_path!)).blob, "a picture kept stays");
    refusedNow(await look(w, before.rows[1]!.image_path!));
    assert.equal(w.at.length - sent, 1);
  }));

  it("are the same while its card is off", withClock(T0, async () => {
    const w = await held();
    w.settings["integration.javstash.enabled"] = false;
    const sent = w.at.length;
    for (const kind of ["Performers", "Studios", "Tags"] as const) {
      const { count, rows } = await page(w, kind);
      assert.ok(count >= 4 && count <= 12 && rows.every((r) => r.scene_count > 0), `${kind}: ${count}`);
    }
    assert.equal(w.at.length, sent);
  }));
});

describe("the number of Scenes beside a Performer, Studio or Tag", () => {
  it("is that of the titles its page lists, one that two sources have once", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    stashdb.scenes = [1, 2, 3].map((n) => ({
      ...FakeStashDB.scene(n, T0 - 5 * DAY), title: `Pier ${n}`, code: `PIER-00${n}`, release_date: new Date(T0 - n * DAY).toISOString().slice(0, 10),
      studio: { id: "5b0c2b1e-0000-4000-8000-000000000901", name: "Harbour", parent: null }, tags: [{ id: "5b0c2b1e-0000-4000-8000-000000000902", name: "Quay" }],
      performers: [{ as: null, performer: { id: SAKURA, name: "Person 1", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [] } }],
    }));
    const w = javStashInstall([1, 2, 4].map((n) => theirs(n, { performers: [person(1)], studio: maker(61, "Harbour"), tags: [tag(71, "Quay")] })), { stashdb });
    w.db.details.performer = () => ({ aliases: ["Person 1"], urls: [{ url: `https://stashdb.org/performers/${SAKURA}` }] });
    await w.work();
    for (const [kind, criterion] of [["Performers", "performers"], ["Studios", "studios"], ["Tags", "tags"]] as const) {
      const row = (await page(w, kind)).rows.find((r) => r.id !== JAV_TAG);
      assert.equal(row!.scene_count, 4, kind);
      assert.equal((await list(w, {}, { [criterion]: { value: [row!.id], modifier: "INCLUDES" } })).count, 4, kind);
    }
  }));
});

const SAKURA = "5b0c2b1e-0000-4000-8000-00000000515e";
/** StashDB's Performer `id`, in a Scene of hers there. */
const onStashDb = (n: number, id: string, name: string, over: object = {}, studio = "Harbour Films"): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 5 * DAY), title: `Pier ${n}`, release_date: "2026-12-10", studio: { id: `5b0c2b1e-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`, name: studio, parent: null },
  performers: [{ as: null, performer: { id, name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], ...over } }],
});
const born = (day: string) => (p: StashPerformer) => ({ birth_date: day, urls: p.urls });

describe("JAVStash's Performers, Studios and Tags beside the other sources", () => {
  const stashdbWith = (...scenes: StashScene[]) => {
    const db = new FakeStashDB();
    db.scenes = scenes;
    return db;
  };

  it("are in the one list and the one search with StashDB's, a request a page", withClock(T0, async () => {
    const stashdb = stashdbWith(onStashDb(1, SAKURA, "Person 77", {}, "Label 77 Films"));
    const w = await ready(catalogue(60), { stashdb });
    let found!: Awaited<ReturnType<typeof page>>;
    assert.equal(await requests(w, async () => (found = await page(w, "Performers", { q: "Person", sort: "name" }))), 1);
    assert.deepEqual([found.count, found.rows[0]!.id, found.rows.length], [61, PERSON(1), 25]);
    assert.equal(await requests(w, async () => {
      const rest = [...(await page(w, "Performers", { q: "Person", sort: "name", page: 2 })).rows, ...(await page(w, "Performers", { q: "Person", sort: "name", page: 3 })).rows];
      assert.equal(new Set([...found.rows, ...rest].map((r) => r.id)).size, 61);
    }), 2);
    assert.equal((await page(w, "Studios", { q: "Label" })).count, 31);
    assert.deepEqual(names(await page(w, "Tags", { q: "タグ12" })), ["タグ12"]);
    for (const sort of ["name", "scenes_count", "birthdate", "created_at", "random_5"]) {
      const all = await scroll(w, "Performers", { sort });
      assert.deepEqual([all.length, new Set(all.map((r) => r.id)).size, all.some((r) => r.id === SAKURA)], [61, 61, true], sort);
    }
  }));

  it("has a person once whose link to StashDB came before StashDB's Scenes did, with no name in common", withClock(T0, async () => {
    const stashdb = stashdbWith(onStashDb(1, SAKURA, "Mara Quay"));
    const w = javStashInstall([theirs(1, { performers: [credit(1, "桜")] })], { stashdb });
    w.db.details.performer = () => ({ aliases: [], urls: [{ url: `https://stashdb.org/performers/${SAKURA}` }] });
    await w.work();
    mock.timers.setTime(Date.now() + 25 * 3_600_000);
    await w.work();
    assert.deepEqual((await page(w, "Performers")).rows.map((r) => [r.id, r.scene_count]), [[SAKURA, 2]]);
  }));

  it("has one person once, by JAVStash's link or by name and birthday, with the Scenes and the star of both", withClock(T0, async () => {
    for (const by of ["link", "birthday"] as const) {
      const stashdb = stashdbWith(onStashDb(1, SAKURA, "Sakura Pier"));
      stashdb.details.performer = (p) => ({ ...born("1996-02-03")(p), images: [{ url: `https://stashdb.org/images/${SAKURA}`, width: 300 }] });
      const w = javStashInstall([theirs(1, { performers: [credit(1, "桜", { aliases: ["Sakura Pier"] })] }), theirs(2, { performers: [credit(1, "桜", { aliases: ["Sakura Pier"] })] })], { stashdb });
      w.db.details.performer = (p) => ({ aliases: p.aliases, images: [{ url: `https://javstash.org/images/${p.id}`, width: 300 }], urls: by === "link" ? [{ url: `https://stashdb.org/performers/${SAKURA}` }] : [], birth_date: by === "link" ? null : "1996-02-03" });
      await w.work();
      for (const filter of [{}, { q: "Sakura" }, { q: "桜" }]) {
        const found = await page(w, "Performers", filter);
        assert.deepEqual([found.count, found.rows.map((r) => [r.id, r.name, r.scene_count, r.image_path])], [1, [[SAKURA, "Sakura Pier", 3, `https://stashdb.org/images/${SAKURA}?size=600`]]], by);
      }
      assert.equal((await list(w, {}, { performers: { value: [SAKURA], modifier: "INCLUDES" } })).count, 3);
      assert.equal((await open(w, "Performer", javs(1)))!.id, SAKURA);
      const [credited] = ((await stashGraphQL(w, "FindScene", "query FindScene($id: ID) { findScene(id: $id) { performers { id image_path } } }", { id: javs(1) }, "7")).findScene as { performers: Row[] }).performers;
      assert.equal(credited!.image_path, `https://stashdb.org/images/${SAKURA}?size=600`, "on a Scene's page too");
      await star(w, "Performer", javs(1));
      assert.deepEqual((await page(w, "Performers", { q: "桜" })).rows.map((r) => r.favorite), [true]);
      assert.deepEqual((await page(w, "Performers", {}, { filter_favorites: true })).rows.map((r) => r.id), [SAKURA]);
    }
  }));

  it("keeps two apart who share a name alone, or whose birthdays differ", withClock(T0, async () => {
    for (const birth_date of [null, "1990-01-01"]) {
      const stashdb = stashdbWith(onStashDb(1, SAKURA, "Sakura Pier"));
      stashdb.details.performer = born("1996-02-03");
      const w = javStashInstall([theirs(1, { performers: [credit(1, "桜", { aliases: ["Sakura Pier"] })] })], { stashdb });
      w.db.details.performer = () => ({ aliases: ["Sakura Pier"], birth_date });
      await w.work();
      assert.deepEqual((await page(w, "Performers", { q: "Sakura" })).rows.map((r) => r.id), [SAKURA, javs(1)]);
    }
  }));

  it("brings the JAVStash history of a Favourite of StashDB's who is one of JAVStash's too", withClock(T0, async () => {
    const stashdb = stashdbWith(onStashDb(1, SAKURA, "Sakura Pier"));
    const w = javStashInstall([1, 2, 3].map((n) => theirs(n + 400, { performers: [credit(1, "桜", { aliases: ["Sakura Pier"] })] })), { stashdb, settings: { javstashRecentDays: 1 } });
    w.db.details.performer = () => ({ aliases: ["Sakura Pier"], urls: [{ url: `https://stashdb.org/performers/${SAKURA}` }] });
    await w.post("/ether/action/start-import");
    await w.runNow();
    await w.work();
    assert.deepEqual(w.held().filter((id) => id.startsWith("javs-")), []);
    await star(w, "Performer", SAKURA);
    await w.work();
    assert.equal(w.held().filter((id) => id.startsWith("javs-")).length, 3);
  }));

  it("has a Studio or a Tag of the same name once, and one of the same address with the Scenes of both", withClock(T0, async () => {
    const stashdb = stashdbWith({ ...onStashDb(1, SAKURA, "Someone", {}, "Pier Label"), tags: [{ id: uuid(900), name: "Harbour" }] }, onStashDb(2, SAKURA, "Someone", {}, "Quay Works"));
    stashdb.details.studio = (s) => (s.name === "Quay Works" ? { urls: [{ url: "https://www.quay.example/" }] } : {});
    const w = javStashInstall([
      theirs(1, { studio: maker(61, "Pier Label"), tags: [tag(71, "Harbour")] }), theirs(2, { studio: maker(62, "QuayWorks"), tags: [tag(72, "Harbour Lights")] }), theirs(3, { studio: maker(63, "Pier Label Zwei") }),
    ], { stashdb });
    w.db.details.studio = (s) => (s.name === "QuayWorks" ? { urls: [{ url: "https://quay.example/works" }] } : {});
    await w.work();
    assert.deepEqual(names(await page(w, "Studios", { q: "Pier" })), ["Pier Label", "Pier Label Zwei"]);
    assert.deepEqual(names(await page(w, "Tags", { q: "Harbour" })), ["Harbour", "Harbour Lights"]);
    assert.deepEqual(names(await page(w, "Studios", { q: "Quay" })), ["Quay Works"]);
    assert.deepEqual((await page(w, "Studios", { q: "Quay" })).rows.map((r) => r.scene_count), [2]);
  }));

  const HARU: TpdbPerformer = { id: tpdbUuid(7, 2), _id: 7, name: "Haru Pier", disambiguation: null, aliases: [], extras: { gender: "Female", birthday: "1996-02-03", birthday_type: null, links: {} } };
  const LOUNGE: TpdbSite = { uuid: tpdbUuid(30, 1), id: 30, parent_id: null, network_id: null, name: "Pier Lounge", url: "https://lounge.example" };
  function thePornDB() {
    const theporndb = new FakeThePornDB(() => Date.now());
    theporndb.performers = [HARU];
    theporndb.sites = [LOUNGE];
    theporndb.scenes = [{ ...tpdbScene(1, "2026-12-10"), site: LOUNGE, performers: [{ id: tpdbUuid(1001, 3), _id: 1001, name: HARU.name, parent: HARU }] }];
    return theporndb;
  }
  const harus = () => [
    theirs(1, { performers: [credit(1, "春", { aliases: ["Haru Pier"] })], studio: maker(61, "Pier Lounge") }),
    theirs(2, { performers: [credit(2, "晴", { aliases: ["Haru Pier"] })], studio: maker(62, "Pier Works") }),
  ];
  const facts = (w: JavStashInstall) => (w.db.details.performer = (p) => ({ aliases: ["Haru Pier"], birth_date: p.name === "春" ? "1996-02-03" : null }));

  it("are one list with ThePornDB's with no StashDB key, one person and one Studio once", withClock(T0, async () => {
    const w = javStashInstall(harus(), { theporndb: thePornDB() });
    facts(w);
    await w.work();
    const found = async () => (await page(w, "Performers", { q: "Haru" })).rows.map((r) => [r.id, r.scene_count]);
    assert.deepEqual(await found(), [[javs(1), 2], [javs(2), 1]], "JAVStash's details first");
    assert.equal((await open(w, "Performer", `tpdb-${HARU.id}`))!.id, javs(1));
    assert.deepEqual(names(await page(w, "Studios", { q: "Pier" })), ["Pier Lounge", "Pier Works"]);
  }));

  it("are found with all three, each person once", withClock(T0, async () => {
    const w = javStashInstall(harus(), { stashdb: stashdbWith(onStashDb(1, SAKURA, "Haru Pier Senior")), theporndb: thePornDB() });
    facts(w);
    await w.work();
    assert.deepEqual((await page(w, "Performers", { q: "Haru" })).rows.map((r) => r.id), [javs(1), javs(2), SAKURA]);
  }));

  it("stay in the list while JAVStash does not answer", withClock(T0, async () => {
    const w = await ready(catalogue(30), { stashdb: stashdbWith(onStashDb(1, SAKURA, "Person 77")) });
    w.site.down = true;
    const { count, rows } = await page(w, "Performers", { q: "Person", per_page: 40 });
    assert.deepEqual([count, rows.filter((r) => r.id === SAKURA).length], [31, 1]);
  }));
});

describe("a title with a Performer under 18 on its date (ADR-0013), in JAVStash's Performers, Studios and Tags", () => {
  /** Scenes 1 to 5 and 9 of person 1, label 1 and Tag 1; 9 is under the rule, and has a Performer, label and Tag of its own as well. */
  const scenes = [...[1, 2, 3, 4, 5].map((n) => theirs(n, { performers: [person(1)], studio: maker(6001, "Label 1"), tags: [tag(7001, "タグ1")] })),
    theirs(9, { title: "Pier 9", performers: [person(1), person(2)], studio: maker(6002, "Label 2"), tags: [tag(7001, "タグ1"), tag(7002, "タグ2")] })];
  const minor = scenes.map((s) => (s.id === uuid(9) ? { ...s, performers: [person(1), person(2, { birth_date: "2010-01-01" })] } : s));
  const SHOWN = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id paths { screenshot } performers { id image_path } } } }";
  const ofRow = async (w: JavStashInstall, criterion: string, id: string) => (await stashGraphQL(w, "FindScenes", SHOWN, { filter: { page: 1, per_page: 40 }, scene_filter: { [criterion]: { value: [id], modifier: "INCLUDES" } } })).findScenes as { count: number; scenes: { id: string }[] };

  async function shownNowhere(w: JavStashInstall, alone = true): Promise<void> {
    for (const [kind, one, criterion, own, others] of [
      ["Performers", "Performer", "performers", PERSON(1), PERSON(2)], ["Studios", "Studio", "studios", javs(6001), javs(6002)], ["Tags", "Tag", "tags", javs(7001), javs(7002)],
    ] as const) {
      for (const filter of [{}, { sort: "scenes_count", direction: "DESC" }, { sort: "name" }, ...(kind === "Performers" ? [{ q: "Person" }] : [])]) {
        // Somebody or a label with that title alone may still be listed, as with no Scenes. Beside StashDB they are found by a search alone.
        const { rows } = await page(w, kind, filter);
        const theirs = rows.filter((r) => r.id.startsWith("javs-"));
        for (const r of theirs) assert.equal(r.scene_count, r.id === own ? 5 : 0, `${kind}, ${JSON.stringify(filter)}, ${r.name}`);
        if (alone || "q" in filter) assert.ok(theirs.some((r) => r.id === own), `${kind}, ${JSON.stringify(filter)}`);
      }
      assert.equal((await open(w, one, own))!.scene_count, 5, kind);
      assert.equal((await open(w, one, others))?.scene_count ?? 0, 0, kind);
      const { count, scenes: of } = await ofRow(w, criterion, own);
      assert.deepEqual([count, of.map((s) => s.id).sort()], [5, [1, 2, 3, 4, 5].map(javs)], kind);
      assert.deepEqual((await ofRow(w, criterion, others)).scenes, [], kind);
    }
    const found = await ofRow(w, "performers", PERSON(1));
    assert.ok(!JSON.stringify(found).includes(uuid(9)), "nor in the address of a picture");
    for (const query of [{ v: "1" }, { c: "abcdef01" }, { i: "1" }] as Record<string, string>[]) {
      const reply = await handle({ method: "GET", path: STASH_GRAPHQL.replace("/graphql", `/scene/${javs(9)}/screenshot`), headers: { "X-Ether-Viewer": "7" }, query }, w.h);
      assert.equal(reply.status, 404, JSON.stringify(query));
    }
  }

  it("is in no list, count or picture, with JAVStash alone", withClock(T0, async () => {
    await shownNowhere(await ready(minor));
  }));

  it("is in none beside StashDB, which alone has the birth date", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    stashdb.scenes = [{ ...onStashDb(9, "5b0c2b1e-0000-4000-8000-000000000702", "Somebody", { birth_date: "2010-01-01" }), code: "PIER-009", release_date: scenes[5]!.release_date }];
    await shownNowhere(await ready(scenes, { stashdb }), false);
  }));

  it("leaves them once JAVStash says it", withClock(T0, async () => {
    const w = await ready(scenes);
    assert.deepEqual((await page(w, "Performers", { sort: "scenes_count", direction: "DESC" })).rows.map((r) => r.scene_count), [6, 1]);
    w.db.scenes = minor;
    w.edit("performer-renames", uuid(5002), { birthdate: "changed" });
    mock.timers.setTime(Date.now() + 2 * 3_600_000);
    await w.work();
    mock.timers.setTime(Date.now() + 11 * 60_000);
    await w.work();
    await shownNowhere(w);
  }));

  it("is in none while JAVStash is asked nothing and Ether's Scenes stand for it", withClock(T0, async () => {
    // Ether holds them all, that title too, when JAVStash says it.
    const w = await ready(scenes, { settings: { javstashRecentDays: 60 } });
    await w.post("/ether/action/start-import");
    await w.runNow();
    await w.work();
    assert.ok(w.held().includes(javs(9)));
    await indexWalked(w.h, "javstash", withPluginIds(minor));
    w.settings["integration.javstash.enabled"] = false;
    w.site.asked.length = 0;
    const rowsOf = async (kind: Kind) => (await page(w, kind)).rows.map((r) => [r.id, r.scene_count]);
    for (const kind of ["Performers", "Studios", "Tags"] as const) for (const [id, n] of await rowsOf(kind)) assert.ok(![PERSON(2), javs(6002), javs(7002)].includes(String(id)) && Number(n) <= 5, `${kind}: ${id}, ${n}`);
    mock.timers.setTime(Date.now() + 60 * 60_000);
    await w.work();
    for (const [kind, own] of [["Performers", PERSON(1)], ["Studios", javs(6001)], ["Tags", javs(7001)]] as const) assert.deepEqual(await rowsOf(kind), [...(kind === "Tags" ? [[JAV_TAG, 5]] : []), [own, 5]], kind);
    assert.equal(w.site.asked.length, 0);
  }));
});
