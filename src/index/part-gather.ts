// The terms and words of several parts gone through together, for the one made of them (`part-merge.ts`): each once, in order, with the rows of
// the new part that have it.
//
// A part of a walk's put has some 60,000 words, most of them of a row or two, and 24 such become one. So what is dear in Ether's engine is
// whatever is done for each word of each part, and looking through 24 parts for the next word is that 24 times over. Here rows are
// gathered as numbers, the word above and the row below (`RowsByKey`), and put in order natively, all of the words that lie between two of them at once.

import { textOf } from "./bytes.ts";
import { PLAIN, PairTexts } from "./letters.ts";
import { pairOf, pairText } from "./pairs.ts";
import type { Part } from "./part.ts";
import { BITMAP, COUNT_BITS, EVERY, LONG, TERM_WORDS, type TermRows, type WordRows } from "./part-format.ts";
import { inOrder, RowWindow } from "./part-lists.ts";
import { lowerBound } from "./in-order.ts";
import { isDense, NONE, wordsFor } from "./rows.ts";
import { HIGH, type Term } from "./terms.ts";

/** A part gone through: the new row of each of its own, -1 for one left out. */
interface Mapped {
  part: Part;
  map: Int32Array;
}

/** Rows gathered at once, by about: 8 bytes each. */
const AT_ONCE = 2 ** 18;
/** What a term's or a word's number is counted in: a row, or a row with whether it has the word in the title (0) or elsewhere (1). */
const ROWS = 2 ** 16;
const PLACES = 2 ** 17;

/** Rows under the number of the word or term that has them, `number * PLACES + place`. */
class RowsByKey {
  all: Float64Array = new Float64Array(1024);
  private rows = new Uint16Array(1024);
  count = 0;
  at = 0;
  /** `all`, with room for so many more. */
  room(more: number): Float64Array {
    if (this.count + more <= this.all.length) return this.all;
    const larger = new Float64Array(Math.max(this.count + more, this.all.length * 2));
    larger.set(this.all.subarray(0, this.count));
    return (this.all = larger);
  }
  one(row: number, map: Int32Array, base: number): void {
    const r = map[row]!;
    if (r < 0) return;
    this.room(1)[this.count++] = base + r;
  }
  list(rows: Uint16Array, map: Int32Array, base: number): void {
    const all = this.room(rows.length);
    let c = this.count;
    for (let i = 0; i < rows.length; i++) {
      const r = map[rows[i]!]!;
      if (r >= 0) all[c++] = base + r;
    }
    this.count = c;
  }
  /** Of a bitmap, as two bytes a number. */
  bits(halves: Uint16Array, map: Int32Array, base: number): void {
    const all = this.room(map.length);
    let c = this.count;
    for (let i = 0; i < halves.length; i++) {
      let w = halves[i]!;
      const first = i * 16 + 31;
      while (w) {
        const low = w & -w;
        const r = map[first - Math.clz32(low)]!;
        if (r >= 0) all[c++] = base + r;
        w ^= low;
      }
    }
    this.count = c;
  }
  every(map: Int32Array, base: number): void {
    const all = this.room(map.length);
    let c = this.count;
    for (let i = 0; i < map.length; i++) if (map[i]! >= 0) all[c++] = base + map[i]!;
    this.count = c;
  }
  empty(): void {
    this.count = this.at = 0;
  }
  /** In order, and the rows alone beside it: the last two bytes of each number, cut by the engine itself. */
  sort(): void {
    const own = this.all.subarray(0, this.count);
    own.sort();
    if (this.rows.length < this.count) this.rows = new Uint16Array(this.all.length);
    this.rows.set(own);
  }
  /** In order: the rows from `at` on whose numbers are less than `end`. Good until the next are gathered. */
  take(end: number): Uint16Array {
    const { all, count, at } = this;
    if (at === count || all[at]! >= end) return NONE;
    // Most have one or two; the end of more is looked for in steps that double.
    let to = at + 1;
    if (to < count && all[to]! < end) {
      let step = 1;
      while (to + step < count && all[to + step]! < end) {
        to += step;
        step *= 2;
      }
      to = lowerBound(all, end, to, Math.min(count, to + step));
    }
    this.at = to;
    return this.rows.subarray(at, to);
  }
}

// ---- terms ----

export function termsOf(inputs: Mapped[]): () => TermRows | null {
  const lists = inputs.map(({ part, map }) => {
    const { count, list, rows } = part.head.terms;
    const recs = part.ints(list, count * TERM_WORDS);
    const terms = new Float64Array(count);
    for (let i = 0; i < count; i++) terms[i] = recs[i * TERM_WORDS]! * HIGH + Math.floor(recs[i * TERM_WORDS + 1]! / COUNT_BITS);
    return { part, map, recs, terms, at: 0, rows: new RowWindow(part, rows) };
  });
  // Every term once, in order, and its place there; and how many rows it has at most.
  const all = new Float64Array(lists.reduce((sum, l) => sum + l.terms.length, 0));
  let end = 0;
  for (const { terms } of lists) {
    all.set(terms, end);
    end += terms.length;
  }
  all.sort();
  const places = new Map<Term, number>();
  let count = 0;
  for (let i = 0; i < end; i++) {
    const term = all[i]!;
    if (count > 0 && all[count - 1] === term) continue;
    all[count] = term;
    places.set(term, count++);
  }
  const most = new Uint32Array(count);
  for (const { terms, recs, map } of lists) {
    for (let i = 0; i < terms.length; i++) {
      const code = recs[i * TERM_WORDS + 1]! % COUNT_BITS;
      most[places.get(terms[i]!)!]! += code === EVERY || code >= LONG ? map.length : code;
    }
  }

  const found = new RowsByKey();
  let read = 0;
  /** The rows of the next terms, as many as go at once. */
  const more = (): void => {
    found.empty();
    const from = read;
    for (let sum = 0; read < count && (sum === 0 || sum + most[read]! <= AT_ONCE); read++) sum += most[read]!;
    const until = read < count ? all[read]! : Infinity;
    for (const l of lists) {
      const { part, map, recs, terms } = l;
      for (; l.at < terms.length && terms[l.at]! < until; l.at++) {
        const term = terms[l.at]!;
        // The marks' rows are made from the marks themselves.
        if (part.mayBeMarked(term)) continue;
        const base = (places.get(term)! - from) * ROWS;
        const code = recs[l.at * TERM_WORDS + 1]! % COUNT_BITS;
        const where = recs[l.at * TERM_WORDS + 2]!;
        if (code === 1) found.one(where, map, base);
        else if (code === 2) {
          found.one(where & 65_535, map, base);
          found.one(where >>> 16, map, base);
        } else if (code === EVERY) found.every(map, base);
        else if (code === BITMAP) {
          const bits = l.rows.get(where, wordsFor(part.n) * 2);
          found.bits(bits, map, base);
        } else {
          const list = l.rows.get(where, code === LONG ? l.rows.long(where) : code);
          found.list(list, map, base);
        }
      }
    }
    found.sort();
    first = from;
  };
  let first = 0;
  return () => {
    while (found.at === found.count) {
      if (read === count) return null;
      more();
    }
    const place = Math.floor(found.all[found.at]! / ROWS);
    return { term: all[first + place]!, rows: found.take((place + 1) * ROWS) };
  };
}

// ---- words ----

/** Bytes of a part's words read at once, of whole blocks. */
const WORDS_READ = 128 * 1024;
/** A word that is no pair of letters has a number from here on, above every pair's (`pairOf`), given as it comes. */
const OTHERS = 2 ** 32;

/** Where the words of a part are up to. */
class WordsOf {
  /** The first word of each block. */
  readonly firsts: string[];
  /** The word it is at has been read, and not its rows. */
  private texts = new PairTexts(new Uint8Array(0));
  private done = false;
  private readonly part: Part;
  private readonly map: Int32Array;
  private readonly starts: Uint32Array;
  private readonly lists: RowWindow;
  private block = 0;
  /** Where the next list of more than two rows is. */
  private place = 0;
  constructor({ part, map }: Mapped) {
    this.part = part;
    this.map = map;
    this.lists = new RowWindow(part, part.head.terms.rows);
    const v = part.head.vocabulary;
    this.firsts = v.blocks === 0 ? [] : textOf(part.bytes(v.firsts, v.firstsSize)).split("\n");
    this.starts = part.ints(v.starts, v.blocks === 0 ? 0 : (v.blocks + 1) * 2);
    this.open();
  }
  /** About how many rows a block's words have; more, when they are bitmaps. */
  rowsIn(block: number): number {
    return 64 + this.starts[block * 2 + 3]! - this.starts[block * 2 + 1]!;
  }
  /** Reads the next blocks, and their first word. */
  private open(): void {
    const { starts, block } = this;
    const v = this.part.head.vocabulary;
    if (block === v.blocks) return void (this.done = true);
    const from = starts[block * 2]!;
    do this.block++;
    while (this.block < v.blocks && starts[this.block * 2 + 2]! - from <= WORDS_READ);
    this.place = starts[block * 2 + 1]!;
    this.texts = new PairTexts(this.part.bytes(v.data + from, starts[this.block * 2]! - from));
    this.texts.next();
  }

  /**
   * Gathers the rows of the words before `bound`, which as a pair is `least`: under a pair's own number, or that of `numbers`. `full`: those whose rows elsewhere have the rows of its Tags among them.
   * One loop, with the reading of a pair in it: a call takes as long as ten of its steps, and 24 parts of a walk have 1.4 million words.
   */
  gather(bound: string | undefined, least: number, found: RowsByKey, numbers: Map<string, number>, full: Set<string>): void {
    const { map, part: { n }, lists } = this;
    const bitmap = wordsFor(n) * 2;
    while (!this.done) {
      const { texts } = this;
      const { data } = texts;
      const end = data.length;
      let { at, pair } = texts;
      let { place } = this;
      let { all, count: c } = found;
      for (;;) {
        let base: number;
        if (pair >= 0) {
          if (pair >= least) break;
          base = pair * PLACES;
        } else {
          const { text } = texts;
          if (bound !== undefined && text >= bound) break;
          let number = numbers.get(text);
          if (number === undefined) numbers.set(text, (number = OTHERS + numbers.size));
          base = number * PLACES;
        }
        let many = data[at++]!;
        if (many > 127) {
          texts.at = at - 1;
          many = texts.number();
          at = texts.at;
        }
        let elsewhere = data[at++]!;
        if (elsewhere > 127) {
          texts.at = at - 1;
          elsewhere = texts.number();
          at = texts.at;
        }
        if (elsewhere % 2 === 1) full.add(pair >= 0 ? pairText(pair) : texts.text);
        for (let which = 0; which < 2; which++) {
          if (c + many + 2 > all.length) {
            found.count = c;
            all = found.room(many + 2);
          }
          if (many <= 2) {
            for (; many > 0; many--) {
              const r = map[data[at]! | (data[at + 1]! << 8)]!;
              at += 2;
              if (r >= 0) all[c++] = base + r;
            }
          } else if (isDense(many, n)) {
            place += place % 2;
            found.count = c;
            found.bits(lists.get(place, bitmap), map, base);
            ({ all, count: c } = found);
            place += bitmap;
          } else {
            const rows = lists.get(place, many);
            place += many;
            for (let i = 0; i < many; i++) {
              const r = map[rows[i]!]!;
              if (r >= 0) all[c++] = base + r;
            }
          }
          many = elsewhere >>> 1;
          base += ROWS;
        }
        if (at === end) {
          pair = -1;
          break;
        }
        // Most words: a pair of letters of three bytes each, the first often the same as the last word's.
        if (pair >= 0 && data[at + 2] === PLAIN && data[at + 3]! >>> 4 === 14) {
          const same = data[at]!;
          const length = data[at + 1]!;
          if (same === 1 && length === 4) {
            pair = pair - (pair % 65_536) + (((data[at + 3]! & 15) << 12) | ((data[at + 4]! & 63) << 6) | (data[at + 5]! & 63));
            at += 6;
            continue;
          }
          if (same === 0 && length === 7 && data[at + 6]! >>> 4 === 14) {
            pair = (((data[at + 3]! & 15) << 12) | ((data[at + 4]! & 63) << 6) | (data[at + 5]! & 63)) * 65_536 + (((data[at + 6]! & 15) << 12) | ((data[at + 7]! & 63) << 6) | (data[at + 8]! & 63));
            at += 9;
            continue;
          }
        }
        texts.at = at;
        texts.pair = pair;
        texts.next();
        ({ at, pair } = texts);
      }
      found.count = c;
      this.place = place;
      texts.at = at;
      texts.pair = pair;
      if (at < end) return;
      this.open();
    }
  }
}

/** Words between which those of all the parts have about `AT_ONCE` rows, in order. */
function boundsOf(parts: WordsOf[]): string[] {
  const blocks = new Map<string, number>();
  for (const part of parts) part.firsts.forEach((first, block) => blocks.set(first, (blocks.get(first) ?? 0) + part.rowsIn(block)));
  const bounds: string[] = [];
  let sum = 0;
  for (const first of [...blocks.keys()].sort()) {
    if (sum >= AT_ONCE) {
      bounds.push(first);
      sum = 0;
    }
    sum += blocks.get(first)!;
  }
  return bounds;
}

export function wordsOf(inputs: Mapped[]): () => WordRows | null {
  let begun: { parts: WordsOf[]; bounds: string[] } | undefined;
  const found = new RowsByKey();
  const numbers = new Map<string, number>();
  const full = new Set<string>();
  /** The word whose rows are from `found.at` on, if any are. */
  const taken = (word: string, base: number): WordRows => {
    const inTitle = found.take(base + ROWS);
    return { word, inTitle, elsewhere: found.take(base + PLACES), full: full.size > 0 && full.has(word) };
  };
  /** Gathers the words before `bound`: all there are left without one. */
  const more = (bound: string | undefined): (() => WordRows | null) => {
    found.empty();
    numbers.clear();
    full.clear();
    // The pairs before it are the lesser numbers: a word that starts with two letters and has more comes after those two.
    const least = bound === undefined ? Infinity : pairOf(bound.charCodeAt(0), bound.length > 1 ? bound.charCodeAt(1) : 0) + (bound.length > 2 ? 1 : 0);
    for (const part of begun!.parts) part.gather(bound, least, found, numbers, full);
    found.sort();
    const words = [...numbers.keys()].sort();
    const pairsEnd = lowerBound(found.all, OTHERS * PLACES, 0, found.count);
    let [at, w] = [0, 0];
    return inOrder(
      () => {
        if (at === pairsEnd) return null;
        const pair = Math.floor(found.all[at]! / PLACES);
        found.at = at;
        const rows = taken(pairText(pair), pair * PLACES);
        ({ at } = found);
        return rows;
      },
      () => {
        while (w < words.length) {
          const word = words[w++]!;
          const base = numbers.get(word)! * PLACES;
          found.at = lowerBound(found.all, base, pairsEnd, found.count);
          const rows = taken(word, base);
          if (rows.inTitle.length + rows.elsewhere.length > 0) return rows;
        }
        return null;
      },
    );
  };
  let next: (() => WordRows | null) | undefined;
  let bound = 0;
  return () => {
    if (!begun) {
      const parts = inputs.map((input) => new WordsOf(input));
      begun = { parts, bounds: boundsOf(parts) };
    }
    for (;;) {
      const word = next?.() ?? null;
      if (word) return word;
      if (bound > begun.bounds.length) return null;
      next = more(begun.bounds[bound++]);
    }
  };
}
