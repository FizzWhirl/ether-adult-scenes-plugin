// A part of the Scene index, written from its content, as `part-format.ts` says.

import type { Host } from "../host.ts";
import { FileWriter, jsonBytes, writeColumn, type BlobRef, type ColumnAt } from "./bytes.ts";
import { digitsOf, ODD, shapeOf, SPAN, ZONES } from "./ids.ts";
import { Bytes } from "./letters.ts";
import { isDense, listed, NONE, union, countRows, wordsFor } from "./rows.ts";
import { titleNumber } from "./sort-title.ts";
import { HIGH, LISTED_SPAN, type Term } from "./terms.ts";
import { LISTED_FIELDS } from "./row.ts";
import { utf8Encode } from "../sources/bytes.ts";
import { type NumberAt, type HeadRef, type RowChanges, type PartContent, type PartHead, KEY_SIDES, NAME_BLOCK, ID_BYTES, yearOf, TITLE_BLOCK, TERM_WORDS, type TermRows, EVERY, BITMAP, LONG, TERM_STEP, COUNT_BITS, WORD_BLOCK, type WordRows, type Steps } from "./part-format.ts";
import { sortedBy } from "./in-order.ts";

/**
 * The rows of terms and words, one after another. Places are counted in rows (two bytes). Whoever adds a list sees to its room first (`lacks`, `make`):
 * an `await` for each of a hundred thousand lists is most of a second in Ether's engine, and nearly all have room.
 */
class RowLists {
  private readonly file: FileWriter;
  private buffer = new Uint16Array(32_768);
  private used = 0;
  private done = 0;
  private readonly n: number;
  constructor(file: FileWriter, n: number) {
    this.file = file;
    this.n = n;
  }
  get at(): number {
    return this.done + this.used;
  }
  /** Whether there is no room for a list or bitmap of so many numbers, with what may stand before it. */
  lacks(more: number): boolean {
    return this.used + more + 3 > this.buffer.length;
  }
  async make(more: number): Promise<void> {
    await this.flush();
    if (more + 3 > this.buffer.length) this.buffer = new Uint16Array(more + 3);
  }
  async flush(): Promise<void> {
    await this.file.write(this.buffer.subarray(0, this.used));
    this.done += this.used;
    this.used = 0;
  }
  /** A list or bitmap here is at a place whose bytes any typed array can start at. */
  private even(): void {
    if (this.at % 2 === 1) this.buffer[this.used++] = 0;
  }
  private count(rows: number): void {
    this.even();
    this.buffer[this.used++] = rows & 65_535;
    this.buffer[this.used++] = rows >>> 16;
  }
  list(rows: Uint16Array, counted = false): number {
    if (counted) this.count(rows.length);
    const at = this.at;
    this.buffer.set(rows, this.used);
    this.used += rows.length;
    return at;
  }
  private readonly known = new Map<number, number>();
  /** `list`, or the place of the same one before: a Performer's rows are those of its name and of its id. */
  shared(rows: Uint16Array): number {
    let a = rows.length;
    let b = 0x9e3779b1;
    const { imul } = Math;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      a = imul(a ^ r, 16777619);
      b = imul(b + r, 0x5bd1e995) ^ (b >>> 15);
    }
    const key = (a >>> 0) * 2 ** 21 + (b >>> 11);
    let at = this.known.get(key);
    if (at === undefined) this.known.set(key, (at = this.list(rows)));
    return at;
  }
  get bitmapSize(): number {
    return wordsFor(this.n) * 2;
  }
  bitmap(rows: Uint16Array, counted = false): number {
    const size = this.bitmapSize;
    this.even();
    if (counted) this.count(rows.length);
    const at = this.at;
    const from = this.used;
    const b = this.buffer;
    b.fill(0, from, from + size);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      b[from + (r >>> 4)]! |= 1 << (r & 15);
    }
    this.used += size;
    return at;
  }
}

/** Lengths are asked by whole minutes. */
const LENGTH_STEP = 60;
/** A word of more Tags than this has their rows itself. */
const FEW_TAGS = 4;
const TAG_TERMS = LISTED_FIELDS.indexOf("tags") * LISTED_SPAN;
/** A field with at most this many numbers has them all in its steps. */
const FEW_NUMBERS = 130;
const FEW_ROWS = 4096;
const UNASKED: ReadonlySet<string> = new Set(["added", "year", "index"]);

async function writeNumber(file: FileWriter, field: string, values: Float64Array, byId: Uint16Array): Promise<NumberAt | null> {
  const n = byId.length;
  const order = sortedBy(values, byId);
  const count = order.length;
  if (count === 0) return null;
  const byRow = isDense(count, n * 2);
  let column: ColumnAt;
  if (byRow) column = await writeColumn(file, values, n, count < n);
  else {
    const own = new Float64Array(count);
    for (let i = 0; i < count; i++) own[i] = values[order[i]!]!;
    // Never 0 there, so that it can be spread into a column by row in which 0 is none.
    column = await writeColumn(file, own, count, true);
  }
  const at = await file.align();
  await file.write(order);
  const steps: Steps = { at: [], every: true };
  // In a small part the numbers themselves are looked through.
  if (UNASKED.has(field) || (n < FEW_ROWS && field !== "words")) return { count, column, byRow, order: at, steps: { at: [], every: false } };
  // The first place of each number, or of each minute's lengths.
  let last = NaN;
  for (let i = 0; i < count; i++) {
    const v = values[order[i]!]!;
    if (v === last) continue;
    last = v;
    steps.at.push([v, i, 0]);
  }
  // Each number of words is asked for by itself.
  if (field === "words") return { count, column, byRow, order: at, steps };
  if (steps.at.length > FEW_NUMBERS) {
    const all = steps.at;
    steps.every = false;
    steps.at = [];
    let next = -Infinity;
    for (const [v, before] of all) {
      if (v < next || steps.at.length >= FEW_NUMBERS) continue;
      const step = Math.floor(v / LENGTH_STEP) * LENGTH_STEP;
      // No number is between a step and the first that is over it, so the step itself can be asked.
      steps.at.push([v % LENGTH_STEP === 0 || steps.at.length === 0 ? v : step, before, 0]);
      next = step + LENGTH_STEP;
    }
  }
  if (!isDense(count, n)) return { count, column, byRow, order: at, steps };
  // A bitmap where enough rows lie between it and the last one kept; from the largest number down.
  const bits = new Uint32Array(wordsFor(n));
  let set = count;
  let kept = count;
  for (let s = steps.at.length - 1; s >= 0; s--) {
    const step = steps.at[s]!;
    const before = step[1];
    if (kept - before < n / 20 && s > 0) continue;
    if (s === 0 && count === n) break;
    for (; set > before; ) {
      const r = order[--set]!;
      bits[r >>> 5]! |= 1 << (r & 31);
    }
    kept = before;
    step[2] = await file.align();
    await file.write(bits);
  }
  return { count, column, byRow, order: at, steps };
}

const same = (a: Float64Array | undefined, of: (row: number) => number, n: number): boolean => {
  for (let r = 0; r < n; r++) if (!Object.is(a ? a[r] : NaN, of(r))) return false;
  return true;
};
type Made = (ref: BlobRef) => Promise<void>;
/** A part written, as its entry in the list of parts has it. */
interface PartWritten {
  head: HeadRef;
  bytes: number;
}
/** A part but for what it says of others, which is known last: `end` writes that and its head, one small blob. */
export interface PartBody {
  end(changes: RowChanges, made: Made): Promise<PartWritten>;
}
const putter = (file: FileWriter) => async (data: ArrayBufferView): Promise<number> => {
  const at = await file.align();
  await file.write(data);
  return at;
};
/** A body up to this size goes into its head's blob. One written whole: half a blob, a file less. One ended in the writer's turn: little, as a blob is encoded there. */
const SHORT = 1 << 20;
const SHORT_IN_TURN = 32 << 10;

/** Writes a part. `made` is told of each blob as it is stored; the part is not the index's until its head is in the list of parts. */
export async function writePart(host: Host, c: PartContent, changes: RowChanges, made: Made): Promise<PartWritten> {
  const file = new FileWriter(host, made);
  const head = await writeRows(file, c);
  await writeChanges(changes, head, putter(file));
  if (file.size < SHORT) return writeHead(file, head);
  const { blobs, size } = await file.end();
  Object.assign(head, { blobs, size });
  return writeHead(new FileWriter(host, made), head);
}

/** Writes all of a part that needs no look at the index as it is. */
export async function writeBody(host: Host, c: PartContent, made: Made): Promise<PartBody> {
  const file = new FileWriter(host, made);
  const rows = await writeRows(file, c);
  const short = file.size < SHORT_IN_TURN ? file.unstored.slice() : null;
  if (!short) Object.assign(rows, await file.end());
  return {
    end: async (changes, madeLast) => {
      const own = new FileWriter(host, madeLast);
      if (short) await own.write(short);
      const head: PartHead = { ...rows, apart: true };
      await writeChanges(changes, head, putter(own));
      return writeHead(own, head);
    },
  };
}

/** A part's head, at the end of the file it is in: with a body that is in no blob of its own, or alone. */
async function writeHead(file: FileWriter, head: PartHead): Promise<PartWritten> {
  const at = await file.align();
  if (head.blobs.length === 0) head.size = at;
  const json = jsonBytes(head);
  await file.write(json);
  const { blobs: [blob], size } = await file.end();
  return { head: [blob!, at, json.length], bytes: size + (head.blobs.length === 0 ? 0 : head.size) };
}

async function writeRows(file: FileWriter, c: PartContent): Promise<PartHead> {
  const { n } = c;
  const put = putter(file);
  // Asked of every list, so together at the start.
  const released = await writeColumn(file, c.released);
  let dated = n;
  while (dated > 0 && c.released[dated - 1] === 0) dated--;
  const high = new Uint32Array(n);
  for (let r = 0; r < n; r++) high[r] = c.keys[r]! % SPAN;
  const zones = [0, 0, 0, 0, n];
  for (let i = 0; i < n; i++) for (let z = Math.floor(c.keys[c.byId[i]!]! / SPAN) + 1; z < ZONES.length; z++) zones[z] = i + 1;
  if (zones[1] === zones[2]) zones.splice(1, 1);
  const head: PartHead = {
    v: 1, source: c.source, n, blobs: [], size: 0,
    zones, shapes: await writeColumn(file, c.shapes), odd: [...c.odd].filter(([r]) => c.shapes[r] === ODD),
    high: await put(high), low: await put(c.low), byId: await put(c.byId),
    released, dated, signs: await put(c.signs), words: (await writeNumber(file, "words", Float64Array.from(c.words), c.byId)) ?? { count: 0, column: [0, 0, 0, 0, 1], byRow: true, order: 0, steps: { at: [], every: true } },
    marks: await writeColumn(file, c.marks), markSets: c.markSets,
    numbers: {}, follows: [],
    titles: { order: await put(c.byTitle), place: 0, keys: 0, starts: 0, numbers: 0, blocks: 0 },
    terms: { count: 0, list: 0, steps: 0, rows: 0 },
    vocabulary: { blocks: 0, firsts: 0, firstsSize: 0, starts: 0, data: 0 },
    twins: {}, names: {},
    gone: [], goneRows: 0, marked: [], markedRows: 0, markedAt: 0, markedSet: 0, changedSets: [],
  };
  await writeNumbers(file, c, head);
  await writeTitles(c, head, put);
  await writeTerms(file, c, head, put);
  await writeTwins(c, head, put);
  await writeNames(c, head, put);
  return head;
}

async function writeTwins(c: PartContent, head: PartHead, put: (data: ArrayBufferView) => Promise<number>): Promise<void> {
  for (const side of KEY_SIDES) {
    const { hashes, rows } = c.twins[side];
    if (rows.length === 0) continue;
    head.twins[side] = { count: rows.length, hashes: await put(hashes), rows: await put(rows) };
  }
}

async function writeNames(c: PartContent, head: PartHead, put: (data: ArrayBufferView) => Promise<number>): Promise<void> {
  for (const [field, { terms, names }] of c.names) {
    if (names.length === 0) continue;
    const data = new Bytes();
    const starts: number[] = [];
    const ids = field === "performerIds" && names.every((id) => shapeOf(id) !== ODD);
    for (let i = 0; i < names.length; i += NAME_BLOCK) {
      starts.push(data.size);
      const own = names.slice(i, i + NAME_BLOCK);
      if (ids) own.forEach((id) => data.add(idBytes(id)));
      else data.add(jsonBytes(own));
    }
    starts.push(data.size);
    head.names[field] = { count: names.length, terms: await put(terms), starts: await put(Uint32Array.from(starts)), data: await put(data.data.subarray(0, data.size)), ids };
  }
}

/** An id's shape and its 16 bytes. */
function idBytes(id: string): Uint8Array {
  const shape = shapeOf(id);
  const digits = digitsOf(id, shape);
  return Uint8Array.from({ length: ID_BYTES }, (_, i) => (i === 0 ? shape : parseInt(digits.slice(i * 2 - 2, i * 2), 16)));
}

async function writeNumbers(file: FileWriter, c: PartContent, head: PartHead): Promise<void> {
  const { n, numbers } = c;
  const length = numbers.get("duration");
  const follow: Record<string, (row: number) => number> = {
    lengthMinutes: (r) => (length ? Math.floor(length[r]! / 60) : NaN),
    index: (r) => (length ? length[r]! || 0 : 0),
    year: (r) => yearOf(c.released[r]!),
  };
  for (const [field, values] of numbers) {
    const of = follow[field];
    if (of && same(values, of, n)) {
      head.follows.push(field);
      continue;
    }
    const at = await writeNumber(file, field, values, c.byId);
    if (at) head.numbers[field] = at;
  }
}

async function writeTitles(c: PartContent, head: PartHead, put: (data: ArrayBufferView) => Promise<number>): Promise<void> {
  const place = new Uint16Array(c.n);
  const starts: number[] = [];
  const numbers: number[] = [];
  const keys = new Bytes();
  let before = "";
  for (let i = 0; i < c.n; i++) {
    place[c.byTitle[i]!] = i;
    const key = c.titleAt(i);
    if (i % TITLE_BLOCK === 0) {
      starts.push(keys.size);
      numbers.push(titleNumber(key));
      before = "";
    }
    keys.text(key, before);
    before = key;
  }
  starts.push(keys.size);
  head.titles = { order: head.titles.order, place: await put(place), keys: await put(keys.data.subarray(0, keys.size)), starts: await put(Uint32Array.from(starts)), numbers: await put(Float64Array.from(numbers)), blocks: numbers.length };
}

async function writeTerms(file: FileWriter, c: PartContent, head: PartHead, put: (data: ArrayBufferView) => Promise<number>): Promise<void> {
  const { n } = c;
  const rowsAt = await file.align();
  const lists = new RowLists(file, n);
  let list = new Uint32Array(1024 * TERM_WORDS);
  let count = 0;
  const steps: number[] = [];
  const add = async ({ term, rows }: TermRows): Promise<void> => {
    const many = rows.length;
    if (many === 0) return;
    let code = many;
    let at = 0;
    if (many < n && many > 2) {
      const size = isDense(many, n) ? lists.bitmapSize : many;
      if (lists.lacks(size)) await lists.make(size);
    }
    if (many === n) code = EVERY;
    else if (many === 1) at = rows[0]!;
    else if (many === 2) at = rows[0]! + rows[1]! * 65_536;
    else if (isDense(many, n)) {
      code = BITMAP;
      at = lists.bitmap(rows, true);
    } else if (many >= LONG) {
      code = LONG;
      at = lists.list(rows, true);
    } else at = lists.shared(rows);
    const o = count * TERM_WORDS;
    if (o === list.length) {
      const larger = new Uint32Array(list.length * 2);
      larger.set(list);
      list = larger;
    }
    const high = Math.floor(term / HIGH);
    if (count % TERM_STEP === 0) steps.push(high);
    list[o] = high;
    list[o + 1] = (term - high * HIGH) * COUNT_BITS + code;
    list[o + 2] = at;
    count++;
  };
  /** The rows of the Tags, for the words that are to have them. */
  const tagRows = new Map<Term, Uint16Array>();
  const isTag = (term: Term): boolean => term >= TAG_TERMS && term < TAG_TERMS + LISTED_SPAN;
  const marks = markRows(c);
  let m = 0;
  for (let next = c.nextTerm(); next; next = c.nextTerm()) {
    while (m < marks.length && marks[m]!.term < next.term) await add(marks[m++]!);
    await add(next);
    if (c.tags && isTag(next.term)) tagRows.set(next.term, next.rows.slice());
  }
  while (m < marks.length) await add(marks[m++]!);

  const data = new Bytes();
  const starts: number[] = [];
  const firsts: string[] = [];
  let before = "";
  let words = 0;
  const nextWord = withTagged(c);
  for (let next = nextWord(); next; next = nextWord()) {
    const { word, inTitle } = next;
    let { elsewhere, full } = next;
    if (c.tags) {
      const tags = c.tags.of(word);
      full ||= n >= FEW_ROWS && tags.length > FEW_TAGS;
      if (full) {
        const all = union([elsewhere, ...tags.map((t) => tagRows.get(t) ?? NONE)], n);
        elsewhere = listed(all, countRows(all, n), n);
      }
    }
    if (inTitle.length + elsewhere.length === 0) continue;
    if (words % WORD_BLOCK === 0) {
      starts.push(data.size, lists.at);
      firsts.push(word);
      before = "";
    }
    words++;
    data.word(word, before, inTitle, elsewhere, full);
    before = word;
    if (inTitle.length <= 2 && elsewhere.length <= 2) continue;
    for (let rows = inTitle, which = 0; which < 2; rows = elsewhere, which++) {
      const many = rows.length;
      if (many <= 2) continue;
      const dense = isDense(many, n);
      const size = dense ? lists.bitmapSize : many;
      if (lists.lacks(size)) await lists.make(size);
      if (dense) lists.bitmap(rows);
      else lists.list(rows);
    }
  }
  starts.push(data.size, lists.at);
  await lists.flush();
  head.terms = { count, rows: rowsAt, list: await put(list.subarray(0, count * TERM_WORDS)), steps: await put(Uint32Array.from(steps)) };
  const text = utf8Encode(firsts.join("\n"));
  head.vocabulary = { blocks: firsts.length, firsts: await put(text), firstsSize: text.length, starts: await put(Uint32Array.from(starts)), data: await put(data.data.subarray(0, data.size)) };
}

/** A part's words, and with them those of many Tags that no other name has. */
function withTagged(c: PartContent): () => WordRows | null {
  const tagged = c.tags && c.n >= FEW_ROWS ? c.tags.ofMany(FEW_TAGS) : [];
  if (tagged.length === 0) return c.nextWord;
  let at = 0;
  // Asked only once the one before is done with: its rows are good until then.
  let own: WordRows | null | undefined;
  return () => {
    if (own === undefined) own = c.nextWord();
    if (at < tagged.length && (!own || tagged[at]! < own.word)) return { word: tagged[at++]!, inTitle: NONE, elsewhere: NONE, full: false };
    if (own && tagged[at] === own.word) at++;
    const given = own;
    if (given) own = undefined;
    return given;
  };
}

/** The marks' terms, from each row's set of them. */
function markRows(c: PartContent): TermRows[] {
  const rows = new Map<Term, number[]>();
  if (c.markSets.length > 1) {
    for (let r = 0; r < c.n; r++) {
      for (const term of c.markSets[c.marks[r]!]!) {
        const have = rows.get(term);
        if (have) have.push(r);
        else rows.set(term, [r]);
      }
    }
  }
  return [...rows].sort((a, b) => a[0] - b[0]).map(([term, list]) => ({ term, rows: Uint16Array.from(list) }));
}

async function writeChanges(changes: RowChanges, head: PartHead, put: (data: ArrayBufferView) => Promise<number>): Promise<void> {
  const gone = [...changes.gone].filter(([, rows]) => rows.length > 0);
  if (gone.length > 0) {
    head.gone = gone.map(([part, rows]) => [part, rows.length]);
    const all = new Uint16Array(gone.reduce((n, [, rows]) => n + rows.length, 0));
    let at = 0;
    for (const [, rows] of gone) {
      all.set(rows, at);
      at += rows.length;
    }
    head.goneRows = await put(all);
  }
  const marked = [...changes.marked].filter(([, rows]) => rows.length > 0);
  if (marked.length > 0) {
    const all = marked.flatMap(([, rows]) => rows);
    const sets = new Map<string, number>();
    head.changedSets = [];
    const set = all.map(({ marks }) => {
      const key = marks.join();
      if (!sets.has(key)) {
        sets.set(key, sets.size);
        head.changedSets.push(marks);
      }
      return sets.get(key)!;
    });
    head.marked = marked.map(([part, rows]) => [part, rows.length]);
    head.markedRows = await put(Uint16Array.from(all, (m) => m.row));
    head.markedAt = await put(Uint32Array.from(all, (m) => m.at));
    head.markedSet = await put(Uint16Array.from(set));
  }
}
