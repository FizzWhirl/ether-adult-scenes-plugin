// Which rows of the lists' table are one Performer, Studio or Tag (docs/scene-index/spec.md, "The lists"), decided as Background work makes the table, for
// its new rows against all there are, by the rules there were:
//
// - **A Performer** by their source's link to them on another, as they came (`beside.ts`); else a name or alias in common with the same whole birthday or a web address in common, and
//   never when two whole birthdays differ, nor when it fits two (`theporndb/performer-pairs.ts`). A shared name alone joins nobody.
//   A link that came before whom it is to is found here (`linkedBefore`).
// - **A Studio** by its name letter for letter, as Scenes are listed by it; or by name, case and a web ending aside, and web address.
// - **A Tag** by its name letter for letter, or by the name it had before StashDB renamed it.
// - And whoever was paired as a Scene was kept (`known`).
//
// StashDB's walk tells no web address, JAVStash's none of a Studio and its sync none at all, so where that alone would decide they are asked for it (`TO_ASK`, `task.ts`).
//
// Of rows that are one, StashDB's is shown, else JAVStash's, else ThePornDB's. What the one shown lacks to be filtered and sorted by it has from the others.

import type { NameKind } from "../catalogue/kind.ts";
import { isStashDbId, isThePornDbId, sourceOfId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { personName, plain, withoutWebEnding } from "../matching/fold-name.ts";
import { linkOf } from "../theporndb/performer-pairs.ts";
import { numberOf } from "./facts.ts";
import { TO_ASK, type Column, type ColumnName, type Table, WORDED } from "./table.ts";

const ORDER = ["stashdb", "javstash", "theporndb", "local"];
/** Whose row is shown for another's: the lower. A name no source gave an id for stands for nothing when there is one. */
export const rankOf = (id: string, isNamedOnly: boolean): number => ORDER.indexOf(sourceOfId(id)) + (isNamedOnly ? 10 : 0);

interface Paired {
  /** The columns that are anew. */
  columns: Partial<Record<ColumnName, Column>>;
  /** Rows joined now, or while they were beside the table, each with the one it is shown as. */
  found: { id: string; as: string }[];
}
/** What a row has from those it is shown for where its own source told none. */
const FILLED = [...WORDED, "born", "added", "career"] as const satisfies readonly ColumnName[];

/**
 * The rows of this table joined: those already so, those `known` (each id with the one it is shown as, in its sources' own words), and what the rules say of the
 * rows in `fresh`, by `no`.
 */
export function pairs(kind: NameKind, table: Table, fresh: ReadonlySet<number>, known: Iterable<[id: string, as: string]>): Paired {
  const lead = table.column("lead").slice();
  const no = table.numbered().column("no");
  const found: Paired["found"] = [];
  const [scenes, asked] = [table.column("scenes").slice(), table.column("asked").slice()];
  const columns: Paired["columns"] = {};
  let asks = false;
  const ask = (row: number): void => {
    if (asked[row] !== 0) return;
    asked[row] = TO_ASK;
    asks = true;
  };
  /** What is anew, once all are joined. `count`: how many were. */
  const settled = (): Paired => {
    if (asks) columns.asked = asked;
    if (joined === 0) return { columns, found };
    columns.lead = lead;
    columns.scenes = scenes;
    const led: [row: number, to: number][] = [];
    for (let row = 0; row < lead.length; row++) if (lead[row] !== 0) led.push([row, table.rowNumbered(lead[row]!)]);
    for (const name of FILLED) {
      if (!table.has(name)) continue;
      const had = table.column(name);
      let out: Column | null = null;
      for (const [row, to] of led) if (had[row] !== 0 && (out ?? had)[to] === 0) (out ??= had.slice())[to] = had[row]!;
      if (out) columns[name] = out;
    }
    return { columns, found };
  };
  let joined = 0;
  const leaders = new Set<number>();
  for (let row = 0; row < lead.length; row++) if (lead[row] !== 0) leaders.add(lead[row]!);
  const shown = (row: number): number => (lead[row] === 0 ? row : table.rowNumbered(lead[row]!));
  const rank = (row: number): number => rankOf(table.idOf(row), table.isNamedOnly(row));
  /** Shows the one of these for the other, and says so when `tell`: as told, unless the other's source goes first. */
  const join = (row: number, as: number, tell: boolean): void => {
    let [from, to] = [shown(row), shown(as)];
    if (from === to) return;
    if (rank(to) > rank(from)) [from, to] = [to, from];
    if (leaders.delete(no[from]!)) {
      for (let at = lead.indexOf(no[from]!); at !== -1; at = lead.indexOf(no[from]!, at + 1)) {
        lead[at] = no[to]!;
        if (tell) found.push({ id: table.idOf(at), as: table.idOf(to) });
      }
    }
    leaders.add(no[to]!);
    lead[from] = no[to]!;
    // Until they are counted together.
    scenes[to]! += scenes[from]!;
    joined++;
    if (tell) found.push({ id: table.idOf(from), as: table.idOf(to) });
  };

  const rows = [...fresh].map((n) => table.rowNumbered(n)).filter((row) => row !== -1);
  // Those joined beside the table: one shown that has no Scene of its own has theirs.
  const without = new Set<number>();
  for (const row of rows) {
    if (lead[row] === 0) continue;
    const to = shown(row);
    if (scenes[to] === 0) without.add(to);
    if (without.has(to)) scenes[to]! += scenes[row]!;
    joined++;
    if (kind !== "tag") found.push({ id: table.idOf(row), as: table.idOf(to) });
  }
  const given = [...known];
  const at = table.rowsOf(given.flat());
  for (const [id, as] of given) {
    const [row, to] = [at.get(id), at.get(as)];
    // One without a name yet is in no list, and would take the other out of it. A Performer's are kept with whom each is; a Studio's only with the one there are others of.
    if (row !== undefined && to !== undefined && !table.isUnnamed(row) && !table.isUnnamed(to)) join(row, to, kind === "studio");
  }
  if (kind !== "performer") {
    for (const row of rows) for (const other of table.rowsNamed(table.named(row).name)) if (other !== row) join(row, other, kind === "studio");
  }
  if (kind === "tag") {
    // Its other names are asked for by its name.
    for (const row of rows) if (table.isNamedOnly(row) && lead[row] === 0) ask(row);
    return settled();
  }

  const compared = kind === "performer" ? personName : (name: string) => plain(withoutWebEnding(name));
  const namesOf = (row: number): string[] => {
    const { name, also } = table.named(row);
    return [name, ...also].map(compared).filter(Boolean);
  };
  for (const [row, to] of linkedBefore(table, rows)) {
    // Two of one source are never one for what another source links to, nor for who that one is shown as.
    if (table.isUnnamed(row) || table.isUnnamed(to) || shown(row) === shown(to) || sourceOfId(table.idOf(shown(row))) === sourceOfId(table.idOf(shown(to)))) continue;
    // The table has the address as a number, which two may have: a name in common settles it, else its source is asked again, and tells the address itself.
    const names = new Set(namesOf(row));
    if (namesOf(to).some((name) => names.has(name))) join(row, to, true);
    else if (asked[row] !== TO_ASK) {
      asked[row] = TO_ASK;
      asks = true;
    }
  }
  /** For each of the lower-ranked rows, those it may be. */
  const candidates = new Map<number, Set<number>>();
  for (const [a, b] of sharingNames(table, rows)) {
    const [ra, rb] = [rank(a), rank(b)];
    if (ra === rb || shown(a) === shown(b)) continue;
    const [row, other] = ra > rb ? [a, b] : [b, a];
    candidates.set(row, (candidates.get(row) ?? new Set()).add(other));
  }
  const born = table.column("born");
  /** A row whose web addresses its source was not asked for yet. */
  const unasked = (row: number): boolean => [0, TO_ASK].includes(asked[row]!) && ["stashdb", "javstash"].includes(sourceOfId(table.idOf(row)));
  const isDay = (n: number) => n % 100 !== 0;
  for (const [row, others] of candidates) {
    if (sourceOfId(table.idOf(shown(row))) === "stashdb") continue;
    const names = new Set(namesOf(row));
    const links = new Set(table.linksOf(row));
    const fits: number[] = [];
    const maybe: number[] = [];
    for (const other of others) {
      // Their numbers agree: seldom are the names not the same.
      if (!namesOf(other).some((name) => names.has(name))) continue;
      const [a, b] = [born[row]!, born[other]!];
      const bothDays = isDay(a) && isDay(b);
      if (bothDays && a !== b) continue;
      const theirs = table.linksOf(other);
      if (bothDays || theirs.some((link) => links.has(link))) fits.push(shown(other));
      else {
        const lacking = [row, other].filter((one) => table.linksOf(one).length === 0);
        // One whose source was asked, or that no source is asked of, has none.
        if (!lacking.some((one) => !unasked(one))) maybe.push(...lacking);
      }
    }
    // StashDB's before another's: who fits two there is told apart by nothing.
    const best = [...new Set(fits)].sort((a, b) => rank(a) - rank(b));
    if (best.length > 0 && (best.length === 1 || rank(best[0]!) !== rank(best[1]!))) join(row, best[0]!, true);
    else if (best.length === 0) maybe.forEach(ask);
  }
  return settled();
}

/** A Performer's own page at StashDB or ThePornDB, as other sources link to it. */
const pageOf = (id: string): string | null =>
  isStashDbId(id) ? linkOf(`https://stashdb.org/performers/${id}`) : isThePornDbId(id) ? linkOf(`https://theporndb.net/performers/${thePornDBUuidOf(id)}`) : null;

/** Rows with a web address that may be the page of one of `rows`, each with that one: of two sources, the one walked last brings whom the other linked to long before. */
function* linkedBefore(table: Table, rows: number[]): Generator<[row: number, to: number]> {
  if (!table.has("links")) return;
  const pages = new Map<number, number>();
  for (const row of rows) {
    const page = pageOf(table.idOf(row));
    if (page) pages.set(numberOf(page), row);
  }
  if (pages.size === 0) return;
  const { counts, values } = table.list("links");
  let at = 0;
  for (let row = 0; row < counts.length; row++) {
    for (const end = at + counts[row]!; at < end; at++) {
      const to = pages.get(values[at]!);
      if (to !== undefined && to !== row) yield [row, to];
    }
  }
}

/** Pairs of rows with a name in common, one of `rows` in each: a look at every name of the table. */
function* sharingNames(table: Table, rows: number[]): Generator<[number, number]> {
  const { counts, values } = table.list("names");
  const wanted = new Map<number, number[]>();
  // One bit in eight thousand says that a name is not among them without a look in the map.
  const maybe = new Uint8Array(65_536);
  const fresh = new Set(rows);
  for (const row of rows) {
    for (const name of table.namesOf(row)) {
      const have = wanted.get(name);
      if (have) have.push(row);
      else wanted.set(name, [row]);
      maybe[name & 65_535] = 1;
    }
  }
  if (wanted.size === 0) return;
  let at = 0;
  for (let row = 0; row < counts.length; row++) {
    for (const end = at + counts[row]!; at < end; at++) {
      const name = values[at]!;
      if (maybe[name & 65_535] === 0) continue;
      for (const other of wanted.get(name) ?? []) if (other !== row && (!fresh.has(row) || row < other)) yield [row, other];
    }
  }
}
