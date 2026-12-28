// Titles and words as a part keeps them: in order, each as how much of the one before it starts with
// and the rest, and in that rest one byte for each common piece of English (`PIECES`). A title's sort
// key takes 18 bytes so, where it has 32 letters after that start (titles of recorded searches, 2026-12-26).

import { utf8Encode } from "../sources/bytes.ts";
import { textOf } from "./bytes.ts";
import { pairOf, pairText } from "./pairs.ts";

/** Pieces of two to five letters, most of them the commonest of those titles. Their places are in what is stored: none may move. */
const PIECES = (" a| and| b| c| d| f| g| h| in | l| m|ver| o| p| r| s| t| the| w|a |ab|ac|al|an|and |ar|as|at|be|bi|bl|ch|all|ck|co|d |de|di|e |ea|ed|ee|el|en|er|es|et|you|fo|fu|g |ge|gh|her |ho|ers|ent|ic|ie|il|in|ing|ing |ion|ir|is|ist|it" +
  "|ith |jo|k |ke|ki|l |la|le|li|ll|lo|m |ma|me|my |n |na|ne|ng|o |oc|of|om|on|oo|or|ot|ou|r |ra|re|er |ri|ro|ed |s |sa|se|sh|ss|st|ay|t |ta|te|th|the |ti|to|ts|uc|un|ur|us|ut|ve|out|with|y ").split("|");
const FIRST_PIECE = 128;
/** The rest of the text is UTF-8. */
export const PLAIN = 255;
/** What a byte says, but for `PLAIN`. */
const SAYS = Array.from({ length: PLAIN }, (_, i) => (i < FIRST_PIECE ? String.fromCharCode(i) : (PIECES[i - FIRST_PIECE] ?? "")));
/** Pieces by their first two letters (`first * 128 + second`), the longest first. */
const STARTING: ([piece: string, code: number][] | undefined)[] = new Array(128 * 128);
PIECES.map((p, i): [string, number] => [p, FIRST_PIECE + i]).sort((a, b) => b[0].length - a[0].length).forEach((p) => {
  const start = p[0].charCodeAt(0) * 128 + p[0].charCodeAt(1);
  STARTING[start] = [...(STARTING[start] ?? []), p];
});

/** Up to so many are encoded letter by letter: a call of Ether's encoder takes as long as some twenty of them. */
const FEW_LETTERS = 16;

/** Bytes as they are gathered. */
export class Bytes {
  data = new Uint8Array(1024);
  size = 0;
  room(more: number): void {
    if (this.size + more <= this.data.length) return;
    const larger = new Uint8Array(Math.max(this.size + more, this.data.length * 2));
    larger.set(this.data.subarray(0, this.size));
    this.data = larger;
  }
  add(more: Uint8Array): void {
    this.room(more.length);
    this.data.set(more, this.size);
    this.size += more.length;
  }
  /** `text` for a rest of a few letters of which the first is not ASCII, as nearly all words of a Japanese title are; false, and nothing written, with a letter of two halves. */
  private few(text: string, same: number): boolean {
    this.room(3 + 3 * FEW_LETTERS);
    const { data } = this;
    const start = this.size + 2;
    let at = start;
    data[at++] = PLAIN;
    for (let i = same; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c < 0x80) data[at++] = c;
      else if (c < 0x800) {
        data[at++] = 0xc0 | (c >>> 6);
        data[at++] = 0x80 | (c & 63);
      } else {
        if (c >= 0xd800 && c < 0xe000) return false;
        data[at++] = 0xe0 | (c >>> 12);
        data[at++] = 0x80 | ((c >>> 6) & 63);
        data[at++] = 0x80 | (c & 63);
      }
    }
    data[start - 2] = same;
    data[start - 1] = at - start;
    this.size = at;
    return true;
  }
  /** A word after the one before it, as `text` has it, then how many rows have it in the title and elsewhere, and which, of one or two. */
  word(word: string, before: string, inTitle: Uint16Array, elsewhere: Uint16Array, full: boolean): void {
    if (!this.pair(word, before)) this.text(word, before);
    const titles = inTitle.length;
    const others = elsewhere.length;
    this.number(titles);
    this.number(others * 2 + (full ? 1 : 0));
    this.room(8);
    const { data } = this;
    let at = this.size;
    if (titles === 1 || titles === 2) {
      for (let i = 0; i < titles; i++) {
        const row = inTitle[i]!;
        data[at++] = row;
        data[at++] = row >>> 8;
      }
    }
    if (others === 1 || others === 2) {
      for (let i = 0; i < others; i++) {
        const row = elsewhere[i]!;
        data[at++] = row;
        data[at++] = row >>> 8;
      }
    }
    this.size = at;
  }
  /** `text` for two letters of three bytes each after two others; false, and nothing written, for what is not that. */
  private pair(word: string, before: string): boolean {
    if (word.length !== 2 || before.length !== 2) return false;
    const first = word.charCodeAt(0);
    const second = word.charCodeAt(1);
    if (first < 0x800 || second < 0x800 || (first >= 0xd800 && first < 0xe000) || (second >= 0xd800 && second < 0xe000)) return false;
    this.room(9);
    const { data } = this;
    let at = this.size;
    if (first === before.charCodeAt(0)) {
      data[at++] = 1;
      data[at++] = 4;
      data[at++] = PLAIN;
    } else {
      data[at++] = 0;
      data[at++] = 7;
      data[at++] = PLAIN;
      data[at++] = 0xe0 | (first >>> 12);
      data[at++] = 0x80 | ((first >>> 6) & 63);
      data[at++] = 0x80 | (first & 63);
    }
    data[at++] = 0xe0 | (second >>> 12);
    data[at++] = 0x80 | ((second >>> 6) & 63);
    data[at++] = 0x80 | (second & 63);
    this.size = at;
    return true;
  }
  number(v: number): void {
    if (v < 128 && this.size < this.data.length) return void (this.data[this.size++] = v);
    this.room(5);
    let left = v;
    while (left > 127) {
      this.data[this.size++] = (left & 127) | 128;
      left >>>= 7;
    }
    this.data[this.size++] = left;
  }
  /** The part of `text` the one before it does not start with, and how much it does. */
  text(text: string, before: string): void {
    let same = 0;
    const most = Math.min(text.length, before.length);
    while (same < most && text.charCodeAt(same) === before.charCodeAt(same)) same++;
    // Never between the two halves of one letter.
    if (same > 0 && (text.charCodeAt(same - 1) & 0xfc00) === 0xd800) same--;
    if (text.length - same <= FEW_LETTERS && same < 128 && text.charCodeAt(same) > 127 && this.few(text, same)) return;
    this.number(same);
    const own = lettersOf(text, same);
    this.number(own.length);
    this.add(own);
  }
}

const letters = new Uint8Array(4096);
/** The rest of a text from a place on, as its bytes: good until the next is asked. */
function lettersOf(text: string, from: number): Uint8Array {
  const { length } = text;
  let count = 0;
  let c = text.charCodeAt(from);
  for (let i = from; i < length; ) {
    if (c > 127 || count > 4000) {
      const rest = utf8Encode(text.slice(i));
      const all = new Uint8Array(count + 1 + rest.length);
      all.set(letters.subarray(0, count));
      all[count] = PLAIN;
      all.set(rest, count + 1);
      return all;
    }
    const second = text.charCodeAt(i + 1);
    const pieces = second < 128 ? STARTING[c * 128 + second] : undefined;
    let code = c;
    let size = 1;
    if (pieces) {
      for (const [piece, own] of pieces) {
        if (piece.length > 2 && !text.startsWith(piece, i)) continue;
        code = own;
        size = piece.length;
        break;
      }
    }
    letters[count++] = code;
    i += size;
    c = size === 1 ? second : text.charCodeAt(i);
  }
  return letters.subarray(0, count);
}

/** The texts `Bytes.text` wrote, one after another. */
export class Texts {
  readonly data: Uint8Array;
  at = 0;
  text = "";
  constructor(data: Uint8Array) {
    this.data = data;
  }
  get done(): boolean {
    return this.at >= this.data.length;
  }
  number(): number {
    let v = 0;
    for (let shift = 0; ; shift += 7) {
      const b = this.data[this.at++]!;
      v |= (b & 127) << shift;
      if (b < 128) return v;
    }
  }
  read(): string {
    const same = this.number();
    const len = this.number();
    const { data } = this;
    const end = this.at + len;
    let rest = "";
    for (let i = this.at; i < end; i++) {
      const c = data[i]!;
      if (c === PLAIN) {
        rest += textOf(data.slice(i + 1, end));
        break;
      }
      rest += SAYS[c]!;
    }
    this.at = end;
    return (this.text = same === 0 ? rest : this.text.slice(0, same) + rest);
  }
}

/** Words, those of two letters as numbers too (`pairs.ts`). */
export class PairTexts extends Texts {
  /** The word read last as a number, when it is of two letters, and then `text` need not be it; else -1. */
  pair = -1;
  next(): void {
    if (this.pair >= 0) this.text = pairText(this.pair);
    const text = this.read();
    this.pair = text.length === 2 ? pairOf(text.charCodeAt(0), text.charCodeAt(1)) : -1;
  }
}
export function textsOf(data: Uint8Array): string[] {
  const from = new Texts(data);
  const out: string[] = [];
  while (!from.done) out.push(from.read());
  return out;
}
