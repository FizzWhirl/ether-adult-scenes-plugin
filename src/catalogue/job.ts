// A stash-box's sync, StashDB's or JAVStash's (`StashBox`), stepped as a task of Background work: the first import of its days
// to import, then every hour what changed. Each has a run and a state of its own; nothing of one waits for the other.
//
// **One request per call.** The task is stepped again after `continueInMs` (`work-task.ts`,
// `work/job.ts`), so every call is short, progress moves, and other tasks step between pages. Once a day
// one call fetches StashDB's trending list instead (`trending.ts`; JAVStash's is its index task's).
//
// **State lives in plugin storage, not in the continuation token.** A job ends at the plugin's
// deadline, on a restart or on cancel; the task's next step picks up the same run
// from its state (`STATE_KEYS`).
//
// **A run is a list of tasks.** The import is one: every Scene of the days to import. A sync reads the Scenes
// changed since the last run, then the edits (`sync.ts`), and appends a re-fetch task for
// whatever merges and renames named, batched. Both ask, after their Scenes, for those kept back until a date
// that has come (`upcoming.ts`), when there are any.
//
// **Two readers of a sync.** The Scene index takes every changed Scene once the source's walk is finished
// (`Run.indexSince`). Ether holds those within the days to import, and changes to the Scenes held already
// (looked up, a Favourite's, or past the days): such a one is never removed for its date, which the removal
// task judges (`rolling-window/removal.ts`). Until the Owner starts the import (`importAsked`) the days are 0: a
// sync then keeps the index alone in step.
//
// **A source's trouble never fails the job.** Ether disables a plugin after repeated failures,
// which would take the library down with it (plan §4.1). A rejected key stops the run and says
// so; an unreachable source retries with growing pauses, then stops and leaves the run for the
// task's next try (`work-task.ts`: `FAILED_PAUSE_MS` on, `work/job.ts`). JAVStash's pace putting a request off is no trouble:
// the step comes back at its turn. A source that answers, but not for its edits or one re-fetch, holds up neither
// the rest nor the next sync's Scenes: that one is left to the next sync (`left-for-next.ts`).

import { goneAtSource, leftOutByAge } from "./adults-only.ts";
import { withAgreedLengths } from "./agreed-lengths.ts";
import { deleteScenes, upsertScenes } from "./scene-writes.ts";
import { publishStatus, settleWhileOff } from "./integration.ts";
import { isTimeout } from "../ether-error.ts";
import type { Host, KindItemInput } from "../host.ts";
import { noteNamesOf } from "../stash/known-names.ts";
import { SCENES_BY_ID, StashDBError, type SceneFilter, type StashDB, type StashScene } from "../stashdb/client.ts";
import {
  batchRefetches,
  isoMs,
  MIN_PAGE_SIZE,
  startRefetch,
  startSlow,
  startWalk,
  walkStep,
  type Changes,
  type Stream,
  type WalkCursor,
} from "../stashdb/sync.ts";
import { deletedScenesLeave } from "../local/deleted.ts";
import { LocalFileStore } from "../local/store.ts";
import { putMakingRoom } from "../making-room.ts";
import { ReleaseStore } from "../playback/store.ts";
import { preparesAhead, PREWARM_PER_SYNC, queueForPrewarm } from "../playback/prewarm-queue.ts";
import { filterKey, keepScene, readFilters, type CatalogueFilters } from "./filters.ts";
import { noteHeldCounts } from "./count-held.ts";
import { heldSceneIds } from "./held-item.ts";
import { ITEM_SHAPE } from "./item.ts";
import { isItemRejection, sceneItem, sceneMap } from "./write-scenes.ts";
import { leftOutAsTwins, maybeStored } from "./index-held.ts";
import { indexDeleted, indexWalked } from "./index-writes.ts";
import { canBeLeft, inWords, keepLeft, leaveHead, leftInWords, editsLeftSince, refetchesLeft, wasLeft } from "./left-for-next.ts";
import { performersMerged } from "./performers-merged.ts";
import { offText, REQUEST_GAP_MS, STASHDB, type StashBox } from "./stash-box.ts";
import { refreshTrending } from "./trending.ts";
import { IMPORT_EVENTS, noteKeyAnswer, noteSetup } from "../status/setup.ts";
import { n } from "../numbers.ts";
import { dueUpcoming, readShowUpcoming, splitUpcoming, isoDay, type UpcomingRule } from "./upcoming.ts";

import { asJobHost } from "../job-host.ts";
import type { StashBoxName } from "./source.ts";
import { sourceAsked } from "./source-asked.ts";
import { STATE_KEY, STATE_KEYS } from "./state-key.ts";
import { IMPORT_ASKED_KEYS, importAsked, readState, type CatalogueState, type Run, type RunTask } from "./state.ts";
import { readSettings, recentDaysIn, recentFrom } from "./settings.ts";
import { QUEUE_PERIOD_MS } from "../work/task.ts";

export { REQUEST_GAP_MS, STATE_KEY };

/**
 * Items per `kinds.upsert`. Ether allows 1,000 (`MaxKindUpsertItems`), but each call holds
 * Ether's only write slot for its whole transaction, and on v0.3.16 any other write that waits
 * over 10 s fails, including the one a Viewer's token check makes about every 30 s, so the
 * request answers 401. Measured 2026-11-21 during the full import at ~470,000 items: with 100,
 * StashFlow had 0 of 57 requests refused (owner calls 3 of 57) at ~550–650 Scenes a minute; with
 * 1,000 and the needless removals, ~60% were refused at ~850 a minute.
 */
export const UPSERT_BATCH = 100;

/** Ether refuses a `kinds.delete` of more than 1,000 ids (`MaxKindUpsertItems`, v0.4.1); a page of the walk can hold more. */
const DELETE_BATCH = 1000;

async function deleteAll(host: Host, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += DELETE_BATCH) await deleteScenes(host, ids.slice(i, i + DELETE_BATCH));
}

/**
 * How long one write may hold Ether's write slot. Every other write in Ether (a Viewer's token
 * check, a Play's prepare job, Ether's own housekeeping) fails after waiting 10 s for the slot.
 * Measured 2026-11-21 on v0.3.17 just after a restart: one 100-item write held it for 4 m 40 s
 * while SQLite read cold pages, and every other write failed meanwhile. So the batch shrinks when
 * a write runs long and grows back when writes are quick (`nextBatch`), between 1 and
 * `UPSERT_BATCH`, and the size is kept in the run for the next call.
 */
export const WRITE_TARGET_MS = 4000;

/** The next batch size after a write of `size` items took `ms`. */
export function nextBatch(size: number, ms: number): number {
  if (ms > WRITE_TARGET_MS * 1.5) return Math.max(1, Math.floor((size * WRITE_TARGET_MS) / ms));
  if (ms < WRITE_TARGET_MS / 2) return Math.min(UPSERT_BATCH, Math.max(size + 1, Math.ceil(size * 1.25)));
  return size;
}

/**
 * Retries for an unreachable source, or one that answered badly (a page that is not JSON, seen
 * once in 273,000 Scenes on 2026-11-21), within one job, before leaving it to the schedule.
 */
export const MAX_RETRIES = 5;

/** What one call answers Ether with (`runActionJob`). */
export interface JobStep {
  progress: string;
  done?: boolean;
  continueInMs?: number;
}

async function writeState(host: Host, { source }: StashBox, state: CatalogueState): Promise<void> {
  // Under 2 KB, but losing it would repeat the run: old Release records make room if needed.
  await putMakingRoom(host.kv, STATE_KEYS[source], JSON.stringify(state));
}

/** The Owner's "Start importing" (`importAsked`). */
export const askForImport = async (host: Host, { source }: StashBox = STASHDB): Promise<void> => host.kv.put(IMPORT_ASKED_KEYS[source], "yes");

/** What a run writes by: the filters, and the days to import, none before the import is asked for. */
interface Wanted {
  filters: CatalogueFilters;
  asked: boolean;
  days: number;
}

async function readWanted(host: Host, { source }: StashBox, state: CatalogueState): Promise<Wanted> {
  const [filters, asked, settings] = [await readFilters(host), await importAsked(host, source, state), await readSettings(host)];
  return { filters, asked, days: asked ? recentDaysIn(settings, source) : 0 };
}

/** A sync is started when the last finished this long ago (a little under the hour, so a want read just early still starts it). */
export const SYNC_DUE_MS = 55 * 60 * 1000;

const finishedAt = (state: CatalogueState): number => (state.lastFinished === null ? NaN : Date.parse(state.lastFinished));

/** When the source's next sync falls due; null while it does not sync, or before the first finished. */
export async function syncDueAt(host: Host, box: StashBox = STASHDB): Promise<number | null> {
  if (!(await boxSyncs(host, box))) return null;
  const finished = finishedAt(await readState(host, box.source));
  return Number.isFinite(finished) ? finished + SYNC_DUE_MS : null;
}

/** The source syncs here: its key saved, its card on, and a sync has something to keep in step: what the import holds, or the Scene index once the source's walk is finished. */
export async function boxSyncs(host: Host, box: StashBox): Promise<boolean> {
  if (!(await sourceAsked(host, box.source))) return false;
  return (await importAsked(host, box.source)) || (await box.index.followedFrom(host)) !== null;
}

/** A sync the Owner asked for (Sync now, Run now), `{at}`; cleared when a run finishes. */
const SYNC_ASKED_KEYS: Readonly<Record<StashBoxName, string>> = { stashdb: "catalogue/sync-asked", javstash: "javstash/sync-asked" };

/** The Owner asked for a sync: one is owed, due or not. */
export async function askForSync(host: Host, now: number, { source }: StashBox = STASHDB): Promise<void> {
  await host.kv.put(SYNC_ASKED_KEYS[source], JSON.stringify({ at: now }));
}

async function forgetAskedSync(host: Host, { source }: StashBox): Promise<void> {
  try {
    await host.kv.delete(SYNC_ASKED_KEYS[source]);
  } catch {
    // Owed still: one more sync than asked for.
  }
}

/**
 * Whether the sync has something to do now: a run to carry on, the first import, the days to import to read
 * again, the hour nearly up since the last sync, one the Owner asked for, or the source's walk into the Scene index
 * finished and wanting what changed meanwhile. While the card is off it also settles a status left
 * at "loading" (`settleWhileOff`): nothing else runs then to write it.
 */
export async function syncWanted(host: Host, now: number, box: StashBox = STASHDB): Promise<boolean> {
  if ((await box.readKey(host)) === null) return false;
  const state = await readState(host, box.source);
  if (!(await box.isOn(host))) {
    await settleWhileOff(host, box.source, state.lastFinished);
    return false;
  }
  if (!(await boxSyncs(host, box))) return false;
  if (state.run !== null || !(now - finishedAt(state) < SYNC_DUE_MS)) return true;
  return readsTheDays(state, await readWanted(host, box, state)) || (await host.kv.get(SYNC_ASKED_KEYS[box.source])) !== null || (await box.index.waitsForSync(host));
}

/** Whether the run to begin reads every Scene of the days to import: never read yet, more days, another choice of what to import, or an older item shape. */
function readsTheDays(state: CatalogueState, { filters, asked, days }: Wanted): boolean {
  if (!asked || state.fullFinished === undefined) return asked;
  return days > 0 && ((state.itemShape ?? 1) < ITEM_SHAPE || (state.filterKey ?? "") !== filterKey(filters) || days > (state.days ?? 0));
}

/** `indexSince`: from when the Scene index follows this sync (`index-filling.ts`); null while the source's walk is not finished. */
function newRun(state: CatalogueState, now: string, wanted: Wanted, indexSince: string | null): Run {
  const full = readsTheDays(state, wanted);
  const kind = full && state.fullFinished === undefined ? "import" : "sync";
  // The days' Scenes alone are read then, so it is no sync of the index's.
  const forIndex = !full && indexSince !== null;
  // With 0 days there is no Scene to read; a sync still reads the edits, for the Scenes held.
  const scenes: RunTask[] = wanted.days === 0 && !forIndex ? [] : [{ walk: "scenes" }, { due: SCENES_BY_ID }];
  return {
    kind,
    ...(full && kind === "sync" ? { full } : {}),
    ...(forIndex ? { indexSince } : {}),
    startedAt: now,
    tasks: kind === "import" ? scenes : [...scenes, { walk: "edits" }, ...refetchesLeft(state).map((refetch) => ({ refetch, left: true as const }))],
    cursor: null,
    newestScene: null,
    sceneTotal: null,
    counts: { upserted: 0, deleted: 0, performerMoves: 0, refetches: 0 },
    retries: 0,
    writtenWith: filterKey(wanted.filters),
    days: wanted.days,
    shape: ITEM_SHAPE,
  };
}

/** The import, or a sync that reads the days to import again: every Scene of them, not only the changed ones. */
const isFullRun = (run: Run): boolean => run.kind === "import" || run.full === true;

/**
 * Whether a run is to begin again, as its pages were written by another choice of what to import, or, reading
 * the days to import, with another item shape or fewer days. The state then forgets the choice, so the new run reads the days again.
 */
function beginsAgain(state: CatalogueState, run: Run, wanted: Wanted): boolean {
  if (run.writtenWith !== filterKey(wanted.filters)) {
    if (state.fullFinished !== undefined) state.filterKey = CHANGED;
    return true;
  }
  return isFullRun(run) && (run.shape < ITEM_SHAPE || run.days < wanted.days);
}
/** No `filterKey`: What to import changed while a run wrote by it. */
const CHANGED = "changed";

function cursorFor(task: Exclude<RunTask, { due: number }>, run: Run, state: CatalogueState, { full, changed }: StashBox["pages"], nowMs: number): WalkCursor {
  if ("refetch" in task) return startRefetch(task.refetch, full);
  if (task.walk !== "scenes") return startWalk(task.walk, earlier(editsLeftSince(state) ?? state.editsSince ?? run.startedAt, run.indexSince), changed);
  // The days newest released first (`byDate`): the next run's `scenesSince` is then this
  // run's start (`finish`), as the walk reports no newest `updated`.
  if (isFullRun(run)) return { ...startWalk("scenes", null, full), byDate: true, days: { from: recentFrom(run.days, nowMs) } };
  return startWalk("scenes", earlier(state.scenesSince ?? run.startedAt, run.indexSince), changed);
}

/** The earlier of the time the Scenes held are synced to and the one the Scene index is, when the run is for both. */
const earlier = (since: string, indexSince: string | undefined): string => (indexSince !== undefined && isoMs(indexSince) < isoMs(since) ? indexSince : since);

/** Queue re-fetches after the walks, folded with any already queued, but for one left before: it would hold up the others. */
function queueRefetches(run: Run, found: SceneFilter[]): void {
  if (found.length === 0) return;
  const [head, ...rest] = run.tasks;
  const walks = rest.filter((t) => !("refetch" in t) || t.left);
  const queued = rest.flatMap((t) => ("refetch" in t && !t.left ? [t.refetch] : []));
  const refetches = batchRefetches([...queued, ...found]).map((refetch) => ({ refetch }));
  run.tasks = [...(head ? [head] : []), ...walks, ...refetches];
}

/**
 * What this step asks for by id of the Scenes kept back whose date has come (`upcoming.ts`), and whether it is the
 * last of them; null when the run is at another task. A run with none due is past the task without a step of its own.
 */
async function dueNow(host: Host, db: StashDB, run: Run, upcoming: UpcomingRule): Promise<{ ids: string[]; last: boolean } | null> {
  const head = run.tasks[0];
  if (!head || !("due" in head)) return null;
  const due = await dueUpcoming(host.kv, upcoming, run.leftKept ?? []);
  if (due.length === 0) {
    run.tasks = run.tasks.slice(1);
    return null;
  }
  const ids = due.slice(0, db.scenesById ? head.due : 1);
  return { ids, last: ids.length === due.length };
}

/** The Scenes of these ids as their source has them today, as a page of a walk gives its own. */
async function dueStep(db: StashDB, ids: string[]): ReturnType<typeof walkStep> {
  const found = db.scenesById ? await db.scenesById(ids) : [await db.scene(ids[0]!)];
  const upserts = found.filter((s): s is StashScene => s !== null && !goneAtSource(s));
  const has = new Set(upserts.map((s) => s.id));
  return { changes: { upserts, deletes: ids.filter((id) => !has.has(id)), performerMerges: [], refetch: [] }, next: null, newest: null, total: null };
}

/**
 * The source answered badly, or late, for so many ids: fewer are asked for next. One it cannot answer even alone
 * stays kept, for the next run, so that it holds up neither the others nor the edits.
 */
function askFewer(run: Run, ids: string[]): void {
  if (ids.length === 1) run.leftKept = [...(run.leftKept ?? []), ...ids];
  run.tasks = [{ due: ids.length === 1 ? SCENES_BY_ID : Math.ceil(ids.length / 4) }, ...run.tasks.slice(1)];
}

/** What one step's changes are written with (`apply`). */
interface ApplyContext {
  host: Host;
  box: StashBox;
  run: Run;
  changes: Changes;
  wanted: Wanted;
  db: StashDB;
  nowMs: number;
  /** Scenes dated after today (`upcoming.ts`). */
  upcoming: UpcomingRule;
}

/** What a step's write did: where its time went, what it wrote, and the kept list still to store. */
interface Applied {
  availabilityMs: number;
  buildMs: number;
  writeMs: number;
  writes: number;
  written: KindItemInput[];
  upserts: StashScene[];
  /**
   * Stores the list of Scenes kept back for their release date as this step leaves it
   * (`upcoming.ts`), and answers those whose date has come that it could not write.
   */
  storeKept: () => Promise<string[]>;
}

async function apply({ host, box, run, changes: given, wanted: { filters, days }, db, nowMs, upcoming }: ApplyContext): Promise<Applied> {
  const spent: Omit<Applied, "storeKept"> = { availabilityMs: 0, buildMs: 0, writeMs: 0, writes: 0, written: [], upserts: [] };
  let at = Date.now();
  // One left out by age leaves Ether as it comes, whatever holds it there; its Local files stay its own (`adults-only.ts`).
  const twins = await leftOutAsTwins(host, given.upserts);
  const isBarred = (s: StashScene) => leftOutByAge(s) || twins.has(s.id);
  const barred = given.upserts.filter(isBarred).map((s) => s.id);
  const changes = { ...given, upserts: given.upserts.filter((s) => !isBarred(s)) };
  if (barred.length > 0) await deleteAll(host, await maybeStored(host, barred));
  // A renamed Studio's or Tag's Scenes come here again: its page then lists by the name they have now.
  await noteNamesOf(host, changes.upserts, nowMs).catch(() => undefined);
  // A Scene with a Local file is in the library whatever the owner's filters (it leaves when its
  // last Local file goes, `local/leave.ts`, or when its source deletes it, `local/deleted.ts`), and is
  // Available whatever its Releases (local library, tickets 03, 15 and 25). One whose file is Missing is kept so too until the
  // wait is over, though not Available through the file (spec story 62).
  const files = new LocalFileStore(host.kv);
  const ids = [...changes.upserts.map((s) => s.id), ...changes.deletes];
  const stored = await maybeStored(host, ids);
  const local = await files.scenesWithFiles(stored);
  const held = new Set([...local, ...(await files.scenesWithMissing(stored))]);
  // Scenes dated after today wait for their date (`upcoming.ts`). One kept back is removed in case an earlier write
  // listed it. The kept list itself is stored when the step is done (`storeKept`).
  const split = await splitUpcoming(host.kv, changes.upserts, [...changes.deletes, ...barred], held, upcoming);
  const mayHave = new Set(stored);
  const remove = async (gone: string[]) => deleteAll(host, gone.filter((id) => mayHave.has(id)));
  await remove(split.keptBack);
  // A Scene dated outside the days to import is written only when Ether holds it already
  // (`held-item.ts` reads which), and one held is never removed for its date.
  const from = recentFrom(days, nowMs);
  const inDate = (s: StashScene) => days > 0 && (s.release_date ?? s.production_date ?? "") > from;
  const outsideIds = split.write.filter((s) => !held.has(s.id) && mayHave.has(s.id) && !inDate(s)).map((s) => s.id);
  const inEther = outsideIds.length > 0 ? await heldSceneIds(host, outsideIds) : new Set<string>();
  const upserts = split.write.filter((s) => held.has(s.id) || inEther.has(s.id) || inDate(s));
  spent.upserts = upserts;
  // The Owner's filters: a Scene that fails is not written, and is removed if it was before.
  const scenes = upserts.filter((s) => held.has(s.id) || keepScene(s, filters));
  await remove(upserts.filter((s) => !held.has(s.id) && !keepScene(s, filters)).map((s) => s.id));
  if (scenes.length < split.write.length) run.counts.skipped = (run.counts.skipped ?? 0) + split.write.length - scenes.length;
  // Ether replaces every field on a write, so each Scene's Available state goes with it.
  const available = await new ReleaseStore(host).availability(scenes.map((s) => s.id).filter((id) => mayHave.has(id)));
  spent.availabilityMs = Date.now() - at;
  at = Date.now();
  const measured = await withAgreedLengths(host.kv, scenes);
  const items: KindItemInput[] = measured.map((s) => sceneItem(s, { available, local }, filters));
  spent.buildMs = Date.now() - at;
  const byId = sceneMap(measured);
  let size = Math.max(1, Math.min(UPSERT_BATCH, run.batch ?? UPSERT_BATCH));
  // The Scenes Ether does not take, for the kept list: one kept back among them stays kept.
  const notTaken: string[] = [];
  for (let i = 0; i < items.length; ) {
    const batch = items.slice(i, i + size);
    i += batch.length;
    const started = Date.now();
    try {
      await upsertScenes(host, batch, byId);
      spent.writeMs += Date.now() - started;
      spent.writes++;
      const ms = Date.now() - started;
      // A short last batch says little when it was quick: keep the size it was cut from.
      size = ms > WRITE_TARGET_MS * 1.5 ? nextBatch(batch.length, ms) : nextBatch(size, ms);
      if (run.batchCap !== undefined) size = Math.min(size, run.batchCap);
      run.batch = size;
    } catch (caught) {
      // A single Scene Ether cannot write within its 30 s host-call deadline (2026-11-24, on
      // PostgreSQL: each of its Tag categories' newest-Scene lookups took 0.1–0.4 s inside the
      // write) is skipped, its id kept, so the walk goes on; Ether keeps the version it had.
      if (batch.length === 1 && isTimeout(caught)) {
        run.counts.tooSlow = (run.counts.tooSlow ?? 0) + 1;
        run.tooSlow = [...(run.tooSlow ?? []), batch[0]!.id].slice(-100);
        notTaken.push(batch[0]!.id);
        continue;
      }
      // One item Ether refuses fails its whole batch (seen 2026-11-20: hints over 16 KiB stopped
      // the first full import at 29,000 Scenes). Write that batch one by one and skip the refused.
      if (!isItemRejection(caught)) throw caught;
      for (const item of batch) {
        try {
          await upsertScenes(host, [item], byId);
        } catch (each) {
          if (!isItemRejection(each)) throw each;
          run.counts.rejected = (run.counts.rejected ?? 0) + 1;
          notTaken.push(item.id);
        }
      }
    }
  }
  run.counts.upserted += items.length;
  spent.written = items;
  // A Scene its source destroys with a Local file (or a Missing one) is not kept for it: its files
  // become Local Scenes with its details, and its Viewers' history moves to them (`local/deleted.ts`).
  // Ignored files of any deleted Scene point at Local Scenes of their own, for a restore.
  const leftHidden = await deletedScenesLeave(host, db, changes.deletes, filters, nowMs);
  const deletes = changes.deletes.filter((id) => !leftHidden.has(id));
  if (deletes.length > 0) {
    await deleteAll(host, deletes);
    run.counts.deleted += deletes.length;
  }
  run.counts.performerMoves += changes.performerMerges.length;
  queueRefetches(run, changes.refetch);
  // A kept Scene Ether did not take stays kept.
  return { ...spent, storeKept: () => split.store(notTaken) };
}

function describe({ name }: StashBox, run: Run): string {
  const c = run.counts;
  const head = run.tasks[0];
  if (isFullRun(run) && head && ("due" in head || ("walk" in head && head.walk === "scenes"))) {
    const verb = run.kind === "import" ? `Importing ${name}'s newest Scenes` : `Reading ${name}'s days to import again`;
    const slow = c.tooSlow ? ` (${n(c.tooSlow)} Ether could not write in time, kept as they were)` : "";
    return `${verb}: ${n(c.upserted)}${run.sceneTotal !== null ? ` of ${n(run.sceneTotal)}` : ""} Scenes${slow}`;
  }
  const doing = !head ? "finishing" : "due" in head ? "Scenes whose release date has come" : "refetch" in head ? "re-fetching merged and renamed" : inWords(head);
  return `Syncing ${name} (${doing}): ${n(c.upserted)} Scenes updated, ${n(c.deleted)} removed`;
}

/** The source is asked again when its pace gives a turn; the run is as it was. */
const waitsForTurn = (box: StashBox, run: Run, { retryInMs }: StashDBError): JobStep => ({ progress: `${describe(box, run)}; waiting for its turn to ask ${box.name}`, continueInMs: Math.max(retryInMs, REQUEST_GAP_MS) });

function finish({ name, followsFrom }: StashBox, state: CatalogueState, run: Run, now: string): JobStep {
  state.scenesSince = followsFrom === "start" ? run.startedAt : (run.newestScene ?? state.scenesSince ?? run.startedAt);
  state.editsSince = run.startedAt;
  state.lastFinished = now;
  keepLeft(state, run);
  if (isFullRun(run)) Object.assign(state, { fullFinished: now, itemShape: run.shape, filterKey: run.writtenWith, days: run.days });
  // Fewer days now: raised again later, they are read again.
  else if (state.days !== undefined) state.days = Math.min(state.days, run.days);
  state.lastError = null;
  state.run = null;
  const c = run.counts;
  const what = run.kind === "import" ? `Imported ${n(c.upserted)} Scenes from ${name}` : `Synced ${name}: ${n(c.upserted)} Scenes updated, ${n(c.deleted)} removed`;
  const queued = c.queued ? `; ${n(c.queued)} new from favourites and saved filters queued to prepare` : "";
  const left = leftInWords(state);
  const later = left ? `; left to the next sync, as ${name} did not answer for them: ${left}` : "";
  return { progress: what + queued + later, done: true };
}

/** The run is over: its state is saved, the Scenes held counted, and a finished import noted for set-up step 3 (`status/setup.ts`). */
async function finishAndSave(host: Host, box: StashBox, state: CatalogueState, run: Run, now: string): Promise<JobStep> {
  const step = finish(box, state, run, now);
  await writeState(host, box, state);
  if (run.indexSince !== undefined) await box.index.noteFollowed(host, run.indexSince, run.startedAt);
  // A sync the Owner asked for is done, the run it found under way included.
  await forgetAskedSync(host, box);
  if (isFullRun(run)) await noteSetup(host, IMPORT_EVENTS[box.source].finished);
  await noteHeldCounts(host, Date.parse(now));
  await publishStatus(host, box.source, "ok", now);
  return step;
}

/** The run's head is left to the next sync (`left-for-next.ts`), and the run goes on with the rest. */
async function goesOnWithout(host: Host, box: StashBox, state: CatalogueState, run: Run, cursor: WalkCursor, now: string): Promise<JobStep> {
  const head = run.tasks[0]!;
  leaveHead(run, cursor.since ?? run.startedAt);
  run.cursor = null;
  delete run.asksIfUp;
  // Pages came late to the last: the next begins as small.
  if (cursor.fullSize !== undefined) run.slowPage = cursor.pageSize;
  state.lastError = null;
  if (run.tasks.length === 0) return finishAndSave(host, box, state, run, now);
  await writeState(host, box, state);
  return { progress: `Left ${box.name}'s ${inWords(head)} to the next sync, as it does not answer for them`, continueInMs: await box.untilNext(host) };
}

interface JobOptions {
  now?: () => string;
  /** Inject a StashDB (tests); otherwise built from the host and the saved key. */
  stashdb?: StashDB;
}

/** One call of the source's sync. Always answers; never throws for the source's trouble. */
export async function syncStep(box: StashBox, given: Host, options: JobOptions = {}): Promise<JobStep> {
  const { source, name, keyPlace } = box;
  // JAVStash's client notes each answer itself (`javstash/key.ts`).
  const notesKey = source === "stashdb";
  const host = asJobHost(given);
  const now = options.now ?? (() => new Date().toISOString());
  const state = await readState(host, source);

  const failingSince = state.lastError ? (state.lastError.since ?? state.lastError.at) : now();

  let db = options.stashdb;
  if (!db) {
    const key = await box.readKey(host);
    if (!key) {
      return { progress: `Add your ${name} API key on ${keyPlace} to import its Scenes.`, done: true };
    }
    db = box.client(host, key);
  }
  if (!(await box.isOn(host))) return { progress: offText(box), done: true };

  // Once a day, one call fetches StashDB's trending list instead of a page (`trending.ts`).
  const trending = source === "stashdb" && db.trending ? await refreshTrending(host, "stashdb", (most) => db.trending!(most), Date.parse(now())) : null;
  if (trending !== null) {
    const what = trending > 0 ? `Fetched StashDB's ${n(trending)} trending Scenes` : "StashDB's trending Scenes could not be fetched; trying again within the hour";
    return { progress: what, continueInMs: REQUEST_GAP_MS };
  }

  const wanted = await readWanted(host, box, state);
  const showUpcoming = await readShowUpcoming(host);
  // Read with the rest, before anything is written: a step that stops here has done nothing.
  const ahead = await preparesAhead(host);
  if (state.run && beginsAgain(state, state.run, wanted)) state.run = null;
  if (!state.run) await publishStatus(host, source, "loading", state.lastFinished);
  const run = (state.run ??= newRun(state, now(), wanted, await box.index.followedFrom(host)));
  // Made fewer while it runs, its pages from here on are written by fewer: only so many were read whole.
  run.days = Math.min(run.days, wanted.days);
  // Set-up progress is noted as this job reaches it (`status/setup.ts`): an import under way here,
  // the source's answer about the key below, a finished import in `finishAndSave`.
  if (isFullRun(run)) await noteSetup(host, IMPORT_EVENTS[source].started);
  const upcoming = { source, today: isoDay(Date.parse(now())), showAll: showUpcoming };
  const due = await dueNow(host, db, run, upcoming);
  const head = run.tasks[0];
  if (!head) return finishAndSave(host, box, state, run, now());
  const cursor = "due" in head ? null : run.cursor ?? startSlow(cursorFor(head, run, state, box.pages, Date.parse(now())), wasLeft(state, head) ? MIN_PAGE_SIZE : run.slowPage ?? Infinity);

  /** The source failed at this step's request, or at one that writing its answer took: tried again, left to the next sync, or the run stops. */
  const unanswered = async (run: Run, caught: StashDBError): Promise<JobStep> => {
    state.run = run;
    const asksIfUp = run.asksIfUp === true;
    delete run.asksIfUp;
    const triedEnough = run.retries >= MAX_RETRIES || run.left !== undefined || wasLeft(state, head) || caught.failure === "too_large";
    if (!asksIfUp && canBeLeft(head) && triedEnough && caught.failure !== "key_rejected" && caught.retryInMs === 0) {
      Object.assign(run, { cursor, retries: 0, asksIfUp: true });
      await writeState(host, box, state);
      return { progress: `${name} did not answer for its ${inWords(head)}; asking whether it answers at all`, continueInMs: await box.untilNext(host) };
    }
    state.lastError = { failure: caught.failure, message: caught.message, at: now(), since: failingSince, ...(caught.retryInMs > QUEUE_PERIOD_MS ? { waitsLonger: true as const } : {}) };
    if (caught.failure === "key_rejected" && notesKey) await noteKeyAnswer(host, false);
    run.cursor = cursor;
    if (due && (caught.failure === "bad_response" || caught.failure === "too_large" || caught.late)) askFewer(run, due.ids);
    if ((caught.failure === "unreachable" || caught.failure === "bad_response") && !asksIfUp && run.retries < MAX_RETRIES) {
      run.retries += 1;
      await writeState(host, box, state);
      const wait = Math.max(caught.retryInMs, Math.min(300_000, 15_000 * 2 ** (run.retries - 1)));
      const what = caught.failure === "unreachable" ? `${name} unreachable` : `${name} answered badly`;
      return { progress: `${what}; trying again in ${Math.round(wait / 1000)} s (${caught.message})`, continueInMs: wait };
    }
    run.retries = 0;
    await writeState(host, box, state);
    await publishStatus(host, source, "error", state.lastFinished);
    const why = caught.failure === "key_rejected" ? `${box.keyRejected}.` : `Stopped: ${caught.message}. The next scheduled sync carries on from here.`;
    return { progress: why, done: true };
  };

  let step;
  const t0 = Date.now();
  try {
    if (run.asksIfUp && cursor !== null) {
      await db.check();
      return await goesOnWithout(host, box, state, run, cursor, now());
    }
    step = cursor === null ? await dueStep(db, due?.ids ?? []) : await walkStep(db, cursor);
  } catch (caught) {
    if (!(caught instanceof StashDBError)) throw caught;
    // Its turn has not come: nothing was asked, and the step finds the run as it is.
    if (caught.failure === "paced") return waitsForTurn(box, run, caught);
    return unanswered(run, caught);
  }
  if (step.late && step.next) {
    run.cursor = step.next;
    await writeState(host, box, state);
    return { progress: `${name}'s answer did not arrive in time; asking for ${n(step.next.pageSize)} at a time`, continueInMs: await box.untilNext(host) };
  }
  // It answered: health stops reporting the last failure (`health` in plugin.ts).
  state.lastError = null;
  if (notesKey) await noteKeyAnswer(host, true);

  const isSceneWalk = "walk" in head && head.walk === "scenes";
  if (isSceneWalk) {
    if (step.total !== null) run.sceneTotal = step.total;
    if (run.newestScene === null && step.newest !== null) run.newestScene = step.newest;
  }
  const t1 = Date.now();
  // A write Ether refuses (2026-11-24: on PostgreSQL about once an hour, the job ended with HTTP
  // 500 and waited for the next hourly sync) is tried again from the same page, the run as it was
  // before the call, so nothing is counted twice; after `MAX_RETRIES` the scheduled sync carries on.
  const before = JSON.parse(JSON.stringify(run)) as Run;
  let applied;
  try {
    // The Scene index has every Scene of the source, whatever Ether holds: what is read of
    // them goes in, and out what the source deleted, before `apply` writes one of those hidden.
    if (step.changes.deletes.length > 0) await indexDeleted(host, step.changes.deletes);
    if (step.changes.performerMerges.length > 0) await performersMerged(host, source, db, step.changes.performerMerges, Date.parse(now()));
    await indexWalked(host, source, step.changes.upserts);
    applied = await apply({ host, box, run, changes: step.changes, wanted, db, nowMs: Date.parse(now()), upcoming });
  } catch (caught) {
    if (caught instanceof StashDBError && caught.failure === "paced") {
      state.run = { ...before, cursor };
      await writeState(host, box, state);
      return waitsForTurn(box, before, caught);
    }
    if (caught instanceof StashDBError) return unanswered(before, caught);
    const message = caught instanceof Error ? caught.message : String(caught);
    // A write that ran out of Ether's 30 s for one host call is tried again smaller (a quarter,
    // down to one item): the same 100 items timed out 44 times in a row on PostgreSQL
    // (2026-11-24), each retry resending them unchanged.
    const timedOut = isTimeout(caught);
    const batch = timedOut ? Math.max(1, Math.floor((before.batch ?? UPSERT_BATCH) / 4)) : before.batch;
    const again: Run = { ...before, cursor, retries: before.retries + 1, ...(batch !== undefined ? { batch } : {}), ...(timedOut ? { batchCap: batch } : {}) };
    state.run = again;
    state.lastError = { failure: "ether", message, at: now(), since: failingSince };
    await writeState(host, box, state);
    if (again.retries <= MAX_RETRIES) {
      const wait = Math.min(300_000, 15_000 * 2 ** (again.retries - 1));
      return { progress: `Ether refused a write; trying again in ${Math.round(wait / 1000)} s (${message})`, continueInMs: wait };
    }
    again.retries = 0;
    await writeState(host, box, state);
    await publishStatus(host, source, "error", state.lastFinished);
    return { progress: `Stopped: Ether refused a write (${message}). The next scheduled sync carries on from here.`, done: true };
  }
  run.retries = 0;
  const { written, upserts, storeKept, ...spent } = applied;
  // Where the call's time went, shown in the job's progress (measuring the import's speed).
  run.timing = { fetchMs: t1 - t0, ...spent, applyMs: Date.now() - t1 };

  // New Scenes from favourite Performers and Studios wait for the prewarm job (`prewarm-queue.ts`).
  // Not on the first import: every Scene is "new" then.
  const since = run.kind === "import" ? null : state.scenesSince;
  if (since !== null && written.length > 0) {
    const byId = new Map(upserts.map((s) => [s.id, s]));
    const scenes = written.flatMap((item) => {
      const scene = byId.get(item.id);
      return scene ? [{ scene, item, isNew: scene.created > since }] : [];
    });
    // Then those a Viewer's saved filter lists (`prewarm-filters.ts`), checked against the items
    // just written, which carry this build's shape. Imported here, not at the top: it reads Scene
    // queries (`stash/`), whose modules import this one.
    const { savedFilterCheck } = await import("../playback/prewarm-filters.ts");
    const savedFilters = savedFilterCheck(host, source === "stashdb" ? db : undefined, { featured: wanted.filters.list });
    const queued = await queueForPrewarm(host.kv, scenes, ahead ? PREWARM_PER_SYNC - (run.counts.queued ?? 0) : 0, Date.parse(now()), savedFilters);
    if (queued > 0) run.counts.queued = (run.counts.queued ?? 0) + queued;
  }
  // The page that timed out is written: the batch may grow again.
  delete run.batchCap;
  if (step.next) {
    run.cursor = step.next;
  } else {
    // More are due: the next step asks for them, as many again as one request holds.
    run.tasks = [...(due && !due.last ? [{ due: SCENES_BY_ID }] : []), ...run.tasks.slice(1)];
    run.cursor = null;
    if (cursor?.fullSize !== undefined) run.slowPage = cursor.pageSize;
    else if (cursor) delete run.slowPage;
  }

  // The kept list is stored last, just before the run moves past this page: a step stopped
  // anywhere before is done again whole, its due Scenes still kept (written twice at worst, never
  // lost). Stored after the run instead, a stop between the two would lose the page's kept Scenes.
  const leftKept = await storeKept();
  if (leftKept.length > 0) run.leftKept = [...new Set([...(run.leftKept ?? []), ...leftKept])];
  // With none due, a run whose Scenes are read is not held up by a step to find that out.
  if (step.next === null) await dueNow(host, db, run, upcoming);
  if (run.tasks.length === 0) {
    return finishAndSave(host, box, state, run, now());
  }
  await writeState(host, box, state);
  return { progress: describe(box, run), continueInMs: await box.untilNext(host) };
}

/** "StashDB 8.1 s, availability 0.4 s, items 1.2 s, writes 17.3 s in 14": the phases of the run's last call, for Diagnostics; null before one. */
export function lastCallTiming({ run }: Pick<CatalogueState, "run">, name: string): string | null {
  const t = run?.timing;
  if (!t) return null;
  const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  return `${name} ${s(t.fetchMs)}, availability ${s(t.availabilityMs)}, items ${s(t.buildMs)}, writes ${s(t.writeMs)} in ${t.writes}`;
}
