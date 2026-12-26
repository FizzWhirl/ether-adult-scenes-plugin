// A list of Studios, Performers or Tags in order of their number of Scenes, made whole once and read a
// page at a time: all of them by the Scene index takes up to a minute, for Background work to spend.
//
// The rows are blobs in Ether's cache (`SceneOrder.slice` reads the part a page needs), and one KV key
// says what orders there are. Lost, an order is made again. One in use is left as it is
// (`IN_USE_MS`), so the pages of a scroll are cut from one order.
//
// **Fewest first** is the same rows read a run of equal numbers at a time from the end, so rows of one
// number are in the same order either way. A test on the number leaves out whole runs, so a list's count is exact.

import type { Host } from "../host.ts";
import { asciiJson, asciiOf } from "../playback/pack-store.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { toBytes } from "../sources/bytes.ts";
import { readJSON } from "../storage.ts";
import { blobRef, LIBRARY_KEY } from "./images.ts";

/** A row by what it is read by (an id, or a name), with its number of Scenes. */
export interface Numbered {
  key: string;
  n: number;
  /** What rows of one number are ordered by; without one they stay as given. */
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

interface Stored {
  /** The blob of its head, and those of its rows; absent when there were too many rows to sort (`make` said null). */
  head?: string;
  rows?: string[];
  at: number;
  used: number;
  /** The state of the index it was made of. */
  mark: string;
  /** What it is an order of, for whoever keeps it up to date. */
  of?: string;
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

export interface OrderAsk {
  key: string;
  mark: string;
  /** How old an order may be when its first page is asked. */
  keepMs: number;
  first: boolean;
  /** The rows, in any order; null when there are too many to read. */
  make: () => Promise<Numbered[] | null>;
}

const readOrders = async (host: Host): Promise<Orders> => (await readJSON<Orders>(host.kv, ORDERS_KEY, (v) => typeof v === "object" && !Array.isArray(v)).catch(() => null)) ?? {};
const keyOf = (key: string) => sha256Hex(key).slice(0, 32);

/** What is known of the orders of one thing kept, and of the one under this key: when each was made and last used. */
export async function ordersOf(host: Host, of: string, key: string): Promise<{ all: Stored[]; mine: Stored | undefined }> {
  const orders = await readOrders(host);
  return { all: Object.values(orders).filter((o) => o.of === of), mine: orders[keyOf(key)] };
}

/**
 * The order of one thing that Background work keeps: the one a scroll is in the middle of, else the one
 * under this key, else the newest there is until that one is made. Null when none is kept.
 */
export async function standingOrder(host: Host, of: string, key: string, first: boolean, now = Date.now()): Promise<SceneOrder | null> {
  const all = Object.entries(await readOrders(host)).filter(([, o]) => o.of === of && o.head);
  const scrolled = first ? undefined : all.filter(([, o]) => now - o.used < IN_USE_MS).sort(([, a], [, b]) => b.used - a.used)[0];
  const found = scrolled ?? all.find(([k]) => k === keyOf(key)) ?? all.sort(([, a], [, b]) => b.at - a.at)[0];
  return found ? used(host, found[0], found[1], now) : null;
}

/** An order read, noted as used; null when its blobs are gone, and then forgotten, so that it is made again. */
async function used(host: Host, key: string, kept: Stored, now: number): Promise<SceneOrder | null> {
  const order = await opened(host, kept).catch(() => null);
  if (!order) await change(host, ({ [key]: _, ...others }) => others);
  else if (now - kept.used > 60_000) await change(host, (all) => (all[key] ? { ...all, [key]: { ...all[key], used: now } } : all));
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
  if (rows) return makeOrder(host, { key: name, mark }, rows, now);
  await keep(host, key, { at: now, used: now, mark });
  return null;
}

/** Keeps these rows, in any order, as the order under this key, in place of the one there was. */
export async function makeOrder(host: Host, { key, mark, of }: { key: string; mark: string; of?: string }, rows: Numbered[], now = Date.now(), usedAt = now): Promise<SceneOrder> {
  const { chunks, head } = written(rows);
  const put = async (text: string): Promise<string> => blobRef(await host.cache?.put(LIBRARY_KEY, "scene-order.json", { body: text })) ?? Promise.reject(new Error("Ether kept no blob"));
  const blobs: string[] = [];
  try {
    for (let i = 0; i < chunks.length; i += CHUNKS_A_BLOB) blobs.push(await put(chunks.slice(i, i + CHUNKS_A_BLOB).join("")));
    await keep(host, keyOf(key), { head: await put(JSON.stringify(head)), rows: blobs, at: now, used: usedAt, mark, ...(of ? { of } : {}) });
  } catch {
    // Ether's cache keeps nothing now: this page is answered all the same, and the next makes it again.
  }
  return orderOf(`${now}`, head, async (from, to) => chunks.slice(from, to));
}

async function opened(host: Host, { head: ref, rows, at }: Stored): Promise<SceneOrder> {
  const head = JSON.parse(asciiOf(toBytes(await host.cache!.open(ref!)))) as Head;
  return orderOf(`${at}`, head, async (from, to) => {
    const blob = Math.floor(from / CHUNKS_A_BLOB);
    const sizes = head.sizes.slice(from, to);
    const offset = head.sizes.slice(blob * CHUNKS_A_BLOB, from).reduce((a, b) => a + b, 0);
    const text = asciiOf(toBytes(await host.cache!.read(rows![blob]!, { offset, length: sizes.reduce((a, b) => a + b, 0) })));
    let at = 0;
    return sizes.map((size) => text.slice(at, (at += size)));
  });
}

/** The rows sorted: their keys in chunks, as text of one byte a letter, and the head. */
function written(rows: Numbered[]): { chunks: string[]; head: Head } {
  // A run at a time, as a hundred thousand rows may be of one number, and sorting costs by the row.
  const byNumber = new Map<number, Numbered[]>();
  for (const r of rows) {
    const run = byNumber.get(r.n);
    if (run) run.push(r);
    else byNumber.set(r.n, [r]);
  }
  const head: Head = { sizes: [], runs: [], count: rows.length };
  const keys: string[] = [];
  for (const n of [...byNumber.keys()].sort((a, b) => b - a)) {
    head.runs.push([n, keys.length]);
    const run = byNumber.get(n)!;
    if (run[0]!.name !== undefined) {
      const named = run.map((r) => [(r.name ?? r.key).toLowerCase(), r.key] as const);
      for (const [, key] of named.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1))) keys.push(key);
    } else for (const { key } of run) keys.push(key);
  }
  const chunks: string[] = [];
  for (let i = 0; i < keys.length; i += CHUNK) chunks.push(asciiJson(keys.slice(i, i + CHUNK)));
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
  const newest = (by: "at" | "used", among: Stored[]) => [...among].sort((a, b) => b[by] - a[by]);
  const stay = new Set(newest("used", Object.values(all).filter((o) => !o.of)).slice(0, MOST_ASKED));
  // The last one made of a thing always stays, or Background work would make it again and again.
  for (const of of new Set(Object.values(all).flatMap((o) => o.of ?? []))) {
    const theirs = Object.values(all).filter((o) => o.of === of);
    stay.add(newest("at", theirs)[0]!).add(newest("used", theirs)[0]!);
  }
  const kept = Object.fromEntries(Object.entries(all).filter(([, o]) => stay.has(o)));
  await change(host, () => kept);
  const inUse = new Set(Object.values(kept).flatMap(blobsOf));
  for (const ref of new Set(Object.values(had).flatMap(blobsOf))) if (!inUse.has(ref)) await Promise.resolve(host.cache?.delete(ref)).catch(() => undefined);
}
