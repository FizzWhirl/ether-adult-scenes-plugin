// Recent releases from the owner's indexers, matched to Scenes without searching (2026-11-23).
//
// Ether watches its indexers' newest releases for its own titles (`internal/availability`: one
// page per indexer every 30 minutes, matched locally). A plugin can read the same pages:
// `indexer_search` with an empty query and a category answers each indexer's newest releases
// (#583). So every `FEED_EVERY` the feed (a task of Background work, `work-tasks.ts`):
//
// 1. reads that page once, keeping only releases not seen before (`seen`, at most `MAX_SEEN` keys);
// 2. keeps those named the way scene releases are (`Studio YY MM DD Performer Name Title …`) with a
//    date in the last `MAX_AGE_DAYS` (`sceneName`);
//    A release named by a JAV title's product code (`SAVR-242 …`) is kept too with a JAVStash key, or while the
//    Owner keeps ThePornDB's JAV titles, and found by that code: on JAVStash first (`javTitleNamed`; the index, then
//    JAVStash itself, paced as ThePornDB is), then on ThePornDB (`javTitleOfRelease`);
// 3. finds the Scene it Matches (`feed-scenes.ts`): in the Scene index once that has all of StashDB, and on the
//    Catalogue source where the index cannot tell: StashDB with its key, then ThePornDB with its token, for a
//    release StashDB has no Scene for (StashDB is the record; a release it was asked about is not asked again,
//    `notOnStashDB`). A ThePornDB Scene Matched is kept in the Catalogue (`keepThePornDBScenes`: with both keys,
//    only when no StashDB Scene Matches it), that Scene alone: a Studio's whole history comes only from a
//    Favourite (the Owner's decision, 2026-12-19). ThePornDB is paced (`theporndb/client.ts`): a release whose
//    request has to wait goes back to the head of the queue, and the step comes back then; one it answers badly
//    for is put back for a later retry (`putBack`). A StashDB or JAVStash Scene not held is held once its Release is stored.
//    The index hears of StashDB's changes by the hourly sync, so a release nothing Matches is looked for in it
//    once more, `LATER_MS` on;
// 4. stores the release for that Scene when it has nothing that plays now, so a Play needs no
//    search. A debrid-cached torrent marks the Scene Available at once (`debrid_check` may run in a
//    job). An NZB is checked on Usenet at once while the day's background checks last (Ether
//    v0.3.19, #735), its running time read and held to the Scene's (#926, `checkForScene`): it
//    marks the Scene Available when complete and the right length, is put aside (`PutAside`) when
//    incomplete or the wrong length, and waits for Play's check when Ether cannot check now.
//    A torrent nobody holds is kept for Ether to download when the owner allows (#708).
//
// The Hint providers' catalogues are read on the same poll (`hints/catalogues.ts`, 2026-11-24):
// their release names join the queue (any date: an addon's catalogue is not only this month's), and
// the StashDB ids one holds torrents for are asked about one by one (`stashIds`), as Play does. A
// provider or indexer that fails costs only its own part of the poll.
//
// One page per indexer per run is what Ether's own feed costs. Until then, Matching costs two small
// StashDB calls per release kept in step 2 (a performer's id is remembered for the run); on ThePornDB a
// few more the first time a Performer is seen (their number, kept for good).

import { plural } from "../actions.ts";
import { countsSentence, endJobRun } from "../job-reply.ts";
import { readFilters, keepScene, type CatalogueFilters } from "../catalogue/filters.ts";
import { indexHasAllOf, sourceAsked } from "../catalogue/source-asked.ts";
import { isSceneLeftOut } from "../catalogue/index-held.ts";
import { sceneToItem } from "../catalogue/item.ts";
import { leaveByAge } from "../catalogue/leave-by-age.ts";
import { kvRecords } from "../kv-records.ts";
import { readApiKey, stashdbFor } from "../stashdb/key.ts";
import type { Host, KindItemInput } from "../host.ts";
import { sceneFacts } from "../matching/facts.ts";
import { StashDBError, type StashDB, type StashScene } from "../stashdb/client.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { catalogueSources } from "../catalogue/sources.ts";
import { isUpcoming, readShowUpcoming, isoDay } from "../catalogue/upcoming.ts";
import { writeScenes } from "../catalogue/write-scenes.ts";
import { errorMessage } from "../ether-error.ts";
import { pollHintCatalogues, type Skips } from "../hints/catalogues.ts";
import { readyProviders } from "../hints/providers.ts";
import { sceneHints } from "../hints/scene-hints.ts";
import { MAX_PACK_FILES_TRIED, applyVerdict } from "./verdict.ts";
import { withSkipped } from "./indexers.ts";
import { heldSceneItem } from "../catalogue/held-item.ts";
import { writeReleases } from "./availability.ts";
import { type QueuedRelease, sceneName, askIndex, javTitleNamed, namedByCode, type InIndex, progressOf, sceneOfQueued, forgetFound } from "./feed-scenes.ts";
import { notePrepared } from "./prepared.ts";
import { PutAside } from "./put-aside.ts";
import { lengthFor } from "./agreed-length.ts";
import { candidatesOf, checkDescriptors, noIndexerAnswered, NO_INDEXER_ANSWERED, debridTorrent, factsFromItem, markCached, releaseKey, sameFile, type Candidate } from "./search.ts";
import { bestKept, isUsenet, playsNow, startsAtOnce, waitsForDownload } from "./readiness.ts";
import { ReleaseStore } from "./store.ts";
import { checkForScene } from "./usenet.ts";
import { noteIndexerAnswer } from "../status/setup.ts";
import type { ThePornDB } from "../theporndb/client.ts";
import { javStashRest, type JavStashRest } from "../javstash/at-rest.ts";
import { javStashFor, readJavStashKey } from "../javstash/key.ts";
import { isLeftAlone } from "../javstash/rejected-key.ts";
import { thePornDBKeyRejected, thePornDBWaiting } from "../theporndb/refusals.ts";
import type { TaskStep } from "../work/task.ts";
import { noteLookedUp } from "../rolling-window/seen.ts";
import { creatorSiteLeftOut, keepThePornDBScenes, readCreatorSites } from "../theporndb/keep.ts";
import { stashDbKeyRemoved } from "../theporndb/key-removed.ts";
import { readThePornDBKey, thePornDBFor } from "../theporndb/key.ts";
import { releaseProductCodes, listsKept } from "../theporndb/jav-movies.ts";
import { kvIds, thePornDBSourceFor } from "../theporndb/source.ts";

export const FEED_STATE_KEY = "feed/state";
/** How often the feed is read (the manifest's schedule says the same). */
export const FEED_EVERY_MS = 30 * 60 * 1000;
/**
 * After a poll no indexer answered (#7, `noIndexerAnswered`), the next is due this much later, less
 * the minute of slack every poll has (`readDueAt`). The Hint providers are read again with it.
 */
export const FEED_RETRY_MS = 5 * 60 * 1000;
const MAX_SEEN = 3000;
/** Hint catalogue entries already read (`hints/catalogues.ts`). */
const MAX_HINT_SEEN = 6000;
/** StashDB ids from the Hint providers' lists waiting to be asked about. */
const MAX_STASH_IDS = 500;
const MAX_QUEUE = 300;
const MAX_PER_CALL = 8;
/** Releases that waited for JAVStash taken at once, once it answers: two of its requests. */
const TAKEN_AT_ONCE = 40;
/** A job call stops starting new lookups after this long. */
const CALL_BUDGET_MS = 4000;

/**
 * How long after nothing Matched it a release is looked for in the Scene index once more: by then a sync
 * (hourly) has brought in what StashDB had already.
 */
export const LATER_MS = 90 * 60 * 1000;

/**
 * Bad answers from ThePornDB (an error status, no answer, an answer that cannot be read) that give a
 * queued release up, once the first is also `GIVE_UP_AFTER_MS` old: part of ThePornDB can fail for
 * hours while the rest answers, and a release waiting then is as good as any. An outage longer than
 * that can still cost the releases asked about in it.
 */
const MAX_BAD_ANSWERS = 3;
const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000;
/** The wait before ThePornDB is asked again after its first bad answer is `FEED_RETRY_MS`; after a later one, this. */
const LATER_RETRY_MS = 60 * 60 * 1000;
const retryAt = (q: QueuedRelease): number => q.progress?.retryAt ?? 0;
const retryWait = (badAnswers: number) => (badAnswers <= 1 ? FEED_RETRY_MS : LATER_RETRY_MS);

export interface FeedState {
  v: 1;
  /** Release keys already read, newest last. */
  seen: string[];
  /** Releases waiting to be matched (a hinted one may have its ThePornDB Scene's number). */
  queue: QueuedRelease[];
  /** When the feed was last read (ms). */
  polledAt?: number;
  /** The current or last run's numbers. */
  run?: FeedRun;
  /** Performer names looked up this run, to their ids (empty: none found); ThePornDB's prefixed `theporndb:`. */
  performerIds?: Record<string, string[]>;
  /** Hint catalogue entries already read, newest last. */
  hintSeen?: string[];
  /** StashDB ids a Hint provider holds torrents for, waiting to be asked about. */
  stashIds?: string[];
  /** The next deeper pages of the Hint providers' `stashdb_cat`. */
  hintSkips?: Skips;
  /** Releases waiting for their `retryAt`, apart from the queue so that neither it nor the run waits for them. */
  putBack?: QueuedRelease[];
  /**
   * Releases named by a product code, waiting for JAVStash to answer again (`takeWaiting`): the newest `MAX_QUEUE`, which hold up no read of
   * the indexers. `until`: when it is next asked (ms).
   */
  forJavStash?: { releases: QueuedRelease[]; until: number };
  /** Releases nothing Matched, to be looked for once more (`LATER_MS`): the newest `MAX_QUEUE`, which hold up no read of the indexers. */
  later?: QueuedRelease[];
  /**
   * Set by a bad answer from ThePornDB, removed by a good one: the release it was for, and, once two
   * different releases in a row had one, until when nothing is asked of ThePornDB (it may be down
   * for everyone) and how often that wait was set.
   */
  bad?: { release: string; until?: number; waits: number };
  /** What failed on the last poll (an indexer read, a Hint provider). */
  errors?: string[];
  /** The last finished run, for the Diagnostics page. */
  last?: FeedRun & { at: number };
}

interface FeedRun {
  read: number;
  fresh: number;
  named: number;
  matched: number;
  stored: number;
  ready: number;
  /** Releases and Scene ids read from the Hint providers' catalogues. */
  hints?: number;
}

const emptyRun = (): FeedRun => ({ read: 0, fresh: 0, named: 0, matched: 0, stored: 0, ready: 0, hints: 0 });

const states = kvRecords<FeedState>((s) => s.v === 1 && Array.isArray(s.seen) && Array.isArray(s.queue), () => ({ v: 1, seen: [], queue: [] }));
/** Where the feed is. Throws when storage fails: begun again, the releases waiting would be lost and those seen read again. */
export const readFeedState = (host: Host): Promise<FeedState> => states.read(host.kv, FEED_STATE_KEY);

const writeState = (host: Host, s: FeedState) => host.kv.put(FEED_STATE_KEY, JSON.stringify(s));

/** Whether the feed can be read here: Ether's indexers, the kinds and a Catalogue source's key. */
const feedReadable = async (host: Host) => !!host.sources && !!host.kinds && ((await readApiKey(host)) !== null || (await readThePornDBKey(host)) !== null || (await readJavStashKey(host)) !== null);

/** Wanted when the feed is due, or releases wait to be Matched or for a retry that is due. */
export async function feedWanted(host: Host, now = Date.now()): Promise<boolean> {
  if (!(await feedReadable(host))) return false;
  const s = await readFeedState(host);
  const due = dueAt(s);
  return due === null || now >= due || s.queue.length > 0 || (s.stashIds?.length ?? 0) > 0;
}

/** Whether as many releases wait as are held: the indexers are not read, since what they gave would be lost. */
const full = (s: FeedState) => s.queue.length + (s.putBack?.length ?? 0) >= MAX_QUEUE;

/**
 * When the indexers are next read: a minute short of `FEED_EVERY_MS` after the last read, so a want
 * read just early still reads it; null: never read, due now.
 */
const readDueAt = (s: FeedState): number | null => (full(s) ? Infinity : s.polledAt === undefined ? null : s.polledAt + FEED_EVERY_MS - 60_000);

/** When the feed next has work with an empty queue: its next read, its next retry or JAVStash's next turn, whichever is first. */
function dueAt(s: FeedState): number | null {
  const read = readDueAt(s);
  return read === null ? null : Math.min(read, s.forJavStash?.until ?? Infinity, ...(s.putBack ?? []).map(retryAt));
}

/** When the feed next falls due; null when it cannot be read here or has never been read (due now). */
export async function feedDueAt(host: Host): Promise<number | null> {
  if (!(await feedReadable(host))) return null;
  return dueAt(await readFeedState(host));
}

/** Run now: the feed due at once (its last read forgotten); false when it cannot be read here. */
export async function runFeedNow(host: Host): Promise<boolean> {
  if (!(await feedReadable(host))) return false;
  const s = await readFeedState(host);
  if (s.polledAt !== undefined) {
    delete s.polledAt;
    await writeState(host, s);
  }
  return true;
}

type FeedStep = Pick<TaskStep, "done" | "progress" | "continueInMs" | "refused">;

/** One step of New releases. */
export async function feedStep(host: Host, now = Date.now(), clock: () => number = Date.now, stashdb?: StashDB): Promise<FeedStep> {
  let started = clock();
  const s = await readFeedState(host);
  const apiKey = stashdb ? null : await readApiKey(host);
  const db = stashdb ?? (apiKey ? stashdbFor(host, apiKey) : null);
  const tpdbKey = await readThePornDBKey(host);
  // StashDB's key removed from a both-keys install: ThePornDB adds only what Viewers look up (`key-removed.ts`).
  const tpdb = tpdbKey && !(await stashDbKeyRemoved(host)) ? notingAnswers(thePornDBFor(host, tpdbKey), s) : null;
  const javsKey = await readJavStashKey(host);
  // What came of asking JAVStash last, while that was a failure (`javstash/at-rest.ts`).
  let javsRest = javsKey ? await javStashRest(host) : null;
  /** Not asked, as without a key: none is saved, or it was rejected within the last day. */
  let noJavStash = javsKey === null || (await isLeftAlone(host.kv, javsKey, now));
  // StashDB with its key first, the record; then JAVStash with its key, and ThePornDB with its token.
  const sources = catalogueSources({ stashdb: db, theporndb: tpdb, javstash: javsKey ? javStashFor(host, javsKey) : null, ids: kvIds(host.kv) });
  // Where a release named by a product code is looked up, while the Owner keeps JAV titles: ThePornDB's JAV list.
  const javList = tpdb && (await listsKept(host)).includes("jav") ? thePornDBSourceFor(host, tpdb, { list: "jav" }) : null;
  const named = (title: string, maxAgeDays?: number) => !!sceneName(title, now, maxAgeDays) || (javList !== null && releaseProductCodes(title).length > 0) || (!noJavStash && namedByCode(title, now));
  const run = (s.run ??= emptyRun());
  takeRetriesDue(s, now);
  if (s.queue.length === 0 && (s.stashIds?.length ?? 0) === 0 && now >= (readDueAt(s) ?? now)) {
    s.polledAt = now;
    s.errors = [];
    let answer: unknown = null;
    try {
      answer = await host.sources!.resolve(await withSkipped(host, { kind: "indexer_search", query: "", category: "adult" }));
      await noteIndexerAnswer(host, answer);
      if (noIndexerAnswered(answer)) {
        s.errors.push(`Indexers: ${NO_INDEXER_ANSWERED}`);
        s.polledAt = now - FEED_EVERY_MS + FEED_RETRY_MS;
      }
    } catch (caught) {
      s.errors.push(`Indexers: ${errorMessage(caught)}`);
    }
    const seen = new Set(s.seen);
    for (const c of answer ? candidatesOf(answer) : []) {
      run.read++;
      const key = releaseKey(c);
      if (!key || !c.title || seen.has(key)) continue;
      seen.add(key);
      s.seen.push(key);
      run.fresh++;
      if (!named(c.title)) continue;
      run.named++;
      if (!full(s)) s.queue.push(c);
    }
    if (s.seen.length > MAX_SEEN) s.seen = s.seen.slice(-MAX_SEEN);
    const hints = await pollHintCatalogues(host, now, new Set(s.hintSeen ?? []), s.hintSkips);
    s.hintSeen = [...(s.hintSeen ?? []), ...hints.seen].slice(-MAX_HINT_SEEN);
    s.hintSkips = hints.skips;
    s.errors.push(...hints.errors);
    run.hints = (run.hints ?? 0) + hints.candidates.length + hints.stashIds.length;
    for (const c of hints.candidates) {
      if (!named(c.title ?? "", Infinity)) continue;
      run.named++;
      if (!full(s)) s.queue.push(c);
    }
    // The StashDB ids are asked about only with a StashDB key.
    if (sources.stashdb) s.stashIds = [...(s.stashIds ?? []), ...hints.stashIds].slice(0, MAX_STASH_IDS);
  }
  takeWaiting(s, javsRest, noJavStash, now);
  const store = new ReleaseStore(host);
  const ids = new Map(Object.entries(s.performerIds ?? {}));
  let looked = 0;
  // StashDB's Scenes are found in the index once it has them all, and while they can be fetched: else StashDB is asked itself.
  const indexed = !sources.stashdb || ((await indexHasAllOf(host, "stashdb")) && (stashdb !== undefined || (await sourceAsked(host, "stashdb"))));
  const filters = await readFilters(host);
  // A read of the indexers may have taken the call's time: the next one asks the index then.
  const found = indexed && clock() - started < CALL_BUDGET_MS ? await askIndex(host, s.queue, sources, now, (s.bad?.until ?? 0) > now, stashdb) : new Map<QueuedRelease, InIndex>();
  // The budget is for what is done with each Release: spent on fetching their Scenes, none would ever be stored.
  if (found.size > 0) started = clock();
  // Those found first: no request of a source is between them and their Scene.
  if (found.size > 0) s.queue = [...found.keys(), ...s.queue.filter((q) => !found.has(q))];
  const isNext = (q: QueuedRelease) => found.has(q) || (looked < MAX_PER_CALL && (!indexed || q.progress?.indexAsked === true));
  // Once Ether says the day's background checks are spent (or it cannot check), none is asked this call.
  const checks = { spent: false };
  // What a request put off answers: when to come back, and whether ThePornDB's pace refused it.
  let wait: Pick<FeedStep, "continueInMs" | "refused"> | null = null;
  while (sources.list.some((source) => source.scenesOn) && s.queue.length > 0 && isNext(s.queue[0]!) && clock() - started < CALL_BUDGET_MS) {
    const queued = s.queue.shift()!;
    const { tpdbNumber: _number, hinted: _hinted, progress: _progress, ...c } = queued;
    const progress = progressOf(queued);
    const inIndex = found.get(queued);
    const toAsk = inIndex ? [inIndex.source] : sources.list.filter((source) => !(source.name === "stashdb" ? progress.notOnStashDB : progress.again || (source.name === "javstash" && (noJavStash || progress.notOnJavStash || !namedByCode(c.title ?? "", now)))));
    // Before any other source: StashDB has nothing for a name with no date, and ThePornDB's JAV list comes after JAVStash.
    if (javsRest && javsRest.until > now && toAsk.some((source) => source.name === "javstash")) {
      waitForJavStash(s, queued, javsRest.until, now);
      continue;
    }
    // StashDB was not asked itself, and a sync may yet bring its Scene.
    const lookLater = () => {
      if (indexed && progress.notOnStashDB && !progress.again && !toAsk.some((source) => source.name === "stashdb") && sceneName(c.title ?? "", now, Infinity)) (s.later ??= []).push({ ...c, progress: { again: true, retryAt: now + LATER_MS } });
    };
    if (!inIndex && toAsk.length > 0) looked++;
    let scene: StashScene | null = null;
    let kept: Awaited<ReturnType<typeof keepThePornDBScenes>> | null = null;
    // Its Match alone brings the Scene, so it is kept only once its Release is stored: a creator site's on
    // "Only when looked up" (#83), and one of StashDB's that Ether does not hold.
    let byReleaseOnly = false;
    /** The plugin leaves its Scene out for a Performer's age (`catalogue/adults-only.ts`). */
    let leftOut = false;
    // Whether ThePornDB is being asked for this release's Scene: what fails then is its answer.
    let askingThePornDB = false;
    let askingJavStash = false;
    let waits = false;
    try {
      for (const source of toAsk) {
        if (!inIndex && source.name === "theporndb" && (s.bad?.until ?? 0) > now) {
          // Its Scenes in the index are fetched then, too.
          (s.putBack ??= []).push({ ...queued, progress: { ...progress, indexAsked: undefined, retryAt: s.bad!.until! } });
          waits = true;
          break;
        }
        askingThePornDB = !inIndex && source.name === "theporndb";
        askingJavStash = source.name === "javstash";
        scene = inIndex?.scene ?? (askingJavStash ? await javTitleNamed(host, source, c.title!, s.queue, now) : await sceneOfQueued(source, queued, now, ids, javList));
        askingThePornDB = false;
        askingJavStash = false;
        if (scene) {
          if (await isSceneLeftOut(host, scene)) {
            leftOut = true;
            break;
          }
          if (source.name !== "theporndb") byReleaseOnly = !(await heldSceneItem(host, scene.id));
          // A ThePornDB Scene is in the Catalogue only once kept; one left out (What to import, a
          // creator site, a Scene StashDB holds) stores nothing.
          if (source.name === "theporndb") {
            byReleaseOnly = (await readCreatorSites(host)) === "lookups" && (await creatorSiteLeftOut(host, [scene], { recentDaysWalk: true, choice: "lookups" }))(scene);
            if (!byReleaseOnly) {
              kept = await keepThePornDBScenes(host, [scene], now, { newScenes: true });
              // Found by a Release, as a lookup finds a Scene: its Rolling window starts now (#67), so
              // an older Scene is not removed by the next pass before a Viewer can see it.
              await noteLookedUp(host, kept.written.map((i) => i.id), now);
            }
          }
          break;
        }
        if (source.name === "stashdb") progress.notOnStashDB = true;
        if (source.name === "javstash") progress.notOnJavStash = true;
      }
    } catch (caught) {
      if (askingJavStash) {
        if (caught instanceof StashDBError && caught.failure === "paced") {
          s.queue.unshift(queued);
          wait = { continueInMs: caught.retryInMs };
          break;
        }
        // A rejected key is said on the Status page.
        host.log?.(`feed: JAVStash did not answer about a release: ${errorMessage(caught)}`);
        if (caught instanceof StashDBError && caught.failure === "key_rejected") noJavStash = true;
        else javsRest = (await javStashRest(host)) ?? { v: 1, until: now + FEED_RETRY_MS, failures: 1 };
        // With its key rejected, the other sources are asked at once; else it waits (above).
        s.queue.unshift({ ...queued, progress });
        continue;
      }
      const paced = thePornDBWaiting(caught);
      if (!paced && askingThePornDB && !thePornDBKeyRejected(caught)) {
        if (!putBack(s, queued, now)) host.log?.(`feed: gave up a release ThePornDB answered badly for a day: ${errorMessage(caught)}`);
        continue;
      }
      // StashDB unreachable while asked whether it holds a ThePornDB Scene: tried again later.
      if (!paced && !(caught instanceof StashDBError && caught.failure === "unreachable" && progress.notOnStashDB)) throw caught;
      s.queue.unshift(queued);
      wait = paced?.wait ?? { continueInMs: FEED_RETRY_MS };
      break;
    }
    if (!scene) {
      if (!waits) lookLater();
      continue;
    }
    // The Release is no other Scene's, and is not kept.
    if (leftOut) {
      await leaveByAge(host, [scene]);
      continue;
    }
    run.matched++;
    if (kept && kept.written.length === 0) {
      // StashDB may hold it, newer than the index.
      lookLater();
      continue;
    }
    const stored = await keep(host, store, scene, c, now, checks, filters, byReleaseOnly);
    if (byReleaseOnly) {
      // Nothing stored now, yet a Release that starts and no Scene held: an earlier call stored it and
      // its keep then failed (StashDB or Ether did not answer).
      const waiting = !stored && ((await store.get(scene.id))?.releases.some(startsAtOnce) ?? false) && !(await heldSceneItem(host, scene.id));
      if (!stored && !waiting) continue;
      // Its Release stored: the Scene now, Available as the record says, and noted looked up.
      const written = await holdMatched(host, scene, filters, now, stored === "ready" || waiting);
      await noteLookedUp(host, written, now);
      if (written.length === 0) continue;
      if (stored === "ready" || waiting) await notePrepared(host.kv, scene.id, now);
    }
    if (stored) run.stored++;
    if (stored === "ready") run.ready++;
  }
  // StashDB ids a Hint provider holds torrents for: each is asked about, as Play does, and what Matches is kept.
  const byScene = (s.stashIds?.length ?? 0) > 0 ? (await readyProviders(host, now)).filter((p) => p.byScene) : [];
  if (byScene.length === 0) s.stashIds = [];
  while (sources.stashdb && (s.stashIds?.length ?? 0) > 0 && looked < MAX_PER_CALL && clock() - started < CALL_BUDGET_MS) {
    const id = s.stashIds!.shift()!;
    looked++;
    // Only a Scene with a tier-1 Release is skipped (play-tiers decision 16): one holding only
    // never-checked NZBs or torrents nobody holds may gain one that starts at once.
    if ((await store.get(id))?.releases.some(startsAtOnce)) continue;
    const scene = await sources.stashdb.scene(id).catch(() => null);
    // Only a Scene the library holds, before asking about it.
    if (!scene || scene.deleted || !keepScene(scene, filters)) continue;
    const hint = await sceneHints(host, byScene, id, sceneFacts(scene), now);
    if (hint.releases.length > 0) run.matched++;
    for (const c of hint.releases) {
      const stored = await keep(host, store, scene, c, now, checks, filters);
      if (stored) run.stored++;
      if (stored === "ready") {
        run.ready++;
        break;
      }
    }
  }
  // Performer ids for the run (bounded): a name read twice costs one lookup.
  s.performerIds = Object.fromEntries([...ids].slice(-500));
  if (s.queue.length > 0 || (s.stashIds?.length ?? 0) > 0) {
    await writeState(host, s);
    return { done: false, progress: runLine(run, s.queue.length + (s.stashIds?.length ?? 0)), continueInMs: 1000, ...wait };
  }
  forgetFound(host);
  s.last = { ...run, at: now };
  delete s.run;
  delete s.performerIds;
  await writeState(host, s);
  return endJobRun(host, "Recent releases", sentenceOf(run), runLine(run, 0));
}

/**
 * Holds a Scene its Release brought, now that the Release is stored: Available as the record says. Answers its id
 * when written. One dated after today waits for its day unless its Release starts at once (`catalogue/upcoming.ts`).
 */
async function holdMatched(host: Host, scene: StashScene, filters: CatalogueFilters, now: number, starts: boolean): Promise<string[]> {
  if (sourceOfId(scene.id) === "theporndb") return (await keepThePornDBScenes(host, [scene], now, { newScenes: true })).written.map((i) => i.id);
  if (!starts && isUpcoming(scene, isoDay(now)) && !(await readShowUpcoming(host))) return [];
  return keepScene(scene, filters) ? (await writeScenes(host, [scene], { filters })).map((i) => i.id) : [];
}

/** ThePornDB's client; an answer from it ends what its bad ones said of the whole (`FeedState.bad`). */
function notingAnswers(tpdb: ThePornDB, s: FeedState): ThePornDB {
  return {
    ...tpdb,
    get: async <T>(path: string, query?: Record<string, string | number>) => {
      const answer = await tpdb.get<T>(path, query);
      delete s.bad;
      return answer;
    },
  };
}

/** Puts a release aside until JAVStash is asked again: behind the others, so that none is asked about each time. */
function waitForJavStash(s: FeedState, queued: QueuedRelease, until: number, now: number): void {
  const release = { ...queued, progress: { ...queued.progress, waitsSince: queued.progress?.waitsSince ?? now } };
  s.forJavStash = { releases: [...(s.forJavStash?.releases ?? []), release].slice(-MAX_QUEUE), until };
}

/**
 * Once nothing else waits: some of the releases waiting for JAVStash. One, to see whether it answers, after a failure; those that have waited a
 * day, and all once JAVStash counts as none, go on to the other sources without it.
 */
function takeWaiting(s: FeedState, rest: JavStashRest | null, noJavStash: boolean, now: number): void {
  if (!s.forJavStash || s.queue.length > 0) return;
  const old = (q: QueuedRelease) => noJavStash || now - (q.progress?.waitsSince ?? 0) >= GIVE_UP_AFTER_MS;
  const releases = s.forJavStash.releases;
  const given = releases.filter(old).slice(0, TAKEN_AT_ONCE);
  const asked = releases.filter((q) => !old(q)).slice(0, rest === null ? TAKEN_AT_ONCE : rest.until > now ? 0 : 1);
  s.queue.push(...asked, ...given.map((q): QueuedRelease => ({ ...q, progress: { ...q.progress, notOnJavStash: true } })));
  const left = releases.filter((q) => !given.includes(q) && !asked.includes(q));
  // Another step takes the next ones, once these are done.
  if (left.length === 0) delete s.forJavStash;
  else s.forJavStash = { releases: left, until: rest !== null && rest.until > now && !left.some(old) ? rest.until : now };
}

/** Releases put back whose retry is due join the queue, those with the fewest bad answers first, after those to be looked for once more. */
function takeRetriesDue(s: FeedState, now: number): void {
  if (s.later) {
    s.queue.push(...s.later.filter((q) => retryAt(q) <= now));
    s.later = s.later.filter((q) => retryAt(q) > now).slice(-MAX_QUEUE);
  }
  const due = (s.putBack ?? []).filter((q) => retryAt(q) <= now);
  if (due.length === 0) return;
  s.putBack = s.putBack!.filter((q) => !due.includes(q));
  s.queue.push(...due.sort((a, b) => (a.progress?.badAnswers?.count ?? 0) - (b.progress?.badAnswers?.count ?? 0)));
}

/**
 * Puts a release ThePornDB answered badly for aside until its retry, so those behind it go on; false
 * when it is given up instead (`MAX_BAD_ANSWERS`).
 */
function putBack(s: FeedState, queued: QueuedRelease, now: number): boolean {
  const release = queued.title ?? "";
  const waits = s.bad?.waits ?? 0;
  // The same release again says nothing of ThePornDB as a whole.
  if (!s.bad || s.bad.release === release) s.bad = { release, waits };
  else s.bad = { release, waits: waits + 1, until: now + retryWait(waits + 1) };
  const { count, first } = queued.progress?.badAnswers ?? { count: 0, first: now };
  const badAnswers = { count: count + 1, first };
  if (badAnswers.count >= MAX_BAD_ANSWERS && now - first > GIVE_UP_AFTER_MS) return false;
  (s.putBack ??= []).push({ ...queued, progress: { ...queued.progress, badAnswers, retryAt: now + retryWait(badAnswers.count) } });
  return true;
}

/**
 * Store `c` for the Scene unless it already has something that plays now. Answers `"ready"` when
 * it can start now (and the Scene is marked Available), `"kept"` when stored to be checked or
 * downloaded at Play, or `null` when nothing was written. A Scene `notYetKept` is written by the
 * caller once its Release is stored, as Available as the record then says.
 */
async function keep(host: Host, store: ReleaseStore, stashScene: StashScene, c: Candidate, now: number, checks: { spent: boolean }, filters: CatalogueFilters, notYetKept = false): Promise<"ready" | "kept" | null> {
  // Only a Scene the library holds: the owner's filters (Performers' genders) decide, as at import.
  if (!keepScene(stashScene, filters)) return null;
  const scene: KindItemInput = sceneToItem(stashScene, false, filters);
  const before = await store.get(scene.id);
  // A Scene with a tier-1 Release is left as it is (play-tiers decision 16).
  if (before?.releases.some(startsAtOnce)) return null;
  let putAside = before?.putAside ?? PutAside.none;
  if (putAside.has(c, now)) return null;
  let candidate: Candidate = { ...c };
  if (candidate.infoHash) await markCached(host, [candidate]);
  await checkDescriptors(host, [candidate], 1);
  // A torrent nobody holds is kept for Ether to download, one known only by its descriptor too
  // (play-tiers decision 26).
  if (!playsNow(candidate) && !waitsForDownload(candidate)) return null;
  // An NZB is checked now while the day's background checks last (Ether v0.3.19, #735), its running
  // time read and held to the Scene's (#926) as the prepare job does; a bad one is put aside, and
  // one Ether cannot check now waits for Play's check as before.
  let nzbGood = false;
  // One check, and one more per next file of a Pack (`applyVerdict`), `MAX_PACK_FILES_TRIED` in
  // all: they come from the day's background allowance. A next file left unchecked waits for Play's.
  for (let tried = 0; isUsenet(candidate) && !checks.spent && tried < MAX_PACK_FILES_TRIED; tried++) {
    const result = await checkForScene(host, candidate, lengthFor(scene, before));
    // The verdict on what the Scene would keep: the candidate beside its stored Releases.
    const kept = { releases: [candidate, ...(before?.releases ?? []).filter((r) => !sameFile(r, candidate))], putAside };
    const out = await applyVerdict(host, kept, candidate, result, { facts: factsFromItem(scene), sceneId: scene.id, now });
    putAside = out.record.putAside;
    if (result.outcome === "bad") {
      // Incomplete: put aside, as every other check does (play-tiers decision 18), so no later
      // search keeps it (`PutAside`'s table).
      await store.update(scene.id, (latest) => ({ ...latest, putAside }));
      return null;
    }
    if (result.outcome === "good" && result.wrongLength) {
      // A trailer or another Scene: put aside, so no later read or search offers it. A Pack's file
      // gives way to the Pack's next Matching file, checked in turn.
      if (out.next) {
        candidate = out.next;
        continue;
      }
      await store.update(scene.id, (latest) => ({ ...latest, putAside }));
      return null;
    }
    if (result.outcome === "good") {
      candidate = out.record.releases[0]!;
      nzbGood = true;
    } else if (result.outcome === "limited" || result.outcome === "unavailable") checks.spent = true;
    break;
  }
  // A cached torrent, or an NZB Ether found complete, starts now: the Scene is Available when the
  // record kept it (play-tiers decision 30: five stored that play too and score higher can rank it out).
  const starts = (debridTorrent(candidate) && playsNow(candidate)) || nzbGood;
  const found = candidate;
  const settling = starts && !notYetKept ? ({ cause: "feed", scene: { stash: stashScene, filters, shown: false }, onceStarting: true } as const) : null;
  const { available, record } = await writeReleases(host, scene.id, settling, () =>
    store.update(scene.id, (latest) => ({
      ...latest,
      putAside,
      releases: bestKept([found, ...latest.releases.filter((r) => !sameFile(r, found))]),
      // As a search that found it now, so a Play uses it and does not search first.
      checkedAt: now,
      failed: undefined,
    })),
  );
  const ready = notYetKept ? (record?.releases.some(startsAtOnce) ?? false) : available === "yes";
  return ready ? "ready" : "kept";
}

/** The Owner's sentence for a run: its counts that are not 0, or "Nothing new." */
function sentenceOf(run: FeedRun): string {
  return countsSentence([
    [run.fresh, `${plural(run.fresh, "new Release", "new Releases")} read`],
    [run.matched, `${plural(run.matched, "Matched to a Scene", "Matched to Scenes")}`],
    [run.ready, `${plural(run.ready, "Scene", "Scenes")} ready to play`],
  ]);
}

/** A run so far, in detail: a running job's line, and the finished run's line in the plugin's log. */
function runLine(run: FeedRun, left: number): string {
  const hints = run.hints ? `, ${run.hints} from Stremio addons` : "";
  const head = `Read ${run.read} recent release${run.read === 1 ? "" : "s"}, ${run.fresh} new${hints}, ${run.named} named after a Scene's date`;
  const tail = `; ${run.matched} matched a Scene, ${run.stored} stored for Play, ${run.ready} ready now`;
  return `${head}${tail}${left > 0 ? `; ${left} left to match` : ""}.`;
}
