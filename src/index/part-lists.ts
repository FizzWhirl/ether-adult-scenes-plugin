// The lists of rows of a part's terms and words, gone through in order: for a count over many terms, and for a merge.

import { Texts } from "./letters.ts";
import { isDense, wordsFor } from "./rows.ts";
import type { Part } from "./part.ts";

/** The rows of terms or words read a window at a time, asked in order. Places are counted in rows. */
export class RowWindow {
  private data: Uint16Array = new Uint16Array(0);
  private from = 0;
  private readonly part: Part;
  private readonly start: number;
  constructor(part: Part, start: number) {
    this.part = part;
    this.start = start;
  }
  get(at: number, count: number): Uint16Array {
    // A list shared with an earlier term is behind: it is read by itself, as the next will be ahead again.
    if (at < this.from) return this.part.shorts(this.start + at * 2, count);
    if (at + count > this.from + this.data.length) {
      const most = Math.floor((this.part.head.size - this.start) / 2) - at;
      this.data = this.part.shorts(this.start + at * 2, Math.min(most, Math.max(count, 65_536)));
      this.from = at;
    }
    return this.data.subarray(at - this.from, at - this.from + count);
  }
  bits(at: number, words: number): Uint32Array {
    return new Uint32Array(this.get(at, words * 2).slice().buffer as ArrayBuffer);
  }
  /** How many rows a long list or a bitmap has: the number before it. */
  long(at: number): number {
    const [low, high] = this.get(at - 2, 2);
    return low! + high! * 65_536;
  }
}

/** The words of a block, one after another, with the rows of each. */
export class WordBlock extends Texts {
  word = "";
  /** The rows that have it elsewhere have those of its Tags among them. */
  full = false;
  private readonly part: Part;
  private place: number;
  private readonly counts = [0, 0];
  /** Where each list is: a place among the lists, or, for one or two rows, in the block. */
  private readonly lists = [0, 0];
  constructor(part: Part, data: Uint8Array, place: number) {
    super(data);
    this.part = part;
    this.place = place;
  }
  next(): boolean {
    if (this.done) return false;
    this.word = this.read();
    this.counts[0] = this.number();
    const elsewhere = this.number();
    this.full = elsewhere % 2 === 1;
    this.counts[1] = Math.floor(elsewhere / 2);
    for (let i = 0; i < 2; i++) {
      const count = this.counts[i]!;
      if (count <= 2) {
        this.lists[i] = this.at;
        this.at += count * 2;
      } else if (isDense(count, this.part.n)) {
        this.place += this.place % 2;
        this.lists[i] = this.place;
        this.place += wordsFor(this.part.n) * 2;
      } else {
        this.lists[i] = this.place;
        this.place += count;
      }
    }
    return true;
  }
  count(which: 0 | 1): number {
    return this.counts[which]!;
  }
  /** The place of a list of more than two rows among the lists, and its size there. */
  placed(which: 0 | 1): { at: number; size: number; bits: boolean } | null {
    const count = this.counts[which]!;
    const bits = isDense(count, this.part.n);
    return count <= 2 ? null : { at: this.lists[which]!, size: bits ? wordsFor(this.part.n) * 2 : count, bits };
  }
  /** One or two rows, which are in the block. */
  few(which: 0 | 1): Uint16Array {
    const count = this.counts[which]!;
    const at = this.lists[which]!;
    const out = new Uint16Array(count);
    for (let i = 0; i < count; i++) out[i] = this.data[at + i * 2]! | (this.data[at + i * 2 + 1]! << 8);
    return out;
  }
}
