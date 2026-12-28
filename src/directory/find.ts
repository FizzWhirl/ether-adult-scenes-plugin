// A list of Performers, Studios or Tags from the lists' table (`table.ts`) and what came since (`state.ts`): which rows are in it,
// in which order, and how many. No source is asked.
//
// **Every row that passes is found and put in order, for the first page as for the last,** so a count is exact and each page cut from one order. The table has
// its rows by name and by number of Scenes; for another sort each row that passes is one number, what it is sorted by and its place, and the numbers are sorted,
// natively. What a list found is kept in memory for its next page.
//
// **A search** is for the parts of the names in any letters (`Table.searched`): one name of a row must have every word. With no sort asked, whole
// names come first, then those that begin with the words, then the rest, each by number of Scenes.

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { CatalogueSourceName } from "../catalogue/source.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { ownNames } from "./facts.ts";
import type { Rows } from "./state.ts";
import { foldedWords, type Column, type ColumnName, type Lines, type Table, type Worded } from "./table.ts";

type Sorted = "scenes" | "name" | "born" | "added" | "career" | "random";
export interface Ask {
  /** Words one of its names has. */
  words?: string;
  /** Others that must be in its names too: in its name alone where `first`, of JAVStash's in either of the two (`javstash/names.ts`). */
  named?: { words: string; first: boolean }[];
  /** Tests of its numbers: 0 is not known. */
  numbers?: Partial<Record<Extract<ColumnName, "scenes" | "born" | "career">, (n: number) => boolean>>;
  /** Tests of its words: null is not known. */
  worded?: Partial<Record<Worded, (word: string | null) => boolean>>;
  /** A test of what tells it from another of its name. */
  note?: (note: string) => boolean;
  /** The Studios it is under, any of them, by id. */
  above?: string[];
  /** These alone, by id, whichever of a row's ids that is; those with no Scene listed too. */
  of?: string[];
  /** These alone, as `of`, but those with a Scene listed: what a source found. */
  among?: string[];
  /** Not those shown as this source's. */
  notOf?: CatalogueSourceName;
  /** These before all others, in their order: a Viewer's rated. */
  first?: string[];
  /** Absent: best first in a search, else by number of Scenes. */
  sort?: Sorted;
  /** The other way round: fewest, Z to A, the earliest. What is not known stays last. */
  ascending?: boolean;
  /** Of a random order: the same for the same number. */
  seed?: number;
}
export interface Found {
  count: number;
  /** The rows from a place on. */
  rows(from: number, many: number): number[];
}

/** A row's place takes 21 bits of a number, which leaves 32 for what it is sorted by: no number may be more than `MOST`, or it loses its place's last bit. */
const PLACES = 2 ** 21;
const MOST = 2 ** 32 - 1;
/** More than any number there is to sort by. */
const LEAST = 2 ** 30;

/** A list cut to what a loop left at its start. */
const compacted = (list: Uint32Array, keep: (list: Uint32Array) => number): Uint32Array => list.subarray(0, keep(list));
/** A list with these at its start, in their order, those it has. */
function firstOf(rows: Uint32Array, first: number[]): Uint32Array {
  const wanted = new Set(first);
  const has = new Set<number>();
  const rest = compacted(rows.slice(), (list) => {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      if (wanted.has(list[i]!)) has.add(list[i]!);
      else list[n++] = list[i]!;
    }
    return n;
  });
  const out = new Uint32Array(rows.length);
  out.set([...wanted].filter((row) => has.has(row)));
  out.set(rest, has.size);
  return out;
}

const foundBy = instanceMemory(() => new Map<string, Found>());
/** Lists an instance keeps in memory, some 2 MB each of a whole kind. */
const MOST_KEPT = 6;

/** The rows as one: the table's own by their place, those that came since after them. */
export class Listed {
  readonly rows: Rows;
  readonly kind: NameKind;
  private readonly host: Host;
  constructor(host: Host, kind: NameKind, rows: Rows) {
    this.host = host;
    this.kind = kind;
    this.rows = rows;
  }
  /** How many rows are known, listed or not. */
  get size(): number {
    return this.rows.table.rows + this.rows.added.rows;
  }
  private at(row: number): [Table, number] {
    const { table, added } = this.rows;
    return row < table.rows ? [table, row] : [added, row - table.rows];
  }
  idOf(row: number): string {
    const [table, at] = this.at(row);
    return table.idOf(at);
  }
  /** As it is shown. */
  named(row: number): { name: string; also: string[]; note: string } {
    const [table, at] = this.at(row);
    return table.named(at);
  }
  /** What its source calls it, and its other names there. */
  ownNames(row: number): { name: string; also: string[] } {
    const { name, also } = this.named(row);
    return ownNames({ name, also, values: { own: this.number("own", row) } });
  }
  ownName(row: number): string {
    return this.ownNames(row).name;
  }
  number(column: ColumnName, row: number): number {
    const [table, at] = this.at(row);
    return table.column(column)[at]!;
  }
  word(column: Worded, row: number): string | null {
    const [table, at] = this.at(row);
    return table.word(column, at);
  }
  /** The row of a `no`, as it is now, or -1. */
  private numbered(no: number): number {
    const { table, added, replaced } = this.rows;
    const row = table.rowNumbered(no);
    if (row !== -1 && !replaced.has(row)) return row;
    const newer = added.rowNumbered(no);
    return newer === -1 ? -1 : table.rows + newer;
  }
  /** The Studio a row is under, or -1. */
  above(row: number): number {
    const no = this.number("above", row);
    return no === 0 ? -1 : this.numbered(no);
  }
  /** The row an id is shown by, or -1. */
  shownBy(id: string): number {
    const { table, added, replaced } = this.rows;
    let row = table.rowOf(id);
    if (row === -1 || replaced.has(row)) {
      const newer = added.rowOf(id);
      if (newer === -1) return -1;
      row = table.rows + newer;
    }
    return this.shownFor(row);
  }
  /** The row a name is shown by, or -1. */
  shownNamed(name: string): number {
    const { table, added, replaced } = this.rows;
    const row = table.rowsNamed(name).find((one) => !replaced.has(one)) ?? added.rowsNamed(name).map((one) => one + table.rows)[0];
    return row === undefined ? -1 : this.shownFor(row);
  }
  /** The rows these ids are shown by, those there are. */
  private shownByAll(ids: string[]): number[] {
    const { table, added, replaced } = this.rows;
    table.numbered();
    const [rows, newer] = [table.rowsOf(ids), added.rowsOf(ids)];
    return ids.flatMap((id) => {
      const at = newer.get(id);
      const row = at !== undefined ? table.rows + at : rows.get(id);
      return row === undefined || (at === undefined && replaced.has(row)) ? [] : [this.shownFor(row)];
    });
  }
  /** What the rows with a Scene listed are called by their sources, those one is shown for too: a Scene has the name its own source gives. */
  namesWithScenes(): string[] {
    const { table, added, replaced } = this.rows;
    const out = new Set<string>();
    for (const part of [table, added]) {
      const [scenes, lead] = [part.column("scenes"), part.column("lead")];
      part.names().forEach((name, row) => {
        if (scenes[row] === 0 && (lead[row] === 0 || this.number("scenes", this.numbered(lead[row]!)) === 0)) return;
        if (name !== "" && !(part === table && replaced.has(row))) out.add(name);
      });
    }
    return [...out];
  }
  private shownFor(row: number): number {
    const lead = this.number("lead", row);
    const shown = lead === 0 ? row : this.numbered(lead);
    return shown === -1 ? row : shown;
  }
  /** Every row that is the one shown at a row: that first. */
  allOf(row: number): number[] {
    const { table, added, replaced } = this.rows;
    const no = this.number("no", row);
    return [row, ...table.rowsLedBy(no).filter((at) => !replaced.has(at)), ...added.rowsLedBy(no).map((at) => at + table.rows)];
  }

  /** The list asked for. `question` names it, for the pages after. */
  find(question: unknown, ask: Ask): Found {
    const kept = foundBy(this.host);
    const key = JSON.stringify([this.kind, this.rows.key, question]);
    const had = kept.get(key);
    kept.delete(key);
    const found = had ?? this.look(ask);
    kept.set(key, found);
    if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
    return found;
  }

  private look(ask: Ask): Found {
    const { table, added } = this.rows;
    const base = table.rows;
    const best = ask.words ? this.searched(ask.words, false) : null;
    const within = [...[ask.of, ask.among].flatMap((ids) => (ids ? [new Set(this.shownByAll(ids))] : [])), ...(ask.named ?? []).map(({ words, first }) => this.searched(words, first))];
    const some = best || within.length > 0 ? [...(best ?? within[0]!).keys()].filter((row) => within.every((rows) => rows.has(row))) : null;
    const sort = ask.sort ?? "scenes";
    const up = ask.ascending === true;
    // The table has all of two orders at hand.
    const isInOrder = some === null && ((sort === "scenes" && !up) || (sort === "name" && up));
    const lifted = this.lifted();
    const isListed = (row: number): boolean => ask.of !== undefined || (this.number("lead", row) === 0 && (this.number("scenes", row) !== 0 || lifted.has(row)));
    const extra = some ? some.filter((row) => row >= base && isListed(row)) : [...lifted, ...Array.from({ length: added.rows }, (_, i) => base + i).filter((row) => !lifted.has(row) && isListed(row))];
    const rows = this.passing(ask, table, 0, some ? Uint32Array.from(some.filter((row) => row < base && isListed(row))) : this.without(sort === "scenes" && !up ? table.byScenes : table.byName, lifted));
    const others = [...this.passing(ask, table, 0, Uint32Array.from(extra.filter((row) => row < base))), ...Array.from(this.passing(ask, added, base, Uint32Array.from(extra.filter((row) => row >= base), (row) => row - base)), (at) => at + base)];
    const found = this.merged(isInOrder ? rows : this.sorted(rows, ask, best), others, this.valued(ask, best, lifted));
    if (sort === "name" && !up) found.reverse();
    const all = ask.first ? firstOf(found, ask.first.map((id) => this.shownBy(id))) : found;
    return { count: all.length, rows: (from, many) => Array.from(all.subarray(from, from + many)) };
  }

  /** Rows with no Scene that are shown for one that came since with one. */
  private lifted(): Set<number> {
    const { added } = this.rows;
    const out = new Set<number>();
    if (!added.has("lead")) return out;
    const [lead, scenes] = [added.column("lead"), added.column("scenes")];
    for (let row = 0; row < added.rows; row++) {
      const shown = lead[row] !== 0 && scenes[row] !== 0 ? this.numbered(lead[row]!) : -1;
      if (shown !== -1 && this.number("scenes", shown) === 0) out.add(shown);
    }
    return out;
  }

  /** The table's rows in one of its orders, less those there is a newer one of. */
  private without(rows: Uint32Array, lifted: ReadonlySet<number>): Uint32Array {
    const { replaced } = this.rows;
    if (replaced.size === 0 && lifted.size === 0) return rows.slice();
    const gone = new Uint8Array(this.rows.table.rows);
    for (const row of replaced) gone[row] = 1;
    return compacted(rows.slice(), (list) => {
      let n = 0;
      for (let i = 0; i < list.length; i++) if (gone[list[i]!] === 0) list[n++] = list[i]!;
      return n;
    });
  }

  /** Those of these rows of a table that pass every test, in the order given: a loop a test, each as short as can be, as Ether's engine takes half a microsecond a turn. */
  private passing(ask: Ask, of: Table, base: number, rows: Uint32Array): Uint32Array {
    let out = rows;
    const keep = (column: Column, passes: (value: number) => boolean) => {
      // Few values, or many rows of one: each is judged once.
      const judged = new Map<number, boolean>();
      out = compacted(out, (list) => {
        let n = 0;
        for (let i = 0; i < list.length; i++) {
          const row = list[i]!;
          const value = column[row]!;
          let is = judged.get(value);
          if (is === undefined) judged.set(value, (is = passes(value)));
          if (is) list[n++] = row;
        }
        return n;
      });
    };
    for (const [name, test] of Object.entries(ask.worded ?? {}) as [Worded, (word: string | null) => boolean][]) {
      const codes = of.column(name);
      const passes = Uint8Array.from([null, ...(of.head.words[name] ?? [])], (word) => Number(test(word)));
      out = compacted(out, (list) => {
        let n = 0;
        for (let i = 0; i < list.length; i++) if (passes[codes[list[i]!]!] === 1) list[n++] = list[i]!;
        return n;
      });
    }
    for (const name of ["scenes", "born", "career"] as const) if (ask.numbers?.[name]) keep(of.column(name), ask.numbers[name]!);
    if (ask.above) {
      const above = new Set(ask.above.flatMap((id) => { const row = this.shownBy(id); return row === -1 ? [] : this.allOf(row).map((r) => this.number("no", r)); }));
      keep(of.column("above"), (no) => above.has(no));
    }
    const { notOf, note } = ask;
    if (notOf) out = out.filter((at) => sourceOfId(of.idOf(at)) !== notOf);
    if (note) {
      const isWithout = note("");
      const noted = of.noted();
      out = out.filter((at) => (noted.has(at) ? note(this.named(base + at).note) : isWithout));
    }
    return out;
  }

  /** The table's rows in the order asked: each is one number, what it is sorted by and its place, and the numbers are sorted. By name they are in order of rows, whichever way is asked. */
  private sorted(rows: Uint32Array, ask: Ask, best: ReadonlyMap<number, number> | null): Uint32Array {
    const { table } = this.rows;
    const sort = ask.sort ?? "scenes";
    if (sort === "name") return rows.sort();
    const isRandom = sort === "random";
    const [up, seed] = [ask.ascending === true, (ask.seed ?? 0) >>> 0];
    const keys = new Float64Array(rows.length);
    const by = table.column(isRandom ? "no" : sort);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const value = by[row]!;
      keys[i] = (isRandom ? shuffled(value, seed) : up ? value || MOST : LEAST - value) * PLACES + row;
    }
    if (best && ask.sort === undefined) for (let i = 0; i < keys.length; i++) keys[i]! += (2 - best.get(rows[i]!)!) * LEAST * PLACES;
    keys.sort();
    for (let i = 0; i < rows.length; i++) rows[i] = keys[i]! % PLACES;
    return rows;
  }
  /** What a row is sorted by, the lowest first, as `sorted` has it: of a search with no sort, whole names, then beginnings, then parts. */
  private valued(ask: Ask, best: ReadonlyMap<number, number> | null, lifted: ReadonlySet<number>): (row: number) => number {
    const sort = ask.sort ?? "scenes";
    if (sort === "name") return () => 0;
    if (sort === "random") return (row) => shuffled(this.number("no", row), (ask.seed ?? 0) >>> 0);
    return (row) => {
      const value = this.number(sort, row) || (sort === "scenes" && lifted.has(row) ? 1 : 0);
      return (ask.ascending ? value || MOST : LEAST - value) + (best && ask.sort === undefined ? (2 - best.get(row)!) * LEAST : 0);
    };
  }
  /** Some rows put among the table's, which are in order: by what they are sorted by, then by name. */
  private merged(rows: Uint32Array, others: number[], valueOf: (row: number) => number): Uint32Array {
    if (others.length === 0) return rows;
    const keyed = others.map((row): [row: number, value: number, place: number] => [row, valueOf(row), this.placeOf(row)]);
    keyed.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
    const out = new Uint32Array(rows.length + others.length);
    let [from, to] = [0, 0];
    for (const [row, value, place] of keyed) {
      let [lo, hi] = [from, rows.length];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const its = valueOf(rows[mid]!);
        if (its < value || (its === value && rows[mid]! < place)) lo = mid + 1;
        else hi = mid;
      }
      out.set(rows.subarray(from, lo), to);
      to += lo - from;
      out[to++] = row;
      from = lo;
    }
    out.set(rows.subarray(from), to);
    return out;
  }
  /** A row's place among all by name: one that came since has the place of the table's row after it, less a half. */
  private placeOf(row: number): number {
    const { table, added } = this.rows;
    if (row < table.rows) return row;
    return table.rows === 0 ? row : table.placeOf(added.line(row - table.rows)) - 0.5;
  }

  /** The rows shown for those one of whose names has all these words: 2 for a whole name, 1 for one that begins so, 0 for a part. One Latin letter or digit is of names that begin with it. */
  private searched(text: string, firstName: boolean): Map<number, number> {
    const phrase = foldedWords(text).trim().replace(/\s+/g, " ");
    const words = phrase.split(" ");
    const longest = words.reduce((a, b) => (b.length > a.length ? b : a));
    const out = new Map<number, number>();
    if (longest === "") return out;
    const isLetter = /^[a-z0-9]$/.test(phrase);
    const { table, added, replaced } = this.rows;
    for (const [of, base] of [[table, 0], [added, table.rows]] as const) {
      if (of.rows === 0) continue;
      const { plain, wide } = of.searched;
      const lead = of.column("lead");
      const own = firstName ? of.column("own") : null;
      const tell = (row: number, line: string, isWide: boolean): void => {
        if (base === 0 && replaced.has(row)) return;
        // A row in `wide` has its line twice.
        const names = own ? line.split("\x03").map((half) => half.split(/[\x01\x02]/).slice(0, own[row] === 0 ? 1 : 2).join("\x01")).join("\x01") : line;
        const parts = "\x01" + (isWide || names.includes("\x02") ? names.replace(/[\x02\x03]/g, "\x01") : names) + "\x01";
        const begins = parts.includes("\x01" + phrase);
        if (!begins && (isLetter || (words.length === 1 ? !parts.includes(phrase) : !parts.split("\x01").some((name) => words.every((word) => name.includes(word)))))) return;
        const rank = !begins ? 0 : parts.includes("\x01" + phrase + "\x01") ? 2 : 1;
        const shown = lead[row] === 0 ? base + row : this.shownFor(base + row);
        if ((out.get(shown) ?? -1) < rank) out.set(shown, rank);
      };
      if (!isLetter) eachLine(plain, longest, (row, line) => tell(row, line, false));
      else {
        eachLine(plain, "\n" + phrase, (row, line) => tell(row, line, false), 1);
        eachLine(plain, "\x01" + phrase, (row, line) => tell(row, line, false));
        if (plain.text.startsWith(phrase)) tell(0, plain.text.slice(0, plain.start[1]! - 1), false);
      }
      eachLine(wide, longest, (row, line) => tell(row, line, true));
    }
    return out;
  }
}

/** Each line that has the text, with its row. `off`: the line is the one this much after the place the text is at. */
function eachLine({ text, start, rows }: Lines, wanted: string, tell: (row: number, line: string) => void, off = 0): void {
  const last = start.length - 2;
  let line = 0;
  for (let found = text.indexOf(wanted); found !== -1; found = text.indexOf(wanted, start[line]! - off)) {
    const at = found + off;
    // The line is near the one before, mostly: steps that double, then halve.
    let step = 1;
    while (line + step <= last && start[line + step]! <= at) {
      line += step;
      step *= 2;
    }
    for (; step >= 1; step = step >> 1) if (line + step <= last && start[line + step]! <= at) line += step;
    tell(rows ? rows[line]! : line, text.slice(start[line]!, start[line + 1]! - 1));
    line++;
    if (line > last) return;
  }
}

/** A number no nearer to the one it is made of than any other. */
function shuffled(no: number, seed: number): number {
  const x = Math.imul(no ^ seed, 0x9e3779b1);
  const y = Math.imul(x ^ (x >>> 15), 0x85ebca77);
  return (y ^ (y >>> 13)) >>> 0;
}
