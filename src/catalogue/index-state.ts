// How far the Scene index is filled (ADR-0010): what is held in Ether put in, StashDB's walk, and since
// when the sync keeps StashDB's Scenes in step. Apart from the task that fills it (`index-task.ts`), so
// a list can ask whether StashDB is whole in it (`stashDbToAsk`) without the task's imports.

import type { Host } from "../host.ts";
import { kvRecords } from "../kv-records.ts";
import { n } from "../numbers.ts";
import { readApiKey } from "../stashdb/key.ts";
import type { WalkCursor } from "../stashdb/sync.ts";
import { stashdbOn } from "./integration.ts";

export const INDEX_STATE_KEY = "scene-index/filled";

/** StashDB's walk. Not begun: no such record. */
export interface StashDbWalk {
  /**
   * Everything StashDB changed before this (ISO) is in the index once the walk's pages are: the
   * walk's start, then the start of each sync that read StashDB's changes from then on (`job.ts`).
   */
  since: string;
  /** The next page; null once every page is in. */
  cursor: WalkCursor | null;
  /** The last ids of the page before, looked for in the next (`index-task.ts`). */
  tail: string[];
  /** Scenes read so far, and StashDB's count of them. */
  walked: number;
  total: number | null;
  /** It began again once, as the page after a pause did not follow the one before (`index-task.ts`): not again. */
  again?: true;
  /** A sync has brought in what changed while the walk ran: nothing is missed from here on. */
  caughtUp?: true;
}

export interface IndexState {
  v: 1;
  /** The Scenes held in Ether, put in once: the last id read, or all of them. */
  held: { after: string } | "in";
  stashdb?: StashDbWalk;
  /** Why the walk stands still, as the Status page says it; absent while it goes on. */
  waits?: string;
  /** The last upkeep, and the Scenes the index had then. */
  upkept?: { at: number; rows: number };
}

export const indexStates = kvRecords<IndexState>((v) => v.v === 1, () => ({ v: 1, held: { after: "" } }));
export const readIndexState = (host: Host): Promise<IndexState> => indexStates.read(host.kv, INDEX_STATE_KEY);

/** The Scenes whose writes the index missed (`index-writes.ts`), until its task puts them right. */
export const MISSED_KEY = "scene-index/missed";
export const missedKept = kvRecords<string[]>((v) => Array.isArray(v), () => [], { dropEmpty: true });
export const missedScenes = (host: Host): Promise<string[]> => missedKept.read(host.kv, MISSED_KEY);

/** From when StashDB's changes are still to go into the index by a sync (`StashDbWalk.since`); null while its walk is not finished. */
export async function indexFollowedFrom(host: Host): Promise<string | null> {
  const { stashdb } = await readIndexState(host);
  return stashdb && stashdb.cursor === null ? stashdb.since : null;
}

/** StashDB's walk has finished, and no sync has brought in yet what changed while it ran. */
export async function indexWaitsForSync(host: Host): Promise<boolean> {
  const { stashdb } = await readIndexState(host);
  return stashdb !== undefined && stashdb.cursor === null && !stashdb.caughtUp;
}

/** A sync that read StashDB's changes from `from` on has finished, started at `startedAt`. A walk begun again meanwhile is not told. */
export async function noteIndexFollowed(host: Host, from: string, startedAt: string): Promise<void> {
  await indexStates.change(host.kv, INDEX_STATE_KEY, (state) =>
    state.stashdb?.cursor === null && state.stashdb.since === from ? { ...state, stashdb: { ...state.stashdb, since: startedAt, caughtUp: true } } : null,
  );
}

/**
 * Whether StashDB may have Scenes the index lacks, and can be asked for them: its key saved, its card on, and its
 * walk not finished, or what changed meanwhile not brought in (`StashDbWalk.caughtUp`). Once it has caught up it stays so,
 * through an outage or a key removed. A storage failure throws.
 */
export async function stashDbToAsk(host: Host): Promise<boolean> {
  const { stashdb } = await readIndexState(host);
  return !stashdb?.caughtUp && (await readApiKey(host)) !== null && (await stashdbOn(host));
}

/** How far a source's part of the index is, for the Status page: one line, whether it stands still, and whether more comes in now. */
export interface IndexProgress {
  text: string;
  stands: boolean;
  grows: boolean;
}

/** How far StashDB's is. Null while StashDB is not to be walked (`walks`: its key saved, its card on) and never was. */
export async function indexProgress(host: Host, walks: boolean): Promise<IndexProgress | null> {
  const { held, stashdb, waits } = await readIndexState(host);
  if (!stashdb) return walks ? { text: waits ? `StashDB: not started. ${waits}` : held === "in" ? "StashDB: starts soon" : "Taking in the Scenes in Ether first", stands: waits !== undefined, grows: waits === undefined } : null;
  const { cursor, walked, total, caughtUp } = stashdb;
  if (cursor === null) return { text: caughtUp ? `All ${n(total ?? walked)} StashDB Scenes` : `All ${n(total ?? walked)} StashDB Scenes, but for changes the next sync brings in`, stands: false, grows: false };
  const left = total === null ? "" : ` of ${n(total)} Scenes, ${n(Math.max(0, total - walked))} to go`;
  return { text: `StashDB: ${n(walked)}${left}${waits ? `. ${waits}` : ""}`, stands: waits !== undefined, grows: waits === undefined };
}
