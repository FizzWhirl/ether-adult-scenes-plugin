// Where the pairings of ThePornDB Performers with StashDB ones are kept (`performer-pairs.ts`),
// apart from the rule so that a Viewer's Favourites (`stash/viewer-state.ts`) can read them without
// the rest of ThePornDB's code.
//
// **256 keys each, never one a Performer.** Ether refuses every write of a plugin past 10,000
// keys (`KVQuotaKeys`, internal/plugins/store.go:112 and :1064 at v0.4.1), and a ThePornDB
// Catalogue names tens of thousands of Performers, so the records are spread by FNV-1a of the id:
//
// - `theporndb/pair/performer/<hh>`: ThePornDB Performers' pairings by `tpdb-` id (StashDB's
//   Performer as a Scene names them), or that none was found and when.
// - `theporndb/pair/stashdb-performer/<hh>`: by StashDB id, the ids that are that Performer
//   elsewhere (ThePornDB Performers paired with them, StashDB Performers merged into them), and
//   which StashDB Performer an id was merged into.
//
// **JAVStash's Performers are paired here too** (`directory/pairs.ts`), under their `javs-` ids: with StashDB's
// Performer, or with ThePornDB's when StashDB is not known to have them. Whichever it is, the other ids are kept under it as
// under a StashDB one; once ThePornDB's is paired with StashDB's, they move there (`writePair`).
//
// **Those found as the lists' table is made** (`found-pairs.ts`) are read here too: whom an id is shown as, and whom a shown one is shown for.
//
// A key is read, changed and written, so two jobs writing one key at once can lose one's change.
// Each loss heals: a pairing lost is decided again by the next keep naming the Performer, and a
// keep using a pairing writes its StashDB side again when that is missing (`ensureTwin`).

import { sourceOfId } from "../catalogue/scene-id.ts";
import type { KvService } from "../host.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import { fnvBucket } from "../fnv.ts";
import type { StashPerformerRef } from "../stashdb/client.ts";
import { allFound, shownAs, shownFor } from "./found-pairs.ts";

export interface PerformerPair {
  v: 1;
  /** When it was last decided. */
  at: number;
  /** The StashDB Performer, as a Scene names them; null: none surely is (asked again after a week). */
  stashdb: StashPerformerRef | null;
}

/** Whether a Performer of the id may be paired with another source's: any but StashDB's own, which the others are paired with. */
const isPaired = (id: string) => sourceOfId(id) === "theporndb" || sourceOfId(id) === "javstash";

type Pairs = Record<string, PerformerPair>;

interface Twins {
  v: 1;
  /** By StashDB id: the other ids that are this Performer. */
  twins: Record<string, string[]>;
  /** By StashDB id: the Performer StashDB merged it into. */
  merged: Record<string, string>;
}

const PAIRS_PREFIX = "theporndb/pair/performer/";
const TWINS_PREFIX = "theporndb/pair/stashdb-performer/";
/** The buckets, in order: the sync's upkeep walks them with a cursor. */
export const PAIR_BUCKETS = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));

const lower = (id: string) => id.toLowerCase();
const pairsKey = (tpdbId: string) => PAIRS_PREFIX + fnvBucket(lower(tpdbId));
const twinsKey = (stashId: string) => TWINS_PREFIX + fnvBucket(lower(stashId));

// Both strict: an unstar must not go on without the pairing either (`viewer-state.ts`).
const pairsKept = kvRecords<Pairs>(isKeyed, () => ({}));
const twinsKept = kvRecords<Twins>((v) => v.v === 1 && isKeyed(v.twins) && isKeyed(v.merged), () => ({ v: 1, twins: {}, merged: {} }));

/** A Performer's pairing, or null when none was decided. */
export async function readPair(kv: Pick<KvService, "get">, tpdbId: string): Promise<PerformerPair | null> {
  const pair = (await pairsKept.read(kv, pairsKey(tpdbId)))[lower(tpdbId)];
  return pair?.v === 1 && typeof pair.at === "number" ? pair : null;
}

/** Records a Performer's pairing (or that none was found); a pairing also on StashDB's side, with the JAVStash Performers paired with them before. */
export async function writePair(kv: KvService, id: string, stashdb: StashPerformerRef | null, now: number): Promise<void> {
  await pairsKept.change(kv, pairsKey(id), (pairs) => ({ ...pairs, [lower(id)]: { v: 1, at: now, stashdb } }));
  if (!stashdb) return;
  await ensureTwin(kv, stashdb.id, id);
  if (sourceOfId(id) !== "theporndb" || sourceOfId(stashdb.id) !== "stashdb") return;
  for (const theirs of (await twinsKept.read(kv, twinsKey(id))).twins[lower(id)] ?? []) await writePair(kv, theirs, stashdb, now);
}

/** `id` is among the ids that are this StashDB Performer: written when missing. */
export async function ensureTwin(kv: KvService, stashId: string, id: string): Promise<void> {
  await twinsKept.change(kv, twinsKey(stashId), (t) => {
    const ids = t.twins[lower(stashId)] ?? [];
    return ids.includes(lower(id)) ? null : { ...t, twins: { ...t.twins, [lower(stashId)]: [...ids, lower(id)] } };
  });
}

/** The StashDB Performer alive for this id: the one StashDB merged it into, as far as known (`repointPairs`). */
async function survivorOf(kv: Pick<KvService, "get">, stashId: string): Promise<string> {
  let id = lower(stashId);
  for (let hop = 0; hop < 8; hop++) {
    const next = (await twinsKept.read(kv, twinsKey(id))).merged[id];
    if (!next) break;
    id = next;
  }
  return id;
}

/**
 * The ids that are this StashDB Performer: the one alive for it (`survivorOf`), and every id that
 * is that one elsewhere (ThePornDB Performers paired with them, StashDB Performers merged into them).
 */
export async function idsOfStashDbPerformer(kv: Pick<KvService, "get">, stashId: string): Promise<string[]> {
  const alive = await survivorOf(kv, stashId);
  const ids = new Set([lower(stashId), alive, ...((await twinsKept.read(kv, twinsKey(alive))).twins[alive] ?? [])]);
  // One found to be a twin may have others of its own: JAVStash's paired with ThePornDB's before StashDB's was found.
  for (const id of ids) {
    for (const other of await shownFor(kv, id)) ids.add(other);
    if (id !== alive && isPaired(id)) for (const other of (await twinsKept.read(kv, twinsKey(id))).twins[id] ?? []) ids.add(other);
  }
  return [...ids];
}

/** Whether any pairing with a StashDB Performer is kept (one storage list): the sync's weekly check has something to do. */
export async function anyPairings(kv: Pick<KvService, "list">): Promise<boolean> {
  try {
    return (await kv.list(TWINS_PREFIX)).length > 0;
  } catch {
    return false;
  }
}

/** Each id that is a StashDB Performer elsewhere (paired with, or merged into them), to theirs. */
export async function allPerformerTwins(kv: Pick<KvService, "get" | "list">): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const key of await kv.list(TWINS_PREFIX)) {
    for (const [stash, ids] of Object.entries((await twinsKept.read(kv, key)).twins)) for (const id of ids) if (id !== stash) out.set(id, stash);
  }
  for (const [id, as] of await allFound(kv)) if (!out.has(id)) out.set(id, as);
  return out;
}

/** The StashDB Performers paired with another source's in one bucket (`PAIR_BUCKETS`). */
export async function pairedStashDbPerformersIn(kv: Pick<KvService, "get">, bucket: string): Promise<string[]> {
  const t = await twinsKept.read(kv, TWINS_PREFIX + bucket);
  return Object.entries(t.twins).filter(([id, ids]) => sourceOfId(id) === "stashdb" && ids.some(isPaired)).map(([id]) => id);
}

/**
 * StashDB merged `from` into `to` (StashDB's Performer as a Scene names them): every pairing with
 * `from` is re-pointed to `to`, and `from` is kept among `to`'s ids and as merged into it, since
 * ThePornDB Scenes kept before name it and a Viewer may favour it.
 */
export async function repointPairs(kv: KvService, from: string, to: StashPerformerRef, now: number): Promise<void> {
  const fromKey = twinsKey(from);
  const ids = (await twinsKept.read(kv, fromKey)).twins[lower(from)] ?? [];
  for (const id of ids) {
    if (isPaired(id)) await writePair(kv, id, to, now);
    else await ensureTwin(kv, to.id, id);
  }
  await ensureTwin(kv, to.id, from);
  await twinsKept.change(kv, fromKey, (t) => {
    const { [lower(from)]: _gone, ...twins } = t.twins;
    return { ...t, twins, merged: { ...t.merged, [lower(from)]: lower(to.id) } };
  });
}

/**
 * This Performer's id with every id that is the same Performer (a Scene kept before a pairing, or
 * before a StashDB merge, names the other): a `tpdb-` or `javs-` id's StashDB Performer and theirs, a StashDB
 * id's, and those of JAVStash paired with a `tpdb-` one. A read or two. Throws when storage fails.
 */
export async function twinsOfPerformer(kv: Pick<KvService, "get">, id: string): Promise<string[]> {
  const other = await stashDbPerformerOf(kv, id);
  return [...new Set([id, ...(await idsOfStashDbPerformer(kv, other ?? id))])];
}

/** These Performers' ids and their twins' (`twinsOfPerformer`), for a Viewer's list: storage busy, that id's own Scenes only. */
export async function performerTwins(kv: Pick<KvService, "get">, ids: string[]): Promise<string[]> {
  const out = new Set(ids);
  for (const id of ids) for (const twin of await twinsOfPerformer(kv, id).catch(() => [])) out.add(twin);
  return [...out];
}

/**
 * The Performer that one of ThePornDB's or JAVStash's is shown as, by id: StashDB's, or where StashDB is not known to have them,
 * JAVStash's for one of ThePornDB's. Null for one shown as itself. Throws when storage cannot be read.
 */
export async function stashDbPerformerOf(kv: Pick<KvService, "get">, id: string): Promise<string | null> {
  if (!isPaired(id)) return null;
  const paired = (await readPair(kv, id))?.stashdb?.id;
  if (paired && sourceOfId(paired) === "stashdb") return paired;
  const found = await shownAs(kv, id);
  if (found) return found;
  // JAVStash's paired with ThePornDB's: that one may be StashDB's by now, else it is shown as JAVStash's.
  if (paired) return await shownAs(kv, paired).then((as) => (as && as !== lower(id) ? as : null));
  const [theirs] = sourceOfId(id) === "theporndb" ? ((await twinsKept.read(kv, twinsKey(id))).twins[lower(id)] ?? []) : [];
  return theirs ?? null;
}

/** Each paired Performer of these ids, to the one they are paired with (`stashDbPerformerOf`). Throws when storage cannot be read. */
export async function asPairedPerformers(kv: Pick<KvService, "get">, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const id of ids) {
    const stash = await stashDbPerformerOf(kv, id);
    if (stash) out.set(id, stash);
  }
  return out;
}
