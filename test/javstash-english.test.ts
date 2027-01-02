// The setting "JAVStash's language" for titles and Tags (docs/javstash/spec.md, "The language"): with the English choice a JAVStash title shows the title and Tags StashDB's or
// ThePornDB's record of it has, everywhere, and nothing but what shows goes by it. JAVStash's fake fails the test when a rule of JAVStash's is broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { readFilters } from "../src/catalogue/filters.ts";
import { KIND } from "../src/catalogue/kind.ts";
import { writeScenes } from "../src/catalogue/write-scenes.ts";
import type { KindItemInput } from "../src/host.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { namesTask } from "../src/javstash/names-task.ts";
import { asJobHost } from "../src/job-host.ts";
import { factsFromItem } from "../src/playback/search.ts";
import { handle, VR_ADAPTER_PREFIX } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { credit, HOUR, javs, type JavStashInstall, javStashInstall, list, maker, T0, tag, theirs } from "../src/testing/javstash-install.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

const stashId = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** JAVStash's title `n`, all in Japanese. */
const japanese = (n: number, over: Partial<StashScene> = {}) => theirs(n, { title: `桟橋の夜 ${n}`, tags: [tag(700, "夜")], studio: maker(61, "Harbour"), performers: [credit(1, "森野ひかり", { aliases: ["Hikari Morino"] })], ...over });
/** StashDB's record of the same title. */
const english = (n: number, over: Partial<StashScene> = {}): StashScene => ({ ...japanese(n), id: stashId(n), title: `Night at Pier ${n}`, tags: [{ id: stashId(800), name: "Night" }, { id: stashId(801), name: "Harbour" }], studio: { id: stashId(61), name: "Harbour", parent: null }, performers: [], ...over });

/** An install whose index has every title, Ether holding those of the last `days`. */
async function install(scenes: StashScene[], others: StashScene[], { days = 0, theporndb, settings = {} }: { days?: number; theporndb?: FakeThePornDB; settings?: Record<string, unknown> } = {}) {
  const stashdb = new FakeStashDB();
  stashdb.scenes = others;
  const w = Object.assign(javStashInstall(scenes, { stashdb, theporndb, settings: { javstashRecentDays: days, ...settings } }), { stashdb });
  if (days > 0) {
    await w.post("/ether/action/start-import");
    await w.runNow();
  }
  await w.work();
  // StashDB's walk comes after JAVStash's: what Ether holds has its titles within the hour (`names-task.ts`).
  mock.timers.setTime(Date.now() + HOUR);
  await w.work();
  mock.timers.setTime(Date.now() + 2 * 60_000);
  restartInstanceForTest(w.h);
  return w;
}
const onlyOf = <T>(all: T[]): T => (assert.equal(all.length, 1), all[0]!);
const scenePage = async (w: Pick<JavStashInstall, "h">, id: string) =>
  (await stashGraphQL(w, "FindScene", "query FindScene($id: ID!) { findScene(id: $id) { id title tags { name } files { basename } } }", { id })).findScene as { title: string; tags: { name: string }[]; files: { basename: string }[] };
const said = ({ title, tags }: { title: string; tags: { name: string }[] }) => [title, ...tags.map((t) => t.name)];
const inEther = (w: JavStashInstall, id = javs(1)) => [w.item(id)!.title, ...(w.item(id)!.fields!.tags as string[])];
const titles = async (w: JavStashInstall, ...asked: Parameters<typeof list> extends [unknown, ...infer R] ? R : never) => (await list(w, ...asked)).scenes.map((s) => s.title);
/** What Ether is asked to write meanwhile, by id. */
async function written(w: JavStashInstall, does: () => Promise<unknown>): Promise<string[]> {
  const out: string[] = [];
  const upsert = w.h.kinds.upsert;
  w.h.kinds.upsert = async (kind, items) => (out.push(...items.map((i) => i.id)), upsert.call(w.h.kinds, kind, items));
  await does();
  w.h.kinds.upsert = upsert;
  return out.sort();
}
const ENGLISH = ["Night at Pier 1", "Type: JAV", "Night", "Harbour"];
const JAPANESE = ["桟橋の夜 1", "Type: JAV", "夜"];

describe("a JAVStash title that another source has in English", () => {
  it("shows that one's title and Tags everywhere, and JAVStash's own once the Owner chooses so", withClock(T0, async () => {
    const w = await install([japanese(1), japanese(2)], [english(1)], { days: 30 });
    assert.ok(w.item(javs(1)), "held");
    const everywhere = async (are: string[]) => {
      assert.deepEqual((await titles(w)).sort(), [are[0]!, "桟橋の夜 2"].sort(), "a list");
      const page = await scenePage(w, javs(1));
      assert.deepEqual(said(page), are, "its page");
      assert.equal(page.files[0]!.basename, are[0]);
      for (const q of ["Night at Pier 1", "桟橋の夜 1", "PIER-001"]) assert.ok((await titles(w, { q })).includes(are[0]!), `${q} finds it`);
      assert.deepEqual(said(await scenePage(w, javs(2))), ["桟橋の夜 2", "Type: JAV", "夜"], "one nobody has in English");
    };
    await everywhere(ENGLISH);
    assert.deepEqual(inEther(w), ENGLISH, "Ether's own pages and Vela");
    assert.deepEqual(inEther(w, javs(2)), ["桟橋の夜 2", "Type: JAV", "夜"]);
    const facts = factsFromItem(w.item(javs(1))!);
    assert.equal(facts.title, "桟橋の夜 1", "a Release is Matched by JAVStash's own");

    w.settings.javstashLanguage = "javstash";
    await everywhere(JAPANESE);
    assert.deepEqual(await written(w, () => w.work()), [javs(1), javs(2)], "their Performers' names go with it");
    assert.deepEqual(inEther(w), JAPANESE);
    assert.deepEqual(factsFromItem(w.item(javs(1))!), facts);
    w.settings.javstashLanguage = "latin";
    const asked = [w.site.asked.length, w.stashdb.asked.length];
    while (!(await namesTask.step(w.h, Date.now(), undefined)).done);
    assert.deepEqual(inEther(w), ENGLISH);
    assert.deepEqual([w.site.asked.length, w.stashdb.asked.length], asked, "from what the item keeps");
  }));

  it("is found by either source's Tags under either choice", withClock(T0, async () => {
    const w = await install([japanese(1), japanese(2)], [english(1)], { days: 30 });
    for (const language of ["latin", "javstash"]) {
      w.settings.javstashLanguage = language;
      const by = async (id: string) => (await list(w, {}, { tags: { value: [id], modifier: "INCLUDES" } })).scenes.map((s) => s.id).sort();
      assert.deepEqual(await by(stashId(800)), [javs(1)], language);
      assert.deepEqual(await by(javs(700)), [javs(1), javs(2)], language);
    }
  }));

  it("stands in a list by title where the title shown does", withClock(T0, async () => {
    const w = await install([japanese(1), japanese(2), japanese(3)], [english(1, { title: "Zinc Pier" }), english(2, { title: "Anchor" }), { ...english(50), code: "QUAY-050", title: "Middle Quay" }], { days: 30 });
    const by = (direction: string) => titles(w, { sort: "title", direction });
    assert.deepEqual(await by("ASC"), ["Anchor", "Middle Quay", "Zinc Pier", "桟橋の夜 3"]);
    assert.deepEqual(await by("DESC"), ["桟橋の夜 3", "Zinc Pier", "Middle Quay", "Anchor"]);
    w.settings.javstashLanguage = "javstash";
    assert.deepEqual(await by("ASC"), ["Middle Quay", "桟橋の夜 1", "桟橋の夜 2", "桟橋の夜 3"]);
  }));

  it("shows ThePornDB's where StashDB has it not", withClock(T0, async () => {
    const theporndb = new FakeThePornDB(() => Date.now());
    const site = { uuid: tpdbUuid(21, 1), id: 21, parent_id: null, network_id: null, name: "Harbour", url: "https://harbour.example" };
    theporndb.sites = [site];
    theporndb.jav = [{ ...tpdbScene(1, japanese(1).release_date!, T0 - 40 * 24 * HOUR), type: "JAV", title: "PIER-001: The Long Pier", external_id: "pier-001", site, duration: 7200, tags: [{ id: 1, uuid: tpdbUuid(31, 4), name: "Boat" }] } as never];
    const w = await install([japanese(1)], [], { days: 30, theporndb, settings: { jav: true, theporndbRecentDays: 30 } });
    await w.work();
    const shown = onlyOf((await list(w)).scenes);
    assert.equal(shown.id, javs(1), "one title, once");
    assert.match(shown.title, /The Long Pier/);
  }));

  it("shows them on Vela's page of a Performer and in a VR player", withClock(T0, async () => {
    const vr = [tag(700, "夜"), tag(701, "Virtual Reality")];
    const w = await install([japanese(1, { tags: vr }), japanese(400, { tags: vr })], [english(1), english(400)], { days: 30, settings: { vrOnly: false } });
    const reply = await handle({ method: "POST", path: "/ether/v1/kinds/scene/expand", headers: {}, body: JSON.stringify({ facet: "performers", value: "Hikari Morino" }) }, asJobHost(w.h));
    const opened = onlyOf((reply.body as unknown as { items: KindItemInput[] }).items);
    assert.deepEqual([opened.id, opened.title, opened.fields!.tags], [javs(400), "Night at Pier 400", ["Type: JAV", "Type: VR", "Night", "Harbour"]]);

    Object.assign(w.h, { origin: "http://192.168.1.20:32720", mount: "/deovr" });
    await list(w);
    const library = async () => {
      const { body } = await handle({ method: "GET", path: `${VR_ADAPTER_PREFIX}/`, headers: { "X-Ether-Viewer": "12", "X-Ether-Origin": "http://192.168.1.20:32720" } }, w.h);
      return new Set((body as unknown as { scenes: { list: { title: string }[] }[] }).scenes.flatMap((l) => l.list.map((s) => s.title)));
    };
    await library();
    await w.work();
    assert.ok((await library()).has("Night at Pier 1 (not Available yet)"), "still a VR Scene, though the Tags shown do not say so");
    w.settings.javstashLanguage = "javstash";
    assert.ok((await library()).has("桟橋の夜 1 (not Available yet)"));
  }));
});

describe("a JAVStash title with a Performer under 18", () => {
  const young = [credit(9, "若い", { birth_date: "2015-01-01" })];
  const shown = async (w: JavStashInstall) => {
    const all = await list(w);
    const words = [...all.scenes.map((s) => s.title), ...w.h.storedItems(KIND).filter((i) => !i.hidden).map((i) => i.title)];
    return [...new Set(words)].sort();
  };

  it("shows nothing, whichever source's record says so, held or not, and lends none", withClock(T0, async () => {
    for (const [own, other] of [[japanese(1, { performers: young }), english(1)], [japanese(1), english(1, { performers: young.map((p) => ({ ...p, performer: { ...p.performer, id: stashId(900) } })) })]]) {
      for (const days of [0, 30]) {
        const w = await install([own!, japanese(2)], [other!, english(2)], { days });
        assert.deepEqual(await shown(w), ["Night at Pier 2"], `${days} days`);
        assert.equal((await (await sceneIndex(w.h).at()).english([javs(1)])).size, 0);
        assert.deepEqual((await list(w, { q: "Night at Pier 1" })).scenes.map((s) => s.title).filter((t) => t.endsWith(" 1")), []);
      }
    }
  }));

  it("shows its words no more once the other source's record says so", withClock(T0, async () => {
    const w = await install([japanese(1), japanese(2)], [english(1), english(2)], { days: 30 });
    assert.deepEqual(await shown(w), ["Night at Pier 1", "Night at Pier 2"]);
    await sceneIndex(w.h).put("stashdb", [english(1, { performers: young })]);
    assert.deepEqual(await titles(w), ["Night at Pier 2"]);
    await w.work();
    assert.deepEqual(await shown(w), ["Night at Pier 2"]);
  }));
});

describe("a title as it is imported", () => {
  it("has its English words at once where Ether holds the other record, for no request", withClock(T0, async () => {
    const w = await install([japanese(1)], [english(1), english(2)], { days: 30, settings: { recentDays: 30 } });
    assert.ok(w.item(stashId(2)), "StashDB's is held");
    const asked = w.stashdb.asked.length;
    const fresh = { ...japanese(2), id: javs(2) };
    await writeScenes(w.h, [fresh], { filters: await readFilters(w.h) });
    assert.deepEqual(inEther(w, javs(2)), ["Night at Pier 2", "Type: JAV", "Night", "Harbour"]);
    assert.equal(w.stashdb.asked.length, asked);
    assert.deepEqual(await written(w, () => list(w)), [], "as the index has it after too");
  }));
});

describe("what a page of titles costs", () => {
  /** Requests to JAVStash and StashDB for the first page of 25, none held; then for it again. */
  async function cost(settings: Record<string, unknown>) {
    const all = Array.from({ length: 60 }, (_, i) => i + 1);
    const w = await install(all.map((n) => japanese(n)), all.map((n) => english(n)), { settings });
    const sent = { site: 0, stashdb: 0 };
    const http = w.h.http.fetch.bind(w.h.http);
    (w.h.http as { fetch: typeof http }).fetch = (request) => (w.site.owns(request) ? sent.site++ : sent.stashdb++, http(request));
    const page = async () => {
      Object.assign(sent, { site: 0, stashdb: 0 });
      const { scenes } = await list(w, { per_page: 25 });
      return { titles: scenes.map((s) => s.title), sent: [sent.site, sent.stashdb] };
    };
    const [first, again] = [await page(), await page()];
    assert.equal(first.titles.length, 25);
    assert.deepEqual(again.titles, first.titles);
    return { first, again };
  }

  it("is one request a source with the English choice, and none once held", withClock(T0, async () => {
    const latin = await cost({});
    assert.ok(latin.first.titles.every((t) => t.startsWith("Night at Pier")));
    assert.deepEqual([latin.first.sent, latin.again.sent], [[1, 1], [0, 0]]);
  }));
  it("is one of JAVStash with JAVStash's own", withClock(T0, async () => {
    const own = await cost({ javstashLanguage: "javstash" });
    assert.ok(own.first.titles.every((t) => t.startsWith("桟橋の夜")));
    assert.deepEqual([own.first.sent, own.again.sent], [[1, 1], [0, 0]], "StashDB's is for the ids of the Tags' names, once each");
  }));
});

describe("a change of what the other sources say", () => {
  const put = (w: JavStashInstall, ...scenes: StashScene[]) => sceneIndex(w.h).put("stashdb", scenes);

  it("is followed by a list at once, and writes the title it is of and no other", withClock(T0, async () => {
    const w = await install([japanese(1), japanese(2), japanese(3)], [english(1), english(2)], { days: 30 });
    const now = english(1, { title: "Dawn at the Pier", tags: [{ id: stashId(802), name: "Dawn" }] });
    w.stashdb.scenes[0] = now;
    await put(w, now);
    assert.deepEqual(await written(w, async () => assert.ok((await titles(w)).includes("Dawn at the Pier"))), [javs(1)]);
    assert.deepEqual(inEther(w), ["Dawn at the Pier", "Type: JAV", "Dawn"]);
    assert.deepEqual(await written(w, () => list(w)), []);
  }));

  it("is written by the task within the hour, a pairing that is new or over too, and nothing without a change", withClock(T0, async () => {
    const w = await install([japanese(1), japanese(2), japanese(3)], [english(1), english(2)], { days: 30 });
    const settle = async () => {
      mock.timers.setTime(Date.now() + HOUR);
      if ((await namesTask.wanted(w.h, Date.now())) === null) return [];
      return written(w, async () => {
        while (!(await namesTask.step(w.h, Date.now(), undefined)).done);
      });
    };
    await settle();
    assert.deepEqual(await settle(), []);
    const [later, third] = [english(1, { title: "Dawn at the Pier" }), english(3)];
    w.stashdb.scenes = [later, english(2), third];
    await put(w, later, third);
    assert.deepEqual(await settle(), [javs(1), javs(3)]);
    assert.deepEqual([inEther(w)[0], inEther(w, javs(3))[0]], ["Dawn at the Pier", "Night at Pier 3"]);
    await put(w, english(3, { code: "QUAY-003", release_date: "2020-01-01" }));
    assert.deepEqual(await settle(), [javs(3)]);
    assert.deepEqual(inEther(w, javs(3)), ["桟橋の夜 3", "Type: JAV", "夜"]);
    assert.deepEqual(await settle(), []);
  }));

  it("keeps what is shown while the other source does not answer, and is looked for again", withClock(T0, async () => {
    const w = await install([japanese(1)], [english(1)], { days: 30 });
    const now = english(1, { title: "Dawn at the Pier" });
    await put(w, now);
    const http = w.h.http.fetch.bind(w.h.http);
    (w.h.http as { fetch: typeof http }).fetch = async (request) => (w.site.owns(request) ? http(request) : Promise.reject(new Error("no answer")));
    assert.deepEqual(await titles(w), ["Night at Pier 1"]);
    mock.timers.setTime(Date.now() + HOUR);
    while (!(await namesTask.step(w.h, Date.now(), undefined)).done);
    assert.equal(inEther(w)[0], "Night at Pier 1");
    (w.h.http as { fetch: typeof http }).fetch = http;
    w.stashdb.scenes = [now];
    mock.timers.setTime(Date.now() + HOUR);
    assert.notEqual(await namesTask.wanted(w.h, Date.now()), null);
    while (!(await namesTask.step(w.h, Date.now(), undefined)).done);
    assert.equal(inEther(w)[0], "Dawn at the Pier");
  }));
});
