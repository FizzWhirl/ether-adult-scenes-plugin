// Of a title several sources have, which row a list has when what is asked of its rows (`IndexAsk.sources`: What to import, no Scene still to
// come) leaves some of them out. The marks beside the rows (`titles.ts`) are of the rows alone: the first of a title hides the others.
//
// - **The first that passes is listed,** as one source may lack or date otherwise what is asked: JAVStash's record names no Performer, StashDB's does.
// - **A Tag or Studio left out leaves out the title,** whichever row has it: what one source says a title is of the others do not take back by not saying it.
//   Not so with the rest: a Performer, a length, an age or a date one record lacks says nothing of the title.
// - **One that can be played** is asked by itself, as it is listed by itself.
//
// What is found of a question goes on from state to state, and from instance to instance (`kept-chosen.ts`).
//
// Only titles told by product code are gone into (`TWIN_CODED`), and of those only where the row listed does not pass, or a row is left out so.
// A ThePornDB Scene that is StashDB's by its day, title, Studio and Performer (`twins.ts`) stays with that one, whatever it passes.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { byPart, NOWHERE, type ByPart, type Place } from "./carried.ts";
import { ALL, both, has, listed, NONE, union, type Rows } from "./rows.ts";
import type { IndexAsk } from "./scene-index.ts";
import type { HeldOnly, IndexState } from "./state.ts";
import { TWIN_CODED } from "./terms.ts";
import { titlesAt, type OfTitle } from "./titles.ts";
import { isShortOfUnits, spendRead } from "./units.ts";

/** One of the queries a source's rows must pass one of, as its rows of a part: those that pass it, and those with a Tag or Studio it leaves out. */
interface Choice {
  passing(i: number): Rows;
  leftOut(i: number): Rows;
}
/** What differs from the marks: `back`, rows they hide that are listed; `out`, rows not listed that they do not hide, or that an id would bring back. */
export interface Chosen {
  back: ByPart;
  out: ByPart;
}
export const AS_MARKED: Chosen = { back: NOWHERE, out: NOWHERE };

/** What the rows of a part must pass one of; undefined when the list has none of them. */
type ChoicesOf = (i: number) => readonly Choice[] | undefined;

/** Which rows of a title a list has: of those that pass, the first, those of the same source, and those that can be played. */
function listedOf(title: OfTitle[], of: ChoicesOf): boolean[] {
  const passes = title.map(({ at: [i, row], lists, playable }) => lists && (of(i) ?? []).some((c) => has(c.passing(i), row) && (playable || !title.some(({ at: [j, other] }) => has(c.leftOut(j), other)))));
  const first = title[passes.indexOf(true)];
  return title.map(({ rank, playable }, k) => passes[k]! && (rank === first!.rank || playable));
}

/** By part number: a part keeps its number while it is in the index. */
type RowsByNumber = Map<number, Uint16Array>;
/** A title whose rows are not listed as the marks say, by `number * 65536 + row`; or are, with one that can be played among them: once that one goes, no mark of the others may say so. */
export interface Turned {
  rows: number[];
  back: number[];
  out: number[];
}
/** What was found of one question in the last state it was asked of: the next differs by what its new parts have and say. */
export interface Kept {
  rev: number;
  upTo: number | undefined;
  /** The parts it was asked of, by number: their blobs. */
  parts: ReadonlyMap<number, string>;
  titles: Map<number, Turned>;
  back: RowsByNumber;
  out: RowsByNumber;
  /** Rows still to be gone into, by `number * 65536 + row`: whoever asked could wait no longer. The next goes on from there. */
  left: number[];
  /** Rows gone into since it was last stored (`kept-chosen.ts`). */
  unsaved: number;
  /** When the store was last told that it is asked (ms). */
  noted: number;
}
/** By `slotOf`. */
export const keptOf = instanceMemory(() => new Map<string, Kept>());
/** A Viewer's lists, their VR lists and those of the Scenes held ask one each. */
export const QUESTIONS = 12;
/** For more rows than these the whole is asked again: a large part was written anew. */
const MOST_ANEW = 2_000;
/** Rows gone into at once by one short of units: 300 ms of Ether's engine at most, which is what one that is stopped loses. Others go into all at once, as each round looks through every part. */
const AT_ONCE = 100;
const keyOf = (p: number, row: number): number => p * 65_536 + row;

/** All that a list asks of its rows: `key`, the same from one day to the next; `upTo`, the time from which on a Scene is still to come. */
interface Question {
  key: string;
  upTo?: number;
}
export function questionOf({ sources, heldOnly = [], listed }: Omit<IndexAsk, "query">): Question {
  const from = new Set<string>();
  const key = JSON.stringify([sources, heldOnly, listed], (field, value) => {
    const [, time] = (field === "released" && Array.isArray(value) && value.length === 1 && /^(\d+)\.\.$/.exec(String(value[0]))) || [];
    if (time !== undefined) from.add(time);
    return time === undefined ? value : "still to come";
  });
  return from.size === 1 ? { key, upTo: Number([...from][0]) } : { key: JSON.stringify([sources, heldOnly, listed]) };
}

/** Whether the answer for a state can go on from this one, by the parts that came since. */
export const goesOnFrom = (state: IndexState, had: Pick<Kept, "rev" | "parts">): boolean =>
  had.rev <= state.rev && state.entries.every(({ p, head: [blob] }) => (had.parts.get(p) ?? blob) === blob) && codedSince(state, had.parts) <= MOST_ANEW;
/** The rows told by product code in the parts that are not among these. */
export const codedSince = (state: IndexState, parts: { has(p: number): boolean }): number =>
  state.entries.reduce((n, { p }, i) => (parts.has(p) ? n : n + codedIn(state, i).count), 0);
/** The rows of a part told by product code, of these alone. */
const codedIn = (state: IndexState, i: number, of: Rows = ALL): { rows: Rows; count: number } => both([of, state.withMark(i, TWIN_CODED)], [state.absent(i)], state.parts[i]!.n);

/** The titles of these rows, each with those of its rows that are listed otherwise than the marks say. */
const asTurned = (state: IndexState, from: Place[], heldOnly: HeldOnly, of: ChoicesOf): (Turned & { playable: boolean })[] =>
  titlesAt(state, from, heldOnly).map((title) => {
    const lists = listedOf(title, of);
    const none = !lists.includes(true);
    const turned = { rows: title.map(({ at: [i, row] }) => keyOf(state.entries[i]!.p, row)), back: [] as number[], out: [] as number[], playable: title.some(({ playable }) => playable) };
    title.forEach(({ at: [i, row] }, k) => {
      const isHidden = has(state.hidden(i, heldOnly), row);
      if (lists[k]) {
        if (isHidden) turned.back.push(turned.rows[k]!);
      } else if ((none || !isHidden) && (of(i) ?? []).some((c) => has(c.passing(i), row))) turned.out.push(turned.rows[k]!);
    });
    return turned;
  });
/** Of those, the ones to be kept (`Turned`). */
const turnedOf = (...asked: Parameters<typeof asTurned>): Turned[] =>
  asTurned(...asked).flatMap(({ playable, ...turned }) => (turned.back.length + turned.out.length > 0 || playable ? [turned] : []));
export function addTurned(kept: Kept, turned: Turned[]): void {
  for (const title of turned) for (const key of title.rows) kept.titles.set(key, title);
  change(kept.back, turned.flatMap(({ back }) => back), []);
  change(kept.out, turned.flatMap(({ out }) => out), []);
}

/** Where what was found for this state is kept: beside what is known of a later one, which Vela's further pages are not asked of, so that one that is stopped goes on too. */
export function slotOf(host: Host, state: IndexState, key: string): string {
  const last = keptOf(host).get(key);
  return last && last.rev > state.rev ? `earlier ${key}` : key;
}

/** Whether what is asked of every title is found, but for the few that came since. */
export function isKept(host: Host, state: IndexState, { key }: Question): boolean {
  const had = keptOf(host).get(slotOf(host, state, key));
  return had !== undefined && had.left.length === 0 && goesOnFrom(state, had);
}

/** Of some rows, those told by product code. */
const codedAmong = (state: IndexState, rows: ByPart): Place[] => [...rows].flatMap(([i, own]) => {
  const { rows: coded, count } = codedIn(state, i, own);
  return [...listed(coded, count, state.parts[i]!.n)].map((row) => [i, row] as const);
});

/** The same as `chosen`, for the titles of these rows alone: for a question that names a few Scenes, which need not wait for the rest. */
export function chosenOf(state: IndexState, rows: ByPart, heldOnly: HeldOnly, of: ChoicesOf): Chosen {
  const turned = turnedOf(state, codedAmong(state, rows), heldOnly, of);
  return { back: byPart(placesOf(state, turned.flatMap(({ back }) => back))), out: byPart(placesOf(state, turned.flatMap(({ out }) => out))) };
}

/** What was found of every title, with the titles of these rows as `of` has them, which asks something of those rows besides. */
export function withNamed(state: IndexState, { back, out }: Chosen, rows: ByPart, heldOnly: HeldOnly, of: ChoicesOf): Chosen {
  const titles = asTurned(state, codedAmong(state, rows), heldOnly, of);
  if (titles.length === 0) return { back, out };
  const own = placesOf(state, titles.flatMap((title) => title.rows));
  const instead = (kept: ByPart, more: number[]): ByPart => {
    const sets = new Map([...kept].map(([i, those]) => [i, new Set(those)] as const));
    for (const [i, row] of own) sets.get(i)?.delete(row);
    return byPart([...[...sets].flatMap(([i, those]) => [...those].map((row) => [i, row] as const)), ...placesOf(state, more)]);
  };
  return { back: instead(back, titles.flatMap((title) => title.back)), out: instead(out, titles.flatMap((title) => title.out)) };
}

/** `key` and `upTo` say all that `of` and `heldOnly` go by. */
export function chosen(host: Host, state: IndexState, { key, upTo }: Question, heldOnly: HeldOnly, of: ChoicesOf): Chosen {
  const memory = keptOf(host);
  const slot = slotOf(host, state, key);
  const last = memory.get(slot);
  const had = last && last.rev <= state.rev ? last : undefined;
  const fresh: Kept = { rev: state.rev, upTo, parts: new Map(state.entries.map(({ p, head: [blob] }) => [p, blob])), titles: new Map(), back: new Map(), out: new Map(), left: [], unsaved: 0, noted: last?.noted ?? 0 };
  const since = had ? sinceThen(state, had, upTo) : null;
  const from = since ?? everyPlace(state, heldOnly, of);
  const kept: Kept = since ? { ...fresh, titles: had!.titles, back: had!.back, out: had!.out, unsaved: had!.unsaved } : fresh;
  const atOnce = isShortOfUnits(host) ? AT_ONCE : from.length;
  let done = 0;
  try {
    for (; done < from.length; done += atOnce) {
      // Counted for each, as those whose parts are in memory read nothing and take as long.
      spendRead(host);
      addTurned(kept, turnedOf(state, from.slice(done, done + atOnce), heldOnly, of));
    }
  } finally {
    kept.left = from.slice(done).map(([i, row]) => keyOf(state.entries[i]!.p, row));
    kept.unsaved += from.length - kept.left.length;
    memory.set(slot, kept);
    if (memory.size > QUESTIONS) memory.delete(memory.keys().next().value!);
  }
  const here = (rows: RowsByNumber): ByPart => new Map([...rows].flatMap(([p, own]): [number, Uint16Array][] => (own.length > 0 ? [[state.indexOf(p)!, own]] : [])));
  return { back: here(kept.back), out: here(kept.out) };
}

/** The rows of every title where the row listed does not pass, or a row is left out by name. */
function everyPlace(state: IndexState, heldOnly: HeldOnly, of: ChoicesOf): Place[] {
  return state.parts.flatMap(({ n }, i): Place[] => {
    const coded = state.withMark(i, TWIN_CODED);
    if (coded.length === 0) return [];
    const choices = of(i) ?? [];
    const alone = both([coded], [state.absent(i), state.hidden(i, heldOnly), ...choices.map((c) => c.passing(i))], n);
    const left = both([coded, union(choices.map((c) => c.leftOut(i)), n)], [state.absent(i)], n);
    return [alone, left].flatMap(({ rows, count }) => [...listed(rows, count, n)].map((row) => [i, row] as const));
  });
}

/**
 * The rows whose titles a state may have otherwise than the one before it, and those left of that one, whose answer for those is taken out of `had`;
 * null when that is of no use. It changes `had` only once it has read all it needs: one that is stopped leaves it whole.
 */
function sinceThen(state: IndexState, had: Kept, upTo: number | undefined): Place[] | null {
  if (!goesOnFrom(state, had)) return null;
  const from: Place[] = [];
  const again = new Set<number>();
  state.entries.forEach(({ p }, i) => {
    const part = state.parts[i]!;
    if (had.parts.has(p)) {
      // Those that came out since, as the day has changed.
      if (had.upTo === upTo) return;
      const [a, b] = [had.upTo ?? -Infinity, upTo ?? -Infinity];
      const { rows, count } = codedIn(state, i, part.releasedFrom(Math.min(a, b), Math.max(a, b) - 1));
      for (const row of listed(rows, count, part.n)) again.add(keyOf(p, row));
      return;
    }
    const { rows, count } = codedIn(state, i);
    for (const row of listed(rows, count, part.n)) from.push([i, row]);
    for (const [p, rows] of [...part.changes.gone, ...[...part.marksSaid].map(([p, { rows }]) => [p, rows] as const)]) for (const row of rows) again.add(keyOf(p, row));
  });
  // Those in a part that is no more are in a new one, or gone.
  const left = new Set([...had.parts.keys()].filter((p) => state.indexOf(p) === undefined));
  if (left.size > 0) for (const key of had.titles.keys()) if (left.has(Math.floor(key / 65_536))) again.add(key);
  if (again.size > MOST_ANEW) return null;
  for (const key of had.left) again.add(key);
  const taken = new Set<Turned>();
  for (const key of again) {
    const turned = had.titles.get(key);
    if (turned) taken.add(turned);
    else for (const [i, row] of placesOf(state, [key])) if (has(state.withMark(i, TWIN_CODED), row)) from.push([i, row]);
  }
  // One whose code tells it from no other any more goes by its marks.
  for (const turned of taken) from.push(...placesOf(state, turned.rows).filter(([i, row]) => has(state.withMark(i, TWIN_CODED), row)));
  for (const { rows } of taken) for (const key of rows) had.titles.delete(key);
  change(had.back, [], [...taken].flatMap(({ back }) => back));
  change(had.out, [], [...taken].flatMap(({ out }) => out));
  return from;
}
const placesOf = (state: IndexState, keys: number[]): Place[] => keys.flatMap((key): Place[] => {
  const i = state.indexOf(Math.floor(key / 65_536));
  return i === undefined || state.isGone(i, key % 65_536) ? [] : [[i, key % 65_536]];
});
/** Rows put in some sets, and taken out: each set changed is a new one, as an answer given may hold it. */
function change(to: RowsByNumber, more: number[], less: number[]): void {
  const turned = new Map<number, Set<number>>();
  const of = (key: number): Set<number> => {
    const p = Math.floor(key / 65_536);
    let rows = turned.get(p);
    if (!rows) turned.set(p, (rows = new Set(to.get(p) ?? [])));
    return rows;
  };
  for (const key of less) of(key).delete(key % 65_536);
  for (const key of more) of(key).add(key % 65_536);
  for (const [p, rows] of turned) {
    if (rows.size > 0) to.set(p, Uint16Array.from(rows).sort());
    else to.delete(p);
  }
}

/** Of these rows, those listed as another of their title, by `i * 65536 + row`, and as which: the first row a list has. */
export function listedAs(state: IndexState, asked: Iterable<Place>, heldOnly: HeldOnly, of: ChoicesOf | null): Map<number, Place> {
  const out = new Map<number, Place>();
  const every: ChoicesOf = () => [{ passing: () => ALL, leftOut: () => NONE }];
  // Most rows are a title alone, as their marks say; one that is listed may still give way to another, when its source is asked nothing or it does not pass.
  const from = [...asked].filter(([i, row]) => {
    const { source } = state.entries[i]!;
    return source === "held" || heldOnly.includes(source) || [state.hidden(i), state.withMark(i, TWIN_CODED)].some((rows) => has(rows, row));
  });
  for (const title of titlesAt(state, from, heldOnly)) {
    const [{ at: [i, row] }] = title as [OfTitle];
    const lists = listedOf(title, of && has(state.withMark(i, TWIN_CODED), row) ? of : every);
    const first = title[lists.indexOf(true)];
    title.forEach(({ at }, k) => first && !lists[k] && out.set(at[0] * 65_536 + at[1], first.at));
  }
  return out;
}
