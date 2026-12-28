// Where the tables of the lists are kept (`table.ts`), and what came since (docs/scene-index/spec.md, "The lists").
//
// **A table is durable blobs, made anew by Background work** (`task.ts`): too much to write for each new Performer. What the Scenes and pages
// read since tell anew waits in storage under `directory/new/<kind>/<time>-<rows>-<random>` (`notes`), and whoever reads a list
// reads those with the table, so that a Performer is found at once.
//
// **Nobody vanishes between two tables.** A new one is named with the notes that are in it, and those stay, with the table before it, until
// the next is made: a request that read the notes first and the name after has all of both. A list being scrolled stays on the table
// and the notes its first page was of (`directory/scrolls`), and no table is made in place of one in use.

import type { NameKind } from "../catalogue/kind.ts";
import type { Host } from "../host.ts";
import { BlobGone, Unnamed, type BlobRef } from "../index/bytes.ts";
import { instanceMemory } from "../instance-memory.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import { namesShown } from "../javstash/names.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { readJSON } from "../storage.ts";
import { changesTo, type Facts } from "./facts.ts";
import { blobsOf, Table, type Head } from "./table.ts";

export const KINDS: readonly NameKind[] = ["performer", "studio", "tag"];

const DIRECTORY_PREFIX = "directory/";
const NOTES_PREFIX = "directory/new/";
const SCROLLS_KEY = "directory/scrolls";
/** The blobs of a table being written: in no head yet. */
const WRITING_KEY = "directory/writing";
/** Rows a note holds. */
const ROWS_A_NOTE = 500;
/** A list whose page was read this lately is being scrolled. */
const IN_USE_MS = 10 * 60_000;
const MOST_SCROLLS = 24;
/** That a scroll goes on is noted this seldom. */
const SCROLL_NOTED_MS = 60_000;

/** What a table was counted of. */
interface Counted {
  at: number;
  /** What was asked of every Scene (What to import, and no hidden one). */
  asked: string;
  /** The state of the index, and about how many Scenes it had. */
  mark: string;
  size: number;
  /** A source's walk went on: it lacks what that has brought in since. */
  walking?: true;
}
interface Made {
  head: Head;
  /** The notes that are in it, of those there still are. */
  notes: string[];
  /** How many of its rows a source is to be asked of. */
  asks: number;
  counted?: Counted;
}
export interface Tables {
  v: 1;
  now: Made | null;
  before?: Made;
  /** Ether lost a blob of the last: whom the index has is found anew by counting. */
  lost?: true;
}

const keyOf = (kind: NameKind) => DIRECTORY_PREFIX + kind;
const tables = kvRecords<Tables>((t) => t.v === 1 && (t.now === null || isKeyed(t.now)), () => ({ v: 1, now: null }));
export const readTables = (host: Host, kind: NameKind): Promise<Tables> => tables.read(host.kv, keyOf(kind));

/** The notes there are, oldest first. */
export const notesOf = async (host: Host, kind: NameKind): Promise<string[]> => (await host.kv.list(`${NOTES_PREFIX}${kind}/`)).sort();
/** How many rows a note has, by its name. */
export const rowsIn = (notes: string[]): number => notes.reduce((n, key) => n + Number(key.split("-")[1] ?? 0), 0);

/** Keeps what is new to the table, for whoever reads the lists next. */
export async function keepNotes(host: Host, kind: NameKind, facts: Facts[], now = Date.now()): Promise<void> {
  const held = heldBy(host, kind);
  // What is told later is read later, in one millisecond too.
  held.noted = now = Math.max(now, held.noted + 1);
  for (let i = 0; i < facts.length; i += ROWS_A_NOTE) {
    const some = facts.slice(i, i + ROWS_A_NOTE);
    // Those of one moment in their order; a time is as long as the next until 2059.
    const key = `${NOTES_PREFIX}${kind}/${now.toString(36)}${(i / ROWS_A_NOTE).toString(36).padStart(3, "0")}-${some.length}-${Math.random().toString(36).slice(2, 8)}`;
    await host.kv.put(key, JSON.stringify(some));
  }
}

/** Notes there may be beside a table before they are gathered: a page of ThePornDB's walk leaves one of a row or two, and Ether has 10,000 keys for a plugin. */
export const NOTES_BESIDE = 100;
/** Writes these notes, one after another, as few, in place of them. A reader who listed them before finds them gone, and lists them again (`NoteGone`). */
export async function gatherNotes(host: Host, kind: NameKind, keys: string[]): Promise<void> {
  const facts = await readNotes(host, keys);
  const last = keys.at(-1)!;
  const time = last.slice(last.lastIndexOf("/") + 1).split("-")[0]!;
  for (let i = 0; i < facts.length; i += ROWS_A_NOTE) {
    const some = facts.slice(i, i + ROWS_A_NOTE);
    // In their order, each before what was told since, which has a later time.
    await host.kv.put(`${NOTES_PREFIX}${kind}/${time}g${(i / ROWS_A_NOTE).toString(36).padStart(3, "0")}-${some.length}-${Math.random().toString(36).slice(2, 8)}`, JSON.stringify(some));
  }
  for (const key of keys) await host.kv.delete(key);
}

/** What an instance has of a kind: the tables it read, and the notes as rows beside one. */
interface Held {
  tables: Map<number, Table>;
  beside: { at: number; keys: string[]; rows: Rows } | null;
  /** What it knows to be in the lists, as it was told (`collect.ts`). */
  told: Set<string>;
  toldSince: number;
  /** The time in the name of the note it kept last. */
  noted: number;
}
const heldOf = instanceMemory(() => new Map<NameKind, Held>());
function heldBy(host: Host, kind: NameKind): Held {
  const all = heldOf(host);
  if (!all.has(kind)) all.set(kind, { tables: new Map(), beside: null, told: new Set(), toldSince: 0, noted: 0 });
  return all.get(kind)!;
}

/** It believes so for this long: who had no Scene listed any more may have one again. */
const TOLD_MS = 10 * 60_000;
/** What an instance knows to be in the lists of a kind, as it was told. */
export function toldTo(host: Host, kind: NameKind, now = Date.now()): Set<string> {
  const held = heldBy(host, kind);
  if (now - held.toldSince >= TOLD_MS) [held.told, held.toldSince] = [new Set(), now];
  return held.told;
}

/** A table and the rows that came since: `added` has its own rows, some in place of the table's (`replaced`). */
export interface Rows {
  /** Names it: the same for the same rows. */
  key: string;
  table: Table;
  added: Table;
  replaced: ReadonlySet<number>;
}

export function tableOf(host: Host, kind: NameKind, made: Made | null): Table {
  const { tables } = heldBy(host, kind);
  const at = made?.head.at ?? 0;
  let table = tables.get(at);
  if (!table) {
    table = new Table(host, made?.head);
    // Those of two are all that is asked for: the one there is, and the one before it while it is scrolled.
    while (tables.size >= 2) tables.delete(Math.min(...tables.keys()));
    tables.set(at, table);
  }
  return table;
}

/** A note listed a moment ago is not there: it was gathered, or is in the table that was made since. */
class NoteGone extends Error {}
/** What notes tell, from the `from`-th on. */
export async function readNotes(host: Host, keys: string[], from = 0): Promise<Facts[]> {
  const out: Facts[] = [];
  for (const key of keys.slice(from)) {
    const facts = await readJSON<Facts[]>(host.kv, key, Array.isArray);
    if (!facts) throw new NoteGone(key);
    out.push(...facts);
  }
  return out;
}

async function rowsOf(host: Host, kind: NameKind, made: Made | null, all: string[]): Promise<Rows> {
  const within = new Set(made?.notes ?? []);
  const keys = all.filter((key) => !within.has(key));
  const at = made?.head.at ?? 0;
  const held = heldBy(host, kind);
  const had = held.beside?.at === at && isPrefix(held.beside.keys, keys) ? held.beside : null;
  if (had?.keys.length === keys.length) return had.rows;
  const table = tableOf(host, kind, made);
  // Those of the notes since are put beside those there are.
  let { added, replaced } = had?.rows ?? { added: new Table(host, { ...new Table(host).head, next: table.head.next, by: table.head.by ?? (await namesShown(host)) }), replaced: new Set<number>() as ReadonlySet<number> };
  const changes = changesTo(kind, table, await readNotes(host, keys, had?.keys.length ?? 0), { added, replaced });
  const numberOf = (id: string): number => {
    const row = added.rowOf(id);
    return row !== -1 ? added.column("no")[row]! : table.rowOf(id) === -1 ? 0 : table.column("no")[table.rowOf(id)]!;
  };
  for (const { draft } of changes) {
    // Paired as a table is made, but for one its source's own link names as another's: shown as that at once.
    const is = draft.is && !draft.values.lead ? numberOf(draft.is) : 0;
    if (is !== 0) draft.values.lead = table.rowNumbered(is) === -1 ? is : table.column("no")[table.shownFor(table.rowNumbered(is))]!;
    const above = draft.above ? numberOf(draft.above) : 0;
    if (above !== 0) {
      draft.values.above = above;
      delete draft.above;
    }
  }
  added = added.with(changes.map(({ draft, added: row }) => ({ draft, row })), 0);
  replaced = new Set([...replaced, ...changes.flatMap(({ row }) => (row === -1 ? [] : [row]))]);
  const rows: Rows = { key: `${at} ${sha256Hex(keys.join(" ")).slice(0, 16)}`, table, added, replaced };
  held.beside = { at, keys, rows };
  return rows;
}
const isPrefix = (some: string[], of: string[]) => some.length <= of.length && some.every((key, i) => of[i] === key);

/** What there is of what was told that these rows lack: `keepNotes` is for this alone. */
export function lackedBy(kind: NameKind, { table, added, replaced }: Rows, told: Facts[]): Facts[] {
  const lacked = new Set(changesTo(kind, table, told, { added, replaced }).map(({ draft }) => draft.id));
  return told.filter((facts) => lacked.has(facts.id));
}

/** Which table and notes a list was last read of, by what was asked. */
type Scrolls = Record<string, { table: number; last: string; used: number }>;
const readScrolls = async (host: Host): Promise<Scrolls> => (await readJSON<Scrolls>(host.kv, SCROLLS_KEY, isKeyed).catch(() => null)) ?? {};

/** Whether a page of any list of the kind was read lately. */
export const isScrolled = async (host: Host, kind: NameKind, now: number): Promise<boolean> => now - (await lastRead(host, kind)) < IN_USE_MS;
/** Whether a page of a list of the table was read lately. */
export const inUse = async (host: Host, kind: NameKind, table: number, now: number): Promise<boolean> =>
  Object.entries(await readScrolls(host)).some(([key, s]) => key.startsWith(kind) && s.table === table && now - s.used < IN_USE_MS);
/** When a list of the kind was last read. */
export const lastRead = async (host: Host, kind: NameKind): Promise<number> =>
  Math.max(0, ...Object.entries(await readScrolls(host)).flatMap(([key, s]) => (key.startsWith(kind) ? [s.used] : [])));

/**
 * The rows a page of a list is of: all there are, or for a page after the first (`question` names the list) those its first page
 * was of. Without a question, all there are, and no scroll is noted.
 */
export async function rowsFor(host: Host, kind: NameKind, question?: { asked: unknown; first: boolean }, now = Date.now()): Promise<Rows> {
  for (let tries = 1; ; tries++) {
    try {
      return await rowsNow(host, kind, question, now);
    } catch (caught) {
      if (!(caught instanceof NoteGone) || tries === 3) throw caught;
    }
  }
}
async function rowsNow(host: Host, kind: NameKind, question: { asked: unknown; first: boolean } | undefined, now: number): Promise<Rows> {
  // The notes first: those a table made meanwhile has are named in it.
  const notes = await notesOf(host, kind);
  const { now: made, before } = await readTables(host, kind);
  if (!question) return rowsOf(host, kind, made, notes);
  const key = `${kind} ${sha256Hex(JSON.stringify(question.asked)).slice(0, 24)}`;
  const scrolls = await readScrolls(host);
  const had = scrolls[key];
  const goesOn = !question.first && had !== undefined && now - had.used < IN_USE_MS;
  const its = goesOn ? [made, before].find((m) => (m?.head.at ?? 0) === had.table) : undefined;
  const last = its !== undefined ? had!.last : (notes.at(-1) ?? "");
  const on = its !== undefined ? its : made;
  const next = { table: on?.head.at ?? 0, last, used: now };
  if (!had || had.table !== next.table || had.last !== last || now - had.used >= SCROLL_NOTED_MS) {
    const others = Object.entries(scrolls).filter(([k]) => k !== key).sort(([, a], [, b]) => b.used - a.used).slice(0, MOST_SCROLLS - 1);
    await Promise.resolve(host.kv.put(SCROLLS_KEY, JSON.stringify(Object.fromEntries([[key, next], ...others])))).catch(() => undefined);
  }
  return rowsOf(host, kind, on, notes.filter((k) => k <= last));
}

/** Stores a table and names it, in place of the one there was; that stays, with its notes, as the one before. Full storage leaves all as it was, and throws. */
export async function keepTable(host: Host, kind: NameKind, table: Table, notes: string[], asks: number, counted?: Counted): Promise<Made> {
  const had = await readTables(host, kind);
  await tidied(host, had);
  const blobs = new Unnamed();
  const writing: BlobRef[] = [];
  const add = async (ref: BlobRef) => {
    await blobs.add(ref);
    writing.push(ref);
    await host.kv.put(WRITING_KEY, JSON.stringify(writing));
  };
  let made: Made;
  try {
    made = { head: await table.stored(add), notes, asks, ...(counted ? { counted } : {}) };
    await host.kv.put(keyOf(kind), JSON.stringify({ v: 1, now: made, ...(had.now ? { before: had.now } : {}) } satisfies Tables));
  } catch (caught) {
    await blobs.drop(host);
    throw caught;
  }
  blobs.keep();
  await host.kv.delete(WRITING_KEY);
  const { tables } = heldBy(host, kind);
  tables.set(made.head.at, new Table(host, made.head));
  return made;
}

async function deleted(host: Host, refs: BlobRef[]): Promise<void> {
  for (const ref of refs) await Promise.resolve(host.cache?.delete(ref)).catch(() => undefined);
}
/** Deletes what a table being written had stored as the plugin was stopped. */
async function tidied(host: Host, had: Tables): Promise<void> {
  const left = await readJSON<BlobRef[]>(host.kv, WRITING_KEY, Array.isArray).catch(() => null);
  if (!left) return;
  const named = new Set([had.now, had.before].flatMap((m) => (m ? blobsOf(m.head) : [])));
  await deleted(host, left.filter((ref) => !named.has(ref)));
  await host.kv.delete(WRITING_KEY);
}

/** Takes away the table before the one there is, before another is written: never three at once. Its notes are in both, so no reader wants them. */
export async function letGoOfBefore(host: Host, kind: NameKind): Promise<void> {
  const { now, before } = await readTables(host, kind);
  if (!now || !before) return;
  const stay = new Set<BlobRef>(blobsOf(now.head));
  await deleted(host, blobsOf(before.head).filter((ref) => !stay.has(ref)));
  for (const key of before.notes) await host.kv.delete(key);
  await host.kv.put(keyOf(kind), JSON.stringify({ v: 1, now } satisfies Tables));
}

/** Does this with the tables, once more where a blob of one was gone: let go of as another was made, or lost by Ether (`beginAgain`). */
export async function overTables<T>(host: Host, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (caught) {
    if (!(caught instanceof BlobGone) || !caught.ref) throw caught;
    await beginAgain(host, caught.ref);
    return work();
  }
}
/**
 * A kind whose table has lost this blob goes back to the one before it, which with the notes there are has all of it; where that has lost it too it begins again, from
 * the notes and whom the index has, whose sources are then asked for their names.
 */
async function beginAgain(host: Host, lost: BlobRef): Promise<void> {
  for (const kind of KINDS) {
    const { now, before } = await readTables(host, kind);
    if (now && blobsOf(now.head).includes(lost)) {
      const isBefore = before !== undefined && !blobsOf(before.head).includes(lost);
      await host.kv.put(keyOf(kind), JSON.stringify((isBefore ? { v: 1, now: before } : { v: 1, now: null, lost: true }) satisfies Tables));
    }
    heldOf(host).delete(kind);
  }
}
