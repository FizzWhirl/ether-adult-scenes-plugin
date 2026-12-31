// ThePornDB's sync (#11, ADR-0008 "Sync"): what the Catalogue holds of ThePornDB stays current, but for its
// studio Scenes: those are read once, for the Scene index and for Ether together (`index-changes.ts`).
// ThePornDB has no edit streams: `/changes/{performers,jav,movies}?from=` lists the ids (UUIDs) changed
// since a time, 100 a page, and each one the Catalogue holds is fetched again. Nothing else is
// fetched, so a day of its changed Performers (112 measured on one day)
// costs a request a page plus one per held one.
//
// - **Held:** a JAV title or movie is held when the Catalogue has its `tpdb-` item (`heldThePornDBScenes`, by
//   Ether's keyset read of the plugin's own items: a job has no read by id); a Performer when a kept
//   Scene named them (`thePornDBNames`). Held ones are kept again through `keepThePornDBScenes`,
//   so the Owner's What to import still applies. One ThePornDB no longer serves (404) stays.
// - **A Performer renamed** has the held Scenes crediting them kept again from their Scene list
//   (oldest created first, a page a request), which writes the new name into each item and into
//   the names by id StashFlow reads. So are the Scenes of one whose birthday, as ThePornDB gives it now, makes them
//   under 18 in a Scene still listed (`catalogue/adults-only.ts`), or is another than Scenes of theirs were left out by
//   (`minors.ts`): those come back. Once for a birthday. Other changes to a Performer (a picture, a
//   biography) are not on any item, so they cost one request and nothing more.
// - **Wanted:** `/changes` names no Studio, so a new Scene of a Studio or Performer whose whole
//   history is wanted (a Favourite, `history.ts`) is not told apart there; instead each run reads
//   wanted histories' newest pages (25 Scenes, a request each; and of its JAV titles and its
//   movies while the Owner keeps those, `jav-movies.ts`) and keeps them (with a StashDB key
//   too, only what StashDB lacks, as the walks themselves). At most `WANTED_READS` a run, taken in
//   turn from where the last run stopped (`wantedAfter`), so the sync never takes more than about
//   two-thirds of the hour's pace however many histories are wanted; with more, each is read every
//   few hours. None while StashDB's key is removed from a both-keys install (`key-removed.ts`).
// - **A walk** reads the JAV titles' and movies' changes (`/changes/jav` and
//   `/changes/movies`, while the Owner keeps them; each fetched again from its own list, as
//   ThePornDB answers a JAV title by id only there), then the Performers', then the wanted histories, from the time the last finished run
//   started less `OVERLAP_MS`; an interrupted run resumes where it stopped (`theporndb/sync`).
//   The first run begins as the first Scene is held, and reads what changed from then on.
// - **It runs** while a ThePornDB token is saved and its card is on (`integration.theporndb.enabled`,
//   which Ether forces off without a token), whenever anything needs it (`syncNeeded`): held
//   ThePornDB Scenes (`HELD_KEY`), wanted histories, Favourites whose walks the upkeep has to want
//   or stop, or pairings due their weekly check. With no Scene held, the `/changes` streams are not
//   read. Stopped, nothing is deleted: the Scenes stay as last synced, and the Status page says so
//   (`thePornDBSyncRow`).
// - **Favourites' walks** (`upkeepFavouriteWalks`): each run has a Favourite ThePornDB Studio's
//   history and a Favourite StashDB Studio's gaps walked (one made before the token was saved too),
//   a Favourite StashDB Performer's ThePornDB twins walked, and a walk whose Favourite is gone
//   stopped.
// - **Paired Performers** (`performer-pairs.ts`): once a week, with a StashDB key,
//   asks StashDB for every paired StashDB Performer, `PERFORMERS_BY_ID` a request, re-pointing the
//   pairings of one it merged away to the survivor (`repointPairs`); the run keeps only its place
//   among the pairings' 256 keys and that key's Performers left to ask.
// - **What ThePornDB fails on every time** (`left-out.ts`) is left out and the run goes on: a changed
//   title or Performer, or a page of a renamed Performer's Scenes, is asked for again as the next
//   run comes to that stream; a wanted history's newest page when the rotation is back at it.
// - **A stream not read to its end is read once more** (`SyncState.behind`): `/changes` stops at
//   10,000, answers ids only and does not say in which order, so what a cut
//   list left out cannot be told; and a page may be left out. The next run asks from the same time
//   again. Cut again, or with a page that has failed for `BEHIND_FOR_MS`, the rest is passed over: of
//   JAV titles and movies the days to import are walked again, those held kept again too (`walkDaysAgain`), Diagnostics
//   says so, and the position moves on. So no run reads the same list for ever. A stream whose list
//   fails from its first page stays where it is: nothing was read, and it costs a request a run.
// - **Paced:** one request a step; `paced` / `cooling_down` come back after `retryInMs`.

import { writeRange } from "../browse/number-range.ts";
import { leftOutByAge } from "../catalogue/adults-only.ts";
import { adultFrom } from "../catalogue/ages.ts";
import { thePornDbId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { keyWhileAsked, sourceAsked } from "../catalogue/source-asked.ts";
import type { CatalogueSource } from "../catalogue/source.ts";
import { leaveByAge } from "../catalogue/leave-by-age.ts";
import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { kvRecords } from "../kv-records.ts";
import { count, n } from "../numbers.ts";
import { plainFailure } from "../plain-failure.ts";
import { readSetup } from "../status/setup.ts";
import { row, relative, type Row } from "../status/view.ts";
import { FIRST } from "../work/chooser.ts";
import { stopped, type Task, type TaskStep } from "../work/task.ts";
import { CHANGES_PER_PAGE, PER_PAGE, RESULT_CAP, untilNextTurn, type ThePornDB, type TpdbPerformer } from "./client.ts";
import { wantedHistories, type HistoryOf } from "./history.ts";
import { stashDbBeside } from "./gap-fill.ts";
import { stashDbRefused, thePornDBKeyRejected, THEPORNDB_KEY_REJECTED, thePornDBWaiting } from "./refusals.ts";
import { noteHeldCounts } from "../catalogue/count-held.ts";
import { favouriteWalksDue, upkeepFavouriteWalks } from "./favourites.ts";
import { stashDbKeyRemoved } from "./key-removed.ts";
import { anyPairings, PAIR_BUCKETS, pairedStashDbPerformersIn, readPair, repointPairs } from "./performer-pair-store.ts";
import { aliveStashDbPerformer, refOf } from "./performer-pairs.ts";
import { PERFORMERS_BY_ID, StashDBError, type StashScene } from "../stashdb/client.ts";
import { answersAnother, answersList, besides, leaveOut, leaveOutPage, leftOut, LEFT_OUT_PREFIX, noLongerLeftOut, titleAndDay } from "./left-out.ts";
import { listsKept, type ThePornDBList } from "./jav-movies.ts";
import { noteStrictTwins } from "./merge.ts";
import { mergedIntoScene } from "./merged.ts";
import { noteOutdated } from "./outdated.ts";
import { holdsThePornDBScenes, keepThePornDBScenes, keptThePornDBItem } from "./keep.ts";
import { keepChanged } from "./changed-scenes.ts";
import { indexThePornDBScenes } from "./index-walk.ts";
import { anyMinors, minorsNoted, noteAskedAgain } from "./minors.ts";
import { thePornDBNames } from "./names.ts";
import { walkDaysAgain } from "./widening.ts";
import { publishStatus, settleWhileOff } from "../catalogue/integration.ts";
import { THEPORNDB_KEY_PLACE, readThePornDBKey, thePornDBFor, thePornDBOn } from "./key.ts";
import { endTurn, takeTurn, TURN_WAIT_MS } from "./turns.ts";
import { birthDateOf, thePornDBListsFor, thePornDBSceneIn, thePornDBSourceFor, TPDB_QUERY } from "./source.ts";

const SYNC_STATE_KEY = "theporndb/sync";
/** How often it syncs. */
const THEPORNDB_SYNC_PERIOD_MS = 60 * 60_000;
/** Margin for clock skew and for changes listed out of order. */
const OVERLAP_MS = 10 * 60_000;
/** `/changes`' last page: ThePornDB lists no more than `RESULT_CAP`. */
const LAST_CHANGES_PAGE = RESULT_CAP / CHANGES_PER_PAGE;
/** How long a stream with a page left out is read again from there before the page is passed over. */
const BEHIND_FOR_MS = 24 * 60 * 60_000;

type Stream = "jav" | "movies" | "performers" | "pairs" | "wanted";

const STREAM_WORDS: Record<Stream, string> = { jav: "JAV titles", movies: "Movies", performers: "Performers", pairs: "Paired Performers", wanted: "Wanted histories" };

/** Wanted histories' newest pages a run reads at most (`wantedAfter`): two minutes of ThePornDB's pace. */
export const WANTED_READS = 40;

/** The `/changes` streams read, in order: the JAV titles and movies the Owner keeps (`jav-movies.ts`), Performers. */
const changeStreams = (kept: readonly ThePornDBList[]): ChangeStream[] => [...kept.filter((list) => list !== "scenes"), "performers"];

/** A stream's changes not all read: since when, and when the first run that did not started. */
interface Behind {
  from: string;
  at: number;
}
/** The streams read from `/changes`. */
type ChangeStream = "jav" | "movies" | "performers";
type StreamsBehind = Partial<Record<Stream, Behind>>;

interface Run {
  startedAt: number;
  /** RFC 3339: the changes asked for are since then, but for a stream that is behind (`since`). */
  from: string;
  /** Where the last run left this stream behind. */
  since?: Behind;
  /** A page of this stream was left out. */
  short?: boolean;
  /** The streams this run did not read to their end. */
  behind?: StreamsBehind;
  /** Changes were passed over. */
  passedOver?: true;
  /** Renamed Performers' pages left out before, to read in the Performers' stream. */
  renamedAgain?: Renamed[];
  stream: Stream;
  /** The next `/changes` page of the stream. */
  page: number;
  more: boolean;
  /** Held ids (UUIDs) of the page read, still to fetch again. */
  pending: string[];
  /** A renamed Performer's Scene list being read (its plugin id), and the next page. */
  renamed?: Renamed;
  /** For the `wanted` stream: the wanted histories still to read the newest page of, each list kept a read (absent: `/scenes`). */
  wanted?: (HistoryOf & { list?: ThePornDBList })[];
  /** The last wanted history read (`wantedKey`): the next run starts after it. */
  wantedAfter?: string;
  /** Scenes kept again this run. */
  refreshed: number;
  /**
   * For the `pairs` stream: the next bucket of pairings to read (`PAIR_BUCKETS`), and the StashDB
   * Performers of the bucket read still to check for a StashDB merge.
   */
  pairs?: { bucket: number; ids: string[] };
  /** Whether this run checked the pairings (`PAIRS_CHECK_MS`). */
  pairsChecked?: boolean;
}

/** A page of a renamed Performer's Scenes; `only`: that page and none after it. */
interface Renamed {
  id: string;
  page: number;
  only?: boolean;
}

interface SyncState {
  v: 1;
  /** When the last finished run started: the next run's changes are since then. */
  syncedFrom?: number;
  /** The streams that run did not read to their end: the next asks from there again. */
  behind?: StreamsBehind;
  /** When changes were last passed over, for Diagnostics. */
  passedOverAt?: number;
  lastFinished?: number;
  lastError?: string;
  /** When the run that left `lastError` stopped (written with it). */
  failedAt?: number;
  run?: Run;
  /** When a run last checked every pairing for a StashDB merge. */
  pairsCheckedAt?: number;
  /** The last wanted history a run read (`wantedKey`): the next starts after it. */
  wantedAfter?: string;
}

/** How often the pairings of ThePornDB Performers with StashDB ones are checked for a StashDB merge. */
const PAIRS_CHECK_MS = 7 * 24 * 60 * 60_000;

/**
 * One request's worth of the pairings' upkeep: these StashDB Performers asked by id
 * (`PERFORMERS_BY_ID`), and each one StashDB merged away (answered deleted, naming
 * `merged_into_id`) has its pairings re-pointed to the survivor (`repointPairs`). Answers the ids left.
 */
async function checkPairs(host: Host, stashdb: CatalogueSource, ids: string[], now: number): Promise<string[]> {
  const batch = ids.slice(0, PERFORMERS_BY_ID);
  if (!stashdb.performersById) return [];
  const found = await stashdb.performersById(batch);
  for (const [i, asked] of batch.entries()) {
    const p = found[i];
    // `findPerformer` is a plain read: a merged Performer is answered deleted, naming the survivor.
    const survivor = p?.merged_into_id ? await aliveStashDbPerformer(stashdb, p.merged_into_id) : null;
    if (survivor && survivor.id !== asked) await repointPairs(host.kv, asked, refOf(survivor), now);
  }
  return ids.slice(batch.length);
}

const states = kvRecords<SyncState>((v) => v.v === 1, () => ({ v: 1 }));
/** Where the sync is. Throws when storage fails: begun again at nothing, it would pass over the days between. */
export const readThePornDBSync = (host: Host): Promise<SyncState> => states.read(host.kv, SYNC_STATE_KEY);

const writeState = (host: Host, state: SyncState) => host.kv.put(SYNC_STATE_KEY, JSON.stringify(state));

/**
 * Which of these ThePornDB Scene UUIDs the Catalogue holds: one keyset read each (`keptThePornDBItem`).
 */
async function heldThePornDBScenes(host: Host, uuids: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const uuid of uuids) if (await keptThePornDBItem(host, thePornDbId(uuid))) out.push(uuid);
  return out;
}

/** Which of these JAV titles and movies are asked for again: those held, and those left out for a Performer's age, which a corrected date brings back. */
async function titlesFollowed(host: Host, uuids: string[]): Promise<string[]> {
  const held = new Set(await heldThePornDBScenes(host, uuids));
  const leftOut = await (await sceneIndex(host).at()).leftOutByAge(uuids.map(thePornDbId));
  return uuids.filter((uuid) => held.has(uuid) || leftOut.get(thePornDbId(uuid))?.own);
}

const publishCard = (host: Host, health: "loading" | "ok" | "error", lastSync: number | undefined): Promise<void> =>
  publishStatus(host, "theporndb", health, lastSync === undefined ? null : new Date(lastSync).toISOString());

/**
 * Why ThePornDB's last sync stopped, and when, only while the sync would run (its card on, its token
 * saved): turned off, a failure left from before is nothing the Owner has to fix. A rejected token is
 * told apart by the caller (`attention.ts`). Null when the last run did not fail.
 */
export async function thePornDBSyncFailure(host: Host): Promise<{ lastError: string; failedAt: number } | null> {
  if (!(await sourceAsked(host, "theporndb"))) return null;
  const { lastError, failedAt } = await readThePornDBSync(host);
  return lastError && failedAt !== undefined ? { lastError, failedAt } : null;
}

const pairsDue = (state: SyncState, now: number) => state.pairsCheckedAt === undefined || now - state.pairsCheckedAt >= PAIRS_CHECK_MS;

/**
 * Whether anything needs a run: held ThePornDB Scenes, wanted histories, Favourites whose walks the
 * upkeep has to want or stop, or pairings due their weekly check (with a StashDB key). The
 * cheapest first: one small read when Scenes are held.
 */
async function syncNeeded(host: Host, state: SyncState, now: number): Promise<boolean> {
  if ((await holdsThePornDBScenes(host)) || (await anyMinors(host))) return true;
  if ((await wantedHistories(host)).length > 0) return true;
  if (await favouriteWalksDue(host)) return true;
  return pairsDue(state, now) && (await anyPairings(host.kv)) && (await stashDbBeside(host)) !== null;
}

/** The run at this stream's first page, with what earlier runs left out of the stream to fetch first. */
async function atStream(host: Host, run: Run, stream: Stream): Promise<Run> {
  const { since: _since, short: _short, ...rest } = run;
  const since = (await readThePornDBSync(host)).behind?.[stream];
  const again = (await leftOut(host.kv, "sync")).flatMap((e) => (e.again?.stream === stream ? [e] : []));
  const uuids = again.flatMap((e) => (typeof e.again!.uuid === "string" ? [e.again!.uuid] : []));
  const pending = stream === "performers" ? uuids : await titlesFollowed(host, uuids);
  if (pending.length < uuids.length) await noLongerLeftOut(host.kv, "sync", (id) => uuids.some((u) => !pending.includes(u) && id === `${stream}/${u}`));
  return { ...rest, ...(since ? { since } : {}), stream, page: 1, more: true, pending, renamedAgain: again.flatMap((e) => (e.again!.renamed ? [e.again!.renamed as Renamed] : [])) };
}

/** The run with this stream left behind, where it was already or since this run's time. */
const leftBehind = (run: Run): Run => ({ ...run, behind: { ...run.behind, [run.stream]: run.since ?? { from: run.from, at: run.startedAt } } });

/** A stream's last page is asked: `cut` when ThePornDB lists no more though there may be more changes. */
async function endOfStream(host: Host, run: Run, stream: ChangeStream, cut: boolean): Promise<Run> {
  const whole = !cut && !run.short;
  if (!whole && !(run.since && (cut || run.startedAt - run.since.at >= BEHIND_FOR_MS))) return leftBehind(run);
  // Nothing asks for its pages again.
  await noLongerLeftOut(host.kv, "sync", (id) => id.startsWith(`changes/${stream}`));
  if (whole) return run;
  const lists = stream === "performers" ? changeStreams(await listsKept(host)).filter((s) => s !== "performers") : [stream];
  if (lists.length > 0) await walkDaysAgain(host, lists);
  return { ...run, passedOver: true };
}

/** Those of these Performers that a kept Scene named, or that Scenes are left out for (`minors.ts`): their UUIDs. */
async function performersKnown(host: Host, ids: string[]): Promise<string[]> {
  const [named, minors] = [await thePornDBNames(host, "performer", ids), await minorsNoted(host, ids)];
  return ids.filter((id) => named.has(id) || minors.has(id)).map(thePornDBUuidOf);
}

/** One page of a stream's changes: the held ones to fetch again. */
async function changesPage(host: Host, tpdb: ThePornDB, run: Run, stream: ChangeStream, now: number): Promise<Run | { step: TaskStep }> {
  const from = run.since?.from ?? run.from;
  let got;
  try {
    got = await tpdb.changes(stream, from, run.page);
  } catch (caught) {
    const path = `/changes/${stream}`;
    const what = `the list of changed ${STREAM_WORDS[stream]}`;
    const out = await leaveOutPage(
      host,
      "sync",
      { page: { id: `changes/${stream}/${run.page}`, what: `page ${run.page} of ${what}` }, whole: { id: `changes/${stream}`, what } },
      caught,
      now,
      () => answersList(tpdb, path, { from, page: run.page + 1 }),
      () => answersList(tpdb, `/${stream}`),
    );
    if (out === null) throw caught;
    if (typeof out === "object") return { step: out };
    if (out === "whole" && run.page === 1) return { ...leftBehind(run), more: false };
    const read = { ...run, short: true, page: run.page + 1, more: out === "page" && run.page < LAST_CHANGES_PAGE };
    return read.more ? read : endOfStream(host, read, stream, false);
  }
  await noLongerLeftOut(host.kv, "sync", (id) => id === `changes/${stream}` || id === `changes/${stream}/${run.page}`);
  const pending = stream !== "performers" ? await titlesFollowed(host, got.ids) : await performersKnown(host, got.ids.map(thePornDbId));
  const read: Run = { ...run, page: run.page + 1, more: got.more && got.ids.length > 0, pending };
  return read.more ? read : endOfStream(host, read, stream, got.capped && run.page === LAST_CHANGES_PAGE && got.ids.length > 0);
}

/**
 * Whether a changed Performer's Scenes are to be asked for again for their birthday (`catalogue/adults-only.ts`): it is
 * another than some were left out by, or by it they were under 18 in one that is still listed. Never twice for the same birthday.
 */
async function bornOtherwise(host: Host, whom: { id: string; name: string }, birthday: string): Promise<boolean> {
  const { id } = whom;
  const noted = (await minorsNoted(host, [id])).get(id);
  if (noted?.askedBy === birthday) return false;
  if ((noted && noted.birthday !== birthday) || (await listedUnderAge(host, whom, birthday))) {
    await noteAskedAgain(host, id, birthday);
    return true;
  }
  return false;
}

/**
 * Whether a Scene of any source's that is not left out, one hidden behind its twin too, credits this Performer on a day they were under 18, born then. One of
 * theirs Merged into StashDB's has no row of its own: for a Performer not paired with StashDB's, one that has such a Scene and credits their name does.
 */
async function listedUnderAge(host: Host, { id, name }: { id: string; name: string }, birthday: string): Promise<boolean> {
  const adult = adultFrom(birthday);
  if (adult === null) return false;
  // A row names one paired with StashDB's by StashDB's id; one without a date has 0.
  const pair = (await readPair(host.kv, id))?.stashdb?.id;
  const view = await sceneIndex(host).at();
  const crediting = (whom: Record<string, string[]>, limit: number) => view.page({ query: { facets: { ...whom, released: [writeRange(1, adult - 1)] } }, everyRow: true, offset: 0, limit });
  if ((await crediting({ performerIds: pair ? [id, pair] : [id] }, 1)).count > 0) return true;
  if (pair) return false;
  const merged = mergedIntoScene(host.kv);
  for (const scene of (await crediting({ performers: [name] }, 200)).ids) if ((await merged(scene)).length > 0) return true;
  return false;
}

/** Those of a Performer's Scenes that the index has as left out for a Performer's age, and by what ThePornDB says now are not: back in the lists, and in Ether those of the days to import. */
async function comeBack(host: Host, scenes: StashScene[], now: number): Promise<void> {
  const leftOut = await (await sceneIndex(host).at()).leftOutByAge(scenes.map((s) => s.id));
  const back = scenes.filter((s) => leftOut.get(s.id)?.own && !leftOutByAge(s));
  if (back.length === 0) return;
  await indexThePornDBScenes(host, back, now);
  await keepChanged(host, back, now, { whole: true });
}

/** One request's worth of the run. Answers the run, null when it finished, or the step to answer while ThePornDB fails on what it asked (`left-out.ts`). */
async function advance(host: Host, tpdb: ThePornDB, source: CatalogueSource, run: Run, now: number, pairsDue: boolean): Promise<Run | null | { step: TaskStep }> {
  if (!run.renamed && run.renamedAgain?.length) run = { ...run, renamed: run.renamedAgain[0]!, renamedAgain: run.renamedAgain.slice(1) };
  if (run.renamed) {
    const { id, page, only } = run.renamed;
    const whose = `renamed/${id}`;
    let got;
    try {
      got = await source.performerScenes(id, page, PER_PAGE);
    } catch (caught) {
      const what = `page ${page} of a renamed Performer's Scenes`;
      const again = (more: Partial<Renamed>) => ({ stream: "performers", renamed: { id, page, ...more } });
      const out = await leaveOutPage(
        host,
        "sync",
        { page: { id: `${whose}/${page}`, what, again: again({ only: true }) }, whole: { id: whose, what, again: again(only ? { only } : {}) } },
        caught,
        now,
        async () => (await thePornDBSourceFor(host, besides(tpdb)).performerScenes(id, page + 1, PER_PAGE)) !== null,
        () => answersAnother(tpdb, "performers", thePornDBUuidOf(id), now),
      );
      if (out === null) throw caught;
      if (typeof out === "object") return { step: out };
      return { ...run, renamed: out === "page" && !only ? { id, page: page + 1 } : undefined };
    }
    await noLongerLeftOut(host.kv, "sync", (x) => x === whose || x === `${whose}/${page}`);
    const held = new Set(await heldThePornDBScenes(host, got.scenes.map((s) => thePornDBUuidOf(s.id))));
    const theirs = got.scenes.filter((s) => held.has(thePornDBUuidOf(s.id)));
    // Those not held too: their rows are listed, or hidden.
    await leaveByAge(host, got.scenes);
    await comeBack(host, got.scenes, now);
    const kept = await keepThePornDBScenes(host, theirs, now);
    await noteOutdated(host, theirs, kept.written);
    const more = !only && got.scenes.length > 0 && page * PER_PAGE < got.count;
    return { ...run, refreshed: run.refreshed + kept.written.length, renamed: more ? { id, page: page + 1 } : undefined };
  }
  const [next, ...rest] = run.pending;
  if (next !== undefined) {
    if (run.stream === "jav" || run.stream === "movies") {
      // From its own list: ThePornDB answers a JAV title or movie by id nowhere else.
      let scene;
      try {
        scene = await thePornDBSceneIn(tpdb, run.stream, next);
      } catch (caught) {
        return leaveOutChanged(host, tpdb, run, run.stream, next, caught, now);
      }
      await noLongerLeftOut(host.kv, "sync", `${run.stream}/${next}`);
      if (scene) await comeBack(host, [scene], now);
      // One surely StashDB's is noted for the task to Merge (`merge.ts`); one Merged is left as it is.
      const again = scene ? await noteStrictTwins(host, [scene], now) : [];
      const kept = again.length > 0 ? await keepThePornDBScenes(host, again, now) : { written: [] };
      // Left out (StashDB holds it, say): its item stays as it was.
      await noteOutdated(host, again, kept.written);
      return { ...run, pending: rest, refreshed: run.refreshed + kept.written.length };
    }
    const id = thePornDbId(next);
    let found;
    try {
      found = await tpdb.get<{ data?: TpdbPerformer }>(`/performers/${next}`);
    } catch (caught) {
      return leaveOutChanged(host, tpdb, run, "performers", next, caught, now);
    }
    await noLongerLeftOut(host.kv, "sync", `performers/${next}`);
    const name = found?.data?.name;
    const known = (await thePornDBNames(host, "performer", [id])).get(id);
    // Asked of each: one renamed and born otherwise is asked for once.
    const again = name !== undefined && ((await bornOtherwise(host, { id, name }, birthDateOf(found?.data?.extras) ?? "")) || (known !== undefined && name !== known));
    return { ...run, pending: rest, ...(again ? { renamed: { id, page: 1 } } : {}) };
  }
  if (run.more && run.stream !== "wanted" && run.stream !== "pairs") {
    return changesPage(host, tpdb, run, run.stream, now);
  }
  if (run.stream === "pairs") {
    const stashdb = await stashDbBeside(host);
    let { bucket, ids } = run.pairs ?? { bucket: 0, ids: [] };
    // The next bucket holding pairings; empty buckets cost a storage read each, no request.
    while (ids.length === 0 && bucket < PAIR_BUCKETS.length) ids = await pairedStashDbPerformersIn(host.kv, PAIR_BUCKETS[bucket++]!);
    if (!stashdb || ids.length === 0) return wantedNext(host, { ...run, pairs: undefined });
    try {
      ids = await checkPairs(host, stashdb, ids, now);
    } catch (caught) {
      // StashDB cannot be asked: the pairings are checked by a later run.
      if (!(caught instanceof StashDBError)) throw caught;
      return wantedNext(host, { ...run, pairs: undefined, pairsChecked: false });
    }
    return { ...run, pairs: { bucket, ids } };
  }
  if (run.stream === "wanted") {
    const [of, ...left] = run.wanted ?? [];
    if (!of) return null;
    run = { ...run, wantedAfter: wantedKey(of) };
    const lists = thePornDBListsFor(host, tpdb);
    const id = `wanted/${wantedKey(of)}`;
    let got;
    try {
      const number = await lists.numberOf(of.kind === "studio" ? "sites" : "performers", of.id);
      const filter = number === null ? null : of.kind === "studio" ? TPDB_QUERY.site(number) : TPDB_QUERY.performer(number);
      got = filter === null ? { scenes: [] } : await lists.scenes({ ...filter, ...TPDB_QUERY.newestReleased }, 1, PER_PAGE, of.list);
    } catch (caught) {
      const name = (await thePornDBNames(host, of.kind, [of.id])).get(of.id);
      const out = await leaveOut(host, "sync", { id, what: `the newest Scenes of ${name ?? `a ${of.kind === "studio" ? "Studio" : "Performer"}`}` }, caught, now, () => answersList(tpdb, `/${of.list ?? "scenes"}`));
      if (out === null) throw caught;
      return out === "out" ? { ...run, wanted: left } : { step: out };
    }
    await noLongerLeftOut(host.kv, "sync", id);
    // The newest page: a Favourite's new Scene is Prepared ahead.
    const kept = await keepThePornDBScenes(host, got.scenes, now, { newScenes: true });
    await noteOutdated(host, [], kept.written);
    return { ...run, wanted: left, refreshed: run.refreshed + kept.written.length };
  }
  const kept = await listsKept(host);
  const streams = changeStreams(kept);
  // A list switched off during the run: on to the Performers.
  const at = streams.indexOf(run.stream);
  const after = at === -1 ? "performers" : streams[at + 1];
  if (run.stream !== "performers" && after) return atStream(host, run, after);
  // The Favourites' walks wanted (a Favourite made before the token, a pairing made since the star) and stopped.
  await upkeepFavouriteWalks(host, now);
  if (pairsDue && (await stashDbBeside(host))) return { ...run, stream: "pairs", more: false, pending: [], pairs: { bucket: 0, ids: [] }, pairsChecked: true };
  return wantedNext(host, run);
}

/** ThePornDB failed on a changed Scene or Performer: the run without it, or the step that tries it again. */
async function leaveOutChanged(host: Host, tpdb: ThePornDB, run: Run, stream: ChangeStream, uuid: string, caught: unknown, now: number): Promise<Run | { step: TaskStep }> {
  const id = thePornDbId(uuid);
  const item = stream === "performers" ? null : await keptThePornDBItem(host, id);
  const name = stream === "performers" ? (await thePornDBNames(host, "performer", [id])).get(id) : item?.title;
  const what = `the changed ${stream === "performers" ? "Performer" : "Scene"} "${name ?? uuid}"`;
  // As it is held, for the Merge: ThePornDB says otherwise now, and cannot be read (`merge.ts` `mayBeTwin`).
  const again = { stream, uuid, ...(item ? titleAndDay(item) : {}) };
  const out = await leaveOut(host, "sync", { id: `${stream}/${uuid}`, what, again }, caught, now, () => answersAnother(tpdb, stream, uuid, now));
  if (out === null) throw caught;
  return out === "out" ? { ...run, pending: run.pending.slice(1) } : { step: out };
}

/** A wanted history's newest page of one list, as the rotation orders them. */
const wantedKey = (w: HistoryOf & { list?: ThePornDBList }) => `${w.kind}/${w.id.toLowerCase()}/${w.list ?? "scenes"}`;

/**
 * On to the wanted histories' newest pages, or the end of the run: at most `WANTED_READS`, the
 * first after the last one the previous run read (`wantedAfter`), round to the start again. None
 * while StashDB's key is removed from a both-keys install (`key-removed.ts`).
 */
async function wantedNext(host: Host, run: Run): Promise<Run | null> {
  if (await stashDbKeyRemoved(host)) return null;
  const kept = await listsKept(host);
  const all = (await wantedHistories(host)).flatMap((of) => kept.map((list) => ({ ...of, list }))).sort((a, b) => (wantedKey(a) < wantedKey(b) ? -1 : 1));
  await noLongerLeftOut(host.kv, "sync", (id) => id.startsWith("wanted/") && !all.some((w) => id === `wanted/${wantedKey(w)}`));
  if (all.length === 0) return null;
  const at = run.wantedAfter === undefined ? 0 : all.findIndex((w) => wantedKey(w) > run.wantedAfter!);
  const from = at === -1 ? 0 : at;
  const wanted = [...all.slice(from), ...all.slice(0, from)].slice(0, WANTED_READS);
  return { ...run, stream: "wanted", more: false, pending: [], wanted };
}

/** One step of the sync. */
export async function thePornDBSyncStep(host: Host, now: number): Promise<TaskStep> {
  // Never beside a step of the task "ThePornDB Scenes into StashDB" (`turns.ts`).
  if (!(await takeTurn(host, "sync", now))) return { done: false, progress: "Syncing ThePornDB: waiting for ThePornDB Scenes into StashDB.", continueInMs: TURN_WAIT_MS };
  try {
    return await syncStep(host, now);
  } finally {
    await endTurn(host, "sync");
  }
}

async function syncStep(host: Host, now: number): Promise<TaskStep> {
  const key = await keyWhileAsked(host, "theporndb");
  const state = await readThePornDBSync(host);
  if (!key) return { done: true, progress: "ThePornDB is not synced: no token, or its card is off." };
  if (!state.run && !(await syncNeeded(host, state, now))) return { done: true, progress: "ThePornDB is not synced: nothing needs it." };
  // With no ThePornDB Scene held, and none left out for a Performer's age, no change is anyone's: straight on to the Favourites, pairings and wanted histories.
  const held = state.run ? true : (await holdsThePornDBScenes(host)) || (await anyMinors(host));
  const first = changeStreams(await listsKept(host))[0]!;
  const begun = (): Run => ({
    startedAt: now,
    from: new Date((state.syncedFrom ?? now) - OVERLAP_MS).toISOString(),
    stream: held ? first : "performers",
    page: 1,
    more: held,
    pending: [],
    refreshed: 0,
    ...(state.wantedAfter !== undefined ? { wantedAfter: state.wantedAfter } : {}),
  });
  let run: Run = state.run ?? (held ? await atStream(host, begun(), first) : begun());
  if (!held) await host.kv.delete(`${LEFT_OUT_PREFIX}sync`);
  if (!state.run) await publishCard(host, "loading", state.lastFinished);
  const tpdb = thePornDBFor(host, key);
  let next: Run | null | { step: TaskStep };
  try {
    next = await advance(host, tpdb, thePornDBSourceFor(host, tpdb), run, now, pairsDue(state, now));
  } catch (caught) {
    const waiting = thePornDBWaiting(caught);
    if (waiting) {
      await writeState(host, { ...state, run });
      return { done: false, progress: `Syncing ThePornDB: ${waiting.words}.`, ...waiting.wait };
    }
    // StashDB could not say which Scenes it holds: the run is kept, resumed later or after the failure is fixed.
    const later = stashDbRefused(caught, "Syncing ThePornDB");
    if (later) {
      await writeState(host, { ...state, run });
      return later;
    }
    const why = thePornDBKeyRejected(caught) ? THEPORNDB_KEY_REJECTED : caught instanceof Error ? caught.message : String(caught);
    await writeState(host, { ...state, run, lastError: why, failedAt: now });
    await publishCard(host, "error", state.lastFinished);
    return { done: true, failed: true, progress: `Syncing ThePornDB stopped: ${why}.` };
  }
  if (next && "step" in next) {
    await writeState(host, { ...state, run });
    return next.step;
  }
  if (next) {
    run = next;
    await writeState(host, { ...state, run });
    return { done: false, progress: `Syncing ThePornDB: ${run.stream === "wanted" ? `newest Scenes of wanted histories, ${n(run.wanted?.length ?? 0)} to read` : `${STREAM_WORDS[run.stream]} changed, page ${n(Math.max(1, run.page - 1))}`}; ${count(run.refreshed, "Scene")} kept again.`, continueInMs: await untilNextTurn(host.kv) };
  }
  const pairsCheckedAt = run.pairsChecked ? run.startedAt : state.pairsCheckedAt;
  const wantedAfter = run.wantedAfter ?? state.wantedAfter;
  const passedOverAt = run.passedOver ? now : state.passedOverAt;
  const finished: SyncState = { v: 1, syncedFrom: run.startedAt, lastFinished: now, ...(run.behind ? { behind: run.behind } : {}), ...(passedOverAt !== undefined ? { passedOverAt } : {}), ...(pairsCheckedAt !== undefined ? { pairsCheckedAt } : {}), ...(wantedAfter !== undefined ? { wantedAfter } : {}) };
  await writeState(host, finished);
  await noteHeldCounts(host, now);
  await publishCard(host, "ok", now);
  return { done: true, progress: `Synced ThePornDB: ${count(run.refreshed, "Scene")} kept again.` };
}

/** Its run or its hour, while ThePornDB is asked; else it settles a card left at "loading" (`settleWhileOff`), as `syncWanted` (`catalogue/job.ts`). */
async function thePornDBSyncWanted(host: Host, now: number) {
  const state = await readThePornDBSync(host);
  if (!(await sourceAsked(host, "theporndb"))) {
    await settleWhileOff(host, "theporndb", state.lastFinished === undefined ? null : new Date(state.lastFinished).toISOString());
    return null;
  }
  if (state.run !== undefined) return FIRST;
  const due = state.lastFinished === undefined || state.lastFinished + THEPORNDB_SYNC_PERIOD_MS <= now;
  return due && (await syncNeeded(host, state, now)) ? FIRST : null;
}

/** ThePornDB's sync as a task of Background work: level 1, as the Catalogue's sync. */
export const thePornDBSyncTask: Task = {
  id: "theporndb-sync",
  name: "ThePornDB sync",
  does: "Brings in ThePornDB's changed Performers, JAV titles and movies, and Favourites",
  sources: ["theporndb"],
  periodMs: THEPORNDB_SYNC_PERIOD_MS,
  wanted: thePornDBSyncWanted,
  nextDueAt: async (host) => {
    const state = await readThePornDBSync(host);
    return state.lastFinished === undefined ? null : state.lastFinished + THEPORNDB_SYNC_PERIOD_MS;
  },
  step: (host, now) => thePornDBSyncStep(host, now).catch(stopped("Syncing ThePornDB")),
  runNow: async (host, now) => {
    if (!(await sourceAsked(host, "theporndb"))) return false;
    const state = await readThePornDBSync(host);
    if (!state.run && !(await syncNeeded(host, state, now))) return false;
    if (!state.run) await writeState(host, { ...state, lastFinished: undefined });
    return true;
  },
};

/**
 * The Status page's line on ThePornDB's sync, once the Catalogue holds a ThePornDB Scene: when it
 * last synced, or that it no longer syncs and why. Null when nothing is held. Three KV reads at most,
 * the token's presence and the settings; never Ether's items.
 */
export async function thePornDBSyncRow(host: Host, now: number): Promise<Row | null> {
  if (!(await holdsThePornDBScenes(host))) return null;
  const label = "Last ThePornDB sync";
  const stays = "Its Scenes stay in the Catalogue as last synced.";
  if (!(await readThePornDBKey(host))) return row("theporndb", label, `Not synced: no ThePornDB API token is saved. ${stays} Save one on ${THEPORNDB_KEY_PLACE} to sync them again.`, "warning");
  if (!(await thePornDBOn(host))) return row("theporndb", label, `Not synced: ThePornDB is turned off on ${THEPORNDB_KEY_PLACE}. ${stays}`, "warning");
  const state = await readThePornDBSync(host);
  // A refusal is over once the token is accepted, though the sync has not run again.
  const refused = state.lastError === THEPORNDB_KEY_REJECTED && (await readSetup(host.kv)).thePornDB === "accepted";
  if (state.lastError && !refused) return row("theporndb", label, `The last sync failed: ${plainFailure({ message: state.lastError }).words}. It is tried again within the hour.`, "warning");
  if (state.lastFinished === undefined) return row("theporndb", label, "The first sync runs within the hour; it syncs every hour", "muted");
  return row("theporndb", label, `Synced ${relative(state.lastFinished, now)}; it syncs every hour`);
}
