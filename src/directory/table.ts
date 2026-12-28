// All Performers, all Studios or all Tags of every Catalogue source as one table (docs/scene-index/spec.md, "The lists"): what
// the lists an app shows are searched, filtered and sorted by.
//
// **A row is what one source told of one of them,** under that source's id. Rows that are the same person, Studio or Tag have one
// that is shown, the others naming it (`lead`): StashDB's before JAVStash's before ThePornDB's.
//
// **Rows are in order of name,** and each thing told is a column of numbers, or the text of all rows in one, as Ether's engine sorts, searches and
// copies those natively and is slow at everything a row at a time. So a new row is a copy of every column, which takes less time than
// a look at each row would.
//
// - `no` is a row's number for good, as its place moves when others come before it; `lead` is the `no` of the row shown for it, 0 for one shown itself.
// - `text` has a line a row: its name, its other names, what tells it from another of its name. A row with a letter past ASCII has
//   an empty line there, and one in `wide`, a second time with its letters folded where that differs, so that `text` takes a byte a letter.
// - A column of nothing but 0 is not kept.
//
// Each column is a file of its own (`FileWriter`), so that a table with one column anew shares the others with the one before it.

import { FileReader, FileWriter, textOf, type BlobRef } from "../index/bytes.ts";
import { digitsOf, idOfBytes, ODD, shapeOf, type Shape } from "../index/ids.ts";
import { folded } from "../index/cut-words.ts";
import type { Host } from "../host.ts";
import { utf8Encode } from "../sources/bytes.ts";
import { fnv1a } from "../fnv.ts";
import type { Names } from "../javstash/names.ts";

const COLUMNS = {
  shape: Uint8Array, high: Uint32Array, no: Uint32Array, lead: Uint32Array,
  /** Its Scenes when they were last counted, with those of the rows it is shown for. */
  scenes: Uint32Array,
  /** `YYYYMMDD`, a part not known 00. */
  born: Uint32Array,
  /** The day its source added it, counted from 1970. */
  added: Uint16Array,
  /** Places in `Head.words`. */
  gender: Uint8Array, ethnicity: Uint8Array, country: Uint16Array, hair: Uint8Array, eyes: Uint8Array, breasts: Uint8Array,
  /** The year a career began, from 1900. */
  career: Uint8Array,
  /** The `no` of the Studio above. */
  above: Uint32Array,
  /** Its line begins with the name shown, not its source's: `SHOWN`, with that among the other names, the source's the first of them; `LENT`, with that of a row it is shown for. `LATIN_NEXT`: its source's, with the one in Latin letters first of the others. */
  own: Uint8Array,
  /** The day its source, or StashDB of who it is, was last asked; `TO_ASK` for one to be asked. */
  asked: Uint16Array,
} as const;
export type ColumnName = keyof typeof COLUMNS;
const COLUMN_NAMES = Object.keys(COLUMNS) as ColumnName[];
export type Column = Uint8Array | Uint16Array | Uint32Array;
/** Columns of words. */
export const WORDED = ["gender", "ethnicity", "country", "hair", "eyes", "breasts"] as const satisfies readonly ColumnName[];
export type Worded = (typeof WORDED)[number];
/** Numbers a row has several of: its names as compared across sources, and its web addresses. */
const LISTS = ["names", "links"] as const;
type ListName = (typeof LISTS)[number];

export const TO_ASK = 1;
export const SHOWN = 1;
export const LENT = 2;
export const LATIN_NEXT = 3;
/** From so many ids on, all rows are looked at once: a look for one is some 0.3 ms at 300,000 rows. */
const LOOKS_ALL = 500;
/** An id kept as its name: a Tag whose source gave none. */
const NAMED = 5;

interface FileRef {
  blobs: BlobRef[];
  size: number;
}
export interface Head {
  /** Names this table: when it was made. */
  at: number;
  rows: number;
  /** The `no` the next row gets. */
  next: number;
  files: Record<string, FileRef>;
  words: Partial<Record<Worded, string[]>>;
  /** Ids of another shape, by `no`. */
  odd: Record<string, string>;
  /** By which of their names JAVStash's Performers are in it (`javstash/names.ts`). */
  by?: Names;
}
const EMPTY: Head = { at: 0, rows: 0, next: 1, files: {}, words: {}, odd: {} };

/** A row as it is given to a table. */
export interface Draft {
  id: string;
  name: string;
  /** Its other names. */
  also: string[];
  /** What tells it from another of its name. */
  note: string;
  /** Its numbers; of `WORDED`, the words. */
  values: Partial<Record<Exclude<ColumnName, Worded>, number>>;
  words: Partial<Record<Worded, string>>;
  names: number[];
  links: number[];
  /** The Studio above it, by id, where that is told anew. */
  above?: string;
  /** Whom its source's link names on another source. */
  is?: string;
}

const NAME = "\x01";
const NOTE = "\x02";
const FOLDED = "\x03";
/** What parts a row's line from the next and its parts from each other is in no name. */
const clean = (text: string) => text.replace(/[\x00-\x1f\x7f]+/g, " ").trim();
const PLAIN = /^[\x20-\x7e]*$/;

const lineOf = (d: Draft): string => [clean(d.name), ...d.also.map(clean).filter(Boolean)].join(NAME) + (d.note ? NOTE + clean(d.note) : "");
/** A line's name in the letters rows are in order of. */
const keyOf = (line: string): string => {
  const lower = line.toLowerCase();
  return PLAIN.test(line.replace(/[\x01\x02]/g, "")) ? lower : folded(line);
};
const parted = (line: string): { name: string; also: string[]; note: string } => {
  const [names = "", note = ""] = line.split(NOTE);
  const [name = "", ...also] = names.split(NAME);
  return { name, also, note };
};
/** A row with letters past ASCII, as it is searched. */
const searched = (line: string): string => {
  const lower = line.toLowerCase();
  const plain = folded(line);
  return plain === lower ? lower : lower + FOLDED + plain;
};
/** A search's words in the letters rows are searched in. */
export const foldedWords = (text: string): string => (PLAIN.test(text) ? text.toLowerCase() : folded(text));

/** An id's place among rows by the first of its bytes. */
function idBytes(id: string, name: string): { shape: number; high: number; low: Uint8Array } {
  const shape = shapeOf(id);
  const low = new Uint8Array(12);
  if (shape === ODD) return { shape: id === name ? NAMED : ODD, high: fnv1a(id) >>> 0, low };
  const digits = digitsOf(id, shape);
  for (let i = 0; i < 12; i += 4) {
    const four = parseInt(digits.slice(8 + i * 2, 16 + i * 2), 16);
    [low[i], low[i + 1], low[i + 2], low[i + 3]] = [four >>> 24, four >>> 16, four >>> 8, four];
  }
  return { shape, high: parseInt(digits.slice(0, 8), 16), low };
}

/** Lines of text, and the rows they are of. */
export interface Lines {
  text: string;
  /** Where each row's line starts, and the last ends. */
  start: Uint32Array;
  /** The row of each line; null when every row has one. */
  rows: Uint32Array | null;
}

export class Table {
  readonly head: Head;
  private readonly host: Host;
  /** What of it is in memory, by file; `….from`, where each row's numbers of a list are, is no file. */
  private readonly columns = new Map<string, Column>();
  private lines: { plain: Lines; wide: Lines } | undefined;
  private decoded: string | undefined;
  private wideLines: { rows: Uint32Array; lines: string[] } | undefined;
  /** `wideLines` as they are searched. */
  private wideFolded: string[] | undefined;

  constructor(host: Host, head: Head = EMPTY) {
    this.host = host;
    this.head = head;
  }
  get rows(): number {
    return this.head.rows;
  }
  private bytes(file: string): Uint8Array {
    const ref = this.head.files[file];
    return ref ? new FileReader(this.host, ref).read(0, ref.size) : new Uint8Array(0);
  }
  private kept<C extends Column>(name: string, read: () => C): C {
    let column = this.columns.get(name) as C | undefined;
    if (!column) this.columns.set(name, (column = read()));
    return column;
  }
  column(name: ColumnName): Column {
    return this.kept(name, () => {
      const bytes = this.bytes(name);
      return bytes.length > 0 ? new COLUMNS[name](bytes.buffer as ArrayBuffer, 0, this.rows) : new COLUMNS[name](this.rows);
    });
  }
  /** The rows shown that have a Scene listed, most Scenes first and then by name. A file of its own, as each instance would take half a second to make it. */
  get byScenes(): Uint32Array {
    return this.kept("order", () => {
      if (this.head.files.order) return new Uint32Array(this.bytes("order").buffer as ArrayBuffer);
      const [lead, scenes] = [this.column("lead"), this.column("scenes")];
      const keys = new Float64Array(this.rows);
      let n = 0;
      for (let row = 0; row < keys.length; row++) if (scenes[row] !== 0 && lead[row] === 0) keys[n++] = (2 ** 32 - scenes[row]!) * 2 ** 21 + row;
      return Uint32Array.from(keys.subarray(0, n).sort(), (key) => key % 2 ** 21);
    });
  }
  /** The same rows by name. */
  get byName(): Uint32Array {
    return this.kept("byName", () => this.byScenes.slice().sort());
  }
  /** The rows with something that tells them from another of their name. */
  noted(): Set<number> {
    const out = new Set<number>();
    const text = textOf(this.textBytes());
    let row = 0;
    for (let at = text.indexOf(NOTE); at !== -1; at = text.indexOf(NOTE, at + 1)) {
      // The last row that starts before it.
      let [lo, hi] = [row, this.rows - 1];
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this.start[mid]! <= at) lo = mid;
        else hi = mid - 1;
      }
      out.add((row = lo));
    }
    this.wide.lines.forEach((line, i) => line.includes(NOTE) && out.add(this.wide.rows[i]!));
    return out;
  }
  /** Whether any row has a number in it. */
  has(name: ColumnName | ListName): boolean {
    return this.head.files[name] !== undefined || this.columns.has(name);
  }
  private get low(): Uint8Array {
    return this.kept("low", () => this.bytes("low"));
  }
  get start(): Uint32Array {
    return this.kept("start", () => {
      const bytes = this.bytes("start");
      return bytes.length > 0 ? new Uint32Array(bytes.buffer as ArrayBuffer, 0, this.rows + 1) : new Uint32Array(this.rows + 1);
    });
  }
  /** Each row's numbers of a list: how many, and all of them, one row's after another's. */
  list(name: ListName): { counts: Uint8Array; values: Uint32Array } {
    return {
      counts: this.kept(`${name}.n`, () => (this.head.files[`${name}.n`] ? this.bytes(`${name}.n`) : new Uint8Array(this.rows))),
      values: this.kept(name, () => {
        const bytes = this.bytes(name);
        return new Uint32Array(bytes.buffer as ArrayBuffer, 0, bytes.length / 4);
      }),
    };
  }
  /** The text of all rows, in small letters. */
  get searched(): { plain: Lines; wide: Lines } {
    if (!this.lines) {
      const { rows } = this.wide;
      const text = this.wideSearched().join("\n") + "\n";
      const start = new Uint32Array(rows.length + 1);
      for (let i = 0; i < rows.length; i++) start[i + 1] = text.indexOf("\n", start[i]) + 1;
      this.lines = { plain: { text: textOf(this.textBytes()).toLowerCase(), start: this.start, rows: null }, wide: { text, start, rows } };
    }
    return this.lines;
  }
  /** The rows of `wide` as they are searched. A file of its own, as each instance would take seconds to fold the letters of so many. */
  private wideSearched(): string[] {
    return (this.wideFolded ??= this.head.files["wide.searched"] ? textOf(this.bytes("wide.searched")).split("\n") : this.wide.lines.map(searched));
  }
  /** Every row's name, in order of rows. */
  names(): string[] {
    const lines = textOf(this.textBytes()).split("\n");
    const { rows, lines: theirs } = this.wide;
    rows.forEach((row, i) => (lines[row] = theirs[i]!));
    lines.length = this.rows;
    return lines.map((line) => {
      const end = line.search(/[\x01\x02]/);
      return end === -1 ? line : line.slice(0, end);
    });
  }
  /** Whether nothing but its id is known of it. */
  isUnnamed(row: number): boolean {
    return this.start[row + 1]! - this.start[row]! === 1 && this.line(row) === "";
  }
  /** Keeps the text in memory: for whoever reads thousands of lines. */
  readText(): this {
    this.kept("text", () => this.bytes("text"));
    return this;
  }
  private get wide(): { rows: Uint32Array; lines: string[] } {
    if (!this.wideLines) {
      const at = this.bytes("wide.rows");
      this.wideLines = { rows: new Uint32Array(at.buffer as ArrayBuffer, 0, at.length / 4), lines: at.length === 0 ? [] : textOf(this.bytes("wide")).split("\n") };
    }
    return this.wideLines;
  }
  /** The text as told, which only a table in memory alone keeps there. */
  private textBytes(): Uint8Array {
    return (this.columns.get("text") as Uint8Array | undefined) ?? this.bytes("text");
  }
  /** A row's line as it was told. */
  line(row: number): string {
    const [from, to] = [this.start[row]!, this.start[row + 1]! - 1];
    if (from === to) {
      const at = atOrAfter(this.wide.rows, row);
      return this.wide.rows[at] === row ? this.wide.lines[at]! : "";
    }
    const text = this.columns.get("text") as Uint8Array | undefined;
    // Decoded once: that is a call of the host's in Ether's engine. It is all of one byte a letter.
    return text ? (this.decoded ??= textOf(text)).slice(from, to) : textOf(new FileReader(this.host, this.head.files.text!).read(from, to - from));
  }
  named(row: number): { name: string; also: string[]; note: string } {
    return parted(this.line(row));
  }
  /** What a row is in order by. */
  private key(row: number): string {
    const [from, to] = [this.start[row]!, this.start[row + 1]! - 1];
    return from === to ? folded(this.line(row)) : this.searched.plain.text.slice(from, to);
  }
  /** The first row at or after a name, or a line, in the order of names. */
  placeOf(line: string): number {
    const key = keyOf(line);
    let [lo, hi] = [0, this.rows];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.key(mid) < key) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  /** The rows of exactly this name. */
  rowsNamed(name: string): number[] {
    const wanted = clean(name);
    const key = keyOf(wanted);
    const out: number[] = [];
    for (let row = this.placeOf(wanted); row < this.rows; row++) {
      const its = this.key(row);
      if (!its.startsWith(key) || (its.length > key.length && its.charCodeAt(key.length) > 2)) break;
      if (this.named(row).name === wanted) out.push(row);
    }
    return out;
  }
  idOf(row: number): string {
    const shape = this.column("shape")[row]!;
    if (shape === NAMED) return this.named(row).name;
    if (shape === ODD) return this.head.odd[this.column("no")[row]!]!;
    return idOfBytes(shape as Shape, this.column("high")[row]!, this.low, row * 12);
  }
  /** Whether no source gave an id for it. */
  isNamedOnly(row: number): boolean {
    return this.column("shape")[row] === NAMED;
  }
  /** The row of an id, or -1. */
  rowOf(id: string): number {
    if (this.rows === 0) return -1;
    const high = this.column("high");
    const wanted = idBytes(id, "").high;
    for (let row = high.indexOf(wanted); row !== -1; row = high.indexOf(wanted, row + 1)) if (this.idOf(row) === id) return row;
    return -1;
  }
  /** The rows of many ids, those there are: one look at every row in place of one an id. */
  rowsOf(ids: readonly string[]): Map<string, number> {
    const out = new Map<string, number>();
    const wanted = new Map<number, string[]>();
    const maybe = new Uint8Array(65_536);
    for (const id of new Set(ids)) {
      if (ids.length < LOOKS_ALL) {
        const row = this.rowOf(id);
        if (row !== -1) out.set(id, row);
        continue;
      }
      const { high } = idBytes(id, "");
      const have = wanted.get(high);
      if (have) have.push(id);
      else wanted.set(high, [id]);
      maybe[high & 65_535] = 1;
    }
    if (wanted.size === 0) return out;
    const high = this.column("high") as Uint32Array;
    for (let row = 0; row < high.length; row++) {
      const its = high[row]!;
      if (maybe[its & 65_535] === 0) continue;
      const some = wanted.get(its);
      if (!some) continue;
      const id = this.idOf(row);
      if (some.includes(id)) out.set(id, row);
    }
    return out;
  }
  private byNumber: Uint32Array | undefined;
  /** The row of a `no`, or -1. */
  rowNumbered(no: number): number {
    return this.byNumber ? this.byNumber[no]! - 1 : this.column("no").indexOf(no);
  }
  /** Makes `rowNumbered` cheap: for whoever asks of thousands. */
  numbered(): this {
    if (!this.byNumber) {
      const no = this.column("no");
      const out = new Uint32Array(this.head.next);
      for (let row = 0; row < no.length; row++) out[no[row]!] = row + 1;
      this.byNumber = out;
    }
    return this;
  }
  /** The row shown for a row: itself, mostly. */
  shownFor(row: number): number {
    const lead = this.column("lead")[row]!;
    return lead === 0 ? row : this.rowNumbered(lead);
  }
  /** The rows for which the one of this `no` is shown. */
  rowsLedBy(no: number): number[] {
    if (!this.has("lead")) return [];
    const lead = this.column("lead");
    const out: number[] = [];
    for (let at = lead.indexOf(no); at !== -1; at = lead.indexOf(no, at + 1)) out.push(at);
    return out;
  }
  word(column: Worded, row: number): string | null {
    const at = this.column(column)[row]!;
    return at === 0 ? null : this.head.words[column]![at - 1]!;
  }
  private listed(name: ListName, row: number): number[] {
    if (!this.has(name)) return [];
    const { counts, values } = this.list(name);
    const from = this.kept(`${name}.from`, () => {
      const out = new Uint32Array(counts.length);
      for (let i = 1; i < out.length; i++) out[i] = out[i - 1]! + counts[i - 1]!;
      return out;
    })[row]!;
    return [...values.subarray(from, from + counts[row]!)];
  }
  /** Its names as compared across sources, and its web addresses, as numbers. */
  namesOf(row: number): number[] {
    return this.listed("names", row);
  }
  linksOf(row: number): number[] {
    return this.listed("links", row);
  }
  /** A row as it could be given again. */
  draftOf(row: number): Draft {
    const values: Draft["values"] = {};
    const words: Draft["words"] = {};
    for (const name of COLUMN_NAMES) {
      if (name === "shape" || name === "high" || !this.has(name)) continue;
      const v = this.column(name)[row]!;
      if (v === 0) continue;
      if (isWorded(name)) words[name] = this.word(name, row)!;
      else values[name] = v;
    }
    return { id: this.idOf(row), ...this.named(row), values, words, names: this.listed("names", row), links: this.listed("links", row) };
  }

  /** A table in memory alone: this one with some rows in place of its own (`row`), and others new (-1). */
  with(changes: { draft: Draft; row: number }[], at: number): Table {
    const added = changes.map(({ draft, row }) => {
      const line = lineOf(draft);
      return { draft, line, key: keyOf(line), row };
    });
    added.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const gone = changes.flatMap(({ row }) => (row === -1 ? [] : [row])).sort((a, b) => a - b);
    // What the new table is made of: stretches of this one's rows, and new rows between them.
    const pieces: ([from: number, to: number] | (typeof added)[number])[] = [];
    let [from, g] = [0, 0];
    const upTo = (place: number) => {
      while (g < gone.length && gone[g]! < place) {
        if (gone[g]! > from) pieces.push([from, gone[g]!]);
        from = gone[g++]! + 1;
      }
      if (place > from) pieces.push([from, place]);
      from = Math.max(from, place);
    };
    for (const one of added) {
      if (this.rows > 0) upTo(this.placeOf(one.line));
      pieces.push(one);
    }
    upTo(this.rows);

    const rows = this.rows + added.length - gone.length;
    const head: Head = { at, rows, next: this.head.next, files: {}, words: { ...this.head.words }, odd: { ...this.head.odd }, ...(this.head.by ? { by: this.head.by } : {}) };
    const table = new Table(this.host, head);
    const ids = added.map(({ draft }) => idBytes(draft.id, clean(draft.name)));
    const numbers = added.map(({ draft }) => draft.values.no ?? head.next++);
    ids.forEach(({ shape }, i) => {
      if (shape === ODD) head.odd[numbers[i]!] = added[i]!.draft.id;
    });
    /** A column of this table's with the new rows' values between: `put` writes the i-th of those at its place. */
    const spliced = <C extends Column>(name: string, had: C, out: C, width: number, put: (i: number, to: number) => void): void => {
      let [to, i] = [0, 0];
      for (const piece of pieces) {
        if (!Array.isArray(piece)) put(i++, to++);
        else {
          out.set(had.subarray(piece[0] * width, piece[1] * width), to * width);
          to += piece[1] - piece[0];
        }
      }
      table.columns.set(name, out);
    };
    for (const name of COLUMN_NAMES) {
      const given = added.map(({ draft }, i): number => {
        if (name === "shape" || name === "high") return ids[i]![name];
        if (name === "no") return numbers[i]!;
        return isWorded(name) ? wordAt(head, name, draft.words[name]) : (draft.values[name] ?? 0);
      });
      if (!this.has(name) && given.every((v) => v === 0)) continue;
      const out = new COLUMNS[name](rows);
      spliced(name, this.column(name), out, 1, (i, to) => void (out[to] = given[i]!));
    }
    const low = new Uint8Array(rows * 12);
    spliced("low", this.low, low, 12, (i, to) => low.set(ids[i]!.low, to * 12));
    for (const name of LISTS) if (this.has(name) || added.some(({ draft }) => draft[name].length > 0)) this.spliceList(table, name, pieces, spliced, added.map(({ draft }) => draft[name].slice(0, 255)));
    this.spliceText(table, pieces, added.map(({ line }) => line));
    for (const { draft } of added) {
      const above = draft.above ? table.rowOf(draft.above) : -1;
      if (above !== -1) table.column("above")[table.rowOf(draft.id)] = table.column("no")[above]!;
    }
    return table;
  }

  private spliceList(table: Table, name: ListName, pieces: unknown[], spliced: <C extends Column>(name: string, had: C, out: C, width: number, put: (i: number, to: number) => void) => void, given: number[][]): void {
    const had = this.list(name);
    const counts = new Uint8Array(table.rows);
    spliced(`${name}.n`, had.counts, counts, 1, (i, to) => void (counts[to] = given[i]!.length));
    // Where the values of each stretch are.
    const ends = (pieces as unknown[]).filter((p): p is [number, number] => Array.isArray(p));
    const at: [number, number][] = [];
    let [row, sum] = [0, 0];
    for (const [from, to] of ends) {
      for (; row < from; row++) sum += had.counts[row]!;
      const begins = sum;
      for (; row < to; row++) sum += had.counts[row]!;
      at.push([begins, sum]);
    }
    const out = new Uint32Array(at.reduce((n, [a, b]) => n + b - a, 0) + given.reduce((n, g) => n + g.length, 0));
    let [to, i, k] = [0, 0, 0];
    for (const piece of pieces) {
      const some = Array.isArray(piece) ? had.values.subarray(...at[k++]!) : given[i++]!;
      out.set(some, to);
      to += some.length;
    }
    table.columns.set(name, out);
  }

  private spliceText(table: Table, pieces: unknown[], lines: string[]): void {
    const [had, from] = [this.textBytes(), this.start];
    const given = lines.map((line) => (PLAIN.test(line.replace(/[\x01\x02]/g, "")) ? line : "") + "\n");
    // In one go: in Ether's engine the encoder is the host's, a call each.
    const bytes = utf8Encode(given.join(""));
    let next = 0;
    const start = new Uint32Array(table.rows + 1);
    const stretches = pieces.filter((p): p is [number, number] => Array.isArray(p));
    const text = new Uint8Array(stretches.reduce((n, [a, b]) => n + from[b]! - from[a]!, 0) + given.reduce((n, g) => n + g.length, 0));
    const wide: { rows: number[]; lines: string[]; folded: string[] } = { rows: [], lines: [], folded: [] };
    const theirs = this.wide;
    const folded = this.wideSearched();
    let [to, i, size] = [0, 0, 0];
    for (const piece of pieces) {
      if (Array.isArray(piece)) {
        const [a, b] = piece as [number, number];
        text.set(had.subarray(from[a]!, from[b]!), size);
        const shift = size - from[a]!;
        for (let w = atOrAfter(theirs.rows, a); w < theirs.rows.length && theirs.rows[w]! < b; w++) {
          wide.rows.push(theirs.rows[w]! - a + to);
          wide.lines.push(theirs.lines[w]!);
          wide.folded.push(folded[w]!);
        }
        for (let row = a; row < b; row++) start[to++] = from[row]! + shift;
        size += from[b]! - from[a]!;
      } else {
        const line = given[i]!;
        if (line.length === 1) {
          wide.rows.push(to);
          wide.lines.push(lines[i]!);
          wide.folded.push(searched(lines[i]!));
        }
        text.set(bytes.subarray(next, (next += line.length)), size);
        start[to++] = size;
        size += line.length;
        i++;
      }
    }
    start[to] = size;
    table.columns.set("start", start);
    table.columns.set("text", text);
    table.wideLines = { rows: Uint32Array.from(wide.rows), lines: wide.lines };
    table.wideFolded = wide.folded;
  }

  /** This table with some columns anew, the files of the others shared. */
  withColumns(columns: Partial<Record<ColumnName, Column>>, at: number): Table {
    const files = { ...this.head.files };
    for (const name of Object.keys(columns)) delete files[name];
    const table = new Table(this.host, { ...this.head, at, files });
    for (const [name, column] of this.columns) table.columns.set(name, column);
    for (const [name, column] of Object.entries(columns)) table.columns.set(name, column);
    if (columns.scenes || columns.lead) {
      delete files.order;
      for (const name of ["order", "byName"]) table.columns.delete(name);
    }
    table.lines = this.lines;
    table.wideLines = this.wideLines;
    table.wideFolded = this.wideFolded;
    return table;
  }

  /** Stores what of it is in memory alone; `made` is told of each blob. The head to keep. */
  async stored(made: (ref: BlobRef) => Promise<void>): Promise<Head> {
    // For whoever reads it.
    if (this.rows > 0) void this.byScenes;
    const files = { ...this.head.files };
    const write = async (name: string, data: Column) => {
      // No file reads as noughts, but for a list of rows.
      if (files[name] || data.length === 0 || (name !== "wide.rows" && isNought(data))) return;
      const file = new FileWriter(this.host, made, name === "text");
      await file.write(data);
      files[name] = await file.end();
    };
    for (const [name, column] of this.columns) if (!name.endsWith(".from")) await write(name, column);
    if (this.wideLines && this.wideLines.rows.length > 0) {
      await write("wide.rows", this.wideLines.rows);
      await write("wide", utf8Encode(this.wideLines.lines.join("\n")));
      if (!files["wide.searched"]) await write("wide.searched", utf8Encode(this.wideSearched().join("\n")));
    }
    return { ...this.head, files };
  }
}

/** The `shape` of JAVStash's rows (`index/ids.ts`). */
export const JAVSTASH_SHAPE = 4 satisfies Shape;

const isWorded = (name: ColumnName): name is Worded => (WORDED as readonly string[]).includes(name);
/** A word's place in the head's, put there when it is new; 0 for none, or one past what a column holds. */
function wordAt(head: Head, column: Worded, word: string | undefined): number {
  if (!word) return 0;
  const all = head.words[column] ?? [];
  const at = all.indexOf(word);
  if (at !== -1) return at + 1;
  if (all.length >= (column === "country" ? 65_535 : 255)) return 0;
  head.words[column] = [...all, word];
  return all.length + 1;
}
function isNought(column: Column): boolean {
  for (let i = 0; i < column.length; i++) if (column[i] !== 0) return false;
  return true;
}
/** The place of the first of these, which go up, at or after a number. */
function atOrAfter(numbers: Uint32Array, wanted: number): number {
  let [lo, hi] = [0, numbers.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (numbers[mid]! < wanted) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
/** The blobs of a table. */
export const blobsOf = (head: Head): BlobRef[] => Object.values(head.files).flatMap((f) => f.blobs);
