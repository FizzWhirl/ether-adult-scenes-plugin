// Parts of the Scene index made into one (`src/index/part-merge.ts`), of Scenes with Japanese titles: what the new part holds, and what the work costs.
// A title or name of theirs is some twenty words where an English one is five, so a cost for each word is what a walk of them is slow by.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Host } from "../src/host.ts";
import { contentOf, draftOf } from "../src/index/part-build.ts";
import { noChanges, type PartContent } from "../src/index/part-format.ts";
import { mergedContent } from "../src/index/part-merge.ts";
import { writePart } from "../src/index/part-write.ts";
import { Part } from "../src/index/part.ts";
import { PutValues } from "../src/index/put-values.ts";
import { sceneIndex } from "../src/index/scene-index.ts";
import { TagWords } from "../src/index/tag-words.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { chance, sceneMaker } from "../src/testing/index-cases.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

/** Scenes as JAVStash has them: a long title of some of 400 letters, a few with other words in it. */
function japanese(seed: number, count: number): StashScene[] {
  const c = chance(seed);
  const make = sceneMaker(seed);
  const run = (length: number) => Array.from({ length }, () => String.fromCharCode(c.odds(0.4) ? 0x3042 + c.under(80) : 0x4e00 + c.under(320))).join("");
  const names = Array.from({ length: 300 }, () => run(4 + c.under(3)));
  return Array.from({ length: count }, (_, i) => {
    const scene = make(`javs-0193${i.toString(16).padStart(4, "0")}-0000-7000-8000-${c.under(1e9).toString(16).padStart(12, "0")}`);
    const title = c.odds(0.05) ? "同じ題名" : `${c.odds(0.3) ? c.one(["Best ", "SP ", "4K ", "第2巻 "]) : ""}${run(30 + c.under(40))}${c.odds(0.2) ? ` ${c.one(names)} ＶＲ` : ""}`;
    return { ...scene, title, performers: scene.performers.map((p) => ({ ...p, performer: { ...p.performer, name: c.one(names) } })) };
  });
}

/** Everything a part would be written of. */
function heldBy(content: PartContent): unknown {
  const terms: unknown[] = [];
  for (let t = content.nextTerm(); t; t = content.nextTerm()) terms.push([t.term, [...t.rows].join()]);
  const words: unknown[] = [];
  for (let w = content.nextWord(); w; w = content.nextWord()) words.push([w.word, [...w.inTitle].join(), [...w.elsewhere].join(), w.full]);
  const { n, keys, byId, released, signs, byTitle, numbers, twins, names } = content;
  return { n, keys, byId, released, signs, byTitle, numbers: [...numbers], twins, names: [...names], titles: Array.from({ length: n }, (_, i) => content.titleAt(i)), terms, words };
}

/** Scenes as so many parts in a host's storage, and as the content of one. */
async function inParts(host: Host, scenes: StashScene[], parts: number) {
  const known = new PutValues();
  const drafts = scenes.map((scene) => draftOf({ scene, fields: {} }, known));
  const each = Math.ceil(drafts.length / parts);
  const written: Part[] = [];
  for (let at = 0; at < drafts.length; at += each) written.push(new Part(host, (await writePart(host, contentOf("javstash", drafts.slice(at, at + each)), noChanges(), async () => {})).head));
  return { drafts, written };
}

describe("parts of Japanese Scenes made into one", () => {
  it("hold what one put of the Scenes left would, more words than are gathered at once among them", async () => {
    const { drafts, written } = await inParts(new MemoryHost(), japanese(1, 4_000), 7);
    const c = chance(2);
    const left: typeof drafts = [];
    const inputs = written.map((part, k) => {
      const gone = new Uint32Array(Math.ceil(part.n / 32));
      const own = new Map(drafts.slice(k * 572, (k + 1) * 572).map((d) => [d.id, d]));
      for (let r = 0; r < part.n; r++) {
        if (c.odds(0.1)) gone[r >>> 5]! |= 1 << (r & 31);
        else left.push(own.get(part.id(r))!);
      }
      return { part, gone, marked: null };
    });
    const { content } = mergedContent("javstash", inputs, written, new TagWords());
    const once = contentOf("javstash", left);
    let rows = 0;
    for (const { words: { pairs } } of left) rows += pairs.inTitle.length;
    assert.ok(rows > 2 ** 17, `${rows} rows of words`);
    const [got, want] = [heldBy(content), heldBy(once)] as [Record<string, unknown>, Record<string, unknown>];
    // The names of Scenes gone stay: another part may count on this one for them.
    for (const key of Object.keys(want)) if (key !== "names") assert.deepEqual(got[key], want[key], key);
  });

  it("are read in a few large pieces, not a read for every few words", async () => {
    const host = new MemoryHost();
    const { written } = await inParts(host, japanese(3, 1_600), 8);
    const read = host.cache.read.bind(host.cache);
    let reads = 0;
    host.cache.read = (...args: Parameters<typeof read>) => (reads++, read(...args));
    const { content } = mergedContent("javstash", written.map((part) => ({ part, gone: null, marked: null })), written, new TagWords());
    await writePart(host, content, noChanges(), async () => {});
    assert.ok(reads <= 8 * 60, `${reads} reads of 8 parts`);
  });
});

describe("the upkeep of an index of Scenes with many words", () => {
  it("makes parts into one some 24 MB at a time, however few their rows, and not again", async () => {
    const host = new MemoryHost();
    const index = sceneIndex(host);
    const long = Array.from({ length: 10 }, (_, k) => japanese(6 + k, 35).map(({ title }) => title).join(""));
    const scenes = japanese(5, 6 * 600).map((s, i): StashScene => ({ ...s, title: `${i} ${long[i % 10]!}` }));
    const put = host.cache.put.bind(host.cache);
    let bytes = 0;
    host.cache.put = async (...args: Parameters<typeof put>) => {
      bytes += ((args[2] as { bodyBase64?: string }).bodyBase64?.length ?? 0) * 0.75;
      return put(...args);
    };
    const merges: number[] = [];
    let written = 0;
    for (let at = 0; at < scenes.length; at += 600) {
      bytes = 0;
      await index.put("javstash", scenes.slice(at, at + 600).map((scene) => ({ scene, fields: {} })));
      written += bytes;
      bytes = 0;
      await index.upkeep();
      if (bytes > 1e6) merges.push(bytes / 2 ** 20);
    }
    assert.ok(written > 24 * 2 ** 20, `${written} bytes put`);
    // Eight parts of so few rows would be one: more than a step may take.
    assert.equal(merges.length, 1);
    assert.ok(merges[0]! < 24, `${merges[0]} MB in one step`);
    assert.equal(await index.upkeep(), false);
  });
});

describe("a put of Japanese Scenes", () => {
  // `split` and `matchAll` each make their regular expression anew, by the class it names here: 0.4 ms in Ether's engine for one with a class of letters.
  it("makes no regular expression for each title or name", () => {
    const scenes = japanese(4, 200);
    const real = Object.getOwnPropertyDescriptor(RegExp, Symbol.species)!;
    let made = 0;
    Object.defineProperty(RegExp, Symbol.species, { configurable: true, get: () => (made++, RegExp) });
    try {
      const known = new PutValues();
      contentOf("javstash", scenes.map((scene) => draftOf({ scene, fields: {} }, known)));
    } finally {
      Object.defineProperty(RegExp, Symbol.species, real);
    }
    assert.ok(made < 20, `${made} made for 200 Scenes`);
  });
});
