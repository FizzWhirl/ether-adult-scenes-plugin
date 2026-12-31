// Which rows of a state are one title, by `twins.ts`'s rules, and which of them a list has. Asked as a change is made
// (`settleTitles`), which writes the answer beside the rows as marks (`TWIN_TERMS`), so that a list only leaves a set of rows out.
//
// What a change can turn is found by going from row to row that share a key: a title is few rows, and most share none.
//
// **A Performer under 18, or a barred Tag, in one row leaves every row of the title out** (`catalogue/adults-only.ts`), told here of the rows together (`marksOfTitle`), with a mark of its own
// that nothing brings a row back from. "Of the title" is wider for this, as in doubt a Scene is out: also each row that shares a key with that one,
// of its own source too unless its Studio is another, whether or not they are told to be one (`besideUnderAge`). The rows with one are few, so a row put is compared with those alone.

import { codeSide, twinSide, type Draft } from "./part-build.ts";
import { bySide, type CodeSide, type KeySide, type TwinSide } from "./part-format.ts";
import type { Part } from "./part.ts";
import type { HeldOnly, IndexState } from "./state.ts";
import { has } from "./rows.ts";
import { GIVES_ENGLISH, HELD_TERM, PLAYABLE_TERMS, TWIN, TWIN_BY_CODE, TWIN_CODED, TWIN_ENGLISH, TWIN_HELD, TWIN_JAVSTASH, TWIN_TERMS, TWIN_UNDER_AGE, isStudio, type Term } from "./terms.ts";
import { DAYS_APART, isEnglish } from "./twins.ts";

/** What a change is to the rows there are, by the part's place in the state. */
export interface Changed {
  fresh: { draft: Draft }[];
  gone: Map<number, number[]>;
  marks: Map<number, Map<number, Term[]>>;
  /** Rows that stay as they are, whose titles are settled again. */
  again?: Map<number, number[]> | undefined;
}

/** Whose row it is, the one listed first of all first. */
const RANKS = ["javstash", "stashdb", "theporndb"] as const;
type Rank = 0 | 1 | 2;
const [JAVSTASH, STASHDB, THEPORNDB] = [0, 1, 2] as const;
const CODES: readonly CodeSide[] = ["javstashCodes", "stashdbCodes", "theporndbCodes"];
/** JAVStash's rows have no twin key. */
const KEYS: readonly (TwinSide | null)[] = [null, "stashdb", "theporndb"];

interface TitleRow {
  rank: Rank;
  day: number;
  codes: number[];
  twins: number[];
  /** As it was given them. */
  marks: Term[];
  draft?: Draft;
  at: readonly [i: number, row: number];
  /** Of the rows of its title: its own number, or another's of it. */
  title: TitleRow;
  /** One of a source before its own has its product code. */
  byCode: boolean;
  /** It says itself that a Performer in it was under 18, or has a barred Tag. */
  underAge: boolean;
  /** It is left out for another row of its title, by the marks it has: then so is what that one is found through. */
  wasLeftOut: boolean;
}

/** A row's marks as it was given them. */
export const given = (marks: Term[]): Term[] => marks.filter((t) => !TWIN_TERMS.includes(t));
export const sameMarks = (a: Term[], b: Term[]): boolean => a.length === b.length && a.every((t, i) => t === b[i]);
const isPlayable = (marks: Term[]): boolean => marks.some((t) => PLAYABLE_TERMS.includes(t));
const dayOf = (released: number): number => Math.floor(released / 86_400);
/** Whether two rows of one product code are near enough in date to be one title. */
export const isNear = (a: number, b: number): boolean => Math.abs(dayOf(a) - dayOf(b)) <= DAYS_APART;
const push = <K, V>(to: Map<K, V[]>, key: K, value: V): void => {
  const have = to.get(key);
  if (have) have.push(value);
  else to.set(key, [value]);
};

/** The rows of a state, a change to it taken in, by their keys. */
class Titles {
  private readonly state: IndexState;
  private readonly change: Changed;
  private readonly leaving: Map<number, Set<number>>;
  private readonly rows = new Map<number, TitleRow>();
  /** The rows of each key looked for. */
  private readonly found = bySide(() => new Map<number, TitleRow[]>());
  private readonly fresh = bySide(() => new Map<number, TitleRow[]>());
  readonly drafts: TitleRow[] = [];
  private readonly hasJavStash: boolean;

  constructor(state: IndexState, change: Changed = { fresh: [], gone: new Map(), marks: new Map() }) {
    this.state = state;
    this.change = change;
    this.leaving = new Map([...change.gone].map(([i, rows]) => [i, new Set(rows)]));
    for (const { draft } of change.fresh) {
      if (draft.codes.length + draft.twins.length === 0 || codeSide(draft.id) === "localCodes") continue;
      const rank = CODES.indexOf(codeSide(draft.id)) as Rank;
      const row = this.rowOf(rank, draft.released, draft.codes, draft.twins, draft.marks, [-1, this.drafts.length], draft);
      this.drafts.push(row);
      for (const key of row.codes) push(this.fresh[CODES[rank]!], key, row);
      for (const key of row.twins) push(this.fresh[twinSide(draft.id)], key, row);
    }
    this.hasJavStash = this.fresh.javstashCodes.size > 0 || state.parts.some((p) => p.hasKeys("javstashCodes"));
  }
  private rowOf(rank: Rank, released: number, codes: number[], twins: number[], marks: Term[], at: TitleRow["at"], draft?: Draft): TitleRow {
    const [i, r] = at;
    const row = {
      rank, day: dayOf(released), codes, twins, marks: given(marks), at, byCode: false, ...(draft ? { draft } : {}),
      underAge: draft ? draft.underAge : this.state.isUnderAge(i, r), wasLeftOut: !draft && this.state.marksOf(i, r).includes(TWIN_UNDER_AGE),
    } as TitleRow;
    row.title = row;
    return row;
  }

  /** These rows of a part that stay, as this has them; one with no key is no twin, and passed over. `rank`: whose they are, when that is known. */
  of(i: number, asked: number[], rank?: Rank): TitleRow[] {
    const part = this.state.parts[i]!;
    const staying = asked.filter((row) => !this.state.isGone(i, row) && !this.leaving.get(i)?.has(row));
    const lacks = new Set(staying.filter((row) => !this.rows.has(i * 65_536 + row)));
    for (const r of rank === undefined ? [JAVSTASH, STASHDB, THEPORNDB] : [rank]) {
      if (lacks.size === 0) break;
      const codes = part.twinKeysOf(CODES[r]!, [...lacks]);
      const twins = KEYS[r] ? part.twinKeysOf(KEYS[r], [...lacks]) : new Map<number, number[]>();
      for (const row of new Set([...codes.keys(), ...twins.keys()])) {
        lacks.delete(row);
        const marks = this.change.marks.get(i)?.get(row) ?? this.state.marksOf(i, row);
        this.rows.set(i * 65_536 + row, this.rowOf(r, part.releasedAt(row), codes.get(row) ?? [], twins.get(row) ?? [], marks, [i, row]));
      }
    }
    return staying.flatMap((row) => this.rows.get(i * 65_536 + row) ?? []);
  }

  /** The rows of a side with each of some keys. */
  with(side: KeySide, keys: Iterable<number>): ReadonlyMap<number, TitleRow[]> {
    const found = this.found[side];
    const lacks = [...new Set(keys)].filter((key) => !found.has(key));
    if (lacks.length === 0) return found;
    for (const key of lacks) found.set(key, [...(this.fresh[side].get(key) ?? [])]);
    const rank = (CODES.includes(side as CodeSide) ? CODES.indexOf(side as CodeSide) : KEYS.indexOf(side as TwinSide)) as Rank;
    const hits: [key: number, i: number, row: number][] = [];
    const byPart = new Map<number, number[]>();
    this.state.findTwins(side, lacks, (key, i, row) => {
      hits.push([key, i, row]);
      push(byPart, i, row);
    });
    for (const [i, rows] of byPart) this.of(i, [...new Set(rows)], rank);
    for (const [key, i, row] of hits) {
      const own = this.leaving.get(i)?.has(row) ? undefined : this.rows.get(i * 65_536 + row);
      if (own) found.get(key)!.push(own);
    }
    return found;
  }

  /** The rows that share a key with one that has these, whichever source either is of. */
  sharing({ codes, twins }: { codes: number[]; twins: number[] }): TitleRow[] {
    return [...CODES.map((side) => [side, codes] as const), ...(["stashdb", "theporndb"] as const).map((side) => [side, twins] as const)].flatMap(([side, keys]) => {
      const found = this.with(side, keys);
      return keys.flatMap((key) => found.get(key)!);
    });
  }
  /** Whether two rows are each of a Studio, and not of one. */
  private ofOtherStudio(a: Pick<TitleRow, "at" | "draft">, b: Pick<TitleRow, "at" | "draft">): boolean {
    const [one, other] = a.draft ? [a, b] : [b, a];
    const studios = this.studiosOf(one);
    return studios.length > 0 && !studios.some((studio) => this.isOfStudio(other, studio)) && this.studiosOf(other).length > 0;
  }
  private studiosOf({ at: [i, row], draft }: Pick<TitleRow, "at" | "draft">): Term[] {
    return draft ? draft.terms.filter(isStudio) : this.state.parts[i]!.studiosOf(row);
  }
  private isOfStudio({ at: [i, row], draft }: Pick<TitleRow, "at" | "draft">, studio: Term): boolean {
    return draft ? draft.terms.includes(studio) : has(this.state.parts[i]!.terms.rows(studio), row);
  }
  private readonly partsUnderAge = new Map<KeySide, readonly (readonly [i: number, byKey: ReadonlyMap<number, number[]>])[]>();
  /** Whether a row shares a key with another that says so itself (`TitleRow.underAge`). */
  besideUnderAge(row: TitleRow): boolean {
    const isOther = (i: number, r: number): boolean => !(row.at[0] === i && row.at[1] === r) && !this.state.isGone(i, r) && !this.leaving.get(i)?.has(r);
    const isBeside = (side: KeySide, key: number, near: (released: number) => boolean): boolean => {
      // Of one source, with one product code (`twins.ts`).
      const isAnothers = (other: Pick<TitleRow, "at" | "draft">): boolean => row.rank !== JAVSTASH && side === CODES[row.rank] && this.ofOtherStudio(row, other);
      if (this.fresh[side].get(key)?.some((other) => other.underAge && other !== row && near(other.day * 86_400) && !isAnothers(other))) return true;
      let parts = this.partsUnderAge.get(side);
      if (!parts) {
        parts = this.state.parts.map((part, i) => [i, part.underAgeByKey(side)] as const).filter(([, byKey]) => byKey.size > 0);
        this.partsUnderAge.set(side, parts);
      }
      return parts.some(([i, byKey]) => byKey.get(key)?.some((r) => isOther(i, r) && near(this.state.parts[i]!.releasedAt(r)) && !isAnothers({ at: [i, r] })));
    };
    return row.codes.some((key) => CODES.some((side) => isBeside(side, key, (released) => isNear(released, row.day * 86_400)))) ||
      row.twins.some((key) => (["stashdb", "theporndb"] as const).some((side) => isBeside(side, key, () => true)));
  }

  /** Of some product codes, those that rows of more than one source have, with all their rows. A code is mostly one source's: only then are its own rows looked for. */
  private shared(asked: Map<number, Set<Rank>>): Map<number, TitleRow[]> {
    for (const rank of [JAVSTASH, STASHDB, THEPORNDB]) this.with(CODES[rank]!, [...asked].flatMap(([key, whose]) => ([...whose].some((w) => w !== rank) ? [key] : [])));
    const others = [...asked].filter(([key, whose]) => CODES.some((side, rank) => !whose.has(rank as Rank) && (this.found[side].get(key)?.length ?? 0) > 0) || whose.size > 1).map(([key]) => key);
    for (const side of CODES) this.with(side, others);
    return new Map(others.map((key) => [key, CODES.flatMap((side) => this.found[side].get(key)!)]));
  }

  /**
   * Every row that a title of these, or whether it is one, can hang on, their titles worked out: those that share a key with one, those that do with these, and so on.
   */
  reached(from: Iterable<TitleRow>): Set<TitleRow> {
    const first = new Set(from);
    const reached = new Set(first);
    const codes = new Map<number, TitleRow[]>();
    // StashDB's not gone on from, and whether one of the rows is left out for a Performer's age: that is for its whole title, so then they are.
    const passedOver: TitleRow[] = [];
    let leftOut = false;
    for (let next = [...reached]; next.length > 0; ) {
      const now = next;
      next = [];
      const add = (row: TitleRow): void => {
        if (reached.has(row)) return;
        reached.add(row);
        next.push(row);
      };
      const whose = new Map<number, Set<Rank>>();
      for (const row of now) for (const key of row.codes) if (!codes.has(key)) whose.set(key, (whose.get(key) ?? new Set()).add(row.rank));
      for (const [key, rows] of this.shared(whose)) codes.set(key, rows);
      for (const row of now) for (const key of row.codes) for (const other of codes.get(key) ?? []) if (Math.abs(other.day - row.day) <= DAYS_APART) add(other);
      leftOut ||= now.some((row) => row.underAge || row.wasLeftOut);
      // A StashDB row tells one of ThePornDB's of another only that JAVStash has the title, or that it is left out.
      const goesOn = (row: TitleRow): boolean => this.hasJavStash || leftOut || first.has(row);
      const ours = [...now.filter((row) => row.rank === STASHDB), ...passedOver.splice(0)].filter((row) => goesOn(row) || !passedOver.push(row));
      const theirs = now.filter((row) => row.rank === THEPORNDB);
      const stashDb = this.with("stashdb", theirs.flatMap((row) => row.twins));
      for (const row of theirs) for (const key of row.twins) stashDb.get(key)!.forEach(add);
      const thePornDb = this.with("theporndb", ours.flatMap((row) => row.twins));
      for (const row of ours) for (const key of row.twins) thePornDb.get(key)!.forEach(add);
    }
    this.join(reached, codes);
    return reached;
  }

  private join(rows: Set<TitleRow>, codes: Map<number, TitleRow[]>): void {
    for (const own of codes.values()) {
      const inOrder = own.filter((row) => rows.has(row)).sort((a, b) => a.day - b.day);
      for (let from = 0, to = 1; from < inOrder.length; from = to++) {
        while (to < inOrder.length && inOrder[to]!.day - inOrder[to - 1]!.day <= DAYS_APART) to++;
        const near = inOrder.slice(from, to);
        // Two of one source, or one too far from another though both are near a third: which of them are one cannot be told.
        if (near.length < 2 || new Set(near.map((row) => row.rank)).size < near.length || near.at(-1)!.day - near[0]!.day > DAYS_APART) continue;
        const first = Math.min(...near.map((row) => row.rank));
        for (const row of near) {
          row.byCode = row.rank > first;
          joined(near[0]!, row);
        }
      }
    }
    for (const row of rows) {
      if (row.rank !== THEPORNDB) continue;
      const twins = new Set(row.twins.flatMap((key) => this.found.stashdb.get(key)!));
      if (twins.size === 1) joined([...twins][0]!, row);
    }
  }
}
/** The row that stands for a row's title. */
function titleOf(row: TitleRow): TitleRow {
  while (row.title !== row) row = row.title;
  return row;
}
const joined = (a: TitleRow, b: TitleRow): void => {
  titleOf(a).title = titleOf(b);
};
function titlesIn(rows: Iterable<TitleRow>): TitleRow[][] {
  const titles = new Map<TitleRow, TitleRow[]>();
  for (const row of rows) push(titles, titleOf(row), row);
  return [...titles.values()];
}

const idOf = (state: IndexState, { draft, at: [i, row] }: TitleRow): string => draft?.id ?? state.parts[i]!.id(row);
/** In the order they come first in. Of two StashDB Scenes a ThePornDB one is each by another rule, the first by id: a part changes places. */
const inOrder = (state: IndexState, title: TitleRow[]): TitleRow[] => title.sort((a, b) => a.rank - b.rank || (idOf(state, a) < idOf(state, b) ? -1 : 1));

/** The row whose title JAVStash's of the same title is shown by; undefined without one of JAVStash's, or without an English one. */
function givesEnglish(state: IndexState, title: TitleRow[]): TitleRow | undefined {
  if (!title.some((row) => row.rank === JAVSTASH)) return undefined;
  return inOrder(state, title).find(({ rank, draft, at: [i, row] }) => rank !== JAVSTASH && isEnglish(draft?.title ?? state.parts[i]!.titleOf(row)));
}

/** The marks each row of a title is to have. `besideUnderAge`: as `Titles.besideUnderAge`. */
function marksOfTitle(state: IndexState, title: TitleRow[], besideUnderAge: (row: TitleRow) => boolean): Map<TitleRow, Term[]> {
  const coded = title.some((row) => row.byCode);
  const leftOut = title.some((row) => row.underAge || besideUnderAge(row));
  // One left out neither lends a title nor is shown with another's.
  const english = leftOut ? undefined : givesEnglish(state, title);
  return new Map(title.map((row) => {
    const before = isPlayable(row.marks) ? [] : title.filter((other) => other.rank < row.rank);
    const twin = [
      ...(before.some((other) => other.rank === STASHDB) ? [TWIN] : []),
      ...(before.some((other) => other.rank === JAVSTASH) ? [TWIN_JAVSTASH] : []),
      ...(before.some((other) => other.marks.includes(HELD_TERM)) ? [TWIN_HELD] : []),
      ...(before.length > 0 && row.byCode ? [TWIN_BY_CODE] : []),
      ...(coded ? [TWIN_CODED] : []),
      ...(leftOut && !row.underAge ? [TWIN_UNDER_AGE] : []),
      ...(english && row.rank === JAVSTASH ? [TWIN_ENGLISH] : []),
      ...(row === english ? [GIVES_ENGLISH] : []),
    ];
    return [row, twin.length > 0 ? [...row.marks, ...twin].sort((a, b) => a - b) : row.marks];
  }));
}

/** Settle which rows are not listed for another of their title, of those a change brings, takes or marks, and of the rows these are, were or may be one title with: by their marks in the change. */
export function settleTitles(state: IndexState, change: Changed): void {
  const titles = new Titles(state, change);
  const from = [...titles.drafts, ...titles.drafts.filter((row) => row.underAge).flatMap((row) => titles.sharing(row))];
  for (const [i, rows] of change.gone) {
    for (const side of [...CODES, "stashdb", "theporndb"] as const) {
      const keys = [...state.parts[i]!.twinKeysOf(side, rows).values()].flat();
      if (keys.length === 0) continue;
      const others = side === "stashdb" ? ["theporndb"] as const : side === "theporndb" ? ["stashdb"] as const : CODES;
      for (const other of others) {
        const found = titles.with(other, keys);
        for (const key of keys) from.push(...found.get(key)!);
      }
    }
    from.push(...titles.sharing(keysOf(state.parts[i]!, rows.filter((row) => state.isUnderAge(i, row)))));
  }
  for (const [i, rows] of change.marks) {
    const says = (marks: Term[]) => [marks.includes(HELD_TERM), isPlayable(marks)].join();
    const turned = [...rows].flatMap(([row, marks]) => {
      const had = state.marksOf(i, row);
      return says(had) === says(marks) && given(had).length === had.length ? [] : [row];
    });
    from.push(...titles.of(i, turned));
  }
  for (const [i, rows] of change.again ?? []) from.push(...titles.of(i, rows), ...titles.sharing(keysOf(state.parts[i]!, rows)));
  for (const title of titlesIn(titles.reached(from))) {
    for (const [{ draft, at: [i, row] }, marks] of marksOfTitle(state, title, (row) => titles.besideUnderAge(row))) {
      if (draft) draft.marks = marks;
      else if (!sameMarks(marks, change.marks.get(i)?.get(row) ?? state.marksOf(i, row))) {
        const have = change.marks.get(i);
        if (have) have.set(row, marks);
        else change.marks.set(i, new Map([[row, marks]]));
      }
    }
  }
}

function keysOf(part: Part, rows: number[]): { codes: number[]; twins: number[] } {
  const of = (sides: readonly KeySide[]) => (rows.length === 0 ? [] : sides.flatMap((side) => [...part.twinKeysOf(side, rows).values()].flat()));
  return { codes: of(CODES), twins: of(["stashdb", "theporndb"]) };
}

type Place = readonly [i: number, row: number];
/** A row of a title: `lists`, that it is one a list can have: none left out for a Performer's age, and of a source in `heldOnly` one held in Ether alone. */
export interface OfTitle {
  at: Place;
  rank: number;
  lists: boolean;
  playable: boolean;
  /** Of a Scene about to be put: its id. It has no place yet. */
  asPut?: string;
}
/** The titles these rows are of, each with its rows in the order they come first in. `heldOnly`: as `IndexAsk.heldOnly`. With a `change` as if it were made, and the titles of the rows it brings too. */
export function titlesAt(state: IndexState, asked: Iterable<Place>, heldOnly: HeldOnly, change?: Changed): OfTitle[][] {
  const titles = new Titles(state, change);
  const byPart = new Map<number, number[]>();
  for (const [i, row] of asked) push(byPart, i, row);
  const from = [...titles.drafts, ...[...byPart].flatMap(([i, rows]) => titles.of(i, rows))];
  return titlesIn(titles.reached(from)).map((title) => inOrder(state, title).map((row) => ({
    at: row.at, rank: row.rank, playable: isPlayable(row.marks), lists: !row.underAge && !row.wasLeftOut && (row.marks.includes(HELD_TERM) || !heldOnly.includes(RANKS[row.rank])),
    ...(row.draft ? { asPut: row.draft.id } : {}),
  })));
}
