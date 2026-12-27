// One state of the Scene index: the parts it has, and what the later of them say of the rows of the
// others. Each change makes a part or takes some out, and is a revision of the one record that lists
// them; a part taken out stays in it for a while, so an earlier revision can still be read.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { keptAnswers } from "./kept.ts";
import { changesOf } from "./part-merge.ts";
import type { HeadRef, TwinSide } from "./part-format.ts";
import { inKeyOrder, Part } from "./part.ts";
import { ALL, both, countBits, isList, NONE, setBits, union, wordsFor, type Counted, type Rows } from "./rows.ts";
import { tagWords, type TagWords } from "./tag-words.ts";
import type { SoughtWord } from "../browse/browse-match.ts";
import { codeOf, piecesOf } from "./cut-words.ts";
import type { IndexSource } from "./scene-index.ts";
import { TWIN, TWIN_HELD, type Term } from "./terms.ts";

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

/** Later marks of a part's rows: the rows, and those that have a term now. */
interface Marked {
  rows: Uint16Array;
  byRow: Map<number, Term[]>;
  byTerm: Map<Term, Uint16Array>;
  /** Which parts say so. */
  key: string;
}
interface Gone {
  /** The parts that say so, in order. */
  by: PartEntry[];
  bits: Uint32Array;
}

const partsRead = instanceMemory(() => new Map<string, Part>());
const goneRead = instanceMemory(() => new Map<string, Gone>());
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
    for (const key of new Set(asked)) {
      if (known.has(key)) continue;
      const had = before?.known.get(key);
      known.set(key, (had ?? []).flatMap(([i, row]): Place[] => {
        const now = state.indexOf(before!.state.entries[i]!.p);
        return now === undefined || state.isGone(now, row) ? [] : [[now, row]];
      }));
      (had ? further : anew).push(key);
    }
    this.search(anew, () => true);
    this.search(further, (p) => before!.state.indexOf(p) === undefined);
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
const byTwins = (side: TwinSide): Finds<number> => (asked) => {
  const keys = asked.sort((a, b) => a - b);
  return (part, found) => part.findTwins(side, keys, (at, row) => found(keys[at]!, row));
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
  for (const memory of [partsRead(host), goneRead(host)]) for (const key of memory.keys()) if (!known.has(key)) memory.delete(key);
}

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
    this.twins = { stashdb: new Looked(this, byTwins("stashdb"), before?.twins.stashdb), theporndb: new Looked(this, byTwins("theporndb"), before?.twins.theporndb) };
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
  private readonly offs: Rows[] = [];
  private readonly offsHeld: Rows[] = [];
  /** The rows of a part no list has: those gone, and those listed as their StashDB twin; `stashDbHeldOnly`: as one held in Ether. */
  unlisted(i: number, stashDbHeldOnly = false): Rows {
    return ((stashDbHeldOnly ? this.offsHeld : this.offs)[i] ??= union([this.gone(i)?.bits ?? NONE, this.term(i, stashDbHeldOnly ? TWIN_HELD : TWIN)], this.entries[i]!.n));
  }
  /** The marks later parts gave a part's rows; null when none has any. */
  marked(i: number): Marked | null {
    const known = this.marks.get(i);
    if (known !== undefined) return known;
    const { p } = this.entries[i]!;
    const by = this.markedBy.get(p);
    let marked: Marked | null = null;
    if (by) {
      const { marked: rows } = changesOf(by.map((e) => ({ gone: new Map(), marked: new Map([[p, readPart(this.host, e).changes.marked.get(p)!]]) })), () => true);
      const own = rows.get(p)!;
      const byTerm = new Map<Term, number[]>();
      for (const { row, marks } of own) for (const term of marks) this.add(byTerm, term, row);
      marked = {
        rows: Uint16Array.from(own, (m) => m.row),
        byRow: new Map(own.map((m) => [m.row, m.marks])),
        byTerm: new Map([...byTerm].map(([term, list]) => [term, Uint16Array.from(list)])),
        key: by.map((e) => e.p).join("."),
      };
    }
    this.marks.set(i, marked);
    return marked;
  }
  private add(map: Map<Term, number[]>, term: Term, row: number): void {
    const have = map.get(term);
    if (have) have.push(row);
    else map.set(term, [row]);
  }

  /** Names what the later parts say of a part's rows: while it is the same, so is every answer the part gives. */
  said(i: number): string {
    return `${(this.gone(i)?.by ?? []).map((e) => e.p).join(".")}/${this.marked(i)?.key ?? ""}`;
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
    const all = (this.tagsRead = tagWords(this.host));
    this.entries.forEach(({ head: [blob] }, i) => {
      if (all.parts.has(blob)) return;
      all.parts.add(blob);
      all.add(this.parts[i]!.names("tags"));
    });
    return all;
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
    setBits(bits, now);
    return bits;
  }
  /** Whether any row of a part may have a term. */
  hasTerm(i: number, term: Term): boolean {
    return this.parts[i]!.terms.count(term) > 0 || (this.marked(i)?.byTerm.has(term) ?? false);
  }
  /** The marks a row has now. */
  marksOf(i: number, row: number): Term[] {
    return this.marked(i)?.byRow.get(row) ?? this.parts[i]!.marksOf(row);
  }

  private readonly ids: Looked<string>;
  private readonly twins: Record<TwinSide, Looked<number>>;
  /** Every row of these ids that is not gone, once, as `found(place in ids, part, row)`. */
  find(ids: string[], found: (at: number, i: number, row: number) => void): void {
    const at = new Map(ids.map((id, i) => [id, i]));
    const looked = this.ids.look(at.keys());
    for (const [id, place] of at) for (const [i, row] of looked.get(id)!) found(place, i, row);
  }
  /** The same of one source's rows with these twin keys. */
  findTwins(side: TwinSide, keys: Iterable<number>, found: (key: number, i: number, row: number) => void): void {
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
