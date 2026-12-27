// What a VR player asked for and what the plugin answered: the last 50 rows, a week at most, each one request or many alike, for the Diagnostics page
// (`status/vr-player.ts`). DeoVR shows no error of its own, so this is what an Owner reads after an evening with a headset.
//
// **Nothing that tells who watches what:** no title, no Scene's id (a file has four digits of a hash, to tell it from the next), no address,
// no Viewer, and nothing that a player posted, which never comes here.
//
// **Hundreds of requests may come in a second, to several instances of the plugin at once,** and Ether's storage has no conditional write.
// So requests alike are one row with a number, each instance writes its own rows under a key of its own without reading first, and it
// writes seldom: at a row's first request, at four times as many, or after a while. What it has not written yet is written with
// the next. The page adds the instances' rows up. An instance that ends takes a tail with it: a number is always "at least".

import { fnv1a } from "../fnv.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { readJSON } from "../storage.ts";

export const ASKED_PREFIX = "vr/asked/";
const MOST_ROWS = 50;
const KEPT_MS = 7 * 86_400_000;
/** Ether runs a plugin in four instances at most, so with this many keys of others one of them is of an instance that is gone. */
const MOST_OTHERS = 4;

/** Requests alike, one or many. */
export interface AskedRow {
  id: string;
  /** Its first request and its last. */
  at: number;
  last: number;
  n: number;
  what: "library" | "scene" | "file" | "picture" | "other";
  /** Which file: four digits of a hash of its Scene's id. */
  of?: string;
  method: string;
  player: string;
  /** What the plugin answered. */
  answer: string;
  /** The range asked for first, and the one asked for last. */
  range?: string;
  lastRange?: string;
  /** The slowest answer. */
  ms: number;
}

interface AskedRequest {
  what: AskedRow["what"];
  sceneId?: string | undefined;
  method: string;
  headers?: Record<string, string | string[]> | undefined;
  answer: string;
  /** When it came. */
  at: number;
}

const headerOf = (headers: AskedRequest["headers"], name: string): string => {
  const found = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
  return (Array.isArray(found) ? found[0] : found) ?? "";
};

/** One line of at most `most` characters, the middle left out: DeoVR says who it is at the end. */
function clipped(text: string, most: number): string {
  const line = text.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
  return line.length <= most ? line : `${line.slice(0, most / 2 - 1)}…${line.slice(-most / 2)}`;
}

/** A range as it is asked for by a player; anything else is not kept, as a header can hold any words. */
const rangeOf = (header: string): string | undefined => (header === "" ? undefined : /^bytes=[\d,\s-]{1,60}$/.test(header) ? header : "of another kind");

/** A row's first range, and so whether it reads a file from its start: a press, or a player gone back there. */
export const fromStart = (row: AskedRow): boolean => row.range === undefined || /^bytes=0-/.test(row.range);

// ---- Rows ---------------------------------------------------------------------------------------

/** Requests this close are of one burst, as when a player asks for every Scene of a library. */
const BURST_MS = 5_000;
/** One file is read for as long as its ranges come this often. */
const READING_MS = 10 * 60_000;
/** A file asked for from its start again after this long is a new press, not a second look at its head. */
const AGAIN_MS = 2_000;

/** Whether `next` goes on where `row` is. */
function goesOn(row: AskedRow, next: AskedRow): boolean {
  const gap = next.at - row.last;
  return gap <= (next.what !== "file" ? BURST_MS : fromStart(next) ? AGAIN_MS : READING_MS);
}

const alike = (a: AskedRow, b: AskedRow): boolean =>
  a.what === b.what && a.of === b.of && a.method === b.method && a.player === b.player && a.answer === b.answer;

/** Adds a row to `rows`, into the last one alike when it goes on there. The row it is in now. */
function add(rows: AskedRow[], next: AskedRow): AskedRow {
  const row = rows.filter((r) => alike(r, next)).at(-1);
  if (!row || !goesOn(row, next)) {
    rows.push(next);
    return next;
  }
  if (next.last >= row.last && (next.lastRange ?? next.range) !== undefined) row.lastRange = next.lastRange ?? next.range!;
  row.last = Math.max(row.last, next.last);
  row.n += next.n;
  row.ms = Math.max(row.ms, next.ms);
  return row;
}

/** The newest 50 of the last week, each once: of a row held twice, the one that counts further. */
function kept(rows: AskedRow[], now: number): AskedRow[] {
  const byId = new Map<string, AskedRow>();
  for (const row of rows) if (now - row.last <= KEPT_MS && row.n > (byId.get(row.id)?.n ?? 0)) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => a.at - b.at).slice(-MOST_ROWS);
}

const isRows = (v: unknown): v is AskedRow[] =>
  Array.isArray(v) && v.every((r) => typeof r?.id === "string" && typeof r.what === "string" && typeof r.answer === "string" && [r.at, r.last, r.n, r.ms].every(Number.isFinite));

async function readRows(host: Host, keys: string[]): Promise<AskedRow[]> {
  return (await Promise.all(keys.map((key) => readJSON<AskedRow[]>(host.kv, key, isRows)))).flatMap((rows) => rows ?? []);
}

/** What all instances have noted, oldest first; `keys` are storage's. */
export async function readAsked(host: Host, keys: string[], now: number): Promise<AskedRow[]> {
  const ours = keys.filter((k) => k.startsWith(ASKED_PREFIX));
  if (ours.length === 0) return [];
  const all: AskedRow[] = [];
  for (const row of kept(await readRows(host, ours), now)) add(all, row);
  return all.slice(-MOST_ROWS);
}

// ---- Noting -------------------------------------------------------------------------------------

/** An instance's own rows, and when and at what number each was last written. */
const notesOf = instanceMemory(() => ({ key: null as string | null, made: 0, rows: [] as AskedRow[], written: new Map<string, { n: number; at: number }>() }));

/** Notes a request once it is answered. It never throws: a request is answered whether or not it can be noted. */
export async function noteAsked(host: Host, asked: AskedRequest, now = Date.now()): Promise<void> {
  try {
    const notes = notesOf(host);
    // An instance that starts anew takes a new key: its old rows are still the page's to read.
    const starts = notes.key === null;
    notes.key ??= `${ASKED_PREFIX}${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const range = rangeOf(headerOf(asked.headers, "range"));
    const row = add(notes.rows, {
      id: `${notes.key.slice(ASKED_PREFIX.length)}-${notes.made++}`, at: asked.at, last: asked.at, n: 1, what: asked.what,
      ...(asked.what === "file" ? { of: (fnv1a(asked.sceneId ?? "") & 0xffff).toString(16).padStart(4, "0") } : {}),
      method: clipped(asked.method, 10), player: clipped(headerOf(asked.headers, "user-agent"), 160), answer: clipped(asked.answer, 160), ...(range ? { range } : {}), ms: Math.max(0, now - asked.at),
    });
    const written = notes.written.get(row.id);
    if (written && row.n < 4 * written.n && now - written.at < Math.max(1_000, (now - row.at) / 4)) return;
    notes.rows = kept(notes.rows, now);
    notes.written = new Map(notes.rows.map((r) => [r.id, r === row ? { n: r.n, at: now } : (notes.written.get(r.id) ?? { n: r.n, at: now })]));
    const others = starts ? (await host.kv.list(ASKED_PREFIX)).filter((k) => k !== notes.key) : [];
    if (others.length < MOST_OTHERS) return void (await host.kv.put(notes.key, JSON.stringify(notes.rows)));
    // One of a living instance may be among them: it writes its key again with its next row, and a row held twice counts once.
    const theirs = await readRows(host, others);
    notes.rows = kept([...theirs, ...notes.rows], now);
    await host.kv.put(notes.key, JSON.stringify(notes.rows));
    for (const key of others) await host.kv.delete(key);
  } catch {
    // Storage is busy or full: the next request tries again.
  }
}
