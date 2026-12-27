// A list of Studios, Performers or Tags in order of their number of Scenes, made whole once and read a
// page at a time: all of them by the Scene index are Background work's to make (`scene-orders.ts`).
//
// The rows are blobs in Ether's cache (`SceneOrder.slice` reads the part a page needs), and one KV key
// says what orders there are. Lost, an order is made again. One in use is left as it is
// (`IN_USE_MS`), so the pages of a scroll are cut from one order.
//
// **Fewest first** is the same rows read a run of equal numbers at a time from the end, so rows of one
// number are in the same order either way. A test on the number leaves out whole runs, so a list's count is exact.

import type { Host } from "../host.ts";
import { asciiJson, blobText } from "../ascii-json.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { readJSON } from "../storage.ts";
import { blobRef, LIBRARY_KEY } from "./images.ts";

/** A row by what it is read by (an id, or a name), with its number of Scenes. */
export interface Numbered {
  key: string;
  n: number;
  /** What rows of one number are ordered by, in place of the key. */
  name?: string;
}

export const ORDERS_KEY = "stash/scene-orders";
/** Orders of searches and filters kept. Of each thing Background work keeps (`of`), the last made and the last used. */
const MOST_ASKED = 12;
/** Rows read together, and how many such chunks a blob holds: under 1 MiB. */
const CHUNK = 200;
const CHUNKS_A_BLOB = 100;
/** An order used this lately stays: someone is scrolling it. */
export const IN_USE_MS = 10 * 60_000;
/** That its names were read is noted this seldom: every search reads them. */
const NAMED_NOTED_MS = 24 * 60 * 60_000;

interface Stored {
  /** The blob of its head, and those of its rows; absent when there were too many rows to sort (`make` said null). */
  head?: string;
  rows?: string[];
  at: number;
  /** One Background work made has the time the one before it was last used, until its own first use. */
  used: number;
  /** The state of the index it was made of. */
  mark: string;
  /** What Background work keeps an order of, and what it needs to know when to make it again. */
  kept?: KeptUp;
}
/** Of an order Background work keeps. */
export interface KeptUp {
  /** What it is an order of. */
  of: string;
  /** About how many Scenes the index had (`IndexView.size`). */
  size: number;
  /** A source's walk went on: it lacks what the walk has brought in since. */
  walking?: true;
  /** When its names were last read for a search (`scene-orders.ts` `namesListed`), which is no use of the order. */
  named?: number;
}

interface Head {
  /** The bytes of each `CHUNK` rows: their keys. */
  sizes: number[];
  /** Each number of Scenes, most first, and its first row. */
  runs: [n: number, first: number][];
  count: number;
}

type Orders = Record<string, Stored>;

export interface SceneOrder {
  /** Names it: another when it is made anew. */
  stamp: string;
  /** How many rows pass `keep`. */
  count(keep: (n: number) => boolean): number;
  /** Those of them from a place on, most Scenes first, or fewest. */
  slice(keep: (n: number) => boolean, fewest: boolean, from: number, want: number): Promise<Numbered[]>;
  /** The number of every row, by key. Reads all its blobs, once an answer: for choosing among many rows. */
  numbers(): Promise<ReadonlyMap<string, number>>;
}

interface OrderAsk {
  key: string;
  mark: string;
  /** How old an order may be when its first page is asked. */
  keepMs: number;
  first: boolean;
  /** The rows, in any order; null when there are too many to read. */
  make: () => Promise<Numbered[] | null>;
}

/** The last used first; of two used at one time the one made first, as the other only has its time (`Stored.used`). */
const lastUsed = (a: Stored, b: Stored) => b.used - a.used || a.at - b.at;
const readOrders = async (host: Host): Promise<Orders> => (await readJSON<Orders>(host.kv, ORDERS_KEY, (v) => typeof v === "object" && !Array.isArray(v)).catch(() => null)) ?? {};
const keyOf = (key: string) => sha256Hex(key).slice(0, 32);

/** What is known of the orders of one thing kept, the last made first, and which is under this key: when each was made and last used. */
export async function ordersOf(host: Host, of: string, key: string): Promise<{ all: Stored[]; mine: Stored | undefined }> {
  const orders = await readOrders(host);
  return { all: Object.values(orders).filter((o) => o.kept?.of === of).sort((a, b) => b.at - a.at), mine: orders[keyOf(key)] };
}

/**
 * The order of one thing that Background work keeps: the one a scroll is in the middle of, else the one
 * under this key, else the newest there is until that one is made. Null when none is kept.
 * `names`: it is read for its names alone.
 */
export async function standingOrder(host: Host, of: string, key: string, { first = false, names = false }: { first?: boolean; names?: boolean } = {}, now = Date.now()): Promise<SceneOrder | null> {
  const all = Object.entries(await readOrders(host)).filter(([, o]) => o.kept?.of === of && o.head);
  const scrolled = first ? undefined : all.filter(([, o]) => now - o.used < IN_USE_MS).sort(([, a], [, b]) => lastUsed(a, b))[0];
  const found = scrolled ?? all.find(([k]) => k === keyOf(key)) ?? all.sort(([, a], [, b]) => b.at - a.at)[0];
  return found ? used(host, found[0], found[1], now, names) : null;
}

/** An order read, noted as used, or its names as read; null when its blobs are gone, and then forgotten, so that it is made again. */
async function used(host: Host, key: string, kept: Stored, now: number, names = false): Promise<SceneOrder | null> {
  const order = await opened(host, kept).catch(() => null);
  const note = (o: Stored): Stored => (names && o.kept ? { ...o, kept: { ...o.kept, named: now } } : { ...o, used: now });
  if (!order) await change(host, ({ [key]: _, ...others }) => others);
  else if (names ? now - (kept.kept?.named ?? 0) > NAMED_NOTED_MS : now - kept.used > 60_000 || kept.used < kept.at) await change(host, (all) => (all[key] ? { ...all, [key]: note(all[key]) } : all));
  return order;
}

/** The order kept under this key, made when there is none or it is too old; null when it has too many rows. */
export async function keptOrder(host: Host, { key: name, mark, keepMs, first, make }: OrderAsk, now = Date.now()): Promise<SceneOrder | null> {
  const key = keyOf(name);
  const kept = (await readOrders(host))[key];
  if (kept && (!first || now - kept.at < keepMs || now - kept.used < IN_USE_MS)) {
    if (!kept.head) return null;
    const order = await used(host, key, kept, now);
    if (order) return order;
  }
  const rows = await make();
  if (rows) return makeOrder(host, { key: name, mark }, runsOf(rows), now);
  await keep(host, key, { at: now, used: now, mark });
  return null;
}

/** What the rows of an order are read by, by their number of Scenes, those of one number in their order. `ids`: each is an id, which is ASCII. */
export interface Runs {
  byNumber: Map<number, string[]>;
  ids?: true;
}
/** Rows in any order as runs: those of one number by name, whatever its case, then by key. */
export function runsOf(rows: Numbered[]): Runs {
  const byNumber = new Map<number, string[]>();
  for (const { key, n, name } of rows) {
    const text = `${(name ?? key).toLowerCase()}\u0000${key}`;
    const run = byNumber.get(n);
    if (run) run.push(text);
    else byNumber.set(n, [text]);
  }
  // Sorted as text, natively: a comparison written here takes half as long again in Ether's engine.
  for (const [n, run] of byNumber) byNumber.set(n, run.sort().map((text) => text.slice(text.indexOf("\u0000") + 1)));
  return { byNumber };
}

/** Keeps these rows as the order under this key, in place of the one there was. */
export async function makeOrder(host: Host, { key, mark, kept }: { key: string; mark: string; kept?: KeptUp }, runs: Runs, now = Date.now(), usedAt = now): Promise<SceneOrder> {
  const { chunks, head } = written(runs);
  const put = async (text: string): Promise<string> => blobRef(await host.cache?.put(LIBRARY_KEY, "scene-order.json", { body: text })) ?? Promise.reject(new Error("Ether kept no blob"));
  const blobs: string[] = [];
  try {
    for (let i = 0; i < chunks.length; i += CHUNKS_A_BLOB) blobs.push(await put(chunks.slice(i, i + CHUNKS_A_BLOB).join("")));
    await keep(host, keyOf(key), { head: await put(JSON.stringify(head)), rows: blobs, at: now, used: usedAt, mark, ...(kept ? { kept } : {}) });
  } catch {
    // Ether's cache keeps nothing now: this page is answered all the same, and the next makes it again.
  }
  return orderOf(`${now}`, head, async (from, to) => chunks.slice(from, to));
}

async function opened(host: Host, { head: ref, rows, at }: Stored): Promise<SceneOrder> {
  const head = JSON.parse(blobText(await host.cache!.open(ref!))) as Head;
  return orderOf(`${at}`, head, async (from, to) => {
    const blob = Math.floor(from / CHUNKS_A_BLOB);
    const sizes = head.sizes.slice(from, to);
    const offset = head.sizes.slice(blob * CHUNKS_A_BLOB, from).reduce((a, b) => a + b, 0);
    const text = blobText(await host.cache!.read(rows![blob]!, { offset, length: sizes.reduce((a, b) => a + b, 0) }));
    let at = 0;
    return sizes.map((size) => text.slice(at, (at += size)));
  });
}

/** Their keys in chunks, most Scenes first, as text of one byte a letter, and the head. */
function written({ byNumber, ids }: Runs): { chunks: string[]; head: Head } {
  const numbers = [...byNumber.keys()].sort((a, b) => b - a);
  const head: Head = { sizes: [], runs: [], count: 0 };
  for (const n of numbers) {
    head.runs.push([n, head.count]);
    head.count += byNumber.get(n)!.length;
  }
  const keys = numbers.map((n) => byNumber.get(n)!).flat();
  const chunks: string[] = [];
  for (let i = 0; i < keys.length; i += CHUNK) chunks.push((ids ? JSON.stringify : asciiJson)(keys.slice(i, i + CHUNK)));
  head.sizes = chunks.map((c) => c.length);
  return { chunks, head };
}

/** `read`: chunks from one place to another, of one blob. */
function orderOf(stamp: string, head: Head, read: (from: number, to: number) => Promise<string[]>): SceneOrder {
  const endOf = (run: number) => head.runs[run + 1]?.[1] ?? head.count;
  /** The runs that pass, in the order they are read in. */
  const stretches = (keep: (n: number) => boolean, fewest: boolean): { n: number; start: number; end: number }[] => {
    const all = head.runs.flatMap(([n, start], i) => (keep(n) ? [{ n, start, end: endOf(i) }] : []));
    return fewest ? all.reverse() : all;
  };
  const everyNumber = async () => {
    const out = new Map<string, number>();
    let run = 0;
    let at = 0;
    for (let i = 0; i < head.sizes.length; i += CHUNKS_A_BLOB) {
      for (const text of await read(i, Math.min(head.sizes.length, i + CHUNKS_A_BLOB))) {
        for (const key of JSON.parse(text) as string[]) {
          while (at >= endOf(run)) run++;
          out.set(key, head.runs[run]![0]);
          at++;
        }
      }
    }
    return out;
  };
  let all: Promise<Map<string, number>> | undefined;
  const chunks = new Map<number, string[]>();
  const chunk = async (i: number) => {
    if (!chunks.has(i)) chunks.set(i, JSON.parse((await read(i, i + 1))[0]!) as string[]);
    return chunks.get(i)!;
  };
  return {
    stamp,
    count: (keep) => stretches(keep, false).reduce((sum, { start, end }) => sum + end - start, 0),
    async slice(keep, fewest, from, want) {
      const out: Numbered[] = [];
      let skip = from;
      for (const { n, start, end } of stretches(keep, fewest)) {
        if (out.length === want) break;
        for (let at = start + skip; at < end && out.length < want; at++) out.push({ key: (await chunk(Math.floor(at / CHUNK)))[at % CHUNK]!, n });
        skip = Math.max(0, skip - (end - start));
      }
      return out;
    },
    numbers: () => (all ??= everyNumber()),
  };
}

async function change(host: Host, to: (all: Orders) => Orders): Promise<void> {
  await Promise.resolve(host.kv.put(ORDERS_KEY, JSON.stringify(to(await readOrders(host))))).catch(() => undefined);
}

const blobsOf = (o: Stored): string[] => [...(o.head ? [o.head] : []), ...(o.rows ?? [])];

/** Keeps an order, those that need not stay dropped with their blobs. */
async function keep(host: Host, key: string, order: Stored): Promise<void> {
  const had = await readOrders(host);
  const { [key]: _, ...others } = had;
  const all: Orders = { [key]: order, ...others };
  const stay = new Set(Object.values(all).filter((o) => !o.kept).sort(lastUsed).slice(0, MOST_ASKED));
  // The last one made of a thing always stays, or Background work would make it again and again.
  for (const of of new Set(Object.values(all).flatMap((o) => o.kept?.of ?? []))) {
    const theirs = Object.values(all).filter((o) => o.kept?.of === of);
    stay.add(theirs.sort((a, b) => b.at - a.at)[0]!).add(theirs.sort(lastUsed)[0]!);
  }
  const kept = Object.fromEntries(Object.entries(all).filter(([, o]) => stay.has(o)));
  await change(host, () => kept);
  const inUse = new Set(Object.values(kept).flatMap(blobsOf));
  for (const ref of new Set(Object.values(had).flatMap(blobsOf))) if (!inUse.has(ref)) await Promise.resolve(host.cache?.delete(ref)).catch(() => undefined);
}
