// Where the tables of the lists are kept (`table.ts`), and what came since (docs/scene-index/spec.md, "The lists").
//
// **Three places, each some tens of times as much to write as the next:**
// - the **table**, durable blobs of all there are, some 40 MB of every source's Performers;
// - the **small table** beside it (`Made.beside`), of whom came since and who is otherwise since: a table too, whose rows say which of the large one's
//   they stand for and where they come among them (`over`, `place`);
// - the **notes**, what the Scenes and pages read since tell, in storage under `directory/new/<kind>/<time>-<rows>-<random>`.
//
// Background work puts the notes in the small table and that in the large one (`task.ts`). Whoever reads a list reads all three, so that a Performer is found at once.
//
// **Nobody vanishes between two tables.** A new one is named with the notes that are in it, and those stay, with the tables before it, until
// the next is made: a request that read the notes first and the names after has all of both. A list being scrolled stays on the tables
// and the notes its first page was of (`directory/scrolls`), and none is made in place of those in use.

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { BlobGone, Unnamed, type BlobRef } from "../index/bytes.ts";
import { instanceMemory } from "../instance-memory.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import { namesShown } from "../javstash/names.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { readJSON } from "../storage.ts";
import { besideOf } from "./beside.ts";
import { changesTo, type Facts, ownNames } from "./facts.ts";
import { blobsOf, LENT, startOf, Table, TO_ASK, type Head } from "./table.ts";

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
  /** The sources that were asked nothing then: only what is held was counted of them. */
  heldOnly: string[];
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
  /** The small table beside it, and the notes in that. */
  beside?: { head: Head; notes: string[] };
  /** How many rows of both a source is to be asked of. */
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

/** Names a table with the small one beside it: when the later of the two was made. */
export const atOf = (made: Made | null | undefined): number => made?.beside?.head.at ?? made?.head.at ?? 0;
/** The notes in them. */
export const notesIn = (made: Made | null | undefined): string[] => [...(made?.notes ?? []), ...(made?.beside?.notes ?? [])];
const blobsIn = (made: Made | undefined | null): BlobRef[] => (made ? [...blobsOf(made.head), ...(made.beside ? blobsOf(made.beside.head) : [])] : []);

const keyOf = (kind: NameKind) => DIRECTORY_PREFIX + kind;
const tables = kvRecords<Tables>((t) => t.v === 1 && (t.now === null || isKeyed(t.now)), () => ({ v: 1, now: null }));
export const readTables = (host: Host, kind: NameKind): Promise<Tables> => tables.read(host.kv, keyOf(kind));

/** The notes there are, oldest first. */
export const notesOf = async (host: Host, kind: NameKind): Promise<string[]> => (await host.kv.list(`${NOTES_PREFIX}${kind}/`)).sort();
/** How many rows a note has, by its name. */
export const rowsIn = (notes: string[]): number => notes.reduce((n, key) => n + Number(key.split("-")[1] ?? 0), 0);

/** Those of these notes kept since a time. */
export const notedSince = (notes: string[], time: number): string[] => notes.filter((key) => parseInt(key.slice(key.lastIndexOf("/") + 1).slice(0, TIME_LETTERS), 36) >= time);
/** A time in the name of a note. */
const TIME_LETTERS = 8;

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

/** Notes there may be beside the tables before they are gathered: a page of ThePornDB's walk leaves one of a row or two, and Ether has 10,000 keys for a plugin. */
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
  /** Of the tables of `at`, the rows a source is to be asked of (`rowsToAsk`). */
  toAsk: { at: number; table: Uint32Array; added: Uint32Array } | null;
  /** Of each note in no table yet, the ids of whom a source was asked. */
  askedIn: Map<string, string[]>;
  /** What it knows to be in the lists, as it was told (`collect.ts`). */
  told: Set<string>;
  toldSince: number;
  /** The time in the name of the note it kept last. */
  noted: number;
}
const heldOf = instanceMemory(() => new Map<NameKind, Held>());
function heldBy(host: Host, kind: NameKind): Held {
  const all = heldOf(host);
  if (!all.has(kind)) all.set(kind, { tables: new Map(), beside: null, toAsk: null, askedIn: new Map(), told: new Set(), toldSince: 0, noted: 0 });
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

function tableOf(host: Host, kind: NameKind, head: Head | undefined): Table {
  const { tables } = heldBy(host, kind);
  const at = head?.at ?? 0;
  let table = tables.get(at);
  if (!table) {
    table = new Table(host, head);
    // Those of two are all that is asked for: the ones there are, and those before them while they are scrolled.
    while (tables.size >= 4) tables.delete(Math.min(...tables.keys()));
    tables.set(at, table);
  }
  return table;
}

/** A note listed a moment ago is not there: it was gathered, or is in a table that was made since. */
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

/** The table's rows that those of a small one stand for. */
function overBy(beside: Table): Set<number> {
  const out = new Set<number>();
  if (beside.has("over")) for (const row of beside.column("over")) if (row !== 0) out.add(row - 1);
  return out;
}
/** What the tables have, without the notes. */
async function storedRows(host: Host, kind: NameKind, made: Made | null): Promise<Rows> {
  const table = tableOf(host, kind, made?.head);
  const { by = await namesShown(host) } = table.head;
  const added = made?.beside ? tableOf(host, kind, made.beside.head) : new Table(host, startOf(table.head, by));
  return { key: String(atOf(made)), table, added, replaced: overBy(added) };
}
async function rowsOf(host: Host, kind: NameKind, made: Made | null, all: string[]): Promise<Rows> {
  const within = new Set(notesIn(made));
  const keys = all.filter((key) => !within.has(key));
  const at = atOf(made);
  const held = heldBy(host, kind);
  const had = held.beside?.at === at && isPrefix(held.beside.keys, keys) ? held.beside : null;
  if (had?.keys.length === keys.length) return had.rows;
  // Those of the notes since are put beside those there are.
  let rows = had?.rows ?? (await storedRows(host, kind, made));
  const told = await readNotes(host, keys, had?.keys.length ?? 0);
  rows = await puttingIn(kind, async () => {
    const changes = besideOf(kind, rows, told);
    if (changes.length === 0) return rows;
    const added = rows.added.with(changes.map(({ draft, added: row }) => ({ draft, row })), 0);
    return { ...rows, added, replaced: overBy(added) };
  });
  if (keys.length > 0) rows = { ...rows, key: `${at} ${sha256Hex(keys.join(" ")).slice(0, 16)}` };
  held.beside = { at, keys, rows };
  return rows;
}
const isPrefix = (some: string[], of: string[]) => some.length <= of.length && some.every((key, i) => of[i] === key);

/** What the tables have, for whoever is not to wait for the notes to be read: what they tell besides is not in it. */
export const rowsStored = async (host: Host, kind: NameKind): Promise<Rows> => storedRows(host, kind, (await readTables(host, kind)).now);

/**
 * The rows of the tables a source is to be asked of, and the ids of whom one was asked since, as the notes tell: all that asking needs, where rows made of the notes
 * (`rowsFor`) take a look at everybody. Which rows is the same for as long as the tables are, and there may be a hundred thousand: looked up once.
 */
export const rowsToAsk = (host: Host, kind: NameKind): Promise<{ parts: [part: Table, rows: Uint32Array][]; asked: ReadonlySet<string> }> => again(async () => {
  const [made, notes] = await nowOf(host, kind);
  const within = new Set(notesIn(made));
  const held = heldBy(host, kind);
  // A note is as it was written: each is read once.
  const since = new Map<string, string[]>();
  for (const key of notes) if (!within.has(key)) since.set(key, held.askedIn.get(key) ?? (await readNotes(host, [key])).flatMap((facts) => (facts.asked ? [facts.id] : [])));
  held.askedIn = since;
  const at = atOf(made);
  if (held.toAsk?.at !== at) {
    const { table, added, replaced } = await storedRows(host, kind, made);
    held.toAsk = { at, table: markedIn(table, replaced), added: markedIn(added) };
  }
  const { toAsk } = held;
  const parts: [Table, Uint32Array][] = [[tableOf(host, kind, made?.head), toAsk.table]];
  if (made?.beside) parts.push([tableOf(host, kind, made.beside.head), toAsk.added]);
  return { parts, asked: new Set([...since.values()].flat()) };
});
function markedIn(part: Table, but?: ReadonlySet<number>): Uint32Array {
  const asked = part.column("asked");
  const out = new Uint32Array(asked.length);
  let n = 0;
  for (let row = asked.indexOf(TO_ASK); row !== -1; row = asked.indexOf(TO_ASK, row + 1)) if (!but?.has(row)) out[n++] = row;
  return out.slice(0, n);
}

/** What there is of what was told that these rows lack: of what is read anyway, `keepNotes` is for this alone (`collect.ts`). */
export function lackedBy(kind: NameKind, { table, added, replaced }: Rows, told: Facts[]): Facts[] {
  const lacked = new Set(changesTo(kind, table, told, { added, replaced }).map(({ draft }) => draft.id));
  return told.filter((facts) => lacked.has(facts.id));
}

/**
 * Which tables and notes a list was last read of, by what was asked; and the rows left out of it (`but`, by `no`) as their pages list no Scene. They are for as long
 * as the scroll goes on, and for a first page while what they were counted of (`mark`) is as it was: no row is marked, as one whose Scene is on its way into the index has none yet.
 */
type Scrolls = Record<string, { table: number; last: string; used: number; mark?: string; but?: number[] }>;
/** Rows left out of a list at most: with more, what is listed has changed, and they are counted again. */
const MOST_LEFT_OUT = 5_000;
const readScrolls = async (host: Host): Promise<Scrolls> => (await readJSON<Scrolls>(host.kv, SCROLLS_KEY, isKeyed).catch(() => null)) ?? {};

/** Whether a page of any list of the kind was read lately. */
export const isScrolled = async (host: Host, kind: NameKind, now: number): Promise<boolean> => now - (await lastRead(host, kind)) < IN_USE_MS;
/** Whether a page of a list of the table was read lately. */
export const inUse = async (host: Host, kind: NameKind, table: number, now: number): Promise<boolean> =>
  Object.entries(await readScrolls(host)).some(([key, s]) => key.startsWith(kind) && s.table === table && now - s.used < IN_USE_MS);
/** When a list of the kind was last read. */
export const lastRead = async (host: Host, kind: NameKind): Promise<number> =>
  Math.max(0, ...Object.entries(await readScrolls(host)).flatMap(([key, s]) => (key.startsWith(kind) ? [s.used] : [])));

/** A list, by what it asks; whether its first page is asked for; and what its rows are counted of now. */
export interface Question {
  asked: unknown;
  first: boolean;
  mark: string;
}
const scrollKey = (kind: NameKind, asked: unknown) => `${kind} ${sha256Hex(JSON.stringify(asked)).slice(0, 24)}`;
async function noteScroll(host: Host, scrolls: Scrolls, key: string, next: Scrolls[string]): Promise<void> {
  const others = Object.entries(scrolls).filter(([k]) => k !== key).sort(([, a], [, b]) => b.used - a.used).slice(0, MOST_SCROLLS - 1);
  await Promise.resolve(host.kv.put(SCROLLS_KEY, JSON.stringify(Object.fromEntries([[key, next], ...others])))).catch(() => undefined);
}
/** Leaves these out of the list from now on, by `no`. */
export async function leaveOut(host: Host, kind: NameKind, { asked, mark }: Question, rows: number[]): Promise<void> {
  const scrolls = await readScrolls(host);
  const key = scrollKey(kind, asked);
  const had = scrolls[key];
  if (had) await noteScroll(host, scrolls, key, { ...had, mark, but: [...new Set([...(had.but ?? []), ...rows])].slice(-MOST_LEFT_OUT) });
}

/** All rows there are. */
export const rowsFor = (host: Host, kind: NameKind): Promise<Rows> => again(async () => {
  const [made, notes] = await nowOf(host, kind);
  return rowsOf(host, kind, made, notes);
});
/** What the tables have with these notes alone. */
export const rowsWith = async (host: Host, kind: NameKind, notes: string[]): Promise<Rows> => rowsOf(host, kind, (await readTables(host, kind)).now, notes);
/** The rows a page of a list is of: all there are, or for a page after the first those its first page was of; and those of them left out of it. */
export const rowsScrolled = (host: Host, kind: NameKind, question: Question, now = Date.now()): Promise<{ rows: Rows; but: number[] }> => again(() => scrolled(host, kind, question, now));

async function again<T>(read: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await read();
    } catch (caught) {
      if (!(caught instanceof NoteGone) || tries === 3) throw caught;
    }
  }
}
async function nowOf(host: Host, kind: NameKind): Promise<[Made | null, string[], Made | undefined]> {
  // The notes first: those a table made meanwhile has are named in it.
  const notes = await notesOf(host, kind);
  const { now, before } = await readTables(host, kind);
  return [now, notes, before];
}
async function scrolled(host: Host, kind: NameKind, { asked, first, mark }: Question, now: number): Promise<{ rows: Rows; but: number[] }> {
  const [made, notes, before] = await nowOf(host, kind);
  const key = scrollKey(kind, asked);
  const scrolls = await readScrolls(host);
  const had = scrolls[key];
  const goesOn = !first && had !== undefined && now - had.used < IN_USE_MS;
  const its = goesOn ? [made, before].find((m) => atOf(m) === had.table) : undefined;
  const last = its !== undefined ? had!.last : (notes.at(-1) ?? "");
  const on = its !== undefined ? its : made;
  const but = had?.but && (its !== undefined || had.mark === mark) ? had.but : [];
  const next = { table: atOf(on), last, used: now, ...(but.length > 0 ? { mark: had!.mark!, but } : {}) };
  if (!had || had.table !== next.table || had.last !== last || (had.but ?? []).length !== but.length || now - had.used >= SCROLL_NOTED_MS) await noteScroll(host, scrolls, key, next);
  return { rows: await rowsOf(host, kind, on, notes.filter((k) => k <= last)), but };
}

/** Stores a table and names it, in place of the one there was and the small one beside it; those stay, with their notes, as the ones before. Full storage leaves all as it was, and throws. */
export const keepTable = (host: Host, kind: NameKind, table: Table, notes: string[], asks: number, counted?: Counted): Promise<void> =>
  kept(host, kind, table, (head) => ({ head, notes, asks, ...(counted ? { counted } : {}) }));
/** Stores a small table beside the one there is, in place of the one there was, in the same way. */
export async function keepBeside(host: Host, kind: NameKind, small: Table, notes: string[], asks: number): Promise<void> {
  const { now } = await readTables(host, kind);
  await kept(host, kind, small, (head) => ({ ...now!, asks, beside: { head, notes } }));
}

async function kept(host: Host, kind: NameKind, table: Table, madeOf: (head: Head) => Made): Promise<void> {
  const had = await readTables(host, kind);
  await tidied(host, had);
  const blobs = new Unnamed();
  const writing: BlobRef[] = [];
  const add = async (ref: BlobRef) => {
    await blobs.add(ref);
    writing.push(ref);
    await host.kv.put(WRITING_KEY, JSON.stringify(writing));
  };
  let head: Head;
  try {
    head = await table.stored(add);
    await host.kv.put(keyOf(kind), JSON.stringify({ v: 1, now: madeOf(head), ...(had.now ? { before: had.now } : {}) } satisfies Tables));
  } catch (caught) {
    await blobs.drop(host);
    throw caught;
  }
  blobs.keep();
  await host.kv.delete(WRITING_KEY);
  heldBy(host, kind).tables.set(head.at, new Table(host, head));
}

async function deleted(host: Host, refs: BlobRef[]): Promise<void> {
  for (const ref of refs) await Promise.resolve(host.cache?.delete(ref)).catch(() => undefined);
}
/** Deletes what a table being written had stored as the plugin was stopped. */
async function tidied(host: Host, had: Tables): Promise<void> {
  const left = await readJSON<BlobRef[]>(host.kv, WRITING_KEY, Array.isArray).catch(() => null);
  if (!left) return;
  const named = new Set([had.now, had.before].flatMap(blobsIn));
  await deleted(host, left.filter((ref) => !named.has(ref)));
  await host.kv.delete(WRITING_KEY);
}

/** Takes away the tables before those there are, but for what they share, before another is written: never three at once. Their notes are in both, so no reader wants them. */
export async function letGoOfBefore(host: Host, kind: NameKind): Promise<void> {
  const { now, before } = await readTables(host, kind);
  if (!now || !before) return;
  const stay = new Set<BlobRef>(blobsIn(now));
  await deleted(host, blobsIn(before).filter((ref) => !stay.has(ref)));
  for (const key of notesIn(before)) await host.kv.delete(key);
  await host.kv.put(keyOf(kind), JSON.stringify({ v: 1, now } satisfies Tables));
}

/** What came since a kind's table was made cannot be put in it: the fault is in those rows, or in how they are put in. */
class Unfit extends Error {
  readonly kind: NameKind;
  constructor(kind: NameKind, why: Error) {
    super(why.message);
    this.kind = kind;
  }
}
/** Puts rows of a kind together. Ether's own refusals are plain errors, and pass as they are. */
export async function puttingIn<T>(kind: NameKind, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (caught) {
    throw caught instanceof RangeError || caught instanceof TypeError ? new Unfit(kind, caught) : caught;
  }
}

/** Does this with the tables, once more where a blob of one was gone: let go of as another was made, or lost by Ether (`beginAgain`); or where what came since does not fit (`giveUpBeside`). */
export async function overTables<T>(host: Host, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (caught) {
    if (caught instanceof BlobGone && caught.ref) await beginAgain(host, caught.ref);
    else if (!(caught instanceof Unfit) || !(await giveUpBeside(host, caught.kind))) throw caught;
    return work();
  }
}
/** The names in Latin letters the lists have for these Performers, by id: of those JAVStash told of last (`Facts.latin`). One with none is left out. */
export const latinNamesListed = (host: Host, ids: string[]): Promise<Map<string, string>> =>
  overTables(host, async () => {
    const some = [...new Set(ids)].filter((id) => sourceOfId(id) === "javstash");
    if (some.length === 0) return new Map();
    const { table, added } = await rowsFor(host, "performer");
    // What came since goes before the table's, one that has none now too.
    const latin = new Map([table, added].flatMap((part) => {
      const rows = [...part.rowsOf(some)];
      const own = rows.length > 0 ? part.column("own") : [];
      return rows.map(([id, row]) => [id, ownNames({ id, ...part.named(row), values: { own: own[row]! } }).latin] as const);
    }));
    return new Map([...latin].flatMap(([id, name]) => (name === undefined ? [] : [[id, name] as const])));
  });

/**
 * What the lists' tables have of these JAVStash Performers' names, by id: their own, the others and the one in Latin letters, null for none. Of those alone whose web addresses
 * were told as that was chosen (`latin-name.ts`), as the choice goes by them.
 */
export const namesChosen = (host: Host, ids: string[]): Promise<Map<string, { name: string; also: string[]; latin: string | null }>> =>
  overTables(host, async () => {
    const { table, added } = await rowsStored(host, "performer");
    return new Map([table, added].flatMap((part) => {
      const rows = [...part.rowsOf(ids)];
      if (rows.length === 0) return [];
      const [own, asked] = [part.column("own"), part.column("asked")];
      return rows.flatMap(([id, row]) => {
        // One that shows another's name does not say that it has none in Latin letters.
        const { name, also, latin } = ownNames({ id, ...part.named(row), values: { own: own[row]! } });
        const isChosen = asked[row] !== 0 && asked[row] !== TO_ASK && (latin !== undefined || own[row] !== LENT);
        return isChosen ? [[id, { name, also, latin: latin ?? null }] as const] : [];
      });
    }));
  });

/**
 * A kind whose tables have lost this blob goes back to those before them, which with the notes there are have all of it; where those have lost it too it begins again, from
 * the notes and whom the index has, whose sources are then asked for their names (`task.ts`).
 */
async function beginAgain(host: Host, lost: BlobRef): Promise<void> {
  for (const kind of KINDS) {
    const { now, before } = await readTables(host, kind);
    if (now && blobsIn(now).includes(lost)) {
      const isBefore = before !== undefined && !blobsIn(before).includes(lost);
      await host.kv.put(keyOf(kind), JSON.stringify((isBefore ? { v: 1, now: before } : { v: 1, now: null, lost: true }) satisfies Tables));
    }
    heldOf(host).delete(kind);
  }
}
/**
 * Gives up what came to a kind since its large table was made, which stays and is shown: whom the index has of those the next count finds anew. Kept, they would stop the
 * lists from ever being made again. False when there is none, so that the fault is another.
 */
async function giveUpBeside(host: Host, kind: NameKind): Promise<boolean> {
  const { now, before } = await readTables(host, kind);
  const within = new Set(now?.notes);
  const since = (await notesOf(host, kind)).filter((key) => !within.has(key));
  if (since.length === 0 && !now?.beside) return false;
  const { beside, ...large } = now ?? { beside: undefined };
  await host.kv.put(keyOf(kind), JSON.stringify({ v: 1, now: now && (large as Made), lost: true } satisfies Tables));
  const stay = new Set(now ? blobsOf(now.head) : []);
  await deleted(host, [...blobsIn(before), ...(beside ? blobsOf(beside.head) : [])].filter((ref) => !stay.has(ref)));
  for (const key of since) await host.kv.delete(key);
  heldOf(host).delete(kind);
  return true;
}
