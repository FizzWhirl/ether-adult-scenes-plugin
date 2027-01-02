// What `chosen.ts` found of a list's question, kept between instances: a new one goes on from it by what came since, as one that was
// asked before does. Worked out whole it takes Ether's engine some 7 seconds on a quiet Mac (2026-12-30, 6,500 such titles), and a
// request has 30 in all. After ten quiet minutes Ether has one instance left (`poolIdleAge`, `internal/plugins/wasm/wasm.go`, v0.4.2), so a
// Viewer's next requests start others.
//
// An answer is a blob in Ether's cache, which may drop it: it is then worked out again. One key names them. Whoever goes into many
// titles stores what they found, and after a merge, which leaves nothing to go on from, upkeep does (`chooseAhead`).

import type { Host } from "../host.ts";
import { blobText } from "../ascii-json.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { blobRef, LIBRARY_KEY } from "../stash/images.ts";
import { readJSON } from "../storage.ts";
import { addTurned, codedSince, goesOnFrom, keptOf, QUESTIONS, questionOf, type Kept, type Turned } from "./chosen.ts";
import { chooseFor } from "./match.ts";
import type { IndexAsk } from "./scene-index.ts";
import type { IndexState } from "./state.ts";

const KEY = "scene-index/chosen";
/** Rows gone into that are worth a write, and that a list may go into itself: half a second of Ether's engine. */
const MOST_UNSAVED = 500;
/** A question nobody asked for so long is not worked out ahead any more. */
const ASKED_MS = 14 * 86_400_000;
/** How often it is noted that one is still asked. */
const NOTED_MS = 6 * 60 * 60_000;

type Asked = Omit<IndexAsk, "query">;
/** Where a question's answer is, when it was last asked, and the parts it was asked of. */
interface Noted {
  ref: string;
  asked: number;
  parts: number[];
  /** How many rows are still to be gone into (`Kept.left`). */
  left?: number;
}
interface Stored {
  ask: Asked;
  rev: number;
  upTo?: number;
  parts: [number, string][];
  titles: [rows: number[], back: number[], out: number[]][];
  left?: number[];
}

const readNoted = async (host: Host): Promise<Record<string, Noted>> => (await readJSON<Record<string, Noted>>(host.kv, KEY, (v) => typeof v === "object" && !Array.isArray(v))) ?? {};
const readStored = async (host: Host, ref: string): Promise<Stored> => JSON.parse(blobText(await host.cache!.open(ref))) as Stored;
/** Raised with each change to which rows of a title a list has, or to what a query asks: an answer by other rules is not gone on from. */
const RULES = 1;
const nameOf = (key: string): string => sha256Hex(`${RULES}/${key}`).slice(0, 32);

function takeIn(host: Host, key: string, { rev, upTo, parts, titles, left = [] }: Stored, noted: number): void {
  const kept: Kept = { rev, upTo, parts: new Map(parts), titles: new Map(), back: new Map(), out: new Map(), left, unsaved: 0, noted };
  addTurned(kept, titles.map(([rows, back, out]): Turned => ({ rows, back, out })));
  keptOf(host).set(key, kept);
}

/** Before a list is asked of a state: takes in what another instance found, when this one has nothing to go on from or has got less far. Never throws. */
export async function recallChosen(host: Host, state: IndexState, ask: Asked): Promise<void> {
  if (!host.cache) return;
  const { key } = questionOf(ask);
  try {
    const own = keptOf(host).get(key);
    const left = own && goesOnFrom(state, own) ? own.left.length : Infinity;
    if (left === 0) return;
    const noted = (await readNoted(host))[nameOf(key)];
    if (!noted || (noted.left ?? 0) >= left) return;
    const stored = await readStored(host, noted.ref);
    if (goesOnFrom(state, { rev: stored.rev, parts: new Map(stored.parts) })) takeIn(host, key, stored, noted.asked);
  } catch {
    // Ether's cache dropped it, or storage is busy: it is worked out whole.
  }
}

/** After it, answered or stopped: stores what was found for others, when that was much, and else now and then that it is still asked. Never throws. */
export async function keepChosen(host: Host, ask: Asked): Promise<void> {
  if (!host.cache) return;
  const { key } = questionOf(ask);
  const kept = keptOf(host).get(key);
  const now = Date.now();
  if (!kept) return;
  if (kept.unsaved > MOST_UNSAVED) return void (await store(host, ask, key, kept, now));
  if (now - kept.noted < NOTED_MS) return;
  kept.noted = now;
  try {
    const all = await readNoted(host);
    const noted = all[nameOf(key)];
    if (noted) await host.kv.put(KEY, JSON.stringify({ ...all, [nameOf(key)]: { ...noted, asked: now } }));
  } catch {
    // Storage is full or busy: another instance notes it.
  }
}

/** Whether it was stored: not when the cache or storage is full or busy, and then the next to ask stores it. */
async function store(host: Host, { sources, heldOnly, listed }: Asked, key: string, kept: Kept, asked: number): Promise<boolean> {
  try {
    const { rev, upTo, parts, titles, left } = kept;
    const stored: Stored = {
      ask: { sources: sources!, ...(heldOnly ? { heldOnly } : {}), ...(listed ? { listed } : {}) },
      rev, ...(upTo === undefined ? {} : { upTo }), parts: [...parts], titles: [...new Set(titles.values())].map(({ rows, back, out }) => [rows, back, out]),
      ...(left.length > 0 ? { left } : {}),
    };
    const ref = blobRef(await host.cache!.put(LIBRARY_KEY, "chosen.json", { body: JSON.stringify(stored) }));
    if (!ref) return false;
    const all = await readNoted(host);
    const next = Object.entries({ ...all, [nameOf(key)]: { ref, asked, parts: [...parts.keys()], ...(left.length > 0 ? { left: left.length } : {}) } }).sort(([, a], [, b]) => b.asked - a.asked).slice(0, QUESTIONS);
    await host.kv.put(KEY, JSON.stringify(Object.fromEntries(next)));
    Object.assign(kept, { unsaved: 0, noted: asked });
    const refs = new Set(next.map(([, n]) => n.ref));
    for (const { ref: old } of Object.values(all)) if (!refs.has(old)) await Promise.resolve(host.cache!.delete(old)).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/** Whether a list still waits for one of them, as whoever asked for it could wait no longer. */
export const isLeftUnfinished = async (host: Host): Promise<boolean> => Object.values(await readNoted(host)).some(({ left = 0 }) => left > 0);

/** Works out one of the questions lists ask that was left unfinished, for which much came since, or a merge left nothing to go on from; whether it did, and more may wait. */
export async function chooseAhead(host: Host, state: IndexState): Promise<boolean> {
  if (!host.cache) return false;
  const now = Date.now();
  for (const [name, { ref, asked, parts, left = 0 }] of Object.entries(await readNoted(host).catch((): Record<string, Noted> => ({})))) {
    if (now - asked >= ASKED_MS || (left === 0 && codedSince(state, new Set(parts)) <= MOST_UNSAVED)) continue;
    const ask = await readStored(host, ref).then((stored) => stored.ask, () => null);
    const key = ask && questionOf(ask).key;
    if (!key || nameOf(key) !== name) continue;
    await recallChosen(host, state, ask);
    chooseFor(host, state, ask);
    const kept = keptOf(host).get(key);
    // One a step, as each may take a minute at a job's priority; and none after one that cannot be stored.
    return kept !== undefined && (await store(host, ask, key, kept, asked));
  }
  return false;
}
