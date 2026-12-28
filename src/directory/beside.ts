// What was told since a table was made, as rows beside it (`state.ts`): who is one of those there are already is shown so at once, where that needs no look at
// all of them. The other rules wait until the rows are put in the table (`pairs.ts`).
//
// - **By a link of their source's,** or where it merged them into another (`Facts.is`).
// - **By name, letter for letter:** a Tag, and a Studio, new to one source and known to another.

import type { NameKind } from "../catalogue/kind.ts";
import { changesTo, type Change, type Facts } from "./facts.ts";
import { rankOf } from "./pairs.ts";
import type { Rows } from "./state.ts";
import type { Table } from "./table.ts";

/** A row wherever it is: what came now, else beside the table, else in it. */
interface Spot {
  no: number;
  lead: number;
  rank: number;
  /** As it is to be, where it is among what came now. */
  change?: Change;
  part?: Table;
  row?: number;
}

/** The rows that are anew by what was told: each of `added`'s own, or in place of one of the table's, with its place there. */
export function besideOf(kind: NameKind, rows: Rows, told: readonly Facts[]): Change[] {
  const { table, added, replaced } = rows;
  const changes = changesTo(kind, table, told, rows);
  if (changes.length === 0) return changes;
  const byId = new Map<string, Change>();
  const byNumber = new Map<number, Change>();
  const byName = new Map<string, Change[]>();
  /** Those shown for a row, by its `no`. */
  const led = new Map<number, Set<Change>>();
  const lead = (change: Change, to: number): void => {
    led.get(change.draft.values.lead ?? 0)?.delete(change);
    change.draft.values.lead = to;
    led.set(to, (led.get(to) ?? new Set()).add(change));
  };
  let next = added.head.next;
  const fresh = new Set<Change>();
  for (const change of changes) {
    const { draft } = change;
    if (draft.values.no === undefined) {
      draft.values.no = next++;
      fresh.add(change);
    }
    byId.set(draft.id, change);
    byNumber.set(draft.values.no, change);
    byName.set(draft.name, [...(byName.get(draft.name) ?? []), change]);
    if (draft.values.lead) lead(change, draft.values.lead);
  }
  const spotOf = (change: Change): Spot => ({ no: change.draft.values.no!, lead: change.draft.values.lead ?? 0, rank: rankOf(change.draft.id, change.draft.id === change.draft.name), change });
  const spotAt = (part: Table, row: number): Spot => {
    const no = part.column("no")[row]!;
    const change = byNumber.get(no);
    return change ? spotOf(change) : { no, lead: part.column("lead")[row]!, rank: rankOf(part.idOf(row), part.isNamedOnly(row)), part, row };
  };
  const numbered = (no: number): Spot | null => {
    const change = byNumber.get(no);
    if (change) return spotOf(change);
    for (const part of [added, table]) {
      const row = part.rowNumbered(no);
      if (row !== -1) return spotAt(part, row);
    }
    return null;
  };
  const shownFor = (no: number): Spot => {
    const spot = numbered(no)!;
    return spot.lead === 0 ? spot : (numbered(spot.lead) ?? spot);
  };
  /** A row as one that came now, to be changed. */
  const changeOf = ({ change, part, row, no }: Spot): Change => {
    if (change) return change;
    const made: Change = { draft: part!.draftOf(row!), row: part === table ? row! : -1, added: part === added ? row! : -1 };
    changes.push(made);
    byNumber.set(no, made);
    byId.set(made.draft.id, made);
    if (made.draft.values.lead) lead(made, made.draft.values.lead);
    return made;
  };
  /** Shows the one for the other, whoever it is shown for too: as told, unless the other's source goes first. By their `no`: each join may change where any of them is. */
  const join = (one: number, other: number): void => {
    let [from, to] = [shownFor(one), shownFor(other)];
    if (from.no === to.no) return;
    if (to.rank > from.rank) [from, to] = [to, from];
    const before = from.no;
    const theirs = from.change && fresh.has(from.change) ? [] : [added, table].flatMap((part) => part.rowsLedBy(before).filter((row) => part === added || !replaced.has(row)).map((row) => spotAt(part, row)));
    for (const one of theirs) if (!one.change) changeOf(one);
    for (const one of [changeOf(from), ...(led.get(before) ?? [])]) lead(one, to.no);
  };

  const wanted = changes.flatMap(({ draft: { is, above } }) => [is, above].filter((id) => id !== undefined));
  const [old, newer] = [table.rowsOf(wanted), added.rowsOf(wanted)];
  const spotOfId = (id: string): Spot | null => {
    const change = byId.get(id);
    if (change) return spotOf(change);
    const [part, row] = newer.has(id) ? [added, newer.get(id)!] : [table, old.get(id)];
    return row === undefined ? null : spotAt(part, row);
  };
  const isUnnamed = ({ change, part, row }: Spot) => (change ? change.draft.name === "" : part!.isUnnamed(row!));
  for (const change of [...changes]) {
    const { draft } = change;
    const above = draft.above ? spotOfId(draft.above) : null;
    if (above) {
      draft.values.above = above.no;
      delete draft.above;
    }
    const is = draft.is && !draft.values.lead ? spotOfId(draft.is) : null;
    // One without a name is in no list, and would take the other out of it.
    if (is && draft.name !== "" && !isUnnamed(is)) join(draft.values.no!, is.no);
    if (kind === "performer" || !fresh.has(change) || draft.name === "") continue;
    const named = [table, added].flatMap((part) => part.rowsNamed(draft.name).filter((row) => part === added || !replaced.has(row)).map((row) => part.column("no")[row]!));
    for (const no of [...named, ...byName.get(draft.name)!.map((other) => other.draft.values.no!)]) if (no !== draft.values.no) join(draft.values.no!, no);
  }
  for (const { draft, row } of changes) if (row !== -1) draft.values.over = row + 1;
  table.place(changes.map(({ draft }) => draft));
  return changes;
}
