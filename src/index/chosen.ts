// Of a title several sources have, which row a list has when what is asked of its rows (`IndexAsk.sources`: What to import, no Scene still to
// come) leaves some of them out. The marks beside the rows (`titles.ts`) are of the rows alone: the first of a title hides the others.
//
// - **The first that passes is listed,** as one source may lack or date otherwise what is asked: JAVStash's record names no Performer, StashDB's does.
// - **A Tag or Studio left out leaves out the title,** whichever row has it: what one source says a title is of the others do not take back by not saying it.
//   Not so with the rest: a Performer, a length, an age or a date one record lacks says nothing of the title.
// - **One that can be played** is asked by itself, as it is listed by itself.
//
// Only titles told by product code are gone into (`TWIN_CODED`), and of those only where the row listed does not pass, or a row is left out so.
// A ThePornDB Scene that is StashDB's by its day, title, Studio and Performer (`twins.ts`) stays with that one, whatever it passes.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { NOWHERE, type ByPart, type Place } from "./carried.ts";
import { ALL, both, has, listed, NONE, union, type Rows } from "./rows.ts";
import type { HeldOnly, IndexState } from "./state.ts";
import { TWIN_CODED } from "./terms.ts";
import { titlesAt, type OfTitle } from "./titles.ts";

/** One of the queries a source's rows must pass one of, as its rows of a part: those that pass it, and those with a Tag or Studio it leaves out. */
interface Choice {
  passing(i: number): Rows;
  leftOut(i: number): Rows;
}
/** What differs from the marks: `back`, rows they hide that are listed; `out`, rows not listed that they do not hide, or that an id would bring back. */
interface Chosen {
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
/** A title whose rows are not listed as the marks say, by `number * 65536 + row`. */
interface Turned {
  rows: number[];
  back: number[];
  out: number[];
}
/** What an instance found of one question in the last state it was asked of: the next differs by what its new parts have and say. */
interface Kept {
  rev: number;
  /** The parts it was asked of, by number: their blobs. */
  parts: ReadonlyMap<number, string>;
  titles: Map<number, Turned>;
  back: RowsByNumber;
  out: RowsByNumber;
}
const keptOf = instanceMemory(() => new Map<string, Kept>());
/** A Viewer's lists, their VR lists and those of the Scenes held ask one each. */
const QUESTIONS = 12;
/** For more rows than these the whole is asked again: a large part was written anew. */
const MOST_ANEW = 2_000;
const keyOf = (p: number, row: number): number => p * 65_536 + row;

/** `question` says all that `of` and `heldOnly` go by. */
export function chosen(host: Host, state: IndexState, question: string, heldOnly: HeldOnly, of: ChoicesOf): Chosen {
  const memory = keptOf(host);
  const last = memory.get(question);
  // One asked of an earlier state is answered whole, and the later answer kept.
  const had = last && last.rev <= state.rev ? last : undefined;
  // Taken out while it is changed: a blob found gone meanwhile would leave half of it.
  if (had) memory.delete(question);
  let kept: Kept = { rev: state.rev, parts: new Map(state.entries.map(({ p, head: [blob] }) => [p, blob])), titles: new Map(), back: new Map(), out: new Map() };
  let from = had ? sinceThen(state, had) : null;
  if (from) kept = { ...kept, titles: had!.titles, back: had!.back, out: had!.out };
  else from = everyPlace(state, heldOnly, of);
  const [back, out]: [number[], number[]] = [[], []];
  for (const title of titlesAt(state, from, heldOnly)) {
    const lists = listedOf(title, of);
    const none = !lists.includes(true);
    const turned: Turned = { rows: title.map(({ at: [i, row] }) => keyOf(state.entries[i]!.p, row)), back: [], out: [] };
    title.forEach(({ at: [i, row] }, k) => {
      const isHidden = has(state.hidden(i, heldOnly), row);
      if (lists[k]) {
        if (isHidden) turned.back.push(turned.rows[k]!);
      } else if ((none || !isHidden) && (of(i) ?? []).some((c) => has(c.passing(i), row))) turned.out.push(turned.rows[k]!);
    });
    if (turned.back.length + turned.out.length > 0) for (const key of turned.rows) kept.titles.set(key, turned);
    back.push(...turned.back);
    out.push(...turned.out);
  }
  change(kept.back, back, []);
  change(kept.out, out, []);
  if (!last || had) {
    memory.set(question, kept);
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

/** The rows whose titles a state may have otherwise than the one before it, whose answer for those is taken out of `had`; null when that is of no use. */
function sinceThen(state: IndexState, had: Kept): Place[] | null {
  const fresh = state.entries.flatMap(({ p }, i) => (had.parts.has(p) ? [] : [i]));
  if (state.entries.some(({ p, head: [blob] }) => (had.parts.get(p) ?? blob) !== blob)) return null;
  const from: Place[] = [];
  const again = new Set<number>();
  for (const i of fresh) {
    const { n } = state.parts[i]!;
    const { rows, count } = both([state.withMark(i, TWIN_CODED)], [state.absent(i)], n);
    if (from.length + count > MOST_ANEW) return null;
    for (const row of listed(rows, count, n)) from.push([i, row]);
    for (const [p, rows] of [...state.parts[i]!.changes.gone, ...[...state.parts[i]!.marksSaid].map(([p, { rows }]) => [p, rows] as const)]) for (const row of rows) again.add(keyOf(p, row));
  }
  // Those in a part that is no more are in a new one, or gone.
  const left = new Set([...had.parts.keys()].filter((p) => state.indexOf(p) === undefined));
  if (left.size > 0) for (const key of had.titles.keys()) if (left.has(Math.floor(key / 65_536))) again.add(key);
  if (again.size > MOST_ANEW) return null;
  const taken = new Set<Turned>();
  for (const key of again) {
    const turned = had.titles.get(key);
    if (turned) taken.add(turned);
    else for (const [i, row] of placesOf(state, [key])) if (has(state.withMark(i, TWIN_CODED), row)) from.push([i, row]);
  }
  for (const turned of taken) from.push(...placesOf(state, turned.rows));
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
