// A Scene's whole title typed into StashFlow's search box finds it (live miss, 2026-11-22): the
// rules (`understand.ts`) read "watch" and "fuck" in "Play Nice or Watch Him Fuck Her" as Tags,
// and "Hotel" and "Vixen" in "Hotel Vixen Late Checkout" as a Tag and a Studio, and ANDed them with
// the rest, so neither title found its Scene. Now stop words and title verbs next to them stay
// words, a reading that finds nothing falls back to the words as typed, and a search that is a
// Scene's title lists that Scene first (`title-search.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ITEM_SHAPE, sceneToItem } from "../src/catalogue/item.ts";
import { STATE_KEY } from "../src/catalogue/job.ts";
import { emptyState } from "../src/catalogue/state.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { indexItems } from "../src/testing/work.ts";
import { answer } from "../src/stash/graphql.ts";
import { understand } from "../src/stash/understand.ts";
import { isTitleOf } from "../src/stash/title-search.ts";
import { readMisses } from "../src/words/learned.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeAI } from "../src/testing/fake-ai.ts";
import { FakeStashDB, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

let n = 0;
function scene(title: string, opts: { tags?: string[]; studio?: string; cast?: string[]; date?: string } = {}): StashScene {
  const s = { ...FakeStashDB.scene(++n, T0 - n * 60_000), id: `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}` };
  s.title = title;
  s.release_date = opts.date ?? `2024-01-${String((n % 28) + 1).padStart(2, "0")}`;
  s.tags = (opts.tags ?? []).map((name) => ({ id: `t-${name}`, name }));
  s.studio = opts.studio ? { id: `st-${opts.studio}`, name: opts.studio, parent: null } as StashScene["studio"] : null;
  s.performers = (opts.cast ?? []).map((name) => ({
    as: null,
    performer: {
      id: `p-${name}`, name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [],
      birth_date: "2000-01-01", hair_color: name === "Dixie Sweet" ? "RED" : "BLONDE", ethnicity: null, country: null, career_start_year: null,
    },
  }));
  return s;
}

const playNice = scene("Play Nice or Watch Him Fuck Her (Dixie Sweet's Debut)", { tags: ["Threesome"], studio: "Blacked", cast: ["Dixie Sweet", "Ava Lane"] });
const hotel = scene("Hotel Vixen: Late Checkout", { tags: ["Lesbian"], studio: "Vixen", cast: ["Ava Lane"] });
const scenes = [
  playNice,
  hotel,
  scene("Play Nice Together", { tags: ["Lesbian"], cast: ["Ava Lane"] }),
  scene("Nice Play Date", { tags: ["Lesbian", "Watching"], cast: ["Mia Rose"] }),
  scene("Dixie Sweet Solo", { tags: ["Solo"], cast: ["Dixie Sweet"] }),
  scene("She Watches", { tags: ["Watching", "Vaginal Sex"], cast: ["Mia Rose"] }),
  scene("Him And Her", { tags: ["Watching", "Vaginal Sex"], cast: ["Mia Rose"] }),
  scene("Hotel Room", { tags: ["Hotel", "Lesbian"], studio: "Vixen", cast: ["Mia Rose"] }),
  scene("Late Night", { tags: ["Hotel"], studio: "Vixen", cast: ["Ava Lane"] }),
  scene("Checkout at the Hotel", { tags: ["Solo"], cast: ["Mia Rose"] }),
  scene("Catwalk", { tags: ["Lesbian"], studio: "Tushy", cast: ["Dixie Sweet", "Mia Rose"] }),
];
const women = { keep: [], drop: [], list: ["FEMALE"] };
const items = scenes.map((s) => sceneToItem(s, true, women));

/** A counted library whose browse matches facets as Ether does and a text search by every word in the title, paged by offset. */
async function library() {
  const host = new MemoryHost();
  // A model to learn from, so a miss is recorded (`recordMiss`).
  host.ai = new FakeAI();
  await host.kv.put(STATE_KEY, JSON.stringify({ ...emptyState(), itemShape: ITEM_SHAPE }));
  await indexItems(host, items);
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: etherBrowse(items).browse };
  return { host };
}

function stashdb() {
  const db = new FakeStashDB();
  db.scenes = scenes;
  db.tagAliases = { Watching: ["watch"], "Vaginal Sex": ["fuck"] };
  return db;
}

type Result = { data?: Record<string, any>; errors?: { message: string }[] };
async function search(q: string, opts: { page?: number; per_page?: number; lib?: Awaited<ReturnType<typeof library>> } = {}) {
  const lib = opts.lib ?? (await library());
  const r = (await answer(lib.host, { operationName: "FindScenes", variables: { filter: { q, page: opts.page ?? 1, per_page: opts.per_page ?? 25 }, scene_filter: {} } }, { stashdb: stashdb() })) as Result;
  assert.equal(r.errors, undefined, JSON.stringify(r.errors));
  return {
    ...lib,
    count: r.data!.findScenes.count as number,
    titles: (r.data!.findScenes.scenes as { title: string }[]).map((s) => s.title),
  };
}


describe("a Scene's whole title as the search", () => {
  it("finds Play Nice or Watch Him Fuck Her, though Watching and Vaginal Sex are Tags called watch and fuck", async () => {
    const { count, titles } = await search("Play Nice or Watch Him Fuck Her");
    assert.deepEqual(titles, ["Play Nice or Watch Him Fuck Her (Dixie Sweet's Debut)"]);
    assert.equal(count, 1);
  });

  it("finds Hotel Vixen Late Checkout, though Hotel is a Tag its Scene lacks and Vixen a Studio", async () => {
    const { count, titles } = await search("Hotel Vixen Late Checkout");
    assert.deepEqual(titles, ["Hotel Vixen: Late Checkout"]);
    assert.equal(count, 1);
  });

  it("lists the title's Scene first, then the reading's other Scenes, counted once each", async () => {
    // "Hotel Vixen" as typed is in one title; read, it is the Studio Vixen's Scenes tagged Hotel.
    const { count, titles } = await search("Hotel Vixen Late");
    assert.equal(titles[0], "Hotel Vixen: Late Checkout");
    assert.deepEqual(titles.slice(1).sort(), ["Late Night"]);
    assert.equal(count, titles.length);
  });

  it("pages the title-first list without repeating or losing a Scene, the count the same on every page", async () => {
    const lib = await library();
    const all: string[] = [];
    const counts = new Set<number>();
    for (let page = 1; page <= 3; page++) {
      const r = await search("Hotel Vixen Late", { page, per_page: 1, lib });
      all.push(...r.titles);
      counts.add(r.count);
    }
    assert.deepEqual([...counts], [2]);
    assert.deepEqual(all, ["Hotel Vixen: Late Checkout", "Late Night"]);
  });

  it("falls back to the words as typed when the reading finds nothing, paged exactly", async () => {
    // Read, "hotel checkout" is the Tag Hotel and the word "checkout": no Scene has both.
    const lib = await library();
    const one = await search("Hotel Checkout", { page: 1, per_page: 1, lib });
    const two = await search("Hotel Checkout", { page: 2, per_page: 1, lib });
    const three = await search("Hotel Checkout", { page: 3, per_page: 1, lib });
    assert.deepEqual([one.count, two.count, three.count], [2, 2, 2]);
    assert.deepEqual([...one.titles, ...two.titles, ...three.titles].sort(), ["Checkout at the Hotel", "Hotel Vixen: Late Checkout"]);
  });

  it("does not record a search the fallback answered for the learning job", async () => {
    const { host } = await search("Play Nice or Watch Him Fuck Her");
    assert.equal((await readMisses(host.kv)).misses.length, 0);
    const none = await search("Hotel Vixen Breakfast Zebra");
    assert.equal(none.count, 0);
    assert.equal((await readMisses(none.host.kv)).misses.length, 1, "a search nothing answered is still kept");
  });
});

describe("the reading keeps what it does well", () => {
  it("still reads names, Tags and looks", async () => {
    assert.deepEqual((await search("Dixie Sweet")).titles.sort(), ["Catwalk", "Dixie Sweet Solo", "Play Nice or Watch Him Fuck Her (Dixie Sweet's Debut)"]);
    assert.deepEqual((await search("redhead lesbian")).titles, ["Catwalk"]);
    assert.deepEqual((await search("play nice")).titles.sort(), ["Nice Play Date", "Play Nice Together", "Play Nice or Watch Him Fuck Her (Dixie Sweet's Debut)"]);
    assert.deepEqual((await search("watching")).titles.sort(), ["Him And Her", "Nice Play Date", "She Watches"], "a Tag on its own is still a Tag");
    assert.deepEqual((await search("vixen lesbian")).titles.sort(), ["Hotel Room", "Hotel Vixen: Late Checkout"]);
  });

  it("never reads a stop word, nor a title verb beside one, as a name", async () => {
    const lookup = async () => new Map([
      ["watch", { tag: { name: "Watching" }, performers: [], studios: [] }],
      ["him", { tag: { name: "Him" }, performers: [], studios: [] }],
      ["or", { tag: { name: "OR" }, performers: [], studios: [] }],
    ]);
    const has = async () => true;
    assert.equal(await understand("watch him or", lookup, has), null);
    assert.deepEqual((await understand("watch", lookup, has))!.tags, ["Watching"]);
  });

  it("tells a title from words that are merely in one", () => {
    assert.ok(isTitleOf("Hotel Vixen Late Checkout", "Hotel Vixen: Late Checkout"));
    assert.ok(isTitleOf("Play Nice or Watch Him Fuck Her", "Play Nice or Watch Him Fuck Her (Dixie Sweet's Debut)"));
    assert.ok(!isTitleOf("play nice", "Play Nice or Watch Him Fuck Her (Dixie Sweet's Debut)"), "two words are not a title");
    assert.ok(!isTitleOf("nice watch play", "Play Nice or Watch Him Fuck Her"), "not in the title's order");
  });
});
