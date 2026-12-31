// A list of Performers, Studios or Tags from the lists' table (`table.ts`) and what came since (`state.ts`): which rows are in it,
// in which order, and how many. No source is asked.
//
// **Every row that passes is found and put in order, for the first page as for the last,** so a count is exact and each page cut from one order. The table has
// its rows by name, by number of Scenes and by birth; for another sort each row that passes is one number, what it is sorted by and its place, and the numbers are
// sorted, natively. The rows beside the table are sorted by themselves and put among them. What a list found is kept in memory for its next page.
//
// **At random** nothing is sorted: a page's places are numbers that go through all there are in an order of their own (`placeAtRandom`).
//
// **A search** is for the parts of the names in any letters (`Table.searched`): one name of a row must have every word. With no sort asked, whole
// names come first, then those that begin with the words, then the rest, each by number of Scenes. One Latin letter or digit is for the names shown
// that begin with it, a stretch of the rows (`Table.stretch`).

import { isBarredTag } from "../catalogue/adults-only.ts";
import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { CatalogueSourceName } from "../catalogue/source.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { ownNames } from "./facts.ts";
import type { Rows } from "./state.ts";
import { foldedWords, SHAPE_OF, type Column, type ColumnName, type Lines, type Table, type Worded } from "./table.ts";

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
  /** Not those that these sources alone have: they are asked no more. */
  notOnlyOf?: readonly CatalogueSourceName[];
  /** Not these, by `no`: a page found them to have no Scene listed. */
  but?: readonly number[];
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

/** Those of some rows that pass. */
function passed(rows: Uint32Array, test: (row: number) => boolean): Uint32Array {
  const out = new Uint32Array(rows.length);
  let n = 0;
  for (let i = 0; i < rows.length; i++) if (test(rows[i]!)) out[n++] = rows[i]!;
  return out.subarray(0, n);
}
/** Those of some rows not marked. */
function unmarked(rows: Uint32Array, marks: Uint8Array | null): Uint32Array {
  if (!marks) return rows;
  const out = new Uint32Array(rows.length);
  let n = 0;
  for (let i = 0; i < rows.length; i++) n += 1 - marks[(out[n] = rows[i]!)]!;
  return out.subarray(0, n);
}
/** A list with these at its start, in their order, those it has. */
function firstOf(rows: Uint32Array, first: number[]): Uint32Array {
  const wanted = new Set(first);
  const has = new Set<number>();
  const rest = passed(rows, (row) => {
    if (!wanted.has(row)) return true;
    has.add(row);
    return false;
  });
  const out = new Uint32Array(rows.length);
  out.set([...wanted].filter((row) => has.has(row)));
  out.set(rest, has.size);
  return out;
}

type Stretch = ReturnType<Table["stretch"]>;
/** Rows to be put among the table's, in order of name, and the place of each. */
interface Others {
  rows: Uint32Array;
  places: Uint32Array;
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
  /** Whether it came, or is anew, since the table was made. */
  isSince(row: number): boolean {
    return row >= this.rows.table.rows;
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
  /** What its source calls it, its other names there, and which of them is its name in Latin letters (`facts.ts`). */
  ownNames(row: number): ReturnType<typeof ownNames> {
    const { name, also } = this.named(row);
    return ownNames({ id: this.idOf(row), name, also, values: { own: this.number("own", row) } });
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
        if (name !== "" && !(this.kind === "tag" && isBarredTag(name)) && !(part === table && replaced.has(row))) out.add(name);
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
    const within = [...[ask.of, ask.among].flatMap((ids) => (ids ? [new Set(this.shownByAll(ids))] : [])), ...(ask.named ?? []).map(({ words, first }) => this.searched(words, first))];
    // Tens of thousands begin with a letter: those are gone through where they are.
    const stretches = within.length === 0 ? this.stretches(ask.words) : null;
    const best = ask.words && !stretches ? this.searched(ask.words, false) : null;
    const some = best || within.length > 0 ? [...(best ?? within[0]!).keys()].filter((row) => within.every((rows) => rows.has(row))) : null;
    const sort = ask.sort ?? "scenes";
    const up = ask.ascending === true;
    const lifted = this.lifted();
    const isListed = (row: number): boolean => ask.of !== undefined || (this.number("lead", row) === 0 && (this.number("scenes", row) !== 0 || lifted.has(row)) && !this.isUnnamed(row));
    // At random they are passed over as a page is cut, or all others would move.
    const [marks, newer] = this.leftOut(ask.notOnlyOf ?? [], sort === "random" ? [] : (ask.but ?? []));

    // The table has all of three orders at hand.
    const isInOrder = some === null && !stretches && ((sort === "scenes" && !up) || sort === "name" || sort === "born");
    const all = some ? Uint32Array.from(some.filter((row) => row < base && !lifted.has(row) && isListed(row))) : stretches ? this.listedIn(table, stretches[0]) : sort === "scenes" && !up ? table.byScenes : sort === "born" ? table.byBirth(up) : table.byName;
    const rows = this.passing(ask, table, 0, unmarked(all, marks));
    const among = some && new Set(some);
    const shown = Uint32Array.from([...lifted].filter((row) => row < base && (among ? among.has(row) : !stretches || (row >= stretches[0].from && row < stretches[0].to)))).sort();
    const beside = among ? Uint32Array.from([...among].flatMap((row) => (row >= base && isListed(row) ? [row - base] : []))).sort() : this.listedIn(added, stretches?.[1], lifted);
    const others = this.byPlace(this.passing(ask, table, 0, unmarked(shown, marks)), this.passing(ask, added, base, unmarked(beside, newer)));
    if (sort === "random") return this.atRandom(rows, others, ask);

    const valueOf = this.valued(ask, best, lifted, stretches);
    const found = this.merged(isInOrder ? rows : this.sorted(rows, valueOf), others, valueOf);
    // Those the table has at hand are no list's own.
    if (sort === "name" && !up) return this.listOf(found.slice().reverse(), ask);
    return this.listOf(found, ask);
  }
  /** The rows of a table that are listed, or of a stretch of it: there may be tens of thousands. */
  private listedIn(of: Table, { from, to }: { from: number; to: number } = { from: 0, to: of.rows }, lifted?: ReadonlySet<number>): Uint32Array {
    const [lead, scenes, start, base] = [of.column("lead"), of.column("scenes"), of.start, this.rows.table.rows];
    const out = new Uint32Array(to - from);
    let n = 0;
    for (let at = from; at < to; at++) {
      if (lead[at] !== 0 || (scenes[at] === 0 && !lifted?.has(base + at))) continue;
      if (start[at + 1]! - start[at]! === 1 && of.isUnnamed(at)) continue;
      out[n++] = at;
    }
    return out.subarray(0, n);
  }
  /** The rows of the table, and of those that came since, whose names begin with what is searched for, where that is one Latin letter or digit. */
  private stretches(text = ""): [Stretch, Stretch] | null {
    const letter = foldedWords(text).trim();
    return /^[a-z0-9]$/.test(letter) ? [this.rows.table.stretch(letter), this.rows.added.stretch(letter)] : null;
  }
  private listOf(found: Uint32Array, { first }: Ask): Found {
    const all = first ? firstOf(found, first.map((id) => this.shownBy(id))) : found;
    return { count: all.length, rows: (from, many) => Array.from(all.subarray(from, from + many)) };
  }
  private isUnnamed(row: number): boolean {
    const [table, at] = this.at(row);
    return table.isUnnamed(at);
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

  /** Which rows of the table, and of those that came since, are in no list, a barred Tag among them (`adults-only.ts`): each table's marked, null for none. `sources`: whom they alone have is in none. */
  private leftOut(sources: readonly CatalogueSourceName[], but: readonly number[]): [Uint8Array | null, Uint8Array | null] {
    const { table, added, replaced } = this.rows;
    const marks: [Uint8Array, Uint8Array] = [new Uint8Array(table.rows), new Uint8Array(added.rows)];
    const mark = (row: number, as: 0 | 1): void => void (row < table.rows ? (marks[0][row] = as) : (marks[1][row - table.rows] = as));
    // Tags and Studios known by their names any source's Scenes may have.
    const isOff = sources.length > 0 && this.kind !== "tag";
    if (isOff) {
      const shapes = Uint8Array.from({ length: 256 }, (_, shape) => Number(sources.some((source) => SHAPE_OF[source] === shape)));
      const others: number[] = [];
      [table, added].forEach((part, i) => {
        const [shape, lead, its] = [part.column("shape"), part.column("lead"), marks[i as 0 | 1]];
        for (let row = 0; row < its.length; row++) {
          const is = shapes[shape[row]!]!;
          its[row] = is;
          if (is === 0 && lead[row] !== 0) others.push(lead[row]!);
        }
      });
      table.numbered();
      added.numbered();
      for (const no of others) mark(this.numbered(no), 0);
    }
    for (const row of replaced) mark(row, 1);
    if (but.length > 100) table.numbered();
    for (const no of but) {
      const row = this.numbered(no);
      if (row !== -1) mark(row, 1);
    }
    const barred = this.kind === "tag" ? [table, added].map((part) => part.rowsBarred()) : [[], []];
    barred.forEach((rows, i) => rows.forEach((row) => (marks[i as 0 | 1][row] = 1)));
    const isAny = isOff || but.length > 0;
    return [isAny || replaced.size > 0 || barred[0]!.length > 0 ? marks[0] : null, isAny || barred[1]!.length > 0 ? marks[1] : null];
  }

  /** Those of these rows of a table that pass every test, in the order given: a loop a test, each as short as can be, as Ether's engine takes half a microsecond a turn. */
  private passing(ask: Ask, of: Table, base: number, rows: Uint32Array): Uint32Array {
    let out = rows;
    const keep = (column: Column, passes: (value: number) => boolean) => {
      // Few values, or many rows of one: each is judged once.
      const judged = new Map<number, boolean>();
      out = passed(out, (row) => {
        const value = column[row]!;
        let is = judged.get(value);
        if (is === undefined) judged.set(value, (is = passes(value)));
        return is;
      });
    };
    for (const [name, test] of Object.entries(ask.worded ?? {}) as [Worded, (word: string | null) => boolean][]) {
      const codes = of.column(name);
      const passes = Uint8Array.from([null, ...(of.head.words[name] ?? [])], (word) => Number(test(word)));
      if (passes.every((is) => is === 1)) continue;
      const list = new Uint32Array(out.length);
      let n = 0;
      // Each is put down, and the next over it unless it passes.
      for (let i = 0, { length } = out; i < length; i++) n += passes[codes[(list[n] = out[i]!)]!]!;
      out = list.subarray(0, n);
    }
    for (const name of ["scenes", "born", "career"] as const) if (ask.numbers?.[name]) keep(of.column(name), ask.numbers[name]!);
    if (ask.above) {
      const above = new Set(ask.above.flatMap((id) => { const row = this.shownBy(id); return row === -1 ? [] : this.allOf(row).map((r) => this.number("no", r)); }));
      keep(of.column("above"), (no) => above.has(no));
    }
    const { notOf, note } = ask;
    if (notOf) out = passed(out, (at) => sourceOfId(of.idOf(at)) !== notOf);
    if (note) {
      const isWithout = note("");
      const noted = of.noted();
      out = passed(out, (at) => (noted.has(at) ? note(this.named(base + at).note) : isWithout));
    }
    return out;
  }

  /** The table's rows, in order of name, in the order asked: each is one number, what it is sorted by and its place, and the numbers are sorted. */
  private sorted(rows: Uint32Array, valueOf: (row: number) => number): Uint32Array {
    const [keys, unknown] = [new Float64Array(rows.length), new Uint32Array(rows.length)];
    let [n, u] = [0, 0];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const value = valueOf(row);
      if (value === MOST) unknown[u++] = row;
      else keys[n++] = value * PLACES + row;
    }
    const out = new Uint32Array(rows.length);
    keys.subarray(0, n).sort();
    for (let i = 0; i < n; i++) out[i] = keys[i]! % PLACES;
    out.set(unknown.subarray(0, u).sort(), n);
    return out;
  }
  /** What a row is sorted by, the lowest first, `MOST` where it is not known: of a search with no sort, whole names, then beginnings, then parts. */
  private valued(ask: Ask, best: ReadonlyMap<number, number> | null, lifted: ReadonlySet<number>, stretches: [Stretch, Stretch] | null): (row: number) => number {
    const sort = ask.sort ?? "scenes";
    if (sort === "name" || sort === "random") return () => 0;
    const { table, added } = this.rows;
    const base = table.rows;
    const [mine, newer] = [table.column(sort), added.column(sort)];
    const up = ask.ascending === true;
    const plain = (row: number): number => {
      const value = (row < base ? mine[row] : newer[row - base]) || (sort === "scenes" && lifted.has(row) ? 1 : 0);
      return value === 0 ? MOST : up ? value : LEAST - value;
    };
    if (stretches && ask.sort === undefined) {
      const [{ whole }, { whole: newerWhole }] = stretches;
      return (row) => LEAST - ((row < base ? mine[row]! : newer[row - base]!) || 1) + ((row < base ? row < whole : row - base < newerWhole) ? 0 : LEAST);
    }
    return best && ask.sort === undefined ? (row) => (this.number("scenes", row) === 0 && !lifted.has(row) ? LEAST : LEAST - Math.max(1, this.number("scenes", row))) + (2 - best.get(row)!) * LEAST : plain;
  }
  /** Rows of the table (`shown`) and those that came since, each in order of name, as one in that order: with twice its place, and one more for the table's, as those since come before the row they have the place of. */
  private byPlace(shown: Uint32Array, since: Uint32Array): Others {
    const { table, added } = this.rows;
    const place = since.length > 0 ? added.column("place") : [];
    const [rows, places] = [new Uint32Array(shown.length + since.length), new Uint32Array(shown.length + since.length)];
    let s = 0;
    for (let i = 0; i < since.length; i++) {
      const its = 2 * place[since[i]!]!;
      for (; s < shown.length && 2 * shown[s]! + 1 < its; s++) [rows[s + i], places[s + i]] = [shown[s]!, 2 * shown[s]! + 1];
      rows[s + i] = since[i]! + table.rows;
      places[s + i] = its;
    }
    for (; s < shown.length; s++) [rows[s + since.length], places[s + since.length]] = [shown[s]!, 2 * shown[s]! + 1];
    return { rows, places };
  }
  /** Some rows put among the table's, which are in the order asked: by what they are sorted by, then by name. */
  private merged(rows: Uint32Array, others: Others, valueOf: (row: number) => number): Uint32Array {
    const { length } = others.rows;
    if (length === 0) return rows;
    const keys = new Float64Array(length);
    for (let i = 0; i < length; i++) keys[i] = valueOf(others.rows[i]!) * PLACES + i;
    keys.sort();
    const out = new Uint32Array(rows.length + length);
    let [from, to] = [0, 0];
    for (let k = 0; k < length; k++) {
      const i = keys[k]! % PLACES;
      // Before it come the rows of less than this, or of as much and an earlier place.
      const [value, place] = [Math.floor(keys[k]! / PLACES), others.places[i]!];
      // It is near the one before, mostly, where there are many: steps that double, then halve.
      let [lo, hi, step] = [from, rows.length, 1];
      while (lo < hi) {
        const mid = step > 0 ? Math.min(hi - 1, from + step - 1) : (lo + hi) >> 1;
        const row = rows[mid]!;
        const its = valueOf(row);
        if (its < value || (its === value && 2 * row + 1 < place)) {
          lo = mid + 1;
          step *= 2;
        } else {
          hi = mid;
          step = 0;
        }
      }
      if (lo - from === 1) out[to++] = rows[from]!;
      else if (lo > from) {
        out.set(rows.subarray(from, lo), to);
        to += lo - from;
      }
      out[to++] = others.rows[i]!;
      from = lo;
    }
    out.set(rows.subarray(from), to);
    return out;
  }
  /** These in an order of no kind, the same for the same number. */
  private atRandom(rows: Uint32Array, others: Others, ask: Ask): Found {
    const all = new Uint32Array(rows.length + others.rows.length);
    all.set(rows);
    all.set(others.rows, rows.length);
    const but = new Set((ask.but ?? []).map((no) => this.numbered(no)));
    const at = (i: number) => all[placeAtRandom(i, all.length, (ask.seed ?? 0) >>> 0)]!;
    const cut = (from: number, many: number): number[] => {
      if (but.size === 0) return Array.from({ length: Math.max(0, Math.min(many, all.length - from)) }, (_, i) => at(from + i));
      const out: number[] = [];
      for (let [i, passed] = [0, 0]; i < all.length && out.length < many; i++) {
        const row = at(i);
        if (!but.has(row) && passed++ >= from) out.push(row);
      }
      return out;
    };
    const count = all.length - all.reduce((n, row) => n + Number(but.has(row)), 0);
    return ask.first ? this.listOf(Uint32Array.from(cut(0, count)), ask) : { count, rows: cut };
  }

  /** The rows shown for those one of whose names has all these words: 2 for a whole name, 1 for one that begins so, 0 for a part. One Latin letter or digit: for the names shown that begin with it. */
  private searched(text: string, firstName: boolean): Map<number, number> {
    const phrase = foldedWords(text).trim().replace(/\s+/g, " ");
    const words = phrase.split(" ");
    const longest = words.reduce((a, b) => (b.length > a.length ? b : a));
    const out = new Map<number, number>();
    if (longest === "") return out;
    const { table, added, replaced } = this.rows;
    const stretches = this.stretches(phrase);
    if (stretches) {
      for (const [{ from, to, whole }, of, base] of [[stretches[0], table, 0], [stretches[1], added, table.rows]] as const) {
        const lead = of.column("lead");
        for (let row = from; row < to; row++) if (lead[row] === 0 && !(base === 0 && replaced.has(row))) out.set(base + row, row < whole ? 2 : 1);
      }
      return out;
    }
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
        if (!begins && (words.length === 1 ? !parts.includes(phrase) : !parts.split("\x01").some((name) => words.every((word) => name.includes(word))))) return;
        const rank = !begins ? 0 : parts.includes("\x01" + phrase + "\x01") ? 2 : 1;
        const shown = lead[row] === 0 ? base + row : this.shownFor(base + row);
        if ((out.get(shown) ?? -1) < rank) out.set(shown, rank);
      };
      eachLine(plain, longest, (row, line) => tell(row, line, false));
      eachLine(wide, longest, (row, line) => tell(row, line, true));
    }
    return out;
  }
}

/** Each line that has the text, with its row. */
function eachLine({ text, start, rows }: Lines, wanted: string, tell: (row: number, line: string) => void): void {
  const last = start.length - 2;
  let line = 0;
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, start[line]!)) {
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

/** The `i`-th of so many places in an order of no kind: each place once. Numbers of as few bits as there are places are mixed among themselves, again where one is past the last. */
function placeAtRandom(i: number, many: number, seed: number): number {
  const bits = Math.max(2, 32 - Math.clz32(many - 1));
  const [mask, half] = [2 ** bits - 1, bits >> 1];
  let x = i;
  do {
    // Each is undone by another, so no two numbers become one.
    for (const by of MIXED_BY) {
      x = (Math.imul(x, by) + seed) & mask;
      x ^= x >>> half;
    }
  } while (x >= many);
  return x;
}
const MIXED_BY = [0x9e3779b1, 0x85ebca77, 0xc2b2ae3d];
