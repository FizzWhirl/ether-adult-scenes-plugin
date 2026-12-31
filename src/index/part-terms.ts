// The terms of a part and their rows (`part-format.ts`, "terms"): a term is looked for in the list of them once, and
// what lies close together is read together. A later part's marks are the state's to add.

import { type PartHead, TERM_STEP, TERM_WORDS, EVERY, BITMAP, LONG, COUNT_BITS } from "./part-format.ts";
import { RowWindow } from "./part-lists.ts";
import type { Part } from "./part.ts";
import { type Term, HIGH } from "./terms.ts";
import { lowerBound } from "./in-order.ts";
import { type Rows, type Tally, ALL, commonBits, wordsFor, NONE } from "./rows.ts";
import { NEAR } from "./bytes.ts";

/** A term's record in a part. */
interface Found {
  code: number;
  at: number;
}

export class PartTerms {
  private readonly part: Part;
  private readonly at: PartHead["terms"];
  private steps?: Uint32Array;
  constructor(part: Part) {
    this.part = part;
    this.at = part.head.terms;
  }
  /** The upper half of the first term of each step. */
  private firsts(): Uint32Array {
    return (this.steps ??= this.part.ints(this.at.steps, Math.ceil(this.at.count / TERM_STEP)));
  }

  /** Terms looked for before, those not there too. */
  private readonly looked = new Map<Term, Found | null>();
  private find(term: Term): Found | null {
    let found = this.looked.get(term);
    if (found === undefined) this.looked.set(term, (found = this.search(term)));
    return found;
  }
  /** Find many terms at once: those near each other in the list are read together. */
  look(terms: Term[]): void {
    const { count, list } = this.at;
    if (this.looked.size > MOST_LOOKED) this.looked.clear();
    const asked = terms.filter((t) => !this.looked.has(t));
    if (asked.length < 2 || count === 0) return;
    const firsts = this.firsts();
    const wanted = [...new Set(asked)].sort((a, b) => a - b).map((term) => ({ term, step: Math.max(0, lowerBound(firsts, Math.floor(term / HIGH) + 1) - 1) }));
    for (let i = 0; i < wanted.length; ) {
      let to = i + 1;
      while (to < wanted.length && (wanted[to]!.step - wanted[to - 1]!.step) * TERM_STEP * TERM_WORDS * 4 <= NEAR) to++;
      const from = wanted[i]!.step * TERM_STEP;
      const recs = this.part.ints(list + from * TERM_WORDS * 4, (Math.min(count, (wanted[to - 1]!.step + 1) * TERM_STEP) - from) * TERM_WORDS);
      for (; i < to; i++) {
        const { term, step } = wanted[i]!;
        // A term whose upper half also ends the step before may be there: that one is searched for by itself.
        if (firsts[step] !== Math.floor(term / HIGH)) this.looked.set(term, foundIn(recs, term, step * TERM_STEP - from, Math.min(recs.length / TERM_WORDS, (step + 1) * TERM_STEP - from)));
      }
    }
  }
  private search(term: Term): Found | null {
    const { count, list } = this.at;
    if (count === 0) return null;
    const firsts = this.firsts();
    const high = Math.floor(term / HIGH);
    // From the last step not after it. Two terms with one upper half can lie on either side of a step.
    for (let s = lowerBound(firsts, high + 1) - 1; s >= 0; s--) {
      const from = s * TERM_STEP;
      const own = Math.min(TERM_STEP, count - from);
      const recs = this.part.ints(list + from * TERM_WORDS * 4, own * TERM_WORDS);
      const found = foundIn(recs, term, 0, own);
      if (found) return found;
      if (firsts[s] !== high) return null;
    }
    return null;
  }
  private listOf({ code, at }: Found): Rows {
    if (code === EVERY) return ALL;
    if (code === 1) return Uint16Array.of(at);
    if (code === 2) return Uint16Array.of(at & 65_535, at >>> 16);
    const place = this.at.rows + at * 2;
    if (code === BITMAP) return this.part.ints(place, wordsFor(this.part.n));
    return this.part.shorts(place, code === LONG ? this.part.ints(place - 4, 1)[0]! : code);
  }
  /** The rows with a term, of what the part itself says. */
  rows(term: Term): Rows {
    const found = this.find(term);
    return found ? this.listOf(found) : NONE;
  }
  /** The rows with each of some terms: lists near each other are read together. */
  rowsOf(asked: Term[]): Map<Term, Rows> {
    this.look(asked);
    const out = new Map<Term, Rows>();
    const lists: { term: Term; found: Found; at: number; size: number }[] = [];
    for (const term of new Set(asked)) {
      const found = this.find(term);
      if (!found) out.set(term, NONE);
      else if (found.code <= 2 || found.code === LONG) out.set(term, this.listOf(found));
      else lists.push({ term, found, at: found.at * 2, size: found.code === BITMAP ? wordsFor(this.part.n) * 4 : found.code * 2 });
    }
    lists.sort((a, b) => a.at - b.at);
    for (let i = 0; i < lists.length; ) {
      let to = i + 1;
      let end = lists[i]!.at + lists[i]!.size;
      while (to < lists.length && lists[to]!.at - end <= NEAR) end = Math.max(end, lists[to]!.at + lists[to++]!.size);
      const from = lists[i]!.at - (lists[i]!.at % 4);
      const { buffer } = this.part.bytes(this.at.rows + from, end - from);
      for (; i < to; i++) {
        const { term, found, at, size } = lists[i]!;
        out.set(term, found.code === BITMAP ? new Uint32Array(buffer as ArrayBuffer, at - from, size / 4) : new Uint16Array(buffer as ArrayBuffer, at - from, size / 2));
      }
    }
    return out;
  }
  /** How many rows have a term, without reading them. */
  count(term: Term): number {
    const found = this.find(term);
    if (!found) return 0;
    if (found.code === EVERY) return this.part.n;
    return found.code < LONG ? found.code : this.part.ints(this.at.rows + found.at * 2 - 4, 1)[0]!;
  }
  /**
   * Adds to `found`, for each term from `lo` to `hi`, how many of some rows have it (null: of all). One pass over the lists of
   * all of them, a few turns a term and a part of one a row: it goes through most of an index.
   */
  countWithin(lo: number, hi: number, rows: Tally | null, found: Map<Term, number>): void {
    const { count: all, list, rows: start } = this.at;
    if (all === 0) return;
    const firsts = this.firsts();
    const from = Math.max(0, lowerBound(firsts, Math.floor(lo / HIGH)) - 1) * TERM_STEP;
    const to = Math.min(all, lowerBound(firsts, Math.floor((hi - 1) / HIGH) + 1) * TERM_STEP);
    const recs = this.part.ints(list + from * TERM_WORDS * 4, (to - from) * TERM_WORDS);
    const { n } = this.part;
    const lists = new RowWindow(this.part, start);
    const each = rows?.each ?? null;
    for (let i = 0; i < recs.length; i += TERM_WORDS) {
      const second = recs[i + 1]!;
      const term = recs[i]! * HIGH + Math.floor(second / COUNT_BITS);
      if (term < lo) continue;
      if (term >= hi) break;
      const code = second % COUNT_BITS;
      const at = recs[i + 2]!;
      let own = code;
      if (code === EVERY) own = rows ? rows.count : n;
      else if (!each) own = code < LONG ? code : lists.long(at);
      else if (code === 1) own = each[at]!;
      else if (code === 2) own = each[at & 65_535]! + each[at >>> 16]!;
      else if (code === BITMAP) own = overlapOf(rows!, lists.long(at), lists.bits(at, wordsFor(n)));
      else {
        const many = code === LONG ? lists.long(at) : code;
        const window = lists.around(at, many);
        const { data } = window;
        let k = at - window.from;
        const end = k + many;
        own = 0;
        for (const last = end - 7; k < last; k += 8) {
          own += each[data[k]!]! + each[data[k + 1]!]! + each[data[k + 2]!]! + each[data[k + 3]!]! + each[data[k + 4]!]! + each[data[k + 5]!]! + each[data[k + 6]!]! + each[data[k + 7]!]!;
        }
        for (; k < end; k++) own += each[data[k]!]!;
      }
      if (own > 0) found.set(term, (found.get(term) ?? 0) + own);
    }
  }
}

/** How many of some rows a bitmap of `many` has. */
function overlapOf({ bits, not }: Tally, many: number, own: Uint32Array): number {
  if (!not) return commonBits(bits, own);
  let without = 0;
  for (let i = 0; i < not.length; i++) {
    const r = not[i]!;
    without += (own[r >>> 5]! >>> (r & 31)) & 1;
  }
  return many - without;
}

/** Terms looked for that a part remembers. */
const MOST_LOOKED = 2000;

/** A term among records from one place to another. */
function foundIn(recs: Uint32Array, term: Term, from: number, to: number): Found | null {
  const high = Math.floor(term / HIGH);
  const low = term - high * HIGH;
  let a = from;
  let b = to;
  while (a < b) {
    const mid = (a + b) >>> 1;
    if (recs[mid * TERM_WORDS]! < high) a = mid + 1;
    else b = mid;
  }
  for (; a < to && recs[a * TERM_WORDS] === high; a++) {
    const second = recs[a * TERM_WORDS + 1]!;
    if (Math.floor(second / COUNT_BITS) === low) return { code: second % COUNT_BITS, at: recs[a * TERM_WORDS + 2]! };
  }
  return null;
}
