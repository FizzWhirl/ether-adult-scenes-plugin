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
import { BARRED_TAGS, isBarredTag } from "../catalogue/adults-only.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { CatalogueSourceName } from "../catalogue/source.ts";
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
  /** Of the small table beside a large one (`state.ts`) alone: the large one's row it stands for, and one more; and how many of the large one's rows come before it. */
  over: Uint32Array, place: Uint32Array,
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

/** What is made of the files as it is wanted, and is none. */
const [BY_NAME, LATEST, MADE] = ["byName.made", "births.made", /\.(?:made|from)$/];

export const TO_ASK = 1;
export const SHOWN = 1;
export const LENT = 2;
export const LATIN_NEXT = 3;
/** So many looks at a line cost as much as all the text (a read of a blob is 0.2 ms). */
const MOST_LOOKS = 500;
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

/** Of no rows, for a small table beside the one of this head: its words have the places they have there, and it goes on from its numbers. */
export const startOf = ({ next, words }: Head, by: Names): Head => ({ ...EMPTY, next, words, by });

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
  /** The text of all but `wide`, in small letters, and how many of its lines were read without it. */
  private lowered: string | undefined;
  private looks = 0;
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
  /** The rows shown that have a name and a Scene listed, most Scenes first and then by name. A file of its own, as each instance would take half a second to make it. */
  get byScenes(): Uint32Array {
    return this.kept("order", () => {
      if (this.head.files.order) return new Uint32Array(this.bytes("order").buffer as ArrayBuffer);
      const [lead, scenes, start] = [this.column("lead"), this.column("scenes"), this.start];
      const keys = new Float64Array(this.rows);
      let n = 0;
      for (let row = 0, { rows } = this; row < rows; row++) {
        const its = scenes[row]!;
        if (its === 0 || lead[row] !== 0 || (start[row + 1]! - start[row]! === 1 && this.isUnnamed(row))) continue;
        keys[n++] = (2 ** 32 - its) * 2 ** 21 + row;
      }
      return placesOf(keys.subarray(0, n).sort());
    });
  }
  /** The same rows by name. */
  get byName(): Uint32Array {
    return this.kept(BY_NAME, () => this.byScenes.slice().sort());
  }
  /** The same rows, the earliest born first, then by name; those whose birth is not known last. A file of its own too. */
  private get births(): Uint32Array {
    return this.kept("births", () => {
      if (this.head.files.births) return new Uint32Array(this.bytes("births").buffer as ArrayBuffer);
      const born = this.column("born");
      const rows = this.byName;
      const keys = new Float64Array(rows.length);
      const unknown = new Uint32Array(rows.length);
      let [n, u] = [0, 0];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        const its = born[row]!;
        if (its === 0) unknown[u++] = row;
        else keys[n++] = its * 2 ** 21 + row;
      }
      const out = new Uint32Array(rows.length);
      out.set(placesOf(keys.subarray(0, n).sort()));
      out.set(unknown.subarray(0, u), n);
      return out;
    });
  }
  /** The same rows by birth, the earliest or the latest first; those of one day by name, and those not known last, either way. */
  byBirth(up: boolean): Uint32Array {
    const { births } = this;
    if (up) return births;
    return this.kept(LATEST, () => {
      const born = this.column("born");
      const out = new Uint32Array(births.length);
      let [known, step] = [0, births.length];
      for (; step >= 1; step = step >> 1) while (known + step <= births.length && born[births[known + step - 1]!] !== 0) known += step;
      out.set(births.subarray(known), known);
      // Each day's rows as they are, the last day first.
      for (let [end, to] = [known, 0]; end > 0; ) {
        const day = born[births[end - 1]!]!;
        let from = end - 1;
        while (from > 0 && born[births[from - 1]!] === day) from--;
        if (end - from === 1) out[to++] = births[from]!;
        else {
          out.set(births.subarray(from, end), to);
          to += end - from;
        }
        end = from;
      }
      return out;
    });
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
      this.lines = { plain: { text: this.plain, start: this.start, rows: null }, wide: { text, start, rows } };
    }
    return this.lines;
  }
  private get plain(): string {
    return (this.lowered ??= textOf(this.textBytes()).toLowerCase());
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
    if (from === to) return folded(this.line(row));
    if (this.lowered === undefined && !this.columns.has("text") && ++this.looks < MOST_LOOKS) return this.line(row).toLowerCase();
    return this.plain.slice(from, to);
  }
  /** The first row at or after a name, or a line, in the order of names. */
  placeOf(line: string): number {
    return this.rows === 0 ? 0 : this.placeOfKey(keyOf(line));
  }
  /** Says of each of these where it comes among this table's rows. */
  place(drafts: Iterable<Draft>): void {
    for (const draft of drafts) draft.values.place = this.placeOf(lineOf(draft));
  }
  /** The rows whose line begins with a letter or digit; `whole`: of them, those named so and no more. */
  stretch(letter: string): { from: number; to: number; whole: number } {
    if (this.rows === 0) return { from: 0, to: 0, whole: 0 };
    return { from: this.placeOfKey(letter), to: this.placeOfKey(String.fromCharCode(letter.charCodeAt(0) + 1)), whole: this.placeOfKey(letter + FOLDED) };
  }
  private placeOfKey(key: string): number {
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
    return this.namedLike(wanted, (its) => its === wanted);
  }
  /** The Tags that leave a Scene out (`catalogue/adults-only.ts`). */
  rowsBarred(): number[] {
    return BARRED_TAGS.flatMap((name) => this.namedLike(name, isBarredTag));
  }
  /** The rows whose name is this one but for its case, and passes. */
  private namedLike(wanted: string, passes: (name: string) => boolean): number[] {
    const key = keyOf(wanted);
    const out: number[] = [];
    for (let row = this.placeOf(wanted); row < this.rows; row++) {
      const its = this.key(row);
      if (!its.startsWith(key) || (its.length > key.length && its.charCodeAt(key.length) > 2)) break;
      if (passes(this.named(row).name)) out.push(row);
    }
    return out;
  }
  idOf(row: number): string {
    const shape = this.column("shape")[row]!;
    if (shape === NAMED) return this.named(row).name;
    if (shape === ODD) return this.head.odd[this.column("no")[row]!]!;
    return idOfBytes(shape as Shape, this.column("high")[row]!, this.low, row * 12);
  }
  /** Whose it is, without making its id; `local`: no source's yet, a name alone. */
  sourceOf(row: number): ReturnType<typeof sourceOfId> {
    const shape = this.column("shape")[row]!;
    if (shape === NAMED) return "local";
    return shape === ODD ? sourceOfId(this.idOf(row)) : SOURCE_OF[shape as Exclude<Shape, typeof ODD>];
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
    return this.byNumber ? (this.byNumber[no] ?? 0) - 1 : this.column("no").indexOf(no);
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
    const from = this.listFrom(name);
    return [...this.list(name).values.subarray(from[row]!, from[row + 1]!)];
  }
  /** Where each row's numbers of a list begin, and the last's end. */
  private listFrom(name: ListName): Uint32Array {
    return this.kept(`${name}.from`, () => {
      const { counts } = this.list(name);
      const out = new Uint32Array(counts.length + 1);
      let sum = 0;
      for (let i = 0; i < counts.length; i++) out[i + 1] = sum += counts[i]!;
      return out;
    });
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
    const given = changes.map(({ draft, row }) => {
      const line = lineOf(draft);
      return { draft, line, key: keyOf(line), row };
    });
    given.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const next = given.reduce((most, { draft }) => Math.max(most, (draft.values.no ?? 0) + 1), this.head.next);
    const some = tableOfDrafts(this.host, given, { ...EMPTY, next, words: { ...this.head.words }, odd: {}, ...(this.head.by ? { by: this.head.by } : {}) });
    const table = this.joined(some, Uint32Array.from(given, ({ row }) => row + 1), Uint32Array.from(given, ({ line }) => this.placeOf(line)), at);
    const above = given.flatMap(({ draft }) => (draft.above ? [[draft.id, draft.above] as const] : []));
    const rows = above.length > 0 ? table.rowsOf(above.flat()) : null;
    for (const [id, over] of above) {
      const to = rows!.get(over);
      if (to !== undefined) table.column("above")[rows!.get(id)!] = table.column("no")[to]!;
    }
    return table;
  }
  /** A table in memory alone: this one with the rows of the small one beside it (`over`, `place`). */
  merged(beside: Table, at: number): Table {
    const table = this.joined(beside, beside.column("over") as Uint32Array, beside.column("place") as Uint32Array, at);
    for (const name of ["over", "place"]) table.columns.delete(name);
    return table;
  }

  /**
   * This table's rows with those of another put among them: each before the row at its `place`, and in place of the one before `over` where that is not 0.
   * The other has this one's words in their places, and goes on from its numbers. Each column is put together of stretches of both, copied natively.
   */
  private joined(some: Table, over: Uint32Array, place: Uint32Array, at: number): Table {
    const gone = over.filter((row) => row !== 0).sort();
    type Piece = [of: Table, from: number, to: number];
    const pieces: Piece[] = [];
    let [from, g] = [0, 0];
    const upTo = (end: number) => {
      while (g < gone.length && gone[g]! <= end) {
        const row = gone[g++]! - 1;
        if (row > from) pieces.push([this, from, row]);
        from = row + 1;
      }
      if (end > from) pieces.push([this, from, end]);
      from = Math.max(from, end);
    };
    for (let row = 0; row < some.rows; row++) {
      upTo(place[row]!);
      const last = pieces.at(-1);
      if (last?.[0] === some) last[2] = row + 1;
      else pieces.push([some, row, row + 1]);
    }
    upTo(this.rows);

    const rows = this.rows + some.rows - gone.length;
    const table = new Table(this.host, { ...EMPTY, at, rows, next: Math.max(this.head.next, some.head.next), words: some.head.words, odd: { ...this.head.odd, ...some.head.odd }, ...(some.head.by ? { by: some.head.by } : {}) });
    // As numbers, for the loops below: there may be tens of thousands of pieces, for each of twenty columns.
    const isMine = Uint8Array.from(pieces, ([of]) => Number(of === this));
    const ends = [1, 2].map((i) => Uint32Array.from(pieces, (piece) => piece[i] as number)) as [Uint32Array, Uint32Array];
    /** Where each of this table's pieces goes, and each row of the other. */
    const kept: [from: number, end: number, to: number][] = [];
    const placed = new Uint32Array(some.rows);
    let begin = 0;
    for (const [of, from, end] of pieces) {
      if (of === this) kept.push([from, end, begin]);
      else for (let row = from; row < end; row++) placed[row] = begin + row - from;
      begin += end - from;
    }
    /** What both have of a column with a number a row. */
    const putEach = <C extends Column>(name: string, out: C, mine: Column, theirs: Column): void => {
      for (const [from, end, to] of kept) {
        if (end - from === 1) out[to] = mine[from]!;
        else out.set(mine.subarray(from, end), to);
      }
      for (let row = 0; row < placed.length; row++) out[placed[row]!] = theirs[row]!;
      table.columns.set(name, out);
    };
    /** What both have of a column, by the pieces: `width` numbers a row, or from where `begins` says. */
    const put = <C extends Column>(name: string, out: C, [mine, theirs]: Column[], width: number, begins?: [Uint32Array, Uint32Array]): void => {
      const [froms, tos] = ends;
      let to = 0;
      for (let i = 0; i < froms.length; i++) {
        const own = isMine[i] === 1;
        let [a, b] = [froms[i]! * width, tos[i]! * width];
        if (begins) {
          const starts = own ? begins[0] : begins[1];
          a = starts[a]!;
          b = starts[b]!;
        }
        const part = own ? mine! : theirs!;
        if (b - a < 4) while (a < b) out[to++] = part[a++]!;
        else {
          out.set(part.subarray(a, b), to);
          to += b - a;
        }
      }
      table.columns.set(name, out);
    };
    for (const name of COLUMN_NAMES) if (this.has(name) || some.has(name)) putEach(name, new COLUMNS[name](rows), this.column(name), some.column(name));
    put("low", new Uint8Array(rows * 12), [this.low, some.low], 12);
    for (const name of LISTS) {
      if (!this.has(name) && !some.has(name)) continue;
      const [mine, theirs] = [this.list(name), some.list(name)];
      putEach(`${name}.n`, new Uint8Array(rows), mine.counts, theirs.counts);
      const begins: [Uint32Array, Uint32Array] = [this.listFrom(name), some.listFrom(name)];
      const size = pieces.reduce((n, [of, from, to]) => n + begins[of === this ? 0 : 1][to]! - begins[of === this ? 0 : 1][from]!, 0);
      put(name, new Uint32Array(size), [mine.values, theirs.values], 1, begins);
    }
    const size = this.joinText(table, pieces);
    put("text", new Uint8Array(size), [this.textBytes(), some.textBytes()], 1, [this.start, some.start]);
    return table;
  }
  /** Where each line of the new table starts, and those of letters past ASCII; how long the text is. */
  private joinText(table: Table, pieces: [of: Table, from: number, to: number][]): number {
    const start = new Uint32Array(table.rows + 1);
    const wide: { rows: number[]; lines: string[]; folded: string[] } = { rows: [], lines: [], folded: [] };
    let [to, size] = [0, 0];
    for (const [of, from, end] of pieces) {
      const starts = of.start;
      const shift = size - starts[from]!;
      const { rows, lines } = of.wide;
      const [first, last] = [atOrAfter(rows, from), atOrAfter(rows, end)];
      if (last > first) {
        const searched = of.wideSearched();
        for (let w = first; w < last; w++) {
          wide.rows.push(rows[w]! - from + to);
          wide.lines.push(lines[w]!);
          wide.folded.push(searched[w]!);
        }
      }
      if (shift === 0) start.set(starts.subarray(from, end), to);
      else for (let row = from, at = to; row < end; row++) start[at++] = starts[row]! + shift;
      to += end - from;
      size += starts[end]! - starts[from]!;
    }
    start[to] = size;
    table.columns.set("start", start);
    table.wideLines = { rows: Uint32Array.from(wide.rows), lines: wide.lines };
    table.wideFolded = wide.folded;
    return size;
  }
  /** Takes what a new table is made of (`tableOfDrafts`). */
  filled(columns: Map<string, Column>, wide: { rows: Uint32Array; lines: string[] }): this {
    for (const [name, column] of columns) this.columns.set(name, column);
    this.wideLines = wide;
    return this;
  }

  /** This table with some columns anew, the files of the others shared. */
  withColumns(columns: Partial<Record<ColumnName, Column>>, at: number): Table {
    const files = { ...this.head.files };
    for (const name of Object.keys(columns)) delete files[name];
    const table = new Table(this.host, { ...this.head, at, files });
    for (const [name, column] of this.columns) table.columns.set(name, column);
    for (const [name, column] of Object.entries(columns)) table.columns.set(name, column);
    if (columns.scenes || columns.lead || columns.born) {
      for (const name of ["order", "births"]) delete files[name];
      for (const name of ["order", BY_NAME, "births", LATEST]) table.columns.delete(name);
    }
    table.lines = this.lines;
    table.lowered = this.lowered;
    table.wideLines = this.wideLines;
    table.wideFolded = this.wideFolded;
    return table;
  }

  /** Stores what of it is in memory alone; `made` is told of each blob. The head to keep. */
  async stored(made: (ref: BlobRef) => Promise<void>): Promise<Head> {
    // For whoever reads it.
    if (this.rows > 0) void this.byScenes;
    if (this.rows > 0 && this.has("born")) void this.births;
    const files = { ...this.head.files };
    const write = async (name: string, data: Column) => {
      // No file reads as noughts, but for a list of rows.
      if (files[name] || data.length === 0 || (name !== "wide.rows" && isNought(data))) return;
      const file = new FileWriter(this.host, made, name === "text");
      await file.write(data);
      files[name] = await file.end();
    };
    for (const [name, column] of this.columns) if (!MADE.test(name)) await write(name, column);
    if (this.wideLines && this.wideLines.rows.length > 0) {
      await write("wide.rows", this.wideLines.rows);
      await write("wide", utf8Encode(this.wideLines.lines.join("\n")));
      if (!files["wide.searched"]) await write("wide.searched", utf8Encode(this.wideSearched().join("\n")));
    }
    return { ...this.head, files };
  }
}

/** The rows of numbers that end in one, of 21 bits. */
function placesOf(keys: Float64Array): Uint32Array {
  const out = new Uint32Array(keys.length);
  for (let i = 0; i < keys.length; i++) out[i] = keys[i]! % 2 ** 21;
  return out;
}

/** A table in memory alone of these, in the order given. */
function tableOfDrafts(host: Host, given: { draft: Draft; line: string }[], start: Head): Table {
  const head: Head = { ...start, rows: given.length };
  const ids = given.map(({ draft }) => idBytes(draft.id, clean(draft.name)));
  const numbers = given.map(({ draft }) => draft.values.no ?? head.next++);
  ids.forEach(({ shape }, i) => {
    if (shape === ODD) head.odd[numbers[i]!] = given[i]!.draft.id;
  });
  const columns = new Map<string, Column>();
  for (const name of COLUMN_NAMES) {
    const values = given.map(({ draft }, i): number => {
      if (name === "shape" || name === "high") return ids[i]![name];
      if (name === "no") return numbers[i]!;
      return isWorded(name) ? wordAt(head, name, draft.words[name]) : (draft.values[name] ?? 0);
    });
    if (values.some((v) => v !== 0)) columns.set(name, COLUMNS[name].from(values));
  }
  const low = new Uint8Array(given.length * 12);
  ids.forEach((id, i) => low.set(id.low, i * 12));
  columns.set("low", low);
  for (const name of LISTS) {
    const lists = given.map(({ draft }) => draft[name].slice(0, 255));
    if (lists.every((list) => list.length === 0)) continue;
    columns.set(`${name}.n`, Uint8Array.from(lists, (list) => list.length));
    columns.set(name, Uint32Array.from(lists.flat()));
  }
  const starts = new Uint32Array(given.length + 1);
  const wide: { rows: number[]; lines: string[] } = { rows: [], lines: [] };
  const plain = given.map(({ line }, row) => {
    const isPlain = PLAIN.test(line.replace(/[\x01\x02]/g, ""));
    if (!isPlain) {
      wide.rows.push(row);
      wide.lines.push(line);
    }
    const its = (isPlain ? line : "") + "\n";
    starts[row + 1] = starts[row]! + its.length;
    return its;
  });
  columns.set("start", starts);
  // In one go: in Ether's engine the encoder is the host's, a call each.
  columns.set("text", utf8Encode(plain.join("")));
  return new Table(host, head).filled(columns, { rows: Uint32Array.from(wide.rows), lines: wide.lines });
}

/** The `shape` of a source's rows (`index/ids.ts`). */
export const SHAPE_OF = { stashdb: 0, theporndb: 2, javstash: 4 } as const satisfies Record<CatalogueSourceName, Shape>;

const SOURCE_OF = { 0: "stashdb", 1: "local", 2: "theporndb", 4: "javstash" } as const;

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
