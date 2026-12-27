// What a row listed for another of its product code (`twins.ts`) has from that one: a JAVStash title is found by the
// English title, the Performers, the Studio and the Tags its StashDB record gives it.
//
// Worked out as a list asks by one of these, of the rows found that are not listed (`TWIN_BY_CODE`): each by its code, where the other is. A list that asks by
// none costs nothing more, nor does an index with no such row. What a question asks besides (a date, a length, an age, a mark, what it leaves
// out) is asked of the row listed alone; what every list asks of its rows, `chosen.ts` asks of each.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { ALL, both, listed, type Rows } from "./rows.ts";
import type { CodeSide } from "./part-format.ts";
import type { IndexState } from "./state.ts";
import { TWIN_BY_CODE } from "./terms.ts";
import { isNear } from "./titles.ts";

/** A row, by its part's place in the state. */
export type Place = readonly [i: number, row: number];
/** Rows by their part, in order. */
export type ByPart = ReadonlyMap<number, Uint16Array>;
export const NOWHERE: ByPart = new Map();

/** For each part with any, the rows not listed for another of their product code. */
export const codeTwins = (state: IndexState): ReadonlyMap<number, Rows> =>
  state.once("codeTwins", () => new Map(state.parts.flatMap((part, i): [number, Rows][] => {
    const { rows, count } = both([state.withMark(i, TWIN_BY_CODE)], [state.absent(i)], part.n);
    return count === 0 ? [] : [[i, rows]];
  })));

const HIDDEN_BY: readonly (readonly [of: CodeSide, by: readonly CodeSide[]])[] = [["stashdbCodes", ["javstashCodes"]], ["theporndbCodes", ["javstashCodes", "stashdbCodes"]]];

/**
 * Of a StashDB row by its part's head and its place, the JAVStash one of its code: found once in an instance, by the same, as a list that finds
 * thousands would look for them all again after every change. It stays so while both rows do.
 */
const javStashsOf = instanceMemory(() => new Map<string, Map<number, readonly [head: string, row: number]>>());

/** The rows of a source before its own that each of these of `codeTwins` has the product code of, by `i * 65536 + row`. */
export function othersOf(state: IndexState, host: Host, rows: ReadonlyMap<number, Uint16Array>): ReadonlyMap<number, readonly Place[]> {
  const known = state.once("othersOf", () => new Map<number, readonly Place[]>());
  const memory = javStashsOf(host);
  const headOf = (i: number): string => state.entries[i]!.head[0];
  const byHead = state.once("byHead", () => new Map(state.entries.map((_, i) => [headOf(i), i])));
  // Parts merged into another since are asked for no more.
  if (memory.size > byHead.size) for (const head of memory.keys()) if (!byHead.has(head)) memory.delete(head);
  const lacks = new Map<number, number[]>();
  for (const [i, own] of rows) {
    const had = memory.get(headOf(i));
    const more: number[] = [];
    for (const row of own) {
      if (known.has(i * 65_536 + row)) continue;
      const place = had?.get(row);
      const j = place && byHead.get(place[0]);
      if (j !== undefined && !state.isGone(j, place![1])) known.set(i * 65_536 + row, [[j, place![1]]]);
      else more.push(row);
    }
    if (more.length > 0) lacks.set(i, more);
  }
  for (const [of, by] of HIDDEN_BY) {
    const byKey = new Map<number, { place: Place; released: number; others: Place[] }[]>();
    for (const [i, own] of lacks) {
      const part = state.parts[i]!;
      for (const [row, [key]] of part.twinKeysOf(of, own)) {
        const others: Place[] = [];
        known.set(i * 65_536 + row, others);
        const mine = { place: [i, row] as const, released: part.releasedAt(row), others };
        const have = byKey.get(key!);
        if (have) have.push(mine);
        else byKey.set(key!, [mine]);
      }
    }
    if (byKey.size === 0) continue;
    for (const side of by) {
      state.findTwins(side, byKey.keys(), (key, i, row) => {
        const released = state.parts[i]!.releasedAt(row);
        for (const own of byKey.get(key)!) if (isNear(own.released, released)) own.others.push([i, row]);
      });
    }
    if (of !== "stashdbCodes") continue;
    for (const { place: [i, row], others: [other] } of [...byKey.values()].flat()) {
      if (!other) continue;
      const to = memory.get(headOf(i)) ?? new Map<number, readonly [string, number]>();
      memory.set(headOf(i), to.set(row, [headOf(other[0]), other[1]]));
    }
  }
  return known;
}

/** Some rows by part, in order and each once. */
export function byPart(places: Iterable<Place>): ByPart {
  const out = new Map<number, Set<number>>();
  for (const [i, row] of places) {
    const have = out.get(i);
    if (have) have.add(row);
    else out.set(i, new Set([row]));
  }
  return new Map([...out].map(([i, rows]) => [i, Uint16Array.from(rows).sort()]));
}

/** Of `codeTwins`, those among the rows a part gives (null: none), by part. */
export function twinsAmong(state: IndexState, rowsOf: (i: number) => Rows | null): Map<number, Uint16Array> {
  const out = new Map<number, Uint16Array>();
  for (const [i, twins] of codeTwins(state)) {
    const rows = rowsOf(i);
    if (!rows || (rows !== ALL && rows.length === 0)) continue;
    const { n } = state.parts[i]!;
    const found = both([rows, twins], [], n);
    if (found.count > 0) out.set(i, listed(found.rows, found.count, n));
  }
  return out;
}

/** The rows listed for those a question finds: `rowsOf` gives what it finds of a part. */
export function carried(state: IndexState, host: Host, rowsOf: (i: number) => Rows | null): ByPart {
  if (codeTwins(state).size === 0) return NOWHERE;
  const found = twinsAmong(state, rowsOf);
  if (found.size === 0) return NOWHERE;
  const others = othersOf(state, host, found);
  return byPart([...found].flatMap(([i, rows]) => [...rows].flatMap((row) => others.get(i * 65_536 + row) ?? [])));
}
