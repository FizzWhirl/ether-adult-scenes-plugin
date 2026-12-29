// The setting "JAVStash's language" for Performers (docs/javstash/spec.md, "The language"): which alias is a Performer's name in Latin letters, that every place names
// them alike in either setting, that nothing but the name goes by it, and what a change of it writes. JAVStash's fake fails the test when a rule of JAVStash's is broken.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import { upsertScenes } from "../src/catalogue/scene-writes.ts";
import type { KindItemInput } from "../src/host.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { latinNameOf } from "../src/javstash/latin-name.ts";
import { namesTask } from "../src/javstash/names-task.ts";
import { shownNames } from "../src/javstash/names.ts";
import { asJobHost } from "../src/job-host.ts";
import { localSceneItem } from "../src/local/scenes.ts";
import type { LocalFileRecord } from "../src/local/store.ts";
import { sceneFacts } from "../src/matching/facts.ts";
import { factsFromItem } from "../src/playback/search.ts";
import { handle } from "../src/plugin.ts";
import { credit, ids, javs, type JavStashInstall, javStashInstall, list, T0, theirs } from "../src/testing/javstash-install.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";

describe("which alias is a Performer's name in Latin letters", () => {
  const cases: [what: string, name: string, aliases: string[], latin: string | null][] = [
    ["the only one", "青海 灯", ["Tomori Aomi", "あおみ"], "Tomori Aomi"],
    ["the one that reads as the kana, not a former name", "森野ひかり", ["Anna Kido", "Hikari Morino", "Kido Anna", "Morino Hikari", "木戸あんな"], "Hikari Morino"],
    ["the given name first, as the kana at the end are one", "川瀬すず", ["Kawase Suzu", "Suzu Kawase"], "Suzu Kawase"],
    ["the surname last, as the kana at the start are one", "みなと 蒼", ["Minato Aoi", "Aoi Minato"], "Aoi Minato"],
    ["the plainer of two spellings", "高瀬ゆうり", ["Yuuri Takase", "Yuri Takase", "Yuhri Takase"], "Yuri Takase"],
    ["one sound written otherwise", "リラ", ["Someone", "Lila"], "Lila"],
    ["one word for a name of one", "しずく", ["Shizuku Kano", "Shizuku", "Kano Shizuku"], "Shizuku"],
    ["a small letter in the kana", "ジェシカ・ポート", ["Porto Rey", "Jessica Port", "Jessica Pōto"], "Jessica Pōto"],
    ["a sound Japanese has no letter for", "ステファニー", ["Che Port", "Stefani", "Sutefani"], "Sutefani"],
    ["a name, not a handle", "鈴原 澪", ["mio_s", "mio.suzuhara", "Mio Suzuhara"], "Mio Suzuhara"],
    ["a handle where there is no other", "鈴原 澪", ["mio_s"], "mio_s"],
    ["the name most aliases are spellings of, of one all in kanji", "鈴原澪", ["Ai Kitamori", "Mio Suzuhara", "Suzuhara Mio", "Miho Suzuhara"], "Mio Suzuhara"],
    ["none, of a name in Latin letters", "MIO", ["ミオ", "Mio Suzuhara"], null],
    ["none, where all are Japanese", "鈴原澪", ["すずはらみお", ""], null],
    ["one, of a name partly in Latin letters", "MIO 鈴原", ["Mio Suzuhara"], "Mio Suzuhara"],
  ];
  for (const [what, name, aliases, latin] of cases)
    it(what, () => {
      assert.equal(latinNameOf(name, aliases), latin);
      assert.equal(latinNameOf(name, [...aliases].reverse()), latin, "in whatever order JAVStash lists them");
    });

  const SAME = ["Ai Kitamori", "Mio Suzuhara", "北森愛"];
  const byAddress: [what: string, name: string, aliases: string[], urls: string[], latin: string][] = [
    ["none: the shorter, of two that nothing tells apart", "鈴原澪", SAME, ["https://names.example/actress/1234/", "https://names.example/wiki/鈴原澪"], "Ai Kitamori"],
    ["the surname first", "鈴原澪", SAME, ["https://names.example/av-actress/suzuhara-mio/"], "Mio Suzuhara"],
    ["the given name first, among other words", "鈴原澪", SAME, ["https://names.example/en/Mio_Suzuhara_official"], "Mio Suzuhara"],
    ["with nothing between, in a query", "鈴原澪", SAME, ["https://names.example/model.php?alias=suzuharamio0412&id=3"], "Mio Suzuhara"],
    ["beside letters that are no UTF-8", "鈴原澪", SAME, ["https://names.example/d/%c7%c8%c2%bf", "https://names.example/suzuhara-mio"], "Mio Suzuhara"],
    ["romanised otherwise", "水無月悠", ["Ai Kitamori", "Yu Minazuki"], ["https://names.example/minaduki-yuu"], "Yu Minazuki"],
    ["a long vowel at the join", "佐藤彩", ["Ai Kitamori", "Sato Aya"], ["https://names.example/satoh-aya"], "Sato Aya"],
    ["the name most of them have", "鈴原澪", SAME, ["https://a.example/kitamori-ai", "https://b.example/suzuhara-mio", "https://c.example/mio-suzuhara"], "Mio Suzuhara"],
    ["each address once", "鈴原澪", SAME, ["https://a.example/kitamori-ai/kitamori-ai?name=kitamori-ai", "https://b.example/suzuhara-mio", "https://c.example/mio-suzuhara"], "Mio Suzuhara"],
    ["less than the kana say", "森野ひかり", ["Anna Kido", "Hikari Morino"], ["https://a.example/kido-anna", "https://b.example/kido-anna"], "Hikari Morino"],
    ["where two have the given name in kana", "森野ひかり", ["Hikari Oda", "Hikari Morino"], ["https://a.example/morino-hikari"], "Hikari Morino"],
    ["a name of one word only by itself", "鈴原澪", ["Mio", "Mio Suzuhara"], ["https://a.example/suzuhara-mio", "https://b.example/miotto"], "Mio Suzuhara"],
    ["a name of one word", "澪", ["Ai Kitamori", "Suzu"], ["https://a.example/suzu/"], "Suzu"],
    ["no handle before a name, however many have it", "鈴原澪", ["Mio Suzuhara", "mio_suzu"], ["https://a.example/mio_suzu", "https://b.example/mio_suzu"], "Mio Suzuhara"],
    ["no handle written as a name either", "鈴原澪", ["Mio Suzuhara", "Miosuzu"], ["https://a.example/miosuzu", "https://b.example/miosuzu"], "Mio Suzuhara"],
    ["no given name alone before the whole one", "鈴原澪", ["Mio", "Mio Suzuhara"], ["https://a.example/suzuhara-mio", "https://b.example/mio/", "https://c.example/?n=mio"], "Mio Suzuhara"],
    ["among words that run together as other sounds", "鈴原海", ["Ai Kitamori", "Umi Suzuhara"], ["https://a.example/video-umi-suzuhara"], "Umi Suzuhara"],
  ];
  it("a name, beside an alias with no letter of the alphabet's own", () => {
    for (const urls of [[], ["https://names.example/suzuhara-mio"]]) assert.equal(latinNameOf("鈴原澪", ["Ø", "Mio Suzuhara", "Ł"], urls), "Mio Suzuhara");
  });

  for (const [what, name, aliases, urls, latin] of byAddress)
    it(`by the web addresses, ${what}`, () => {
      assert.equal(latinNameOf(name, aliases, urls), latin);
      assert.equal(latinNameOf(name, [...aliases].reverse(), [...urls].reverse()), latin, "in whatever order JAVStash lists them");
    });

  it("leaves JAVStash's own among the others, and another source's Performer as they are", () => {
    const hikari = { id: javs(1), name: "森野ひかり", aliases: ["Hikari Morino", "Hikaru"] };
    assert.deepEqual(shownNames(hikari, "latin"), { name: "Hikari Morino", aliases: ["森野ひかり", "Hikaru"] });
    assert.deepEqual(shownNames(hikari, "javstash"), { name: "森野ひかり", aliases: ["Hikari Morino", "Hikaru"] });
    const theirs = { id: javs(1).slice(5), name: "森野ひかり", aliases: ["Hikari Morino"] };
    assert.deepEqual(shownNames(theirs, "latin"), { name: "森野ひかり", aliases: ["Hikari Morino"] });
  });
});

const hikari = credit(1, "森野ひかり", { aliases: ["Anna Kido", "Hikari Morino", "Morino Hikari", "木戸あんな"] });
const mio = credit(2, "澪", { aliases: ["Mio"] });
const nobody = credit(3, "名無し");
const LATIN = { names: ["Hikari Morino", "Mio", "名無し"], hikari: "Hikari Morino" };
const JAPANESE = { names: ["森野ひかり", "澪", "名無し"], hikari: "森野ひかり" };

/** Three held titles, a day old at least, and one from before the days to import that only the index has. */
async function install(settings: Record<string, unknown> = {}) {
  const w = javStashInstall([theirs(1, { performers: [hikari, mio, nobody] }), theirs(2, { performers: [mio] }), theirs(3, { performers: [nobody] }), theirs(400, { performers: [hikari] })], { settings: { javstashRecentDays: 30, ...settings } });
  await w.post("/ether/action/start-import");
  await w.runNow();
  await w.work();
  assert.equal(w.held().length, 3);
  mock.timers.setTime(Date.now() + 2 * 60_000);
  return w;
}
interface Person {
  id: string;
  name: string;
  alias_list?: string[];
}
const performers = async (w: JavStashInstall, filter: object = {}, criteria: object = {}) =>
  ((await stashGraphQL(w, "FindPerformers", "query FindPerformers($filter: FindFilterType, $performer_filter: PerformerFilterType) { findPerformers(filter: $filter, performer_filter: $performer_filter) { count performers { id name alias_list } } }", { filter: { page: 1, per_page: 25, ...filter }, performer_filter: criteria }, "7")).findPerformers as { performers: Person[] }).performers;
const performer = async (w: JavStashInstall, n: number) => (await stashGraphQL(w, "FindPerformer", "query FindPerformer($id: ID!) { findPerformer(id: $id) { id name alias_list } }", { id: javs(n) }, "7")).findPerformer as Person;
const onScene = async (w: JavStashInstall, n: number) => ((await stashGraphQL(w, "FindScene", "query FindScene($id: ID!) { findScene(id: $id) { id performers { id name } } }", { id: javs(n) }, "7")).findScene as { performers: Person[] }).performers.map((p) => p.name);
const onCards = async (w: JavStashInstall) => {
  const { scenes } = (await stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { count scenes { id performers { id name } } } }", { filter: { page: 1, per_page: 40, sort: "date", direction: "DESC" } }, "7")).findScenes as { scenes: { id: string; performers: Person[] }[] };
  return scenes.find((s) => s.id === javs(1))!.performers.map((p) => p.name);
};
/** The names Ether has for its own pages, Vela and Rules. */
const inEther = (w: JavStashInstall, id = javs(1)) => {
  const { performers, featured } = w.item(id)!.fields as Record<"performers" | "featured", { name: string }[]>;
  assert.deepEqual(featured, performers);
  return performers.map((p) => p.name);
};
const star = (w: JavStashInstall, n: number) =>
  stashGraphQL(w, "UpdatePerformerFavorite", "mutation UpdatePerformerFavorite($id: ID!, $favorite: Boolean!) { performerUpdate(input: { id: $id, favorite: $favorite }) { id favorite } }", { id: javs(n), favorite: true }, "7");

describe("JAVStash's names", () => {
  it("are one everywhere, in Latin letters as installed, and as JAVStash has them once the Owner chooses so", withClock(T0, async () => {
    const w = await install();
    await star(w, 1);
    const everywhere = async (are: typeof LATIN) => {
      assert.deepEqual((await performers(w)).map((p) => p.name).sort(), [...are.names].sort(), "the list");
      assert.equal((await performer(w, 1)).name, are.hikari, "their page");
      assert.deepEqual(await onScene(w, 1), are.names, "a Scene's page");
      assert.deepEqual(await onCards(w), are.names, "a list of Scenes");
      assert.deepEqual((await performers(w, {}, { filter_favorites: true })).map((p) => p.name), [are.hikari], "Favourites");
    };
    await everywhere(LATIN);
    assert.deepEqual(inEther(w), LATIN.names);
    assert.deepEqual((await performer(w, 1)).alias_list, ["森野ひかり", "Anna Kido", "Morino Hikari", "木戸あんな"]);

    w.settings.javstashLanguage = "javstash";
    await everywhere(JAPANESE);
    assert.deepEqual((await performer(w, 1)).alias_list, ["Anna Kido", "Hikari Morino", "Morino Hikari", "木戸あんな"]);
    assert.deepEqual(inEther(w), LATIN.names, "Ether's own pages follow in Background work");
    await w.work();
    assert.deepEqual(inEther(w), JAPANESE.names);
    delete w.settings.javstashLanguage;
    await everywhere(LATIN);
    await w.work();
    assert.deepEqual(inEther(w), LATIN.names);
  }));

  it("change nothing that is found, filtered, counted or paired, and either name finds a Performer and their Scenes", withClock(T0, async () => {
    const w = await install();
    for (const n of [1, 2, 3]) await star(w, n);
    const found = async () => {
      const out: unknown[] = [];
      for (const q of ["Hikari Morino", "森野ひかり", "Mio", "澪"]) {
        out.push((await performers(w, { q })).map((p) => p.id), ids(await list(w, { q })));
        out.push((await performers(w, {}, { filter_favorites: true, name: { value: q, modifier: "INCLUDES" } })).map((p) => p.id));
      }
      for (const name of ["Hikari", "Mio"]) out.push((await performers(w, {}, { name: { value: name, modifier: "INCLUDES" } })).map((p) => p.id));
      out.push(ids(await list(w, {}, { performers: { value: [javs(1)], modifier: "INCLUDES" } })));
      return out;
    };
    const before = await found();
    assert.deepEqual(before.slice(0, 5), [[javs(1)], [javs(1), javs(400)], [javs(1)], [javs(1)], [javs(1), javs(400)]]);
    assert.deepEqual([before[6], before[7], before[9], before[10]], [[javs(2)], [javs(1), javs(2)], [javs(2)], [javs(1), javs(2)]]);
    assert.deepEqual(before.slice(12), [[javs(1)], [javs(2)], [javs(1), javs(400)]]);
    w.settings.javstashLanguage = "javstash";
    assert.deepEqual(await found(), before, "at once");
    await w.work();
    restartInstanceForTest(w.h);
    mock.timers.setTime(Date.now() + 20 * 60_000);
    assert.deepEqual(await found(), before, "with the items rewritten");
  }));

  it("are sorted as they show", withClock(T0, async () => {
    const w = await install();
    for (const n of [1, 2, 3]) await star(w, n);
    const sorted = async () => (await performers(w, { sort: "name", direction: "ASC" }, { filter_favorites: true })).map((p) => p.name);
    assert.deepEqual(await sorted(), ["Hikari Morino", "Mio", "名無し"]);
    w.settings.javstashLanguage = "javstash";
    await w.work();
    assert.deepEqual(await sorted(), ["名無し", "森野ひかり", "澪"]);
  }));

  it("are Matched by either in either setting, one of one word too", withClock(T0, async () => {
    const w = await install();
    const facts = factsFromItem(w.item(javs(1))!);
    for (const name of ["森野ひかり", "Hikari Morino", "澪", "Mio"]) assert.ok(facts.performers.includes(name), name);
    assert.deepEqual(facts.performers, sceneFacts(theirsAs(javs(1), [hikari, mio, nobody])).performers);
    assert.deepEqual(facts.latin, { 森野ひかり: "Hikari Morino", 澪: "Mio" }, "the names Packs are searched for by");
    w.settings.javstashLanguage = "javstash";
    await w.work();
    assert.deepEqual(factsFromItem(w.item(javs(1))!), facts);
  }));

  it("stay those chosen while JAVStash rejects the key, when a Latin name finds a Performer too", withClock(T0, async () => {
    const w = await install();
    w.instead.answer = () => ({ status: 401, headers: {}, body: "Unauthorized" });
    restartInstanceForTest(w.h);
    mock.timers.setTime(Date.now() + 20 * 60_000);
    await performers(w).catch(() => undefined);
    for (const are of [LATIN, JAPANESE]) {
      w.settings.javstashLanguage = are === LATIN ? "latin" : "javstash";
      assert.deepEqual((await performers(w)).map((p) => p.name).sort(), [...are.names].sort());
      assert.equal((await performer(w, 1)).name, are.hikari);
      for (const q of ["Hikari Morino", "森野ひかり"]) assert.deepEqual((await performers(w, { q })).map((p) => p.name), [are.hikari]);
    }
  }));

  it("open a Performer's page in Vela by the name Ether has, with all their Scenes", withClock(T0, async () => {
    const w = await install();
    const opened = async (value: string) => {
      const reply = await handle({ method: "POST", path: "/ether/v1/kinds/scene/expand", headers: {}, body: JSON.stringify({ facet: "performers", value }) }, asJobHost(w.h));
      return (reply.body as unknown as { items: KindItemInput[] }).items;
    };
    const [older, ...others] = await opened("Hikari Morino");
    assert.deepEqual([older!.id, others.length], [javs(400), 0]);
    assert.deepEqual((older!.fields!.performers as { name: string }[]).map((p) => p.name), ["Hikari Morino"], "named as in Ether");
  }));
});

/** One all in kanji whose addresses have the name that the aliases alone do not tell from a former one. */
const ADDRESSES = [{ url: "https://names.example/av-actress/suzuhara-mio/" }];
const addressed = credit(4, "鈴原澪", { aliases: ["Ai Kitamori", "Mio Suzuhara", "北森愛"], urls: ADDRESSES });

describe("a name the web addresses tell", () => {
  /** A held title and one only the index has, both with this Performer. */
  const withThem = async (person: typeof addressed) => {
    const w = javStashInstall([theirs(1, { performers: [person] }), theirs(400, { performers: [person] })], { settings: { javstashRecentDays: 30 } });
    await w.post("/ether/action/start-import");
    await w.runNow();
    await w.work();
    mock.timers.setTime(Date.now() + 2 * 60_000);
    return w;
  };

  it("is one wherever a Performer comes from, and stays while JAVStash rejects the key", withClock(T0, async () => {
    const w = await withThem(addressed);
    const everywhere = async () => {
      assert.deepEqual((await performers(w)).map((p) => p.name), ["Mio Suzuhara"], "the list");
      assert.deepEqual((await performers(w, { q: "Ai Kitamori" })).map((p) => p.name), ["Mio Suzuhara"], "a search by a former name");
      assert.equal((await performer(w, 4)).name, "Mio Suzuhara", "their page");
      assert.deepEqual(await onScene(w, 1), ["Mio Suzuhara"], "a Scene Ether holds");
      assert.deepEqual(await onScene(w, 400), ["Mio Suzuhara"], "one looked up");
      assert.deepEqual(await onCards(w), ["Mio Suzuhara"], "a list of Scenes");
      assert.deepEqual(inEther(w), ["Mio Suzuhara"], "Ether's own pages");
    };
    await everywhere();
    w.instead.answer = () => ({ status: 401, headers: {}, body: "Unauthorized" });
    restartInstanceForTest(w.h);
    mock.timers.setTime(Date.now() + 20 * 60_000);
    await performers(w).catch(() => undefined);
    await everywhere();
  }));

  it("comes to Ether's items too once JAVStash has the address, with nothing asked for it", withClock(T0, async () => {
    const before = credit(4, "鈴原澪", { aliases: ["Ai Kitamori", "Mio Suzuhara", "北森愛"], urls: [] });
    const w = await withThem(before);
    assert.deepEqual([inEther(w), (await performer(w, 4)).name], [["Ai Kitamori"], "Ai Kitamori"]);
    (before.performer as unknown as { urls: object[] }).urls = ADDRESSES;
    mock.timers.setTime(Date.now() + 20 * 60_000);
    assert.equal((await performer(w, 4)).name, "Mio Suzuhara");
    const asked = w.site.asked.length;
    w.settings.javstashLanguage = "javstash";
    while (!(await namesTask.step(w.h, Date.now(), undefined)).done);
    assert.deepEqual(inEther(w), ["鈴原澪"]);
    delete w.settings.javstashLanguage;
    while (!(await namesTask.step(w.h, Date.now(), undefined)).done);
    assert.deepEqual([inEther(w), w.site.asked.slice(asked)], [["Mio Suzuhara"], []]);
    assert.deepEqual(await onScene(w, 1), ["Mio Suzuhara"]);
  }));

  it("is the one the lists chose on a Scene somebody waits for, but where JAVStash has other aliases by now", withClock(T0, async () => {
    const w = javStashInstall([400, 401].map((n) => theirs(n, { performers: [addressed] })));
    await w.work();
    const inItem = async (n: number) => (await onScene(w, n), (w.item(javs(n))!.fields!.performers as { name: string }[]).map((p) => p.name));
    /** JAVStash's answer now, of the Scene itself: the lists hear of a change as it is told of. */
    const says = (over: object) => (w.db.scenes = w.db.scenes.map((s) => ({ ...s, performers: [credit(4, "鈴原澪", { aliases: ["Ai Kitamori", "Mio Suzuhara", "北森愛"], ...over })] })));
    says({ urls: [{ url: "https://names.example/av-actress/kitamori-ai/" }] });
    assert.deepEqual(await inItem(400), ["Mio Suzuhara"]);
    says({ urls: ADDRESSES, aliases: ["Ai Kitamori", "Ai Kita", "北森愛"] });
    assert.notDeepEqual(await inItem(401), ["Mio Suzuhara"]);
  }));

  it("is told anew of a Performer first seen without the addresses, or with them, and is not kept from the answer before", () => {
    const seen = (urls: object[]) => theirsAs(javs(1), [credit(4, "鈴原澪", { aliases: ["Ai Kitamori", "Mio Suzuhara", "北森愛"], urls })]).performers[0]!.performer;
    const name = (person: ReturnType<typeof seen>) => shownNames(person, "latin").name;
    for (const [first, then] of [[[], ADDRESSES], [ADDRESSES, []]]) {
      const said = [first!, then!].map((urls) => (urls.length > 0 ? "Mio Suzuhara" : "Ai Kitamori"));
      assert.deepEqual([name(seen(first!)), name(seen(then!))], said, "in another answer");
      const one = seen(first!);
      assert.equal(name(one), said[0]);
      Object.assign(one, { urls: then });
      assert.equal(name(one), said[1], "the same one, told more of");
    }
  });

  it("leaves Matching every name it had, one of one word that is shown no more too", () => {
    const person = (urls: object[]) => credit(4, "鈴原澪", { aliases: ["Suzu", "Mio Suzuhara", "Ai Kitamori"], urls });
    const names = (urls: object[]) => sceneFacts(theirsAs(javs(1), [person(urls)])).performers;
    const [without, by] = [names([]), names([{ url: "https://names.example/suzuhara-mio" }])];
    assert.ok(by.includes("Mio Suzuhara"));
    assert.deepEqual(without.filter((n) => !by.includes(n)), []);
    const one = (urls: object[]) => sceneFacts(theirsAs(javs(1), [credit(4, "澪", { aliases: ["Suzu", "Mio Suzuhara"], urls })])).performers;
    assert.deepEqual([one([]).includes("Suzu"), one(ADDRESSES).includes("Suzu"), one(ADDRESSES).includes("Mio Suzuhara")], [true, true, true]);
  });
});

/** The Scene as the client answers it, with the plugin's ids. */
const theirsAs = (id: string, people: (typeof hikari)[]) => ({ ...theirs(1), id, performers: people.map((p) => ({ ...p, performer: { ...p.performer, id: `javs-${p.performer.id}` } })) });

describe("a change of JAVStash's names", () => {
  it("writes the Scenes whose names change and no other, asks JAVStash nothing, and is over when it is done", withClock(T0, async () => {
    const w = await install();
    assert.equal(await namesTask.wanted(w.h, Date.now()), null, "nothing to do as installed");
    w.settings.javstashLanguage = "javstash";
    assert.notEqual(await namesTask.wanted(w.h, Date.now()), null);
    const asked = w.site.asked.length;
    const written: string[] = [];
    const upsert = w.h.kinds.upsert.bind(w.h.kinds);
    w.h.kinds.upsert = async (kind, items) => (written.push(...items.map((i) => i.id)), upsert(kind, items));
    const step = await namesTask.step(w.h, Date.now(), undefined);
    assert.deepEqual([step.done, step.progress, written.sort()], [true, "Wrote 2 Scenes in the language chosen.", [javs(1), javs(2)]]);
    assert.equal(w.site.asked.length, asked);
    assert.equal(await namesTask.wanted(w.h, Date.now()), null);
  }));

  it("goes through them a hundred at a time, and starts again when the Owner chooses otherwise meanwhile", withClock(T0, async () => {
    const w = javStashInstall([]);
    const { sceneToItem } = await import("../src/catalogue/item.ts");
    await upsertScenes(w.h, Array.from({ length: 250 }, (_, i) => sceneToItem({ ...theirsAs(javs(i + 1), [mio]), title: `Pier ${i}` })));
    const named = (name: string) => w.h.storedItems(KIND).filter((i) => (i.fields!.performers as { name: string }[])[0]!.name === name).length;
    const step = () => namesTask.step(w.h, Date.now(), undefined);
    w.settings.javstashLanguage = "javstash";
    assert.deepEqual([(await step()).done, named("澪")], [false, 100]);
    w.settings.javstashLanguage = "latin";
    assert.notEqual(await namesTask.wanted(w.h, Date.now()), null, "a hundred have the other names");
    assert.deepEqual([(await step()).done, named("Mio")], [false, 250]);
    while (!(await step()).done);
    assert.equal(await namesTask.wanted(w.h, Date.now()), null);
    w.settings.javstashLanguage = "javstash";
    assert.deepEqual([(await step()).done, (await step()).done, (await step()).done, named("澪")], [false, false, true, 250]);
  }));

  it("names a Local Scene's Performers too, and keeps two of one Latin name apart", withClock(T0, async () => {
    const w = await install();
    const id = `local-${"a".repeat(32)}`;
    const people = [{ id: javs(1), name: "澪", latin: "Mio" }, { id: javs(2), name: "美緒", latin: "Mio" }];
    await upsertScenes(w.h, [localSceneItem({ sceneId: id, path: "/v/a.mp4", seenAt: T0 } as unknown as LocalFileRecord, { title: "A", performers: people, guessed: [] })]);
    assert.deepEqual(inEther(w, id), ["Mio"]);
    w.settings.javstashLanguage = "javstash";
    await w.work();
    assert.deepEqual(inEther(w, id), ["澪", "美緒"]);
  }));
});
