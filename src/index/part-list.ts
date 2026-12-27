// Where the Scene index's list of parts is kept, and how it is changed: one whole state after
// another, whatever stops in between.
//
//   - `scene-index/state` names the state: its revision, the parts that came since the list below was
//     written, and which list that is. Writing it is what makes a change the index's.
//   - `scene-index/parts/<list>` has the other parts, and those that left within `MARK_KEPT_MS`: a
//     new one is written whenever parts leave. Adding a small part writes the first record alone.
//   - `scene-index/writing` is held by the one who changes the state, for as long as that takes.
//   - `scene-index/upkeep` is held by the one who writes a part from others or deletes old ones, with
//     the blobs stored so far: whoever comes after one that stopped deletes them.
//
// Blobs are written before the state that names them, and deleted after no state can be asked that does.
//
// **A turn is a record whoever holds it wrote and read back,** as storage has no write on a condition. Two may both think they
// have it: both found it free, or one stood still until its turn was over. What keeps one from undoing the other's change is the
// order of the last calls (`switchTo`), whatever each of them takes: a write, a look at the state, a look at whose turn it is, and
// at once the state. Ether makes a plugin's writes one after another in the order they are asked (`kvPut`, `internal/plugins/store.go`:
// each locks the plugin's row first; `writeGate`, `internal/store/write_gate.go`, with SQLite; v0.4.2). So once a write of ours is
// made, so is the state of whoever still had the turn before us, and the look at the state after it sees that one.
//
// **A part whose blob Ether no longer has,** or the list of parts gone, ends the index: it begins again, empty (`beginAgain`), and what fills it reads
// its sources anew, told by the name of the filling (`begun`).

import { reasonOf } from "../ether-error.ts";
import type { Host, KvService } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { pause } from "../lookups/wait.ts";
import { BlobGone, hasBlob, type BlobRef } from "./bytes.ts";
import { Part } from "./part.ts";
import { INDEX_SOURCES, MARK_KEPT_MS } from "./scene-index.ts";
import { forgetParts, IndexState, partsAt, readPart, type LeftEntry, type PartEntry, type PartList } from "./state.ts";

const STATE = "scene-index/state";
const PARTS = "scene-index/parts/";
const WRITING = "scene-index/writing";
const UPKEEP = "scene-index/upkeep";
/** Written for its place in the order of writes alone. */
const IN_ORDER = "scene-index/in-order";

/** An entry as it is stored; a blob's ref without what every one starts with. */
type Stored = [p: number, source: number, n: number, blob: string, at: number, length: number, bytes: number, says: number, from: number];
interface StateRecord {
  v: 1;
  rev: number;
  next: number;
  /** Which list has the other parts; empty: there is none. */
  base: string;
  parts: Stored[];
  /** Names the filling, once the index began again. */
  begun?: string;
}
interface PartsRecord {
  parts: Stored[];
  left: [...Stored, to: number, until: number][];
  floor: number;
}
const DURABLE = "durable:";
const stored = ({ p, source, n, head: [blob, at, length], bytes, says, from }: PartEntry): Stored => [p, INDEX_SOURCES.indexOf(source), n, blob.startsWith(DURABLE) ? blob.slice(DURABLE.length) : blob, at, length, bytes, says, from];
const entryOf = ([p, source, n, blob, at, length, bytes, says, from]: Stored | [...Stored, number, number]): PartEntry => ({ p, source: INDEX_SOURCES[source]!, n, head: [blob.includes(":") ? blob : DURABLE + blob, at, length], bytes, says, from });

export interface Read {
  raw: string;
  base: string;
  /** Which filling of the index this is: another once it began again, empty. */
  begun: string;
  /** How many of the parts are in the first record. */
  recent: number;
  list: PartList;
  /** Those made of it, and the last of the list before. */
  states: Map<number, IndexState>;
  /** The state the list before stood at. */
  before?: IndexState;
  isLost?: true;
}
/** States taken over from the list before: what they were asked need not be looked for again. */
const STATES_KEPT = 2;
const lastRead = instanceMemory<{ read?: Read; parts?: { base: string; record: PartsRecord } }>(() => ({}));

/** The list of parts as it stands. */
/** `lost`: with its list of parts gone, what the state itself names. Else that is `BlobGone`. */
export async function readList(host: Host, { lost }: { lost?: true } = {}): Promise<Read> {
  const memory = lastRead(host);
  for (let tries = 0; ; tries++) {
    const raw = (await host.kv.get(STATE)) || "";
    if (memory.read?.raw === raw) return memory.read;
    const state: StateRecord = raw ? (JSON.parse(raw) as StateRecord) : { v: 1, rev: 0, next: 1, base: "", parts: [] };
    if (memory.parts?.base !== state.base) {
      const parts = state.base ? await host.kv.get(PARTS + state.base) : '{"parts":[],"left":[],"floor":0}';
      // A new state came in between, and the list of this one is gone.
      if (!parts && tries < 5) continue;
      if (!parts && lost) return { raw, base: state.base, begun: state.begun ?? "", recent: state.parts.length, list: { rev: state.rev, next: state.next, parts: state.parts.map(entryOf), left: [], floor: state.rev }, states: new Map(), isLost: true };
      if (!parts) throw new BlobGone("the Scene index's list of parts is gone");
      memory.parts = { base: state.base, record: JSON.parse(parts) as PartsRecord };
    }
    const { parts, left, floor } = memory.parts!.record;
    const list: PartList = {
      rev: state.rev,
      next: state.next,
      parts: [...parts, ...state.parts].map(entryOf),
      left: left.map((l): LeftEntry => ({ ...entryOf(l), to: l[9], until: l[10] })),
      floor,
    };
    forgetParts(host, list);
    const { read } = memory;
    return (memory.read = {
      raw, base: state.base, begun: state.begun ?? "", recent: state.parts.length, list,
      states: new Map([...(read?.states ?? [])].filter(([rev]) => rev < list.rev).slice(-STATES_KEPT)),
      before: read?.states.get(read.list.rev),
    });
  }
}

/** The state of a revision; as it stands when that one is no longer kept. */
export function stateAt(host: Host, read: Read, rev = read.list.rev): IndexState {
  const parts = partsAt(read.list, rev);
  if (!parts) return stateAt(host, read);
  let state = read.states.get(rev);
  if (state?.entries.length === parts.length && state.entries.every((e, i) => e.head[0] === parts[i]!.head[0])) return state;
  read.states.set(rev, (state = new IndexState(host, rev, parts, rev === read.list.rev ? read.before : undefined)));
  return state;
}

/** At most this many parts are in the first record: it is written with every change. */
const RECENT = 64;

/** What a change makes of the parts. New ones get the next numbers, in order. */
export interface PartsChange {
  add: Omit<PartEntry, "p" | "from">[];
  /** Parts that leave. */
  out?: Set<number>;
  /** Parts that left before, and whose blobs are deleted. */
  drop?: Set<number>;
  /** The index begins again: no state before this one can be asked. */
  begins?: true;
}

/** Storage failed as the state was written: it may be the index's or not, so no blob of it is deleted. */
export class MaybeSwitched extends Error {
  constructor(cause: unknown) {
    super(reasonOf(cause), { cause });
  }
}

/** Make a change the index's: its blobs are stored. Throws, with nothing changed, when another has written meanwhile (`LostTurn`) or storage fails, but for `MaybeSwitched`. */
export async function switchTo(host: Host, turn: Turn, before: Read, change: PartsChange): Promise<void> {
  const { kv } = host;
  const { list } = before;
  const rev = list.rev + 1;
  const add = change.add.map((e, i): PartEntry => ({ ...e, p: list.next + i, from: rev }));
  const begun = change.begins ? turn.token : before.begun;
  let state: StateRecord = { v: 1, rev, next: list.next + add.length, base: before.base, parts: [...list.parts.slice(list.parts.length - before.recent), ...add].map(stored), ...(begun ? { begun } : {}) };
  const whole = change.out !== undefined || change.drop !== undefined || state.parts.length > RECENT;
  await turn.renew();
  if (whole) {
    const until = Date.now() + (change.begins ? 0 : MARK_KEPT_MS);
    const left = [...list.left.filter((l) => !change.drop?.has(l.p)), ...list.parts.filter((p) => change.out?.has(p.p)).map((p) => ({ ...p, to: rev, until }))];
    const record: PartsRecord = {
      parts: [...list.parts.filter((p) => !change.out?.has(p.p)), ...add].map(stored),
      left: left.map((l) => [...stored(l), l.to, l.until]),
      floor: Math.max(list.floor, ...list.left.filter((l) => change.drop?.has(l.p)).map((l) => l.to)),
    };
    state = { ...state, base: `${rev}-${turn.token}`, parts: [] };
    await kv.put(PARTS + state.base, JSON.stringify(record));
  } else await kv.put(IN_ORDER, "1");
  const raw = JSON.stringify(state);
  // Whose turn it is comes last: nothing is waited for between that and the write.
  if (((await kv.get(STATE)) || "") !== before.raw || !(await turn.isOurs())) {
    if (whole) await kv.delete(PARTS + state.base);
    throw new LostTurn();
  }
  try {
    await kv.put(STATE, raw);
  } catch (caught) {
    throw new MaybeSwitched(caught);
  }
  try {
    if (whole && before.base) await kv.delete(PARTS + before.base);
  } catch {
    // The change is made. Upkeep deletes it (`deleteOldLists`).
  }
}

/** Empty the index when a blob of a part it lists is gone, or its list of parts. */
export async function beginAgain(host: Host, until: number): Promise<void> {
  const { begun, list, isLost } = await readList(host, { lost: true });
  if (!isLost && list.parts.every((e) => isThere(host, e))) return;
  await inTurn(host, until, async (turn) => {
    const read = await readList(host, { lost: true });
    if (read.begun !== begun) return;
    await switchTo(host, turn, read, { add: [], out: new Set(read.list.parts.map((e) => e.p)), begins: true });
    host.log?.("A file of the Scene index is gone from Ether's storage: the index begins again");
  });
}
/** Whether Ether has every blob of a part, whatever is in memory of it. */
function isThere(host: Host, entry: PartEntry): boolean {
  try {
    return new Part(host, entry.head).head.blobs.every((blob) => hasBlob(host, blob));
  } catch (caught) {
    if (caught instanceof BlobGone) return false;
    throw caught;
  }
}

/** Delete the lists a stop left behind, in the writer's turn; not one of a later revision, which may be about to become the index's. */
export async function deleteOldLists(host: Host, before: Read): Promise<void> {
  for (const key of await host.kv.list(PARTS)) if (key !== PARTS + before.base && parseInt(key.slice(PARTS.length)) <= before.list.rev) await host.kv.delete(key);
}

/** Delete the blobs of parts that left. Done again after a stop, those deleted already are passed over. */
export async function deleteBlobs(host: Host, left: LeftEntry[]): Promise<void> {
  for (const entry of left) {
    let blobs: BlobRef[] = [];
    try {
      ({ blobs } = readPart(host, entry).head);
    } catch (caught) {
      if (!(caught instanceof BlobGone)) throw caught;
      // Its head is deleted last, so the rest is gone.
      continue;
    }
    for (const blob of blobs) await host.cache!.delete(blob);
    await host.cache!.delete(entry.head[0]);
  }
}

// ---- turns ----

class LostTurn extends Error {
  constructor() {
    super("another request changed the Scene index");
  }
}

interface TurnRecord {
  token: string;
  /** From then on (ms) whoever held it is taken to have stopped. */
  until: number;
  /** Blobs stored, but in no state yet. */
  made?: BlobRef[];
}
/** A turn held: by its token, read back, as storage has no way to write only if nobody has. */
export class Turn {
  readonly token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  private readonly kv: KvService;
  private readonly key: string;
  private readonly ms: number;
  private made: BlobRef[] = [];
  private until = 0;
  constructor(host: Host, key: string, ms: number) {
    this.kv = host.kv;
    this.key = key;
    this.ms = ms;
  }
  async read(): Promise<TurnRecord | null> {
    const raw = (await this.kv.get(this.key)) || null;
    return raw ? (JSON.parse(raw) as TurnRecord) : null;
  }
  /** Take it; `made`: the blobs of the one who held it and stopped. Answers whether it is ours. */
  async take(made: BlobRef[] = []): Promise<boolean> {
    this.made = made;
    await this.write();
    return this.isOurs();
  }
  private async write(): Promise<void> {
    this.until = Date.now() + this.ms;
    const record: TurnRecord = { token: this.token, until: this.until, ...(this.made.length > 0 ? { made: this.made } : {}) };
    await this.kv.put(this.key, JSON.stringify(record));
  }
  /** Say that it goes on, and what it has stored. Throws when another took it, as one that seemed to have stopped. */
  async goOn(made?: BlobRef): Promise<void> {
    if (made) this.made.push(made);
    if (!(await this.isOurs())) throw new LostTurn();
    await this.write();
  }
  /** Have most of the turn left, for a write that must land in it. */
  async renew(): Promise<void> {
    if (this.until - Date.now() < (2 / 3) * this.ms) await this.goOn();
  }
  /** Have all of it left again; false when it was over by then, as another may have taken it for one that stopped, and be deleting what it stored. */
  async stillGoesOn(): Promise<boolean> {
    const { until } = this;
    if (!(await this.isOurs()) || Date.now() >= until) return false;
    await this.write();
    return Date.now() < until;
  }
  async isOurs(): Promise<boolean> {
    return (await this.read())?.token === this.token;
  }
  /** Delete what is stored under this turn, unless its part has become the index's. */
  async dropMade(host: Host): Promise<void> {
    const { made } = this;
    this.made = [];
    if (made.length === 0) return;
    const { list } = await readList(host);
    if ([...list.parts, ...list.left].some((p) => made.includes(p.head[0]))) return;
    for (const blob of made) await host.cache!.delete(blob);
  }
  async end(): Promise<void> {
    if (await this.isOurs()) await this.kv.delete(this.key);
  }
}

/** The turn was held for longer than the caller waits. */
export class TurnTaken extends Error {
  constructor() {
    super("the Scene index is being changed by another");
  }
}

/** A turn is part of a second, a few seconds when much came meanwhile; one that stopped keeps the others waiting for no longer than this. */
const WRITING_MS = 10_000;
const WAIT_MS = 50;
/** Times the turn may be lost on the way: each time another has made a change. */
const MOST_LOST = 20;

/** Do this while nobody else changes the state; again, from the state there is then, when the turn was lost on the way. Throws `TurnTaken` when it is not free by `until` (ms). */
export async function inTurn<T>(host: Host, until: number, work: (turn: Turn) => Promise<T>): Promise<T> {
  for (let lost = 0; ; ) {
    const turn = new Turn(host, WRITING, WRITING_MS);
    const held = await turn.read();
    if (held && held.until > Date.now()) {
      if (Date.now() >= until) throw new TurnTaken();
      await pause.idle(WAIT_MS);
      continue;
    }
    try {
      if (await turn.take()) return await work(turn);
    } catch (caught) {
      if (!(caught instanceof LostTurn) || ++lost > MOST_LOST) throw caught;
      if (Date.now() >= until) throw new TurnTaken();
    } finally {
      await turn.end();
    }
  }
}

/** Longer than the longest stretch of a merge between two blobs. */
const UPKEEP_MS = 3 * 60_000;

/** Do this while nobody else does upkeep; null, with nothing done, while somebody does, and when the turn to write did not come. */
export async function whileUpkeep<T>(host: Host, work: (turn: Turn) => Promise<T>): Promise<T | null> {
  const turn = new Turn(host, UPKEEP, UPKEEP_MS);
  const held = await turn.read();
  if (held && held.until > Date.now()) return null;
  // The blobs of a merge that stopped are deleted once the turn is ours, and still named by it: if it goes on after all, it finds that out first.
  if (!(await turn.take(held?.made))) return null;
  await turn.dropMade(host);
  try {
    const done = await work(turn);
    await turn.end();
    return done;
  } catch (caught) {
    if (!(caught instanceof LostTurn || caught instanceof TurnTaken)) throw caught;
    await turn.dropMade(host);
    await turn.end();
    return null;
  }
}
