// The wait for a Scene's search, kept within the patience of StashFlow's player.
//
// Its player gives up on a request that has had no byte for 5 s (`network-timeout` in its media_kit
// fork, `real.dart`), and does not ask again. Ether holds a Play that must be searched for first up
// to 18 s without one (`DefaultKindPreparingWait`, `internal/plugins/adapters/kindresolver_wait.go`
// at v0.4.2), so the first Play of a Scene often never started. A redirect gives the player a fresh
// 5 s, so the stream route answers it with redirects to its own address while the search goes on
// (seen in StashFlow 1.49.1 on Android, 2027-01-01: 12 s of them, then the video), and hands the
// Play to Ether once there is a Release to open.
//
// Ether starts the prepare job for its own open alone, so the route makes the job's first step
// itself: the first wave's searches, then that step on their answers (`prepareCall`, one slow step).
// An indexer is asked once: Ether goes on with a search nobody waits for, the same search joins it,
// and its answer is kept (`searchClientCoalesced`, `internal/newznab/search_options.go`). What needs
// more than that is left to Ether and the job, which carries the run on.
//
// How far the wait is travels in the address (`wait`): the plugin keeps nothing of it.

import { isLocalSceneId } from "../catalogue/scene-id.ts";
import type { Host, KindItemInput } from "../host.ts";
import { localFileSources } from "../local/sources.ts";
import { releaseVerdict } from "../matching/rule-f.ts";
import { withSkipped } from "./indexers.ts";
import { firstSearch, PackRunStore, prepareCall } from "./prepare.ts";
import { fromHint, searchIsDue } from "./resolve.ts";
import { ANSWERED_NOW, candidatesOf, factsFromItem, FIRST_RESULTS, FIRST_WAVE } from "./search.ts";
import { ReleaseStore } from "./store.ts";

/** ffmpeg follows 8 redirects (`MAX_REDIRECTS`, `libavformat/http.c`): these, one for the job's step, and one to spare. */
const WAITS = 6;
/** The most one answer waits for the indexers: with the way there and back, well under 5 s. */
const WAIT_MS = 3000;

/** The searches are over: the job's step is next. */
const SEARCHED = "over";
/** There is something to open, or no more to do here. */
const PREPARED = "prepared";

/**
 * Whether a Play of this Scene would be searched for first: nothing plays from disk, nothing is stored
 * that could be handed over, and no search found nothing lately.
 */
export async function mustSearch(host: Host, id: string, now = Date.now()): Promise<boolean> {
  if (isLocalSceneId(id)) return false;
  if (!searchIsDue(await new ReleaseStore(host).get(id), now)) return false;
  return (await localFileSources(host, id)).length === 0;
}

/**
 * The `wait` to send the player back with while the Scene is searched, or null when Ether is to
 * answer: there is something to open, or this wait can do no more. `waited` is the one the player came
 * with, none at first. Never throws: Ether then answers, as it would have.
 */
export async function waitForSearch(host: Host, item: KindItemInput, waited?: string, now = Date.now(), clock: () => number = Date.now): Promise<string | null> {
  try {
    if (waited === PREPARED || !(await mustSearch(host, item.id, now))) return null;
    if (waited === SEARCHED) {
      await prepareCall(host, { item }, now, clock, false, true);
      return PREPARED;
    }
    const waits = Number(waited ?? 0) + 1;
    if (!(waits >= 1 && waits <= WAITS)) return null;
    if (waited === undefined) {
      // A job is on it already, or carries on with what an earlier wait began.
      if (await new PackRunStore(host).active(item.id, now)) return null;
      // The Hint providers first, as for any Play.
      if (await fromHint(host, item, await new ReleaseStore(host).get(item.id), now, false)) return PREPARED;
    }
    return (await searchesOver(host, item, clock)) || waits === WAITS ? SEARCHED : String(waits);
  } catch {
    return null;
  }
}

/**
 * Start the searches the job makes first, or join them, for up to `WAIT_MS`. Whether they are over:
 * every indexer has answered, or a Release was found and the others had their `settleMs`.
 */
async function searchesOver(host: Host, item: KindItemInput, clock: () => number): Promise<boolean> {
  let until = clock() + WAIT_MS;
  let found = false;
  const facts = factsFromItem(item);
  let left = firstSearch(facts, await new ReleaseStore(host).get(item.id)).queries.slice(0, FIRST_WAVE);
  // In turns, each a short while: Ether answers a plugin's calls one at a time.
  for (let turn = 0; turn < WAIT_MS / ANSWERED_NOW.timeoutMs && left.length > 0 && clock() < until; turn++) {
    const unfinished: string[] = [];
    for (const query of left) {
      const answer = await host.sources!.resolve(await withSkipped(host, { kind: "indexer_search", query, category: "adult", ...ANSWERED_NOW }));
      if (!found && candidatesOf(answer).some((c) => c.title && releaseVerdict(facts, c.title).match)) {
        found = true;
        until = Math.min(until, clock() + FIRST_RESULTS.settleMs);
      }
      if ((answer as { indexers?: Array<{ status?: string }> }).indexers?.some((i) => i.status === "pending")) unfinished.push(query);
    }
    left = unfinished;
  }
  return found || left.length === 0;
}
