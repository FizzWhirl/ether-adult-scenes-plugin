// One state of the Scene index: the parts it has, and what the later of them say of the rows of the
// others. Each change makes a part or takes some out, and is a revision of the one record that lists
// them; a part taken out stays in it for a while, so an earlier revision can still be read.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { keptAnswers } from "./kept.ts";
import { bySide, type HeadRef, type KeySide } from "./part-format.ts";
import { lowerBound } from "./in-order.ts";
import { inKeyOrder, Part } from "./part.ts";
import { ALL, both, countBits, has, isList, listed, NONE, setBits, union, wordsFor, type Counted, type Rows } from "./rows.ts";
import { tagWords, type TagWords } from "./tag-words.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { SoughtWord } from "../browse/browse-match.ts";
import { codeOf, piecesOf } from "./cut-words.ts";
import type { IndexSource } from "./scene-index.ts";
import { BARRED_TAG_TERMS, HELD_TERM, TWIN, TWIN_HELD, TWIN_JAVSTASH, TWIN_UNDER_AGE, type Term } from "./terms.ts";

/** A part as the list of parts names it. */
export interface PartEntry {
  /** Its number, which what later parts say of its rows names; none is used twice. */
  p: number;
  source: IndexSource;
  n: number;
  head: HeadRef;
  bytes: number;
  /** How many rows of others it says something of. */
  says: number;
  /** The revision it came with. */
  from: number;
}
/** A part no longer in the index: the revision it left with, and until when (ms) earlier ones are read. */
export interface LeftEntry extends PartEntry {
  to: number;
  until: number;
}
/** The list of parts, as one revision has it. */
export interface PartList {
  rev: number;
  /** The number the next part gets. */
  next: number;
  parts: PartEntry[];
  left: LeftEntry[];
  /** The earliest revision whose parts are all still there. */
  floor: number;
}

/** The parts of a revision; null when some are deleted, or may be from now on. */
export function partsAt(list: PartList, rev: number): PartEntry[] | null {
  if (!(rev >= list.floor && rev <= list.rev)) return null;
  const left = list.left.filter((p) => p.from <= rev && p.to > rev);
  if (left.some((p) => p.until <= Date.now())) return null;
  return [...list.parts.filter((p) => p.from <= rev), ...left].sort((a, b) => a.p - b.p);
}

/** Later marks of a part's rows: the rows, in order, and those that have a term now. */
class Marked {
  readonly rows: Uint16Array;
  readonly byTerm: ReadonlyMap<Term, Rows>;
  /** Which parts say so. */
  readonly key: string;
  /** Of each row, which of `sets` it has. */
  private readonly set: Uint16Array;
  private readonly sets: Term[][];
  constructor(host: Host, { p, n }: PartEntry, by: PartEntry[], key: string) {
    this.key = key;
    const said = by.map((e) => {
      const part = readPart(host, e);
      return { ...part.marksSaid.get(p)!, sets: part.head.changedSets };
    });
    if (said.length === 1) [this.rows, this.set, this.sets] = [said[0]!.rows, said[0]!.set, said[0]!.sets];
    else {
      this.sets = said.flatMap((s) => s.sets);
      const [when, last] = [new Uint32Array(n), new Uint16Array(n)];
      const all = new Uint16Array(said.reduce((sum, s) => sum + s.rows.length, 0));
      let [filled, first] = [0, 0];
      for (const { rows, at, set, sets } of said) {
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]!;
          if (when[row] === 0) all[filled++] = row;
          // The newest marks of a row are those it has.
          if (at[i]! < when[row]!) continue;
          when[row] = at[i]!;
          last[row] = first + set[i]!;
        }
        first += sets.length;
      }
      this.rows = all.slice(0, filled).sort();
      this.set = this.rows.map((row) => last[row]!);
    }
    const bySet = this.sets.map((): number[] => []);
    for (let i = 0; i < this.rows.length; i++) bySet[this.set[i]!]!.push(this.rows[i]!);
    const byTerm = new Map<Term, Rows[]>();
    bySet.forEach((rows, k) => {
      if (rows.length === 0) return;
      const own = Uint16Array.from(rows);
      for (const term of this.sets[k]!) byTerm.set(term, [...(byTerm.get(term) ?? []), own]);
    });
    this.byTerm = new Map([...byTerm].map(([term, sets]) => [term, union(sets, n)]));
  }
  /** The marks a row has by it; undefined when it says nothing of the row. */
  of(row: number): Term[] | undefined {
    const at = lowerBound(this.rows, row);
    return this.rows[at] === row ? this.sets[this.set[at]!] : undefined;
  }
  byRow(): Map<number, Term[]> {
    return new Map(Array.from(this.rows, (row, i) => [row, this.sets[this.set[i]!]!]));
  }
}
interface Gone {
  /** The parts that say so, in order. */
  by: PartEntry[];
  bits: Uint32Array;
}

const partsRead = instanceMemory(() => new Map<string, Part>());
const goneRead = instanceMemory(() => new Map<string, Gone>());
const markedRead = instanceMemory(() => new Map<string, Marked>());
const placesRead = instanceMemory(() => new Map<string, { head: string; row: number }>());
const PLACES_KEPT = 40_000;

type Place = readonly [i: number, row: number];
type Finds<K> = (keys: K[]) => (part: Part, found: (key: K, row: number) => void) => void;
/**
 * Where the rows with some key are that are not gone: looked for once in a state. What the state before was asked too is looked for
 * only in the parts that came since: a change is worked out again when another came first, in the writer's turn.
 */
class Looked<K> {
  private readonly known = new Map<K, readonly Place[]>();
  private readonly state: IndexState;
  private readonly finds: Finds<K>;
  private before?: Looked<K>;
  constructor(state: IndexState, finds: Finds<K>, before?: Looked<K>) {
    this.state = state;
    this.finds = finds;
    this.before = before;
    // One state back, no further: each would keep all before it in memory.
    if (before) before.before = undefined;
  }
  look(asked: Iterable<K>): ReadonlyMap<K, readonly Place[]> {
    const { known, state, before } = this;
    if (known.size > PLACES_KEPT) known.clear();
    const [anew, further]: [K[], K[]] = [[], []];
    try {
      for (const key of new Set(asked)) {
        if (known.has(key)) continue;
        const had = before?.known.get(key);
        (had ? further : anew).push(key);
        known.set(key, (had ?? []).flatMap(([i, row]): Place[] => {
          const now = state.indexOf(before!.state.entries[i]!.p);
          return now === undefined || state.isGone(now, row) ? [] : [[now, row]];
        }));
      }
      this.search(anew, () => true);
      this.search(further, (p) => before!.state.indexOf(p) === undefined);
    } catch (caught) {
      // Found in some of the parts: a key kept so would be one that no other part has.
      for (const key of [...anew, ...further]) known.delete(key);
      throw caught;
    }
    return known;
  }
  private search(keys: K[], inPart: (p: number) => boolean): void {
    if (keys.length === 0) return;
    const find = this.finds(keys);
    this.state.entries.forEach(({ p }, i) => {
      if (inPart(p)) find(this.state.parts[i]!, (key, row) => this.state.isGone(i, row) || this.known.set(key, [...this.known.get(key)!, [i, row]]));
    });
  }
}
const byIds: Finds<string> = (asked) => {
  const { ids, keys } = inKeyOrder(asked);
  return (part, found) => part.findIds(ids, keys, (at, row) => found(ids[at]!, row));
};
const byTwins = (side: KeySide): Finds<number> => (asked) => {
  const keys = asked.sort((a, b) => a - b);
  const hashes = Uint32Array.from(keys, (key) => Math.floor(key / 65_536));
  return (part, found) => part.findTwins(side, keys, hashes, (at, row) => found(keys[at]!, row));
};

export function readPart(host: Host, entry: PartEntry): Part {
  const parts = partsRead(host);
  let part = parts.get(entry.head[0]);
  if (!part) parts.set(entry.head[0], (part = new Part(host, entry.head)));
  return part;
}
/** Forget what is held in memory of parts that are in no state any more. */
export function forgetParts(host: Host, list: PartList): void {
  const known = new Set([...list.parts, ...list.left].map((p) => p.head[0]));
  for (const memory of [partsRead(host), goneRead(host), markedRead(host)]) for (const key of memory.keys()) if (!known.has(key)) memory.delete(key);
}

/** The sources of which only the Scenes held in Ether are listed (`IndexAsk.heldOnly`). */
export type HeldOnly = readonly IndexSource[];
/** Answers a state remembers besides what is kept by part: some for each of its parts, and some for each question. */
const MOST_WORKED = 2_000;

export class IndexState {
  readonly rev: number;
  readonly entries: PartEntry[];
  readonly parts: Part[];
  /** The rows of all of them, those gone too. */
  readonly size: number;
  private readonly host: Host;
  private readonly says = new Map<number, PartEntry[]>();
  private readonly marks = new Map<number, Marked | null>();
  private readonly gones: (Gone | null | undefined)[] = [];

  /** `before`: a state this one follows, for what it was asked. */
  constructor(host: Host, rev: number, entries: PartEntry[], before?: IndexState) {
    this.host = host;
    this.rev = rev;
    this.entries = entries;
    this.parts = entries.map((e) => readPart(host, e));
    this.size = entries.reduce((n, e) => n + e.n, 0);
    entries.forEach((entry, i) => {
      if (entry.says === 0) return;
      const { gone, marked } = this.parts[i]!.head;
      for (const [part] of gone) this.saidOf(this.says, part, entry);
      for (const [part] of marked) this.saidOf(this.markedBy, part, entry);
    });
    this.byNumber = new Map(entries.map((e, i) => [e.p, i]));
    this.ids = new Looked(this, byIds, before?.ids);
    this.twins = bySide((side) => new Looked(this, byTwins(side), before?.twins[side]));
  }
  private readonly byNumber: ReadonlyMap<number, number>;
  /** The place of the part of this number; undefined when the state has none. */
  indexOf(p: number): number | undefined {
    return this.byNumber.get(p);
  }
  private readonly markedBy = new Map<number, PartEntry[]>();
  private saidOf(map: Map<number, PartEntry[]>, part: number, by: PartEntry): void {
    const have = map.get(part);
    if (have) have.push(by);
    else map.set(part, [by]);
  }

  /** The rows of a part that are gone; null when none is. */
  gone(i: number): Gone | null {
    const known = this.gones[i];
    if (known !== undefined) return known;
    const entry = this.entries[i]!;
    const by = this.says.get(entry.p);
    if (!by) return (this.gones[i] = null);
    // Mostly one part more says so than when it was last looked at.
    const memory = goneRead(this.host);
    const before = memory.get(entry.head[0]);
    const goesOn = before && before.by.length <= by.length && before.by.every((e, at) => e.p === by[at]!.p);
    if (goesOn && before.by.length === by.length) return (this.gones[i] = before);
    const bits = goesOn ? before.bits.slice() : new Uint32Array(wordsFor(entry.n));
    for (const e of goesOn ? by.slice(before.by.length) : by) setBits(bits, readPart(this.host, e).changes.gone.get(entry.p)!);
    const gone = { by, bits };
    memory.set(entry.head[0], gone);
    return (this.gones[i] = gone);
  }
  goneCount(i: number): number {
    const gone = this.gone(i);
    return gone ? countBits(gone.bits) : 0;
  }
  isGone(i: number, row: number): boolean {
    const gone = this.gone(i);
    return gone !== null && ((gone.bits[row >>> 5]! >>> (row & 31)) & 1) === 1;
  }
  /** The rows of a part no list has, whatever it asks: those gone, and those of a title with a Performer under 18 or a barred Tag (`catalogue/adults-only.ts`), a Local Scene of one among them. */
  absent(i: number): Rows {
    return this.once(`absent/${i}`, () => union([this.gone(i)?.bits ?? NONE, this.parts[i]!.underAge(), this.withMark(i, TWIN_UNDER_AGE), this.localLeftOut(i)], this.entries[i]!.n));
  }
  /** The product codes, as a part has them, of JAVStash's titles left out so. */
  private codesLeftOut(): ReadonlySet<number> {
    return this.once("codesLeftOut", () => new Set(this.parts.flatMap((part, i) => {
      if (!part.hasKeys("javstashCodes")) return [];
      const own = [...part.underAgeByKey("javstashCodes")].flatMap(([key, rows]) => (rows.some((row) => !this.isGone(i, row)) ? [key] : []));
      const { rows, count } = both([this.withMark(i, TWIN_UNDER_AGE)], [this.gone(i)?.bits ?? NONE], part.n);
      return [...own, ...[...part.twinKeysOf("javstashCodes", listed(rows, count, part.n)).values()].flat()];
    })));
  }
  /** The rows of a part of Local Scenes whose file is named by one of those codes (`twins.ts`), in order. */
  localLeftOut(i: number): Uint16Array {
    return this.once(`localLeftOut/${i}`, () => {
      const part = this.parts[i]!;
      if (!part.hasKeys("localCodes")) return NONE;
      const codes = this.codesLeftOut();
      if (codes.size === 0) return NONE;
      const { hashes, rows } = part.twins("localCodes");
      return Uint16Array.from(new Set(rows.filter((_, at) => codes.has(hashes[at]! * 65_536)))).sort();
    });
  }
  /** The rows with a barred Tag (`catalogue/adults-only.ts`), by id. */
  taggedOut(): [id: string, i: number, row: number][] {
    return this.parts.flatMap((part, i) => {
      const { n } = this.entries[i]!;
      const { rows, count } = both([union([...part.terms.rowsOf([...BARRED_TAG_TERMS]).values()], n)], [this.gone(i)?.bits ?? NONE], n);
      return [...listed(rows, count, n)].map((row): [string, number, number] => [part.id(row), i, row]);
    });
  }
  /** The ids of the rows left out for a Performer's age whose Scenes Ether holds, Local Scenes apart: those stay there, hidden. */
  heldLeftOut(): string[] {
    return this.once("heldLeftOut", () => this.parts.flatMap((part, i) => {
      const { n } = this.entries[i]!;
      const { rows, count } = both([union([part.underAge(), this.withMark(i, TWIN_UNDER_AGE)], n), this.term(i, HELD_TERM)], [this.gone(i)?.bits ?? NONE], n);
      // A Local Scene's own Tag leaves it out too.
      return [...listed(rows, count, n)].map((row) => part.id(row)).filter((id) => sourceOfId(id) !== "local");
    }));
  }
  /** Whether a row says itself that a Performer in it was under 18, or has a barred Tag. */
  isUnderAge(i: number, row: number): boolean {
    return has(this.parts[i]!.underAge(), row);
  }
  /** The rows of a part listed as another of their title (`twins.ts`). Of the sources in `heldOnly` only a row held in Ether stands for others. */
  hidden(i: number, heldOnly: HeldOnly = []): Rows {
    const whose = [heldOnly.includes("stashdb") ? TWIN_HELD : TWIN, heldOnly.includes("javstash") ? TWIN_HELD : TWIN_JAVSTASH];
    return this.once(`hidden/${whose}/${i}`, () => union([...new Set(whose)].map((term) => this.withMark(i, term)), this.entries[i]!.n));
  }
  /** Both. */
  unlisted(i: number, heldOnly: HeldOnly = []): Rows {
    return this.once(`unlisted/${heldOnly.includes("stashdb")}/${heldOnly.includes("javstash")}/${i}`, () => union([this.absent(i), this.hidden(i, heldOnly)], this.entries[i]!.n));
  }
  private readonly worked = new Map<string, unknown>();
  /** What `make` gives of this state, worked out once. */
  once<T>(name: string, make: () => T): T {
    if (this.worked.has(name)) return this.worked.get(name) as T;
    const made = make();
    if (this.worked.size > MOST_WORKED) this.worked.clear();
    this.worked.set(name, made);
    return made;
  }
  /** The marks later parts gave a part's rows; null when none has any. */
  marked(i: number): Marked | null {
    const known = this.marks.get(i);
    if (known !== undefined) return known;
    const entry = this.entries[i]!;
    const by = this.markedBy.get(entry.p);
    let marked: Marked | null = null;
    if (by) {
      // Mostly as the state before had it.
      const memory = markedRead(this.host);
      const key = by.map((e) => e.p).join(".");
      marked = memory.get(entry.head[0]) ?? null;
      if (marked?.key !== key) memory.set(entry.head[0], (marked = new Marked(this.host, entry, by, key)));
    }
    this.marks.set(i, marked);
    return marked;
  }

  /** Names what the later parts say of a part's rows: while it is the same, so is every answer the part gives. */
  said(i: number): string {
    return `${(this.gone(i)?.by ?? []).map((e) => e.p).join(".")}/${this.marked(i)?.key ?? ""}/${this.localLeftOut(i).join(".")}`;
  }
  private readonly shows: Counted[] = [];
  /** The rows of a part that a list with no filter has. */
  shown(i: number): Counted {
    return (this.shows[i] ??= both([], [this.unlisted(i)], this.entries[i]!.n));
  }

  private tagsRead: TagWords | null = null;
  private readonly found = new Map<string, [word: string, tags: Term[]][]>();
  /** Every Tag of the state by the words of its name, and any others this instance has seen. */
  tags(): TagWords {
    if (this.tagsRead) return this.tagsRead;
    const all = tagWords(this.host);
    this.entries.forEach(({ head: [blob] }, i) => {
      if (all.parts.has(blob)) return;
      all.add(this.parts[i]!.names("tags"));
      all.parts.add(blob);
    });
    return (this.tagsRead = all);
  }
  /** The rows of a part with a word, or with one that starts so: in the title, and anywhere. */
  word(i: number, sought: SoughtWord): { inTitle: Rows; anywhere: Rows } {
    const part = this.parts[i]!;
    const memory = keptAnswers(this.host);
    const key = `${this.entries[i]!.head[0]}/${sought.starts ? "starts" : "word"}/${sought.word}`;
    const known = [memory.get(`${key}/title`), memory.get(key)];
    // Tags that came since have no row in this part.
    if (known[0] && known[1]) return { inTitle: known[0].rows, anywhere: known[1].rows };
    const own = (rows: Rows): Counted => ({ rows: rows !== ALL && rows.byteLength < rows.buffer.byteLength ? rows.slice() : rows, count: 0 });
    const answer = this.asPieces(i, sought, this.wordAsItIs(i, sought));
    memory.set(`${key}/title`, own(answer.inTitle));
    memory.set(key, own(answer.anywhere));
    return answer;
  }
  /** With the rows that have it cut into the words the index keeps of it (`cut-words.ts`). */
  private asPieces(i: number, sought: SoughtWord, whole: { inTitle: Rows; anywhere: Rows }): { inTitle: Rows; anywhere: Rows } {
    const { n } = this.parts[i]!;
    const pieces = piecesOf(sought) ?? (this.entries[i]!.source === "javstash" ? codeOf(sought) : null);
    if (!pieces || pieces.length === 0) return whole;
    const each = pieces.map((piece) => this.wordAsItIs(i, piece));
    const all = (of: "inTitle" | "anywhere"): Rows => union([whole[of], both(each.map((rows) => rows[of]), [], n).rows], n);
    return { inTitle: all("inTitle"), anywhere: all("anywhere") };
  }
  private wordAsItIs(i: number, sought: SoughtWord): { inTitle: Rows; anywhere: Rows } {
    const part = this.parts[i]!;
    const { inTitle, elsewhere, full } = part.word(sought.word, sought.starts);
    const asked = `${sought.starts}/${sought.word}`;
    let found = this.found.get(asked);
    if (!found) this.found.set(asked, (found = this.tags().found(sought)));
    const tags = found.flatMap(([word, terms]) => (full.has(word) ? [] : terms));
    const anywhere = union([inTitle, elsewhere, ...(tags.length > 0 ? part.terms.rowsOf(tags).values() : [])], part.n);
    return { inTitle, anywhere };
  }

  /** The rows of a part with a term, later marks taken in; those gone are still among them. `own`: what the part itself says, when it is read already. */
  term(i: number, term: Term, own: Rows = this.parts[i]!.terms.rows(term)): Rows {
    const part = this.parts[i]!;
    const marked = this.marked(i);
    if (!marked || !(part.mayBeMarked(term) || marked.byTerm.has(term))) return own;
    const memory = keptAnswers(this.host);
    const key = `${this.entries[i]!.head[0]}/${marked.key}/term/${term}`;
    let answer = memory.get(key);
    if (!answer) memory.set(key, (answer = { rows: this.remarked(own, marked, term, part.n), count: 0 }));
    return answer.rows;
  }
  private remarked(own: Rows, marked: Marked, term: Term, n: number): Rows {
    const now = marked.byTerm.get(term) ?? NONE;
    if (own === ALL || isList(own)) return union([both([own], [marked.rows], n).rows, now], n);
    // A bitmap is copied natively, and few rows have marks.
    const bits = own.slice();
    for (const r of marked.rows) bits[r >>> 5]! &= ~(1 << (r & 31));
    return union([bits, now], n);
  }
  /** `term` of a mark: the head says which a part has, so one it has not is no read. */
  withMark(i: number, mark: Term): Rows {
    return this.parts[i]!.mayBeMarked(mark) || this.marked(i)?.byTerm.has(mark) ? this.term(i, mark, this.parts[i]!.withMark(mark)) : NONE;
  }
  /** Whether any row of a part may have a term. */
  hasTerm(i: number, term: Term): boolean {
    return this.parts[i]!.terms.count(term) > 0 || (this.marked(i)?.byTerm.has(term) ?? false);
  }
  /** The marks a row has now. */
  marksOf(i: number, row: number): Term[] {
    return this.marked(i)?.of(row) ?? this.parts[i]!.marksOf(row);
  }

  private readonly ids: Looked<string>;
  private readonly twins: Record<KeySide, Looked<number>>;
  /** Every row of these ids that is not gone, once, as `found(place in ids, part, row)`. */
  find(ids: string[], found: (at: number, i: number, row: number) => void): void {
    const at = new Map(ids.map((id, i) => [id, i]));
    const looked = this.ids.look(at.keys());
    for (const [id, place] of at) for (const [i, row] of looked.get(id)!) found(place, i, row);
  }
  /** The same of one side's rows with these keys (`KEY_SIDES`). */
  findTwins(side: KeySide, keys: Iterable<number>, found: (key: number, i: number, row: number) => void): void {
    const asked = [...new Set(keys)];
    const looked = this.twins[side].look(asked);
    for (const key of asked) for (const [i, row] of looked.get(key)!) found(key, i, row);
  }
  /** Where some ids are, by part, as rows in order: those an instance has looked up before are not looked up again. */
  places(ids: string[]): Map<number, number[]> {
    const memory = placesRead(this.host);
    const parts = new Map(this.entries.map((e, i) => [e.head[0], i]));
    const out = new Map<number, number[]>();
    const add = (i: number, row: number) => {
      const rows = out.get(i);
      if (rows) rows.push(row);
      else out.set(i, [row]);
    };
    const unknown: string[] = [];
    for (const id of new Set(ids)) {
      const place = memory.get(id);
      const i = place && parts.get(place.head);
      if (i !== undefined && !this.isGone(i, place!.row)) add(i, place!.row);
      else unknown.push(id);
    }
    if (memory.size > PLACES_KEPT) memory.clear();
    this.find(unknown, (at, i, row) => {
      add(i, row);
      memory.set(unknown[at]!, { head: this.entries[i]!.head[0], row });
    });
    for (const rows of out.values()) rows.sort((a, b) => a - b);
    return out;
  }
}
