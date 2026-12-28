// The Background work that keeps the lists of Performers, Studios and Tags (docs/scene-index/spec.md, "The lists"): what was told since is put in the
// table, rows of several sources that are one are joined (`pairs.ts`), and all are counted (`count.ts`). No Viewer waits for any of it: until then a list
// has the new rows beside the table (`state.ts`).
//
// - **What came since goes in** once it is a sixteenth of the table, 2,000 rows, or a day old: each time all of the table is written anew, some 30 MB of every source's Performers.
// - **Many small notes are gathered** in few.
// - **They are counted** soon after an install; at once when what is listed changes (What to import, a source's key or card); again when the index has grown
//   by half, and when a source's walk ends; and once a day while the index changes, if somebody used the list in the last week. Only the numbers are written then.
// - **Its source is asked** of a row it told too little of, some at a time and each once: StashDB for the web addresses of one who may be another source's, and for
//   the ids and other names of Tags, which JAVStash is asked for next; and for whom the index has under an id nobody told of.
// - A list being scrolled keeps the table it is of: none is made meanwhile that would take it away, but for what the Owner changed.

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { readIndexFilling } from "../catalogue/index-filling.ts";
import { everWritten } from "../catalogue/scene-writes.ts";
import { CATALOGUE_SOURCES } from "../catalogue/source.ts";
import { indexHasAllOf, keyWhileAsked, sourceAsked } from "../catalogue/source-asked.ts";
import type { Host } from "../host.ts";
import { javStashFor } from "../javstash/key.ts";
import { javStashRefused } from "../javstash/refusals.ts";
import { PERFORMERS_BY_ID, type StashDB } from "../stashdb/client.ts";
import { stashdbFor } from "../stashdb/key.ts";
import { FIRST, QUEUE } from "../work/chooser.ts";
import { stopped, type Task, type TaskStep } from "../work/task.ts";
import { countOn, countsNow, forgetCount, numbered, together, type Numbers } from "./count.ts";
import { type Names, namesShown } from "../javstash/names.ts";
import { type Change, changesTo, named, ownNames, performerFacts, studioFacts, tagFacts, type Facts } from "./facts.ts";
import { knownPairs, notePairs } from "./known-pairs.ts";
import { pairs } from "./pairs.ts";
import { gatherNotes, inUse, isScrolled, keepNotes, keepTable, KINDS, lackedBy, lastRead, letGoOfBefore, NOTES_BESIDE, notesOf, overTables, readNotes, readTables, rowsFor, rowsIn, tableOf, type Rows, type Tables } from "./state.ts";
import { JAVSTASH_SHAPE, LENT, TO_ASK, type Column, type ColumnName, type Table } from "./table.ts";

const WORDS: Record<NameKind, string> = { studio: "Studios", tag: "Tags", performer: "Performers" };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A list somebody used this lately is counted again each day. */
const LATELY_MS = 7 * DAY;
/** The index has grown by so much that the numbers order nothing. */
const GROWN = 1.5;
/** What came since is put in the table at this share of its rows, and at so many at most: a list reads them all beside it. */
const SHARE = 1 / 16;
const MOST_BESIDE = 2_000;
/** Names asked of a source in one request. */
const NAMES_AT_ONCE = 100;
const STUDIOS_AT_ONCE = 25;

type Now = Awaited<ReturnType<typeof countsNow>> & { walking: boolean };
type Due = "name anew" | "count now" | "put in" | "gather" | "count" | "ask";

/** Whether a source's Scenes are still being brought in. */
async function isWalking(host: Host): Promise<boolean> {
  for (const source of CATALOGUE_SOURCES) if (!(await indexHasAllOf(host, source)) && (await sourceAsked(host, source))) return true;
  return false;
}

/** Without what is held they would be counted again at once; where no Scene was ever written, nothing is. */
const isFilled = async (host: Host): Promise<boolean> => (await readIndexFilling(host)).held === "in" || !(await everWritten(host));

/** What there is to do for a kind. */
async function dueOf(host: Host, kind: NameKind, now: number, current: () => Promise<Now>): Promise<Due | null> {
  const tables = await readTables(host, kind);
  const { now: made, before, lost } = tables;
  if (lost && (await isFilled(host))) return "count";
  const all = await notesOf(host, kind);
  const within = new Set(made?.notes ?? []);
  const notes = all.filter((key) => !within.has(key));
  const beside = rowsIn(notes);
  if (!made && beside === 0) return null;
  const age = now - (made?.head.at ?? 0);
  // The Owner chose the other names of JAVStash's Performers, or other Scenes to be listed: no list goes on as it was.
  if (kind === "performer" && made && (made.head.by ?? "latin") !== (await namesShown(host))) return "name anew";
  if (made?.counted && (await isFilled(host)) && made.counted.asked !== (await current()).asked) return "count now";
  // The one before is let go as the next is made.
  if (!before || !(await inUse(host, kind, before.head.at, now))) {
    if (beside > 0 && (beside >= Math.min(MOST_BESIDE, (made?.head.rows ?? 0) * SHARE) || age >= DAY)) return "put in";
    if (await isToGather(host, kind, notes, now)) return "gather";
    if (made && (await isFilled(host)) && (await isToCount(host, kind, tables, now, current))) return "count";
  }
  return made && made.asks > 0 && (await askable(host, kind)).length > 0 ? "ask" : null;
}

/** Not while a list is scrolled, whose pages go by the notes of its first, but for so many that Ether's keys may run out. */
const isToGather = async (host: Host, kind: NameKind, notes: string[], now: number): Promise<boolean> =>
  notes.length >= NOTES_BESIDE && rowsIn(notes) < notes.length * 50 && (notes.length >= 10 * NOTES_BESIDE || !(await isScrolled(host, kind, now)));

async function isToCount(host: Host, kind: NameKind, { now: made }: Tables, now: number, current: () => Promise<Now>): Promise<boolean> {
  const last = made?.counted;
  if (!last) return true;
  const { counts, walking } = await current();
  if (counts.view.size >= last.size * GROWN || (last.walking && !walking)) return true;
  return counts.view.mark !== last.mark && now - last.at >= DAY && now - (await lastRead(host, kind)) < LATELY_MS;
}

async function next(host: Host, now: number): Promise<{ kind: NameKind; due: Due; current: () => Promise<Now> } | null> {
  let known: Promise<Now> | undefined;
  const current = () => (known ??= (async () => ({ ...(await countsNow(host)), walking: await isWalking(host) }))());
  for (const want of ["name anew", "count now", "put in", "gather", "count", "ask"] as const) {
    for (const kind of KINDS) {
      const due = await dueOf(host, kind, now, current);
      if (due === want) return { kind, due, current };
    }
  }
  return null;
}

/** The rows whose line begins with another name than the one to show: JAVStash's once the Owner chose, and those that show the name of one they are shown for. */
function misnamed(table: Table, by: Names): Change[] {
  const out: Change[] = [];
  const change = (row: number, lent?: string) => {
    const had = table.draftOf(row);
    const draft = named(had, by, lent);
    if (draft.name !== had.name || (draft.values.own ?? 0) !== (had.values.own ?? 0)) out.push({ draft, row, added: -1 });
  };
  const own = table.column("own");
  const lead = table.column("lead");
  const lentTo = new Map<number, string>();
  const isAnew = (table.head.by ?? "latin") !== by;
  const shape = table.numbered().readText().column("shape");
  for (let row = shape.indexOf(JAVSTASH_SHAPE); row !== -1; row = shape.indexOf(JAVSTASH_SHAPE, row + 1)) {
    if (isAnew) change(row);
    // StashDB's row of who JAVStash has too has JAVStash's own name, where that is what shows (docs/javstash/spec.md, "Names").
    if (by === "javstash" && lead[row] !== 0) lentTo.set(table.rowNumbered(lead[row]!), ownNames(table.draftOf(row)).name);
  }
  for (const [row, name] of lentTo) change(row, name);
  for (let row = own.indexOf(LENT); row !== -1; row = own.indexOf(LENT, row + 1)) if (!lentTo.has(row)) change(row);
  return out;
}

/** Makes the table anew: with what came since, joined, and with these numbers. */
async function make(host: Host, kind: NameKind, now: number, numbers?: Numbers, asked = ""): Promise<number> {
  await letGoOfBefore(host, kind);
  const { now: made } = await readTables(host, kind);
  const all = await notesOf(host, kind);
  const within = new Set(made?.notes ?? []);
  const notes = all.filter((key) => !within.has(key));
  const at = Math.max(now, (made?.head.at ?? 0) + 1);
  let table = tableOf(host, kind, made);
  const changes = notes.length > 0 ? changesTo(kind, table, await readNotes(host, notes)) : [];
  if (changes.length > 0) table = table.with(changes, at);
  let own: Column | undefined;
  if (numbers) {
    const found = await numbered(host, kind, table, numbers);
    ({ own } = found);
    if (found.lacking.length > 0) {
      table = table.with(found.lacking.map((draft) => ({ draft, row: -1 })), at);
      ({ own } = await numbered(host, kind, table, numbers));
    }
  }
  const drafts = changes.map(({ draft }) => draft);
  const fresh = new Set(table.rowsOf(drafts.map((d) => d.id)).values());
  const numbersOf = table.column("no");
  const { columns, found } = pairs(kind, table, new Set([...fresh].map((row) => numbersOf[row]!)), new Map(drafts.flatMap((d) => (d.is ? [[d.id, d.is] as const] : []))), await knownPairs(host, kind, table));
  if (own) columns.scenes = together(table, own, columns.lead ?? table.column("lead"));
  await notePairs(host, kind, found);
  const anew = Object.fromEntries(Object.entries(columns).filter(([name, column]) => !same(table.column(name as ColumnName), column)));
  table = table.withColumns(anew as Partial<Record<ColumnName, Column>>, at);
  if (kind === "performer") {
    const by = await namesShown(host);
    const names = misnamed(table, by);
    if (names.length > 0) table = table.with(names, at);
    table.head.by = by;
  }
  const asks = countOf(table.column("asked"), TO_ASK);
  const counted = numbers ? { at: now, asked, mark: numbers.mark, size: numbers.size, ...(numbers.walking ? { walking: true as const } : {}) } : made?.counted;
  await keepTable(host, kind, table, all, asks, counted);
  return table.rows;
}
const same = (a: Column, b: Column): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
function countOf(column: Column, wanted: number): number {
  let n = 0;
  for (let at = column.indexOf(wanted); at !== -1; at = column.indexOf(wanted, at + 1)) n++;
  return n;
}

interface Asked {
  id: string;
  name: string;
}
/** The rows to ask a source of, as they are now, of those `may` be asked. */
function toAsk({ table, added, replaced }: Rows, most: number, may: (id: string) => boolean): Asked[] {
  const out: Asked[] = [];
  for (const part of [table, added]) {
    const asked = part.column("asked");
    for (let row = asked.indexOf(TO_ASK); row !== -1 && out.length < most; row = asked.indexOf(TO_ASK, row + 1)) {
      const id = part.idOf(row);
      if (may(id) && (part === added || !replaced.has(row))) out.push({ id, name: ownNames({ ...part.named(row), values: { own: part.column("own")[row]! } }).name });
    }
  }
  return out;
}
/** Those of them some source is there to be asked of, one request's worth. */
async function askable(host: Host, kind: NameKind): Promise<Asked[]> {
  const [stashdb, javstash] = [await sourceAsked(host, "stashdb"), await sourceAsked(host, "javstash")];
  const may = { stashdb, javstash, theporndb: false, local: stashdb || javstash };
  return toAsk(await rowsFor(host, kind), kind === "performer" ? PERFORMERS_BY_ID : kind === "studio" ? STUDIOS_AT_ONCE : NAMES_AT_ONCE, (id) => may[sourceOfId(id)]);
}

/** Asks StashDB, then JAVStash of those it lacks, what they have of these: with that they were asked. */
async function ask(host: Host, kind: NameKind, rows: Asked[]): Promise<Facts[]> {
  const out: Facts[] = [];
  let left = rows;
  for (const source of ["stashdb", "javstash"] as const) {
    const mine = left.filter(({ id }) => sourceOfId(id) === source || (sourceOfId(id) !== "stashdb" && sourceOfId(id) !== "javstash"));
    const key = mine.length > 0 ? await keyWhileAsked(host, source) : null;
    if (key === null) continue;
    const answers = await told(source === "stashdb" ? stashdbFor(host, key) : javStashFor(host, key), kind, mine);
    const got = new Set(mine.filter((_, i) => answers[i]));
    out.push(...answers.filter((f) => !!f));
    left = left.filter((row) => !got.has(row));
  }
  // The row itself was asked for, whoever answered.
  return [...out, ...rows.map(({ id, name }) => ({ id, name, asked: true as const }))];
}
async function told(db: StashDB, kind: NameKind, rows: Asked[]): Promise<(Facts | null | false)[]> {
  const asked = { asked: true as const };
  if (kind === "performer") return (await db.performersById!(rows.map((r) => r.id))).map((p) => p && !p.deleted && { ...performerFacts(p as Parameters<typeof performerFacts>[0], true), ...asked });
  const names = rows.map((r) => r.name);
  return kind === "studio" ? (await db.studiosNamed(names)).map((s) => s && { ...studioFacts(s, true), ...asked }) : (await db.tagsNamed(names)).map((t) => t && { ...tagFacts(t, true), ...asked });
}

const DOING = "Putting Performers, Studios and Tags in one list";
async function step(host: Host, now: number): Promise<TaskStep> {
  const todo = await next(host, now);
  if (!todo) {
    await forgetCount(host);
    return { done: true, progress: "The lists of Performers, Studios and Tags are current." };
  }
  const { kind, due, current } = todo;
  let progress: string;
  if (due === "ask") {
    try {
      const facts = await ask(host, kind, await askable(host, kind));
      await keepNotes(host, kind, lackedBy(kind, await rowsFor(host, kind), facts));
    } catch (caught) {
      const refused = javStashRefused(caught, DOING);
      if (refused) return refused;
      throw caught;
    }
    progress = `Asking for the other names of the ${WORDS[kind]}`;
  } else if (due === "gather") {
    const within = new Set((await readTables(host, kind)).now?.notes ?? []);
    await gatherNotes(host, kind, (await notesOf(host, kind)).filter((key) => !within.has(key)));
    progress = `Gathering what is new of the ${WORDS[kind]}`;
  } else if (due === "put in" || due === "name anew") {
    const rows = await make(host, kind, now);
    progress = `Listed ${rows.toLocaleString("en")} ${WORDS[kind]}`;
  } else {
    const is = await current();
    const numbers = await countOn(host, kind, is);
    if (!numbers) return { done: false, progress: `Counting the Scenes of the ${WORDS[kind]}`, continueInMs: 0 };
    try {
      await make(host, kind, now, numbers, is.asked);
    } finally {
      // A share Ether's cache lost fails it: begun again at the next run.
      await forgetCount(host);
    }
    progress = `Counted the Scenes of the ${WORDS[kind]}`;
  }
  return { done: false, progress, continueInMs: 0 };
}

export const directoryTask: Task = {
  id: "directory",
  name: "Performers, Studios and Tags",
  does: "Lists the Performers, Studios and Tags of every Catalogue source as one",
  // Each is made far less often: this is how soon its turn comes among the long queues.
  periodMs: HOUR,
  wanted: async (host, now) => {
    const todo = await next(host, now);
    return todo && (todo.due === "count now" || todo.due === "name anew" ? FIRST : QUEUE);
  },
  step: (host, now) => overTables(host, () => step(host, now)).catch(stopped(DOING)),
  runNow: async (host, now) => (await next(host, now)) !== null,
};
