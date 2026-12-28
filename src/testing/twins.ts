// Which Scenes the index lists nowhere for another of their title (`index/twins.ts`), worked out from the rows alone, each
// beside every other: what the index's own marks are held against.

import { sourceOfId } from "../catalogue/scene-id.ts";
import { PLAYABLE } from "../index/marks.ts";
import type { IndexRow } from "../index/row.ts";
import { twinKeys } from "../index/twins.ts";
import { pairingCode } from "../matching/product-code.ts";

type Row = Pick<IndexRow, "id" | "title" | "released" | "fields" | "code"> & { underAge?: boolean };
const ORDER = ["javstash", "stashdb", "theporndb"];
const TWO_MONTHS = 62 * 86_400;
const dayOf = (row: Row) => Math.floor(row.released / 86_400) * 86_400;

/** Rows in groups, those that `are` one in one, or that go from one to another so. */
function grouped<T>(all: T[], are: (a: T, b: T) => boolean): T[][] {
  const left = new Set(all);
  const out: T[][] = [];
  for (const first of all) {
    if (!left.delete(first)) continue;
    const group = [first];
    for (const one of group) for (const other of left) if (are(one, other)) left.delete(other) && group.push(other);
    out.push(group);
  }
  return out;
}

/** The titles two or more of these rows are, those with one product code (`codes`) or by all there is to a title. */
function titlesOf(rows: Row[]): { titles: Row[][]; codes: Row[][]; isShared: (a: Row, b: Row) => boolean } {
  const own = rows.filter((r) => ORDER.includes(sourceOfId(r.id)));
  const codeOf = new Map(own.map((r) => [r, r.released === 0 ? null : pairingCode(r.code)]));
  const coded = grouped(own.filter((r) => codeOf.get(r) !== null), (a, b) => codeOf.get(a) === codeOf.get(b) && Math.abs(dayOf(a) - dayOf(b)) <= TWO_MONTHS);
  const codes = coded.filter((group) => group.length > 1 && new Set(group.map((r) => sourceOfId(r.id))).size === group.length && group.every((a) => group.every((b) => Math.abs(dayOf(a) - dayOf(b)) <= TWO_MONTHS)));
  const keys = new Map(own.map((r) => [r, new Set(twinKeys(r))]));
  const ofOtherStudio = (a: Row, b: Row): boolean => sourceOfId(a.id) === sourceOfId(b.id) && sourceOfId(a.id) !== "javstash" && !!a.fields.studio && !!b.fields.studio && a.fields.studio !== b.fields.studio;
  const isShared = (a: Row, b: Row): boolean =>
    codeOf.has(a) && codeOf.has(b) && ((codeOf.get(a) !== null && codeOf.get(a) === codeOf.get(b) && Math.abs(dayOf(a) - dayOf(b)) <= TWO_MONTHS && !ofOtherStudio(a, b)) || [...keys.get(a)!].some((k) => keys.get(b)!.has(k)));
  const stashdb = own.filter((r) => sourceOfId(r.id) === "stashdb");
  const pairs = own.filter((r) => sourceOfId(r.id) === "theporndb").flatMap((theirs) => {
    const twins = stashdb.filter((r) => [...keys.get(theirs)!].some((k) => keys.get(r)!.has(k)));
    return twins.length === 1 ? [[theirs, twins[0]!]] : [];
  });
  const linked = [...codes, ...pairs];
  const groupsOf = new Map(linked.flat().map((r) => [r, linked.filter((group) => group.includes(r))]));
  return { titles: grouped([...groupsOf.keys()], (a, b) => groupsOf.get(a)!.some((group) => group.includes(b))), codes, isShared };
}

/** Which of these rows are in no list for a Performer under 18: one with one in it, one that shares its product code (not with one of its source and another Studio) or all there is to a title with such a row, and the others of their titles. */
export function leftOutOf(rows: Row[]): Set<string> {
  const { titles, isShared } = titlesOf(rows);
  const barred = rows.filter((row) => row.underAge);
  const out = new Set(rows.filter((row) => row.underAge || barred.some((other) => isShared(row, other))));
  return new Set([...out, ...titles.filter((title) => title.some((row) => out.has(row))).flat()].map((row) => row.id));
}

const isPlayable = (row: Row) => Object.entries(PLAYABLE).some(([field, value]) => row.fields[field] === value);

/** Which of these rows are not listed, each with the one that is; `heldOnly`: the sources only whose Scenes held in Ether are. */
export function twinsNotListed(rows: Iterable<Row>, heldOnly: string[] = []): Map<string, string> {
  const shows = (row: Row) => row.fields.held === "yes" || !heldOnly.includes(sourceOfId(row.id));
  const rank = (row: Row) => ORDER.indexOf(sourceOfId(row.id));
  return new Map(titlesOf([...rows]).titles.flatMap((title) => title.flatMap((row): [string, string][] => {
    const before = title.filter((other) => rank(other) < rank(row) && shows(other)).sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1));
    return before.length > 0 && !isPlayable(row) ? [[row.id, before[0]!.id]] : [];
  })));
}

/** Of a query rows must pass one of: the ids that pass it, and those with a Tag or Studio it leaves out. */
interface Passing {
  passing: ReadonlySet<string>;
  leftOut: ReadonlySet<string>;
}
/** The rows a list has that must pass one of `any` (`index/chosen.ts`), and of the others of their titles the one listed. */
export function listedOf(rows: Row[], any: Passing[], heldOnly: string[] = []): { listed: Set<string>; as: Map<string, string> } {
  const minors = leftOutOf(rows);
  const shows = (row: Row) => !minors.has(row.id) && (row.fields.held === "yes" || !heldOnly.includes(sourceOfId(row.id)));
  const rank = (row: Row) => ORDER.indexOf(sourceOfId(row.id));
  const { titles, codes } = titlesOf(rows);
  const [as, listed] = [new Map<string, string>(), new Set(rows.filter((row) => shows(row) && any.some(({ passing }) => passing.has(row.id))).map((row) => row.id))];
  for (const title of titles) {
    const coded = codes.some((group) => title.includes(group[0]!));
    const passes = title.filter((row) => shows(row) && (!coded || any.some(({ passing, leftOut }) => passing.has(row.id) && (isPlayable(row) || !title.some((other) => leftOut.has(other.id))))));
    passes.sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1));
    for (const row of title) {
      if (passes.includes(row) && (rank(row) === rank(passes[0]!) || isPlayable(row))) continue;
      listed.delete(row.id);
      if (passes[0]) as.set(row.id, passes[0].id);
    }
  }
  return { listed, as };
}

/** For each row any list may have and that is listed, itself and those not listed whose product code it has: what it is found by. */
export function foundBy<T extends Row>(rows: T[]): Map<T, T[]> {
  const [not, minors] = [twinsNotListed(rows), leftOutOf(rows)];
  const { codes } = titlesOf(rows);
  const rank = (row: Row) => ORDER.indexOf(sourceOfId(row.id));
  return new Map(rows.filter((r) => !not.has(r.id) && !minors.has(r.id)).map((row) => [row, [row, ...codes.filter((group) => group.includes(row)).flatMap((group) => group.filter((other) => not.has(other.id) && rank(other) > rank(row)) as T[])]]));
}
