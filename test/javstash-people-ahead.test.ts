// The pictures of JAVStash's Performers and Studios most looked at are kept before anybody looks (docs/javstash/spec.md, "Pictures"), and those of the
// next pages of a list as it is scrolled. Driven as Ether and StashFlow drive the plugin; JAVStash's fake fails the test when a rule of JAVStash's is broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import type { HostFetchResponse } from "../src/host.ts";
import { inGroups } from "../src/http-many.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { MOST_AHEAD, PEOPLE_BYTES, peoplePicturesTask } from "../src/javstash/people-task.ts";
import { handle } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { credit, DAY, HOUR, javs, type JavStashInstall, javStashInstall, maker, T0, theirs, uuid } from "../src/testing/javstash-install.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

type Kind = "Performers" | "Studios";
interface Row {
  id: string;
  image_path: string | null;
}
const FIELDS = { Performers: "performers", Studios: "studios" } as const;
async function page(w: JavStashInstall, kind: Kind, filter: Record<string, unknown> = {}): Promise<Row[]> {
  const query = `query Find${kind}($filter: FindFilterType) { find${kind}(filter: $filter) { count ${FIELDS[kind]} { id name image_path } } }`;
  return ((await stashGraphQL(w, `Find${kind}`, query, { filter: { page: 1, per_page: 40, sort: "scenes_count", direction: "DESC", ...filter } }, "7"))[`find${kind}`] as Record<string, Row[]>)[FIELDS[kind]]!;
}
const look = async (w: JavStashInstall, { image_path }: Row) =>
  (await handle({ method: "GET", path: `/ether/v1/frontend${image_path!.split("?")[0]}`, query: Object.fromEntries(new URLSearchParams(image_path!.split("?")[1])), headers: { "X-Ether-Viewer": "7" } }, w.h)) as { status: number; blob?: unknown };
/** How many of these rows show their picture. */
const shown = async (w: JavStashInstall, rows: Row[]) => (await Promise.all(rows.map((row) => look(w, row)))).filter((reply) => reply.blob).length;

const person = (n: number, over: object = {}) => credit(5000 + n, `人物${n}`, { aliases: [`Person ${n}`], ...over });
const PERSON = (n: number) => javs(5000 + n);
const LABEL = (n: number) => javs(6000 + n);
/** Person 1 is in `n` Scenes, person 2 in one less, and so on; label 1 has a third of all, and those after it less. */
function catalogue(n: number): StashScene[] {
  return Array.from({ length: n }, (_, i) => theirs(i + 1, { performers: Array.from({ length: n - i }, (_, p) => person(p + 1)), studio: maker(6001 + (i % 3 === 0 ? 0 : i % 10), `Label ${i % 3 === 0 ? 0 : i % 10}`) }));
}
/** One Scene each: the order is by name. */
const each = (n: number, from = 1): StashScene[] => Array.from({ length: n }, (_, i) => theirs(from + i, { performers: [person(from + i)], studio: maker(9500, "Label 0") }));

const withPictures = (w: JavStashInstall) => {
  const facts = (id: string) => ({ images: [{ url: `https://javstash.org/images/${id}`, width: 300 }], created: "2026-01-01T00:00:00Z", updated: "2026-01-02T00:00:00Z" });
  w.db.details.performer = (p) => facts(p.id);
  w.db.details.studio = (s) => facts(s.id);
};
function install(scenes: StashScene[], over: Parameters<typeof javStashInstall>[1] = {}) {
  const w = javStashInstall(scenes, over);
  withPictures(w);
  return w;
}
/** Whose pictures were fetched, in the order they were. */
const fetched = (w: JavStashInstall, from = 0) => w.site.pictured.slice(from).map(({ url }) => `javs-${/images\/([^?]+)/.exec(url)![1]}`);
/** The minute's requests are over, and another instance answers. */
const later = (w: JavStashInstall, ms = 2 * 60_000) => {
  mock.timers.setTime(Date.now() + ms);
  restartInstanceForTest(w.h);
};
const star = (w: JavStashInstall, id: string) =>
  stashGraphQL(w, "UpdatePerformerFavorite", "mutation UpdatePerformerFavorite($id: ID!, $favorite: Boolean!) { performerUpdate(input: { id: $id, favorite: $favorite }) { id favorite } }", { id, favorite: true }, "7");

describe("the pictures of those most looked at, before anybody looks", () => {
  it("are kept, those with most Scenes first, so that whole pages show with nothing asked", withClock(T0, async () => {
    const w = install(catalogue(60));
    await w.work();
    const came = fetched(w);
    assert.deepEqual(came.slice(0, 60), Array.from({ length: 60 }, (_, i) => PERSON(i + 1)));
    assert.equal(came[60], LABEL(1));
    assert.equal(new Set(came).size, came.length, "each once");
    later(w);
    const sent = w.at.length;
    const rows = [...(await page(w, "Performers")), ...(await page(w, "Performers", { page: 2 })), ...(await page(w, "Studios"))];
    assert.ok(rows.length > 60);
    assert.equal(await shown(w, rows), rows.length);
    assert.equal(w.at.length - sent, 3, "whose rows they are, a request a page");
    const query = "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { scenes { id performers { id image_path } } } }";
    const { scenes } = (await stashGraphQL(w, "FindScenes", query, { filter: { page: 1, per_page: 5, sort: "date", direction: "DESC" } }, "7")).findScenes as { scenes: { performers: Row[] }[] };
    assert.ok(scenes.every((s) => s.performers.length > 0 && s.performers.every((p) => p.image_path !== null)), "on the cards of Scenes too");
  }));

  it("come at Background work's pace, which leaves half of the minute to who looks", withClock(T0, async () => {
    const w = install(catalogue(80));
    await w.work();
    const at = w.site.pictured.map((p) => p.at);
    assert.ok(at.length > 80);
    for (const [i, time] of at.entries()) {
      if (i > 0) assert.ok(time - at[i - 1]! >= 2_400);
      assert.ok(at.filter((t) => t >= time && t < time + 60_000).length <= 27);
    }
  }));

  it("begin with the Favourites of every Viewer", withClock(T0, async () => {
    const w = install(catalogue(30));
    await w.workUntil(async () => (await w.rows()).javstash === 30);
    assert.equal(w.site.pictured.length, 0);
    await star(w, PERSON(29));
    await w.work();
    assert.equal(fetched(w)[0], PERSON(29));
  }));

  it("are of so many, and no more until somebody looks", withClock(T0, async () => {
    const w = install(each(MOST_AHEAD.performer + 60));
    await w.work(10_000);
    assert.equal(w.site.pictured.length, MOST_AHEAD.performer + 1);
    assert.equal(w.site.asked.filter(({ query }) => /PerformersListed/.test(query)).length, MOST_AHEAD.performer / 100);
  }));

  it("are none of one StashDB has too, whose picture is StashDB's", withClock(T0, async () => {
    const stashdb = new FakeStashDB();
    const theirOwn = credit(5001, "Person 1", { aliases: ["人物1"] });
    stashdb.scenes = [{ ...theirs(900, { performers: [{ ...theirOwn, performer: { ...theirOwn.performer, id: "11110000-0000-4000-8000-000000000001" } }], code: null as never }), id: "11110000-0000-4000-8000-000000000002" }];
    const w = install(catalogue(5), { stashdb });
    await w.work();
    const came = fetched(w);
    assert.ok(came.includes(PERSON(2)));
    assert.ok(!came.includes(PERSON(1)));
    const { variables } = w.site.asked.find(({ query }) => /PerformersListed/.test(query))!;
    assert.ok(!JSON.stringify(variables).includes("11110000"), "nor is JAVStash asked for StashDB's");
  }));

  it("are asked for once: the next day only somebody new is", withClock(T0, async () => {
    const w = install(catalogue(20));
    await w.work();
    const [sent, came] = [w.at.length, w.site.pictured.length];
    w.h.evictCache();
    later(w, DAY + HOUR);
    await peoplePicturesTask.step(w.h, Date.now(), undefined);
    assert.equal(w.at.length, sent, "nor those Ether's cache has let go");
    assert.equal(await peoplePicturesTask.wanted(w.h, Date.now()), null);

    w.db.scenes.unshift(theirs(300, { performers: [person(77)], studio: maker(6001, "Label 0"), created: new Date(Date.now()).toISOString(), updated: new Date(Date.now()).toISOString() } as Partial<StashScene>));
    later(w, DAY + HOUR);
    await w.work();
    assert.deepEqual(fetched(w, came), [PERSON(77)]);
  }));

  it("are not looked for again where JAVStash has none", withClock(T0, async () => {
    const w = install(catalogue(6));
    const facts = w.db.details.performer!;
    w.db.details.performer = (p) => ({ ...facts(p), ...({ 人物2: { images: [] }, 人物3: { images: [{ url: `https://javstash.org/images/${uuid(1)}`, width: -1 }] } }[p.name] as object | undefined) });
    w.site.picture = (url) => (url.includes(uuid(5004)) ? { status: 404, bodyBase64: "" } : {});
    await w.work();
    const performers = fetched(w).filter((id) => id < LABEL(0));
    assert.deepEqual(performers, [PERSON(1), PERSON(4), PERSON(5), PERSON(6)]);
    const sent = w.at.length;
    later(w, DAY + HOUR);
    await peoplePicturesTask.step(w.h, Date.now(), undefined);
    assert.equal(w.at.length, sent);
  }));

  it("stop at a limit of their size", withClock(T0, async () => {
    const w = install(catalogue(20));
    await w.workUntil(() => w.site.pictured.length === 5);
    const key = "javstash/people/state";
    await w.h.kv.put(key, JSON.stringify({ ...JSON.parse((await w.h.kv.get(key))!), kb: PEOPLE_BYTES / 1024 }));
    const step = await peoplePicturesTask.step(w.h, Date.now(), undefined);
    assert.equal(step.done, true);
    assert.match(step.progress, /The rest are fetched/);
    await w.work();
    assert.equal(w.site.pictured.length, 5);
    later(w);
    assert.equal(await shown(w, (await page(w, "Performers")).slice(10, 12)), 2, "one looked at is fetched");
  }));

  it("wait while the covers of Scenes are fetched", withClock(T0, async () => {
    const w = install(catalogue(20).map((s, i) => ({ ...s, images: [{ url: `https://javstash.org/images/${uuid(9000 + i)}`, width: 800, height: 538 }] }) as unknown as StashScene), { settings: { javstashRecentDays: 10 } });
    await w.workUntil(() => w.site.pictured.length === 3);
    assert.deepEqual(fetched(w), [1, 2, 3].map(PERSON));
    await w.post("/ether/action/start-import");
    await w.runNow();
    await w.work();
    const isCover = fetched(w).map((id) => id >= javs(9000));
    const [first, last] = [isCover.indexOf(true), isCover.lastIndexOf(true)];
    assert.ok(first > 0 && last - first >= 5, `${isCover}`);
    assert.ok(isCover.slice(first, last).every(Boolean), "none of a Performer among them");
    assert.ok(isCover.slice(last + 1).length > 10, "and they go on after");
  }));

  const refusals: [string, Partial<HostFetchResponse>, number][] = [["429", { status: 429 }, 60_000], ["403", { status: 403 }, 60_000], ["Retry-After", { status: 503, headers: { "Retry-After": "120" } }, 120_000]];
  for (const [name, answer, ms] of refusals) {
    it(`stop at any refusal, and go on after it with none lost (${name})`, withClock(T0, async () => {
      const w = install(catalogue(12));
      await w.workUntil(() => w.site.pictured.length === 4);
      w.site.picture = () => answer;
      const step = await peoplePicturesTask.step(w.h, Date.now(), undefined);
      assert.deepEqual([step.done, step.continueInMs], [false, ms]);
      const sent = w.at.length;
      mock.timers.setTime(Date.now() + ms - 1);
      await peoplePicturesTask.step(w.h, Date.now(), undefined);
      assert.equal(w.at.length, sent);
      w.site.picture = () => ({});
      mock.timers.setTime(Date.now() + 1);
      await w.work();
      // A 403 may be the picture's own: it is tried again some hours later, the others meanwhile.
      later(w, name === "403" ? 7 * HOUR : undefined);
      await w.work();
      later(w);
      const rows = await page(w, "Performers");
      const before = w.site.pictured.length;
      assert.equal(await shown(w, rows), 12);
      assert.equal(w.site.pictured.length, before);
    }));
  }

  it("all come once an outage is over, however long it was, and one that never comes holds up no other", withClock(T0, async () => {
    for (const answer of [{ status: 500 }, { status: 403 }, { status: 429 }, "down"] as const) {
      const w = install(catalogue(30).map((s, i) => theirs(i + 1 + 400, { performers: s.performers, studio: s.studio! })));
      await w.workUntil(() => w.site.pictured.length === 4);
      if (answer === "down") w.site.down = true;
      else w.site.picture = () => answer;
      const until = Date.now() + DAY / 2;
      await w.workUntil(() => Date.now() > until);
      w.site.down = false;
      // One of them is never sent.
      w.site.picture = (url) => (url.includes(uuid(5009)) ? { status: 500 } : {});
      for (let i = 0; i < 3; i++) (await w.work(), later(w, 7 * HOUR));
      const rows = await page(w, "Performers");
      const before = w.site.pictured.length;
      assert.equal(await shown(w, rows.filter((r) => r.id !== PERSON(9))), 29, JSON.stringify(answer));
      assert.equal(w.site.pictured.length, before, JSON.stringify(answer));
    }
  }));

  it("are asked for by nobody without the key", withClock(T0, async () => {
    const w = install(catalogue(12));
    await w.workUntil(() => w.site.pictured.length === 2);
    w.settings["integration.javstash.enabled"] = false;
    const sent = w.at.length;
    assert.equal(await peoplePicturesTask.wanted(w.h, Date.now()), null);
    assert.equal((await peoplePicturesTask.step(w.h, Date.now(), undefined)).done, true);
    assert.equal(w.at.length, sent);
    const reads: string[] = [];
    const get = w.h.kv.get.bind(w.h.kv);
    w.h.kv.get = (key) => (reads.push(key), get(key));
    await peoplePicturesTask.wanted(w.h, Date.now());
    assert.deepEqual(reads.filter((key) => key.startsWith("directory/")), []);
  }));

  const CARDS = "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { scenes { id performers { id image_path } } } }";
  const cards = async (w: JavStashInstall) =>
    ((await stashGraphQL(w, "FindScenes", CARDS, { filter: { page: 1, per_page: 40, sort: "date", direction: "DESC" } }, "7")).findScenes as { scenes: { performers: Row[] }[] }).scenes.flatMap((s) => s.performers);

  it("are on the cards of Scenes for the people with most Scenes, whatever their ids begin with", withClock(T0, async () => {
    // Ids of these days, which begin with the time.
    const newer = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;
    const w = install(inGroups(Array.from({ length: 600 }, (_, i) => i + 1), 15).map((some, i) => theirs(i + 1, { performers: some.map((n) => credit(n, `人物${n}`, { id: newer(n) })), studio: maker(9500, "Label 0") })));
    await w.work();
    later(w);
    const people = await cards(w);
    assert.equal(people.length, 600);
    assert.equal(people.filter((p) => p.image_path === null).length, 0);
  }));

  it("cost a list of Scenes on a new instance no read of storage for each", withClock(T0, async () => {
    const w = install(each(40));
    await w.work();
    later(w);
    const reads: string[] = [];
    const get = w.h.kv.get.bind(w.h.kv);
    w.h.kv.get = (key) => (reads.push(key), get(key));
    assert.ok((await cards(w)).every((p) => p.image_path !== null));
    assert.deepEqual(reads.filter((key) => key.startsWith("images/")), []);
    assert.ok(reads.filter((key) => key.startsWith("javstash/portraits/")).length <= 16);
    w.h.evictCache();
    assert.ok((await cards(w)).every((p) => p.image_path === null), "none whose copy is gone");
  }));
});

describe("the pictures of a list that is scrolled", () => {
  /** Nobody had a picture when those most looked at were asked for. */
  async function ready(n: number) {
    const w = javStashInstall(each(n));
    await w.work();
    withPictures(w);
    later(w);
    return w;
  }
  const byName = { sort: "name", direction: "ASC" };

  it("are fetched for the page and the one after, then for the next hundred rows, whose answer is kept for them", withClock(T0, async () => {
    const w = await ready(300);
    const [first] = await page(w, "Performers", byName);
    await stashGraphQL(w, "FindPerformer", "query FindPerformer($id: ID!) { findPerformer(id: $id) { id image_path } }", { id: first!.id }, "7");
    let sent = w.at.length;
    await w.work();
    assert.equal(w.at.length - sent, 81, "the rows of the page after, as two pages of 40 are in a hundred rows, and the pictures of both");
    later(w);
    const second = await page(w, "Performers", { ...byName, page: 2 });
    assert.equal(await shown(w, second), 40);

    const asked = w.site.asked.length;
    await w.workUntil(() => w.site.asked.length > asked);
    restartInstanceForTest(w.h);
    const third = await page(w, "Performers", { ...byName, page: 3 });
    assert.equal(w.site.asked.length, asked + 1, "the page asks nothing of its own");
    await w.work();
    later(w);
    sent = w.site.pictured.length;
    assert.equal(await shown(w, [...third, ...(await page(w, "Performers", { ...byName, page: 4 }))]), 80);
    assert.equal(w.site.pictured.length, sent);
    assert.equal(w.site.pictured.length, 160, "each once, and no further than a hundred rows ahead");
  }));

  it("wake no Background work for a page opened again, though many after it have none", withClock(T0, async () => {
    const w = javStashInstall(each(100));
    await w.work();
    later(w);
    const looked = () => String(w.h.kv.get("javstash/people/looked"));
    await page(w, "Performers", byName);
    assert.match(looked(), /"drawn"/);
    await w.work();
    const [had, asked] = [looked(), w.site.asked.length];
    restartInstanceForTest(w.h);
    await page(w, "Performers", byName);
    assert.deepEqual([looked(), w.site.asked.length], [had, asked]);
  }));

  it("ask nothing where they are kept", withClock(T0, async () => {
    const w = install(catalogue(30));
    await w.work();
    later(w);
    const came = w.site.pictured.length;
    const puts: string[] = [];
    const put = w.h.kv.put.bind(w.h.kv);
    w.h.kv.put = (key, value) => (puts.push(key), put(key, value));
    for (const kind of ["Performers", "Studios"] as const) await page(w, kind);
    assert.deepEqual(puts.filter((key) => key.startsWith("javstash/people/")), [], "nor is anything written down");
    await w.work();
    assert.equal(w.site.pictured.length, came);
  }));

  it("have the minute: those most looked at wait while a list with new pictures is scrolled", withClock(T0, async () => {
    const w = install(catalogue(60));
    await w.workUntil(() => w.site.pictured.length === 2);
    const rows = await page(w, "Performers", { page: 2, per_page: 20 });
    await w.workUntil(() => rows.every((row) => fetched(w).includes(row.id)));
    const [at, before] = [Date.now(), w.site.pictured.length];
    await page(w, "Performers", { page: 3, per_page: 20 });
    await w.workUntil(() => Date.now() > at + 100_000);
    assert.deepEqual(fetched(w, before).sort(), Array.from({ length: 20 }, (_, i) => PERSON(41 + i)).slice(0, w.site.pictured.length - before));
    await w.work();
    assert.ok(fetched(w).includes(PERSON(3)), "and go on after");
  }));

  it("that do not come are left to the app", withClock(T0, async () => {
    const w = await ready(30);
    await page(w, "Performers", byName);
    w.site.down = true;
    const step = await peoplePicturesTask.step(w.h, Date.now(), undefined);
    assert.equal(step.done, false);
    assert.ok(step.continueInMs! >= 60_000);
    w.site.down = false;
    later(w, HOUR / 2);
    assert.equal(await shown(w, (await page(w, "Performers", byName)).slice(0, 2)), 2);
  }));
});
