// How far the Scene index is filled (ADR-0010): what is held in Ether put in, StashDB's walk, and since
// when the sync keeps StashDB's Scenes in step. Apart from the task that fills it (`index-task.ts`), so
// a list can ask whether StashDB is whole in it (`source-asked.ts`) without the task's imports.

import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { instanceMemory } from "../instance-memory.ts";
import { kvRecords } from "../kv-records.ts";
import { n } from "../numbers.ts";
import type { BoxWalk } from "./index-walk.ts";
import { KEY_PLACE } from "./integration.ts";

export const INDEX_FILLING_KEY = "scene-index/filled";

/** StashDB's walk. Not begun: no such record. */
export interface StashDbWalk extends BoxWalk {
  /** A sync has brought in what changed while the walk ran: nothing is missed from here on. */
  caughtUp?: true;
}

export interface IndexFilling {
  v: 1;
  /** The Scenes held in Ether, put in once: the last id read, or all of them. */
  held: { after: string } | "in";
  stashdb?: StashDbWalk;
  /** Why the walk stands still, as the Status page says it; absent while it goes on. */
  waits?: string;
  /** The last upkeep, and the Scenes the index had then. */
  upkept?: { at: number; rows: number };
  /** The titles of the Scenes left out by a Tag, settled again once (`SceneIndex.settleTagged`): the last id done, or all. */
  tagged?: { after: string } | "settled";
  /** The filling of the index this is of (`IndexStatus.begun`); absent: the first. */
  begun?: string;
}

const indexStates = kvRecords<IndexFilling>((v) => v.v === 1, () => ({ v: 1, held: { after: "" } }));
/** Of an index that began again since (`SceneIndex.begun`), as one not filled yet. */
const ofFilling = (begun: string) => (state: IndexFilling): IndexFilling => ((state.begun ?? "") === begun ? state : { v: 1, held: { after: "" }, begun });
export async function readIndexFilling(host: Host): Promise<IndexFilling> {
  const [begun, state] = [await sceneIndex(host).begun(), await indexStates.read(host.kv, INDEX_FILLING_KEY)];
  return ofFilling(begun)(state);
}
/** `to` answers null to leave it as it is. */
export async function changeIndexFilling(host: Host, to: (state: IndexFilling) => IndexFilling | null): Promise<void> {
  const now = ofFilling(await sceneIndex(host).begun());
  await indexStates.change(host.kv, INDEX_FILLING_KEY, (state) => to(now(state)));
}

/**
 * The Scenes whose writes the index missed (`index-writes.ts`), until its task puts them right: a key for each miss, as
 * several requests miss theirs at once, behind the same change, and a list they share would keep the last one's alone.
 */
const MISSED = "scene-index/missed/";
/** There while there are misses, written after each: a list of keys costs Ether a look at every key the plugin has (`kvList`, `internal/plugins/store.go`, v0.4.2-beta.10), and every page asks. */
const ANY_MISSED = "scene-index/any-missed";
const missedKept = kvRecords<string[]>((v) => Array.isArray(v), () => []);
/** Misses noted at most, the newest: storage that fails for longer fails the writes to Ether too. */
const MOST_MISSES = 100;

/** When a miss may be put right, as its key says. */
const dueAt = (miss: string): number => parseInt(miss.slice(MISSED.length).split("-")[0]!, 36);
const missKey = (due: number): string => `${MISSED}${due.toString(36).padStart(9, "0")}-${Math.random().toString(36).slice(2, 8)}`;
/** The misses, the oldest first. */
const misses = async (host: Host): Promise<string[]> => ((await host.kv.get(ANY_MISSED)) ? (await host.kv.list(MISSED)).sort() : []);
/** Those nothing is added to any more. */
export const missesDue = async (host: Host, now: number): Promise<string[]> => (await misses(host)).filter((miss) => !(dueAt(miss) > now));
export const missedIn = (host: Host, miss: string): Promise<string[]> => missedKept.read(host.kv, miss);
export async function missedScenes(host: Host): Promise<string[]> {
  const out: string[] = [];
  for (const miss of await misses(host)) out.push(...(await missedIn(host, miss)));
  return out;
}
/** How long an instance adds what it writes to one miss: an app asks for the pictures of a list one by one. */
const OPEN_MS = 30_000;
const openMiss = instanceMemory(() => ({ key: "", until: 0, ids: [] as string[] }));
/** These Scenes were written while somebody waited, and the index is to hear of it from its task (`upsertScenes`). Never throws. */
export async function noteWrittenLater(host: Host, ids: string[]): Promise<void> {
  const open = openMiss(host);
  const now = Date.now();
  if (now >= open.until) Object.assign(open, { key: missKey(now + OPEN_MS), until: now + OPEN_MS, ids: [] });
  open.ids = [...new Set([...open.ids, ...ids])];
  await noteMissed(host, open.ids, open.key).catch(() => undefined);
}
export async function noteMissed(host: Host, ids: string[], key = missKey(Date.now())): Promise<void> {
  await missedKept.change(host.kv, key, () => ids);
  await host.kv.put(ANY_MISSED, "1");
  const all = await misses(host);
  for (const old of all.slice(0, Math.max(0, all.length - MOST_MISSES))) await host.kv.delete(old);
}
/** Those of a miss put right, but for `left`. */
export async function mended(host: Host, miss: string, left: string[]): Promise<void> {
  if (left.length > 0) return missedKept.change(host.kv, miss, () => left);
  await host.kv.delete(miss);
  if ((await misses(host)).length > 0) return;
  // In this order one noted meanwhile is told of by its own request or here.
  await host.kv.delete(ANY_MISSED);
  if ((await host.kv.list(MISSED)).length > 0) await host.kv.put(ANY_MISSED, "1");
}

/** From when StashDB's changes are still to go into the index by a sync (`StashDbWalk.since`); null while its walk is not finished. */
export async function indexFollowedFrom(host: Host): Promise<string | null> {
  const { stashdb } = await readIndexFilling(host);
  return stashdb && stashdb.cursor === null ? stashdb.since : null;
}

/** StashDB's walk has finished, and no sync has brought in yet what changed while it ran. */
export async function indexWaitsForSync(host: Host): Promise<boolean> {
  const { stashdb } = await readIndexFilling(host);
  return stashdb !== undefined && stashdb.cursor === null && !stashdb.caughtUp;
}

/** A sync that read StashDB's changes from `from` on has finished, started at `startedAt`. A walk begun again meanwhile is not told. */
export async function noteIndexFollowed(host: Host, from: string, startedAt: string): Promise<void> {
  await changeIndexFilling(host, (state) =>
    state.stashdb?.cursor === null && state.stashdb.since === from ? { ...state, stashdb: { ...state.stashdb, since: startedAt, caughtUp: true } } : null,
  );
}

/** How far a source's part of the index is, for the Status page: one line, whether it stands still, and whether more comes in now. */
export interface IndexProgress {
  text: string;
  stands: boolean;
  grows: boolean;
}

/** Why a source's walk waits for the Owner, as the Status page says it: no key, or its card off; null when it does not. */
export const waitsForOwner = (saved: boolean, on: boolean, { source, key, place }: { source: string; key: string; place: string }): string | null =>
  !saved ? `Waits for a ${key} on ${place}` : !on ? `Waits: ${source} is turned off on ${place}` : null;

/** Pages came late, so the walk asks for smaller ones (`WalkCursor.fullSize`), as the Status page says it. */
export const SLOW = "StashDB's answers arrive slowly, so it is asked for fewer Scenes at a time";

/** How far StashDB's is; null while it was never walked and has no key (`saved`; `on`: its card). `afterJavStash`: whether JAVStash's walk goes first, asked only while this one could go on. */
export async function indexProgress(host: Host, saved: boolean, on: boolean, afterJavStash: () => Promise<boolean>): Promise<IndexProgress | null> {
  const { held, stashdb, waits: stoodStill } = await readIndexFilling(host);
  if (!stashdb && !saved) return null;
  const waits = waitsForOwner(saved, on, { source: "StashDB", key: "StashDB API key", place: KEY_PLACE }) ?? stoodStill;
  // Background work begins it at its next call, whether or not Start importing was pressed.
  const takesIn = held !== "in" && held.after !== "";
  if (!waits && !takesIn && stashdb?.cursor !== null && (await afterJavStash())) {
    return { text: stashdb ? `StashDB: ${n(stashdb.walked)} Scenes so far, the rest after JAVStash's` : "StashDB: after JAVStash's", stands: false, grows: true };
  }
  if (!stashdb) return { text: waits ? `StashDB: not started. ${waits}` : !takesIn ? "StashDB: starts soon" : "Taking in the Scenes in Ether first", stands: waits !== undefined, grows: waits === undefined };
  const { cursor, walked, total, caughtUp } = stashdb;
  if (cursor === null) return { text: caughtUp ? `All ${n(total ?? walked)} StashDB Scenes` : `All ${n(total ?? walked)} StashDB Scenes, but for changes the next sync brings in`, stands: false, grows: false };
  const left = total === null ? " Scenes so far" : ` of ${n(total)} Scenes, ${n(Math.max(0, total - walked))} to go`;
  return { text: `StashDB: ${n(walked)}${left}${waits ? `. ${waits}` : cursor.fullSize !== undefined ? `. ${SLOW}` : ""}`, stands: waits !== undefined, grows: waits === undefined };
}
