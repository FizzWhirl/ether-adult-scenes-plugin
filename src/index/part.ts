// A part of the Scene index, read (`part-format.ts` says what it holds): its head once an instance,
// a column or a list when it is asked. What later parts say of its rows is the state's to know
// (`state.ts`): here a row is there and has the marks it was written with, unless `marked` says else.

import { PartTerms } from "./part-terms.ts";
import type { Host } from "../host.ts";
import { FileReader, readColumn, textOf, type Column, type ColumnAt, NEAR } from "./bytes.ts";
import { idKey, idOfBytes, ODD, SPAN, ZONES, type Shape } from "./ids.ts";
import { keptColumns, type Kept } from "./kept.ts";
import { textsOf } from "./letters.ts";
import { dayBits } from "./part-build.ts";
import { ID_BYTES, NAME_BLOCK, TITLE_BLOCK, type RowChanges, type HeadRef, type MarkedRow, type Names, type NumberAt, type PartHead, type TwinRows, type KeySide, yearOf } from "./part-format.ts";
import { ALL, among, both, has, isDense, listed, NONE, span, union, wordsFor, type Rows } from "./rows.ts";
import type { ListedField } from "./scene-index.ts";
import { MIN_AGE } from "../catalogue/ages.ts";
import { ALL_AGE_FIELDS } from "./row.ts";
import { BARRED_TAG_TERMS, type Term, UNDER_AGE_TERMS } from "./terms.ts";
import { lowerBound, firstNot, lowerBoundFrom, lowerBoundOfSpread } from "./in-order.ts";
import { stopIfLate } from "./units.ts";
import { WordBlock } from "./part-lists.ts";

/** The numbers of one field, by row. */
export type NumberOf = (row: number) => number;

const yearStart = (y: number): number => Date.UTC(y, 0, 1) / 1000;

/** Rows marked anew, in order: when, and with which of the head's `changedSets`. */
interface MarksSaid {
  rows: Uint16Array;
  at: Uint32Array;
  set: Uint16Array;
}

/** For more keys or rows than this a side is read whole, and gone through once: a search for one row is native, and as long as some 60 turns. */
const FEW_ASKED = 64;

export class Part {
  readonly head: PartHead;
  readonly n: number;
  /** Where each zone of ids starts, all of them (`PartHead.zones`). */
  private readonly zones: number[];
  private readonly file: FileReader;
  /** The head's blob, up to the head. */
  private readonly beside: FileReader;
  private firsts?: { words: string[]; starts: Uint32Array };
  private changed?: RowChanges;
  /** The terms any set of marks here has: of them alone can a later mark change the rows. */
  private readonly markTerms: Set<Term>;
  readonly terms: PartTerms;
  private readonly name: string;
  private readonly kept: Kept<ArrayBufferView>;
  private readonly host: Host;

  constructor(host: Host, [blob, offset, length]: HeadRef) {
    this.host = host;
    this.beside = new FileReader(host, { blobs: [blob], size: offset + length });
    this.head = JSON.parse(textOf(this.beside.read(offset, length))) as PartHead;
    this.n = this.head.n;
    const { zones } = this.head;
    this.zones = zones.length > ZONES.length ? zones : [zones[0]!, zones[1]!, ...zones.slice(1)];
    const blobs = this.head.blobs.length > 0 ? this.head.blobs : [blob];
    this.file = new FileReader(host, { blobs, size: this.head.size });
    this.markTerms = new Set(this.head.markSets.flat());
    this.name = blob;
    this.terms = new PartTerms(this);
    this.kept = keptColumns(host);
  }

  /** Something of every row, read once while memory has room for it. */
  private whole<T extends ArrayBufferView>(name: string, read: () => T): T {
    const key = `${this.name}/${name}`;
    let own = this.kept.get(key) as T | undefined;
    if (!own) this.kept.set(key, (own = read()));
    return own;
  }
  /** The rows that have a mark, of what the part itself says: nearly every question asks for some of the few there are. */
  withMark(mark: Term): Rows {
    const key = `mark/${mark}`;
    const own = this.kept.get(`${this.name}/${key}`) as Exclude<Rows, typeof ALL> | undefined;
    if (own) return own;
    const rows = this.terms.rows(mark);
    return rows === ALL ? rows : this.whole(key, () => rows);
  }
  private column(name: string, at: ColumnAt): Column {
    const [, , , base, unit] = at;
    return { raw: this.whole(name, () => readColumn(this.file, at).raw), base, unit };
  }

  bytes(offset: number, length: number): Uint8Array {
    return this.file.read(offset, length);
  }
  shorts(offset: number, count: number): Uint16Array {
    return new Uint16Array(this.file.read(offset, count * 2).buffer as ArrayBuffer);
  }
  ints(offset: number, count: number): Uint32Array {
    return new Uint32Array(this.file.read(offset, count * 4).buffer as ArrayBuffer);
  }

  /** Whether a later mark can say another thing of a term's rows here. */
  mayBeMarked(term: Term): boolean {
    return this.markTerms.has(term);
  }

  // ---- words ----

  /**
   * The rows with a word, or with one that starts so: in the title, and in a name that is no Tag's.
   * `full`: the words whose Tags' rows are among those. The whole answer is the state's to give (`IndexState.word`).
   */
  word(word: string, starts: boolean): { inTitle: Rows; elsewhere: Rows; full: Set<string> } {
    const v = this.head.vocabulary;
    const full = new Set<string>();
    if (v.blocks === 0) return { inTitle: NONE, elsewhere: NONE, full };
    const { words, starts: at } = (this.firsts ??= { words: textOf(this.bytes(v.firsts, v.firstsSize)).split("\n"), starts: this.ints(v.starts, (v.blocks + 1) * 2) });
    const first = Math.max(0, firstNot(0, words.length, (b) => words[b]! <= word) - 1);
    let last = first;
    while (starts && last + 1 < v.blocks && words[last + 1]!.startsWith(word)) last++;
    // The blocks of the words that start so are one read, and so are their rows, which lie in the order of the words.
    const data = this.bytes(v.data + at[first * 2]!, at[last * 2 + 2]! - at[first * 2]!);
    const inTitle: Rows[] = [];
    const elsewhere: Rows[] = [];
    const lists: { to: Rows[]; at: number; size: number; bits: boolean }[] = [];
    for (let b = first; b <= last; b++) {
      const reader = new WordBlock(this, data.subarray(at[b * 2]! - at[first * 2]!, at[b * 2 + 2]! - at[first * 2]!), at[b * 2 + 1]!);
      while (reader.next()) {
        if (reader.word < word) continue;
        if (reader.word !== word && !(starts && reader.word.startsWith(word))) break;
        if (reader.full) full.add(reader.word);
        for (const [which, to] of [[0, inTitle], [1, elsewhere]] as const) {
          const placed = reader.placed(which);
          if (placed) lists.push({ to, ...placed });
          else to.push(reader.few(which));
        }
      }
    }
    for (let i = 0; i < lists.length; ) {
      let to = i + 1;
      while (to < lists.length && (lists[to]!.at - lists[to - 1]!.at - lists[to - 1]!.size) * 2 <= NEAR) to++;
      const from = lists[i]!.at - (lists[i]!.at % 2);
      const { buffer } = this.shorts(this.head.terms.rows + from * 2, lists[to - 1]!.at + lists[to - 1]!.size - from);
      for (; i < to; i++) {
        const l = lists[i]!;
        l.to.push(l.bits ? new Uint32Array(buffer as ArrayBuffer, (l.at - from) * 2, l.size / 2) : new Uint16Array(buffer as ArrayBuffer, (l.at - from) * 2, l.size));
      }
    }
    return { inTitle: union(inTitle, this.n), elsewhere: union(elsewhere, this.n), full };
  }

  // ---- numbers ----

  /** A field's column by row, all of it: NaN for a row without the number. */
  numbers(field: string): NumberOf {
    const { head } = this;
    if (field === "released") return byRow(this.column("released", head.released), false);
    if (field === "words") return byRow(this.column("words", head.words.column), false);
    if (head.follows.includes(field)) {
      if (field === "lengthMinutes") {
        const length = this.numbers("duration");
        return (r) => Math.floor(length(r) / 60);
      }
      if (field === "index") {
        const length = this.numbers("duration");
        return (r) => length(r) || 0;
      }
      const released = this.numbers("released");
      return (r) => yearOf(released(r));
    }
    const at = head.numbers[field];
    if (!at) return () => (field === "index" ? 0 : NaN);
    if (at.byRow) return byRow(this.column(field, at.column), at.count < this.n);
    // Few rows have one: spread into a column by row.
    const [, , , base, unit] = at.column;
    const raw = this.whole(field, () => {
      const own = readColumn(this.file, at.column).raw;
      const order = this.order(at, 0, at.count);
      const all = new (own.constructor as Uint8ArrayConstructor)(this.n);
      for (let i = 0; i < order.length; i++) all[order[i]!] = own[i]!;
      return all;
    });
    return byRow({ raw, base, unit }, true);
  }
  /** The field whose numbers a field's follow from, and how. */
  numberAt(field: string): { at: NumberAt | undefined; seconds: number } {
    const follows = this.head.follows.includes(field) && field !== "year";
    return { at: this.head.numbers[follows ? "duration" : field], seconds: follows && field === "lengthMinutes" ? 60 : 1 };
  }
  /** Gives the rows with so many words, by id. A text search asks for them from the fewest on, so the first are read at once. */
  ofWords(): (words: number) => Uint16Array {
    const { words } = this.head;
    const { at } = words.steps;
    const start = this.order(words, 0, Math.min(words.count, 4096));
    return (count) => {
      const k = at.findIndex(([v]) => v === count);
      if (k < 0) return NONE;
      const [from, to] = [at[k]![1], at[k + 1]?.[1] ?? words.count];
      return to <= start.length ? start.subarray(from, to) : this.order(words, from, to);
    };
  }
  /** The rows in the order of a field's number (then of the id), those `from` to `to`. */
  order(at: NumberAt, from: number, to: number): Uint16Array {
    return this.shorts(at.order + from * 2, to - from);
  }
  /** The rows with a number of a field from `lo` to `hi`, both ends in. */
  range(field: string, lo: number, hi: number): Rows {
    if (lo > hi) return NONE;
    if (field === "year" && this.head.follows.includes(field)) return hi < 100 ? NONE : this.releasedFrom(lo < 100 ? -Infinity : yearStart(lo), hi > 9999 ? Infinity : yearStart(hi + 1) - 1);
    const { at, seconds } = this.numberAt(field);
    if (!at) return NONE;
    const [from, to] = seconds === 1 ? [lo, hi + 1] : [lo * seconds, (hi + 1) * seconds];
    const n = this.n;
    const own = seconds === 60 || (field === "index" && at === this.head.numbers.duration) ? "duration" : field;
    const a = this.before(own, at, from);
    const b = this.before(own, at, to);
    if (b <= a) return NONE;
    if (b - a === n) return ALL;
    if (!isDense(b - a, n)) return this.order(at, a, b).sort();
    const over = this.fromPlace(at, a);
    return b === at.count ? over : among([over], [this.fromPlace(at, b)], n);
  }
  private ofUnderAge?: Rows;
  /** The rows with a Performer under 18, a birth after the Scene among them, or a barred Tag: in no list, search or count (`catalogue/adults-only.ts`). Worked out once in an instance, as every question asks for them. */
  underAge(): Rows {
    if (this.ofUnderAge) return this.ofUnderAge;
    const sets = [...Object.values(ALL_AGE_FIELDS).map(({ youngest }) => this.range(youngest, -Infinity, MIN_AGE - 1)), ...this.terms.rowsOf([...UNDER_AGE_TERMS, ...BARRED_TAG_TERMS]).values()];
    const rows = union(sets, this.n);
    // A copy: a set may be a view of a larger buffer.
    return (this.ofUnderAge = rows === ALL ? ALL : rows.slice());
  }
  /** Whether they are in memory. */
  get knowsUnderAge(): boolean {
    return this.ofUnderAge !== undefined;
  }
  /** As this or another instance worked them out before (`kept-under-age.ts`). */
  recallUnderAge(rows: Rows): void {
    this.ofUnderAge ??= rows;
  }
  private readonly keysUnderAge = new Map<KeySide, ReadonlyMap<number, number[]>>();
  /** The rows of `underAge` by their keys of one side: few, so whether a row put shares one with them is known without a look for all of its keys. */
  underAgeByKey(side: KeySide): ReadonlyMap<number, number[]> {
    const known = this.keysUnderAge.get(side);
    if (known) return known;
    const byKey = new Map<number, number[]>();
    if (this.hasKeys(side)) {
      const { rows, count } = both([this.underAge()], [], this.n);
      for (const [row, keys] of this.twinKeysOf(side, listed(rows, count, this.n))) for (const key of keys) byKey.set(key, [...(byKey.get(key) ?? []), row]);
    }
    // Kept once it is whole: a read may fail, or be one too many (`units.ts`).
    this.keysUnderAge.set(side, byKey);
    return byKey;
  }
  /** How many rows have a smaller number than `v`. */
  private before(field: string, at: NumberAt, v: number): number {
    if (v === Infinity) return at.count;
    const steps = at.steps.at;
    const lo = firstNot(0, steps.length, (k) => steps[k]![0] < v);
    const next = steps[lo]?.[1] ?? at.count;
    if (at.steps.every || steps[lo]?.[0] === v || (lo === 0 && steps.length > 0)) return next;
    // Between two steps: the numbers themselves are looked at.
    const from = steps[lo - 1]?.[1] ?? 0;
    const rows = this.order(at, from, next);
    const column = at.byRow ? this.column(field, at.column) : readColumn(this.file, at.column);
    return from + firstNot(0, rows.length, (k) => column.raw[at.byRow ? rows[k]! : from + k]! * column.unit + column.base < v);
  }
  /** The rows from a place of the field's order on, as bits: the nearest bitmap, and the few rows between. */
  private fromPlace(at: NumberAt, place: number): Rows {
    if (place >= at.count) return NONE;
    if (place === 0 && at.count === this.n) return ALL;
    let near: [number, number] = [at.count, 0];
    for (const [, before, bitmap] of at.steps.at) if (bitmap && Math.abs(before - place) < Math.abs(near[0] - place)) near = [before, bitmap];
    const bits = near[1] ? this.ints(near[1], wordsFor(this.n)) : new Uint32Array(wordsFor(this.n));
    const rows = this.order(at, Math.min(place, near[0]), Math.max(place, near[0]));
    // Those between are in one and not in the other.
    for (let i = 0; i < rows.length; i++) bits[rows[i]! >>> 5]! ^= 1 << (rows[i]! & 31);
    return bits;
  }

  /** The first row released at `date` (Unix seconds) or before: rows are newest first, those with no date after them all. */
  firstReleased(date: number): number {
    const { raw, base, unit } = this.column("released", this.head.released);
    return firstNot(0, this.head.dated, (r) => raw[r]! * unit + base > date);
  }
  /** The rows released from `lo` to `hi`, both in: they lie together. */
  releasedFrom(lo: number, hi: number): Rows {
    return span(this.firstReleased(hi), this.firstReleased(lo - 1), this.n);
  }
  releasedAt(row: number): number {
    const { raw, base, unit } = this.column("released", this.head.released);
    return raw[row]! * unit + base;
  }
  get undated(): Rows {
    return span(this.head.dated, this.n, this.n);
  }

  // ---- ids ----

  /** The rows in the order of their ids. */
  byId(from: number, to: number): Uint16Array {
    return this.shorts(this.head.byId + from * 2, to - from);
  }
  private rowsById(): Uint16Array {
    return this.whole("byId", () => this.shorts(this.head.byId, this.n));
  }
  private high(): Uint32Array {
    return this.whole("high", () => this.ints(this.head.high, this.n));
  }
  /** The first eight digits and the zone of each row's id, as `idKey` has them. */
  idKeys(): NumberOf {
    const high = this.high();
    const { zones } = this;
    // Most parts are of one source.
    const only = zones.findIndex((from, z) => from === 0 && zones[z + 1] === this.n);
    if (only === 0) return (r) => high[r]!;
    if (only > 0) return (r) => high[r]! + only * SPAN;
    const start = new Uint8Array(this.n);
    const byId = this.rowsById();
    for (let z = 1; z < ZONES.length; z++) for (let i = zones[z]!; i < zones[z + 1]!; i++) start[byId[i]!] = z;
    return (r) => high[r]! + start[r]! * SPAN;
  }
  private readonly texts = new Map<number, string>();
  id(row: number): string {
    let id = this.texts.get(row);
    if (id !== undefined) return id;
    const shape = readColumn(this.file, this.head.shapes, row, row + 1);
    const kind = (shape.raw[0]! * shape.unit + shape.base) as Shape;
    id = kind === ODD ? this.head.odd.find(([r]) => r === row)![1] : idOfBytes(kind, this.high()[row]!, this.bytes(this.head.low + row * 12, 12), 0);
    if (this.texts.size > 5000) this.texts.clear();
    this.texts.set(row, id);
    return id;
  }
  /** The rows of some ids, each with its place in `ids`; `keys` are the ids' `idKey`, in order. */
  findIds(ids: string[], keys: number[], found: (at: number, row: number) => void): void {
    const [high, byId] = [this.high(), this.rowsById()];
    let zone = -1;
    let [lo, hi, last, dense, wide] = [0, 0, 0, 0, 0];
    // The first row that may have the next id: none before it does, as both are in order.
    let reached = 0;
    for (let i = 0; i < ids.length; i++) {
      const start = Math.floor(keys[i]! / SPAN);
      if (start !== zone) {
        zone = start;
        [lo, hi, last] = [this.zones[start]!, this.zones[start + 1]!, 0];
        reached = lo;
        dense = (hi - lo) / SPAN;
        wide = 2 + Math.floor(Math.sqrt((hi - lo) / ids.length));
      }
      if (reached === hi) continue;
      const want = keys[i]! - start * SPAN;
      // Ids are spread evenly: looked for as far after the last as it would be, and from there in growing steps.
      const near = Math.min(hi - 1, reached + Math.floor((want - last) * dense));
      last = want;
      let a = reached;
      let b = hi;
      if (high[byId[near]!]! < want) {
        a = near + 1;
        for (let step = wide; a + step < hi; step *= 2) {
          if (high[byId[a + step]!]! >= want) {
            b = a + step;
            break;
          }
          a += step + 1;
        }
      } else {
        b = near;
        for (let step = wide; b - step > a; step *= 2) {
          if (high[byId[b - step]!]! < want) {
            a = b - step + 1;
            break;
          }
          b -= step;
        }
      }
      while (a < b) {
        const mid = (a + b) >>> 1;
        if (high[byId[mid]!]! < want) a = mid + 1;
        else b = mid;
      }
      reached = a;
      // Those that begin alike are in order of the whole id: mostly there is one, but ids counted up all do.
      const like = (at: number): boolean => at < hi && high[byId[at]!] === want;
      if (like(a + 1)) {
        a = firstNot(a, hi, (at) => high[byId[at]!]! <= want && this.id(byId[at]!) < ids[i]!);
      }
      if (like(a) && this.id(byId[a]!) === ids[i]) found(i, byId[a]!);
    }
  }
  sign(row: number): number {
    return this.ints(this.head.signs + row * 4, 1)[0]!;
  }
  /** Each row's place in the head's `markSets`. */
  markSetOf(): NumberOf {
    return byRow(readColumn(this.file, this.head.marks), false);
  }
  marksOf(row: number): Term[] {
    const { raw, base, unit } = this.column("marks", this.head.marks);
    return this.head.markSets[raw[row]! * unit + base]!;
  }

  // ---- titles ----

  /** Each row's place in the order of the titles. */
  titlePlaces(): Uint16Array {
    return this.shorts(this.head.titles.place, this.n);
  }
  byTitle(from: number, to: number): Uint16Array {
    return this.shorts(this.head.titles.order + from * 2, to - from);
  }
  private numbersOfTitles?: Float64Array;
  /** `titleNumber` of the first title of each block of `TITLE_BLOCK`. */
  titleNumbers(): Float64Array {
    const { numbers, blocks } = this.head.titles;
    return (this.numbersOfTitles ??= new Float64Array(this.bytes(numbers, blocks * 8).buffer as ArrayBuffer));
  }
  private readonly titleBlocks = new Map<number, { keys: string[]; rows: Uint16Array }>();
  private titleStarts?: Uint32Array;
  /** The key of the title at a place of that order, and its row. */
  titleAt(place: number): { key: string; row: number } {
    const block = Math.floor(place / TITLE_BLOCK);
    let own = this.titleBlocks.get(block);
    if (!own) {
      const { keys: at, starts, blocks } = this.head.titles;
      const from = (this.titleStarts ??= this.ints(starts, blocks + 1));
      own = { keys: textsOf(this.bytes(at + from[block]!, from[block + 1]! - from[block]!)), rows: this.byTitle(block * TITLE_BLOCK, Math.min(this.n, (block + 1) * TITLE_BLOCK)) };
      if (this.titleBlocks.size > 8) this.titleBlocks.clear();
      this.titleBlocks.set(block, own);
    }
    const k = place % TITLE_BLOCK;
    return { key: own.keys[k]!, row: own.rows[k]! };
  }
  /** The key of a row's title. */
  titleOf(row: number): string {
    return this.titleAt(this.shorts(this.head.titles.place + row * 2, 1)[0]!).key;
  }

  // ---- twins and names ----

  private keysOf(side: KeySide): { count: number; hashes: number; rows: number } {
    return this.head.twins[side] ?? { count: 0, hashes: 0, rows: 0 };
  }
  hasKeys(side: KeySide): boolean {
    return this.keysOf(side).count > 0;
  }
  twins(side: KeySide): TwinRows {
    const { count, hashes, rows } = this.keysOf(side);
    return { hashes: this.ints(hashes, count), rows: this.shorts(rows, count) };
  }
  /** The rows of one side that have some twin keys (`twinKeyOf`, in order), each with the key's place in `keys`; `hashes`: the 32 bits of each. */
  findTwins(side: KeySide, keys: number[], hashes: Uint32Array, found: (at: number, row: number) => void): void {
    const { count, rows } = this.keysOf(side);
    if (count === 0) return;
    stopIfLate(this.host);
    const list = this.twinHashes(side);
    // A read a key found is less than all of them only for a few.
    const every = keys.length > FEW_ASKED ? this.twinRows(side) : null;
    // Both are in order, and either may be a thousand times the other: each goes on to where the other is.
    for (let i = 0, at = lowerBoundOfSpread(list, hashes[0]!); i < hashes.length && at < count; ) {
      const [want, have] = [hashes[i]!, list[at]!];
      if (have < want) at = lowerBoundFrom(list, want, at + 1);
      else if (want < have) i = lowerBoundFrom(hashes, have, i + 1);
      else {
        for (let k = at; k < count && list[k] === want; k++) {
          const row = every ? every[k]! : this.shorts(rows + k * 2, 1)[0]!;
          if (this.dayIn(side, row) === keys[i]! % 65_536) found(i, row);
        }
        i++;
      }
    }
  }
  /** What a row's key has beside its 32 bits: a twin key its day, a product code nothing. */
  private dayIn(side: KeySide, row: number): number {
    return side === "stashdb" || side === "theporndb" ? dayBits(this.releasedAt(row)) : 0;
  }
  private twinHashes(side: KeySide): Uint32Array {
    const { count, hashes } = this.keysOf(side);
    return this.whole(side, () => this.ints(hashes, count));
  }
  private twinRows(side: KeySide): Uint16Array {
    const { count, rows } = this.keysOf(side);
    return this.whole(`${side}/rows`, () => this.shorts(rows, count));
  }
  /** The keys of some rows, as `findTwins` takes them. */
  twinKeysOf(side: KeySide, asked: ArrayLike<number> & Iterable<number>): Map<number, number[]> {
    const out = new Map<number, number[]>();
    const { count } = this.keysOf(side);
    if (count === 0 || asked.length === 0) return out;
    stopIfLate(this.host);
    const [list, all] = [this.twinHashes(side), this.twinRows(side)];
    if (asked.length > FEW_ASKED) {
      const wanted = new Uint8Array(this.n);
      for (const row of asked) wanted[row] = 1;
      for (let at = 0; at < count; at++) {
        const row = all[at]!;
        if (wanted[row] === 0) continue;
        const key = list[at]! * 65_536 + this.dayIn(side, row);
        const own = out.get(row);
        if (own) own.push(key);
        else out.set(row, [key]);
      }
      return out;
    }
    for (const row of asked) {
      const own: number[] = [];
      for (let at = all.indexOf(row); at >= 0; at = all.indexOf(row, at + 1)) own.push(list[at]! * 65_536 + this.dayIn(side, row));
      if (own.length > 0) out.set(row, own);
    }
    return out;
  }
  private readonly studios = new Map<number, Term[]>();
  /** The terms of a row's Studio. Each Studio of the part is looked at, so only the few rows are asked for that `titles.ts` has to tell apart. */
  studiosOf(row: number): Term[] {
    let own = this.studios.get(row);
    if (!own) this.studios.set(row, (own = [...this.nameTerms("studio")].filter((term) => has(this.terms.rows(term), row))));
    return own;
  }
  nameTerms(field: ListedField): Float64Array {
    const at = this.head.names[field];
    return at ? new Float64Array(this.bytes(at.terms, at.count * 8).buffer as ArrayBuffer) : new Float64Array(0);
  }
  /** Of the listed values of a field, those whose terms are from `from` to `to`. */
  names(field: ListedField, from = 0, to = Infinity): Names {
    const at = this.head.names[field];
    const terms = this.nameTerms(field);
    if (!at) return { terms, names: [] };
    const [a, b] = [lowerBound(terms, from), lowerBound(terms, to)];
    if (a === b) return { terms: terms.slice(0, 0), names: [] };
    const [first, end] = [Math.floor(a / NAME_BLOCK), Math.ceil(b / NAME_BLOCK)];
    const starts = this.ints(at.starts + first * 4, end - first + 1);
    const names: string[] = [];
    const data = this.bytes(at.data + starts[0]!, starts[end - first]! - starts[0]!);
    if (at.ids) for (let i = 0; i < data.length; i += ID_BYTES) names.push(idOfBytes(data[i] as Shape, data[i + 1]! * 2 ** 24 + (data[i + 2]! << 16) + (data[i + 3]! << 8) + data[i + 4]!, data, i + 5));
    else for (let k = 0; k < end - first; k++) names.push(...(JSON.parse(textOf(data.subarray(starts[k]! - starts[0]!, starts[k + 1]! - starts[0]!))) as string[]));
    return { terms: terms.slice(a, b), names: names.slice(a - first * NAME_BLOCK, b - first * NAME_BLOCK) };
  }

  // ---- what it says of older parts ----

  get changes(): RowChanges {
    if (this.changed) return this.changed;
    const { head } = this;
    const file = head.apart ? this.beside : this.file;
    const shorts = (offset: number, count: number) => new Uint16Array(file.read(offset, count * 2).buffer as ArrayBuffer);
    const total = (of: [number, number][]) => of.reduce((n, [, c]) => n + c, 0);
    const gone = new Map<number, Uint16Array>();
    const all = shorts(head.goneRows, total(head.gone));
    let at = 0;
    for (const [part, count] of head.gone) gone.set(part, all.subarray(at, (at += count)));
    const marked = new Map(head.marked.map(([part]): [number, MarkedRow[]] => {
      const { rows, at, set } = this.marksSaid.get(part)!;
      return [part, Array.from(rows, (row, i) => ({ row, at: at[i]!, marks: head.changedSets[set[i]!]! }))];
    }));
    return (this.changed = { gone, marked });
  }
  private marksRead?: ReadonlyMap<number, MarksSaid>;
  /** Its `changes.marked` as it is stored: a walk marks thousands of rows, each of which would be an object. */
  get marksSaid(): ReadonlyMap<number, MarksSaid> {
    if (this.marksRead) return this.marksRead;
    const { head } = this;
    const file = head.apart ? this.beside : this.file;
    const count = head.marked.reduce((n, [, c]) => n + c, 0);
    if (count === 0) return (this.marksRead = new Map());
    const shorts = (offset: number) => new Uint16Array(file.read(offset, count * 2).buffer as ArrayBuffer);
    const [rows, set] = [shorts(head.markedRows), shorts(head.markedSet)];
    const at = new Uint32Array(file.read(head.markedAt, count * 4).buffer as ArrayBuffer);
    let end = 0;
    return (this.marksRead = new Map(head.marked.map(([part, many]) => {
      const from = end;
      end += many;
      return [part, { rows: rows.subarray(from, end), at: at.subarray(from, end), set: set.subarray(from, end) }];
    })));
  }
}

function byRow({ raw, base, unit }: Column, missing: boolean): NumberOf {
  if (missing) return (r) => (raw[r] ? raw[r]! * unit + base : NaN);
  if (base === 0 && unit === 1) return (r) => raw[r]!;
  return (r) => raw[r]! * unit + base;
}

/** Ids in the order of their keys, for `findIds`. */
export function inKeyOrder(ids: string[]): { ids: string[]; keys: number[] } {
  const pairs = ids.map((id) => [idKey(id), id] as const).sort((a, b) => a[0] - b[0]);
  return { ids: pairs.map(([, id]) => id), keys: pairs.map(([key]) => key) };
}
