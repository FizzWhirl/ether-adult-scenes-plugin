// The rows of each part that are left out for a Performer's age or a barred Tag (`Part.underAge`), kept between instances in one blob. Every
// question asks for them, and a new instance would read a dozen ranges of each part to work them out, two thirds of all it reads for its first list.
// A part never changes, so what was worked out of it stays true while the rule is the same (`RULE`).
//
// It is a safeguard (ADR-0013), so **nothing is taken on trust**: a part this has nothing of, or not in order, is worked out as it always was. Ether's cache
// may drop the blob: then all are. Upkeep writes it, for the parts there are, once enough of them lack it.

import type { Host } from "../host.ts";
import { blobText } from "../ascii-json.ts";
import { MIN_AGE } from "../catalogue/ages.ts";
import { instanceMemory } from "../instance-memory.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { base64Decode } from "../sources/bytes.ts";
import { blobRef, LIBRARY_KEY } from "../stash/images.ts";
import { base64Of } from "./bytes.ts";
import type { Part } from "./part.ts";
import { ALL, countRows, listed, type Rows } from "./rows.ts";
import type { IndexState } from "./state.ts";
import { BARRED_TAG_TERMS, UNDER_AGE_TERMS } from "./terms.ts";

const KEY = "scene-index/under-age";
/** What the rows go by: another age or Tag, and none kept before it is used. The number is raised when `Part.underAge` itself changes. */
const RULE = sha256Hex(JSON.stringify([1, MIN_AGE, UNDER_AGE_TERMS, BARRED_TAG_TERMS])).slice(0, 16);
/** Parts, or rows in parts, without it that are worth a write: a walk makes small parts all day, and merges them. */
const [MOST_PARTS, MOST_ROWS] = [16, 4_096];

/** A part's rows by its first blob: how many rows it has, and those left out, as base64 of 16-bit numbers; "all" when it is every one. */
type Stored = Record<string, [n: number, rows: string]>;
interface Noted {
  rule: string;
  ref: string;
}
/** The blob an instance took in last, and the parts it has. */
const takenIn = instanceMemory<{ ref?: string; parts: ReadonlySet<string> }>(() => ({ parts: new Set() }));

async function refNoted(host: Host): Promise<string | undefined> {
  const text = await host.kv.get(KEY);
  const noted = text ? (JSON.parse(text) as Noted) : null;
  return noted?.rule === RULE ? noted.ref : undefined;
}

const written = (part: Part): [number, string] => {
  const rows = part.underAge();
  if (rows === ALL) return [part.n, "all"];
  const own = listed(rows, countRows(rows, part.n), part.n).slice();
  return [part.n, base64Of(new Uint8Array(own.buffer))];
};
/** The rows as stored; null when they are none of this part's. */
function readAs([n, text]: [number, string], part: Part): Rows | null {
  if (n !== part.n) return null;
  if (text === "all") return ALL;
  const bytes = base64Decode(text);
  if (bytes.length % 2 !== 0) return null;
  const rows = new Uint16Array(bytes.slice().buffer as ArrayBuffer);
  return rows.every((row, i) => row < n && (i === 0 || row > rows[i - 1]!)) ? rows : null;
}

/** Gives the parts that have not worked them out the rows of a blob, and notes what it has. Throws when Ether's cache dropped it. */
async function takeIn(host: Host, ref: string, state: IndexState): Promise<void> {
  const stored = JSON.parse(blobText(await host.cache!.open(ref))) as Stored;
  state.parts.forEach((part, i) => {
    const own = part.knowsUnderAge ? undefined : stored[state.entries[i]!.head[0]];
    const rows = own && readAs(own, part);
    if (rows) part.recallUnderAge(rows);
  });
  Object.assign(takenIn(host), { ref, parts: new Set(Object.keys(stored)) });
}

/** Before a state is asked: takes in the rows of its parts, when this instance has not worked them all out. Never throws. */
export async function recallUnderAge(host: Host, state: IndexState): Promise<void> {
  if (!host.cache || state.parts.every((part) => part.knowsUnderAge)) return;
  try {
    const ref = await refNoted(host);
    // The one it took in has nothing more.
    if (ref && ref !== takenIn(host).ref) await takeIn(host, ref, state);
  } catch {
    // Dropped, or storage is busy: each part works its own out.
  }
}

/** Upkeep's: stores the rows of the parts there are, once enough of them are in no blob; whether it did. Never throws. */
export async function keepUnderAge(host: Host, state: IndexState): Promise<boolean> {
  if (!host.cache) return false;
  try {
    const memory = takenIn(host);
    const before = await refNoted(host);
    if (before && before !== memory.ref) await takeIn(host, before, state).catch(() => void (memory.parts = new Set()));
    const lacks = state.entries.filter(({ head: [blob] }) => !before || !memory.parts.has(blob));
    if (lacks.length < MOST_PARTS && lacks.reduce((n, e) => n + e.n, 0) < MOST_ROWS) return false;
    const stored: Stored = Object.fromEntries(state.parts.map((part, i) => [state.entries[i]!.head[0], written(part)]));
    const ref = blobRef(await host.cache.put(LIBRARY_KEY, "under-age.json", { body: JSON.stringify(stored) }));
    if (!ref) return false;
    await host.kv.put(KEY, JSON.stringify({ rule: RULE, ref } satisfies Noted));
    Object.assign(memory, { ref, parts: new Set(Object.keys(stored)) });
    if (before && before !== ref) await Promise.resolve(host.cache.delete(before)).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}
