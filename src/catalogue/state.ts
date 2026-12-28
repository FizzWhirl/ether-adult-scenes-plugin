// A stash-box's sync as it is stored (`STATE_KEYS`): the run under way, and what the last one finished with.
// Apart from the job that steps it (`job.ts`), so StashFlow's lists, the Status page and
// Diagnostics read it without the import's own imports.

import type { Host } from "../host.ts";
import type { SceneFilter } from "../stashdb/client.ts";
import type { Stream, WalkCursor } from "../stashdb/sync.ts";
import type { StashBoxName } from "./source.ts";
import { STATE_KEYS } from "./state-key.ts";

/** `due`: the Scenes kept back whose date has come (`upcoming.ts`), so many asked for at once. */
/** `left`: a re-fetch the sync before left (`left-for-next.ts`), asked for by itself. */
export type RunTask = { walk: Stream } | { refetch: SceneFilter; left?: true } | { due: number };

/** What a sync left to the next (`left-for-next.ts`). `since`: from when the stream's edits are still to be read. */
export type LeftTask = { walk: Stream; since: string } | { refetch: SceneFilter };

export interface Run {
  /** The first import of the days to import, or a sync. */
  kind: "import" | "sync";
  startedAt: string;
  /** In order; the head is in progress. */
  tasks: RunTask[];
  cursor: WalkCursor | null;
  /** Pages came late in the walk before (`WalkCursor.fullSize`): the size the next begins with. */
  slowPage?: number;
  /** From the Scene walk, the next run's `scenesSince`. */
  newestScene: string | null;
  /** The source's Scene count, from the Scene walk. */
  sceneTotal: number | null;
  counts: {
    upserted: number;
    deleted: number;
    performerMoves: number;
    refetches: number;
    skipped?: number;
    /** Scenes Ether could not write within its deadline, even alone (`tooSlow`). */
    tooSlow?: number;
    rejected?: number;
    /** New Scenes (from favourites and saved filters) queued for the prewarm job this run (at most `PREWARM_PER_SYNC`). */
    queued?: number;
  };
  retries: number;
  /** The head was not answered for: the next step asks whether the source answers at all, and leaves the head to the next sync if so. */
  asksIfUp?: true;
  /** What this run left to the next. */
  left?: LeftTask[];
  /** A sync that reads every Scene of the days to import again, not only changed ones: more days, another choice of what to import, or a new item shape. */
  full?: boolean;
  /** A sync the Scene index follows too: from when StashDB's changes are walked for it (`index-filling.ts`). */
  indexSince?: string;
  /** What it was begun with: the `filterKey`, and the fewest days to import it wrote by (0 before the import is asked for). */
  writtenWith: string;
  days: number;
  /** Items per write now (`nextBatch`); absent until the first write. */
  batch?: number;
  /** Scenes skipped because writing one alone outran Ether's deadline (newest last, at most 100). */
  tooSlow?: string[];
  /** After a write timed out: `batch` does not grow past this until the walk reaches the next page. */
  batchCap?: number;
  /** Scenes kept back whose date has come that this run could not get or write: left to the next run (`upcoming.ts`). */
  leftKept?: string[];
  /** The `ITEM_SHAPE` this run writes. */
  shape: number;
  /** The last call's phases in ms (shown in the progress message). */
  timing?: { fetchMs: number; availabilityMs: number; buildMs: number; writeMs: number; writes: number; applyMs: number };
}

export interface CatalogueState {
  version: 1;
  /** Walk Scenes updated since this. Null until the first run finishes. */
  scenesSince: string | null;
  /** What the days to import were last read whole with: when that finished (absent: never), the `ITEM_SHAPE`, the `filterKey`, and how many days. */
  fullFinished?: string;
  itemShape?: number;
  filterKey?: string;
  days?: number;
  /** Walk edits closed since this: the time the last finished run started. */
  editsSince: string | null;
  /** What the last sync did not get; absent with none. */
  left?: LeftTask[];
  run: Run | null;
  /** `since`: the first of the failures with no success between. `waitsLonger`: the source asked for more than the 15 minutes a failed sync waits. */
  lastError: { failure: string; message: string; at: string; since?: string; waitsLonger?: true } | null;
  lastFinished: string | null;
}

export function emptyState(): CatalogueState {
  return { version: 1, scenesSince: null, editsSince: null, run: null, lastError: null, lastFinished: null };
}

/**
 * The import waits for the Owner's word (2026-11-24): saving a stash-box's key (needed to try it with Test, and for
 * the Scene index's walk, which writes nothing to Ether) must not start one before What to import is
 * chosen. Set-up's "Start importing" asks for it (`askForImport`, `job.ts`).
 */
export const IMPORT_ASKED_KEYS: Readonly<Record<StashBoxName, string>> = { stashdb: "catalogue/import-asked", javstash: "javstash/import-asked" };

/** Whether the Owner started this source's import: until then none of its Scenes are brought into Ether unasked. */
export async function importAsked(host: Host, source: StashBoxName = "stashdb", state?: Pick<CatalogueState, "fullFinished">): Promise<boolean> {
  return (state ?? (await readState(host, source))).fullFinished !== undefined || (await host.kv.get(IMPORT_ASKED_KEYS[source])) === "yes";
}

export async function readState(host: Host, source: StashBoxName = "stashdb"): Promise<CatalogueState> {
  const raw = await host.kv.get(STATE_KEYS[source]);
  if (!raw) return emptyState();
  try {
    const parsed = JSON.parse(raw) as CatalogueState;
    return parsed.version === 1 ? parsed : emptyState();
  } catch {
    return emptyState();
  }
}
