// The wait for a Scene's search, kept within the patience of StashFlow's player.
//
// Its player gives up on a request that has had no byte for 5 s (`network-timeout` in its media_kit
// fork, `real.dart`), and does not ask again. Ether holds a Play that must be searched for first up
// to 18 s without one (`DefaultKindPreparingWait`, `internal/plugins/adapters/kindresolver_wait.go`
// at v0.4.2). A redirect gives the player a fresh 5 s, so the stream route answers it with redirects
// to its own address while the search goes on, and hands the Play to Ether once there is a Release to
// open (seen in StashFlow 1.49.1 on Android, 2027-01-01).
//
// Ether starts the prepare job for its own open alone, so each redirect makes the job's next search
// itself (`prepareCall`, `brief`), but for a request that queued in Ether (`QUEUED_MS`): that one is sent round with none. Ether's open then starts the job, which carries the same run on
// (`PackRun.unclaimed`): it ends as if it had done it all.

import { isLocalSceneId } from "../catalogue/scene-id.ts";
import type { Host, KindItemInput } from "../host.ts";
import { localFileSources } from "../local/sources.ts";
import { prepareCall } from "./prepare.ts";
import { fromHint, searchIsDue } from "./resolve.ts";
import { ReleaseStore } from "./store.ts";

/** ffmpeg follows 8 redirects (`MAX_REDIRECTS`, `libavformat/http.c`): one to spare. */
const REDIRECTS = 7;
/** A Hint provider's answer that took longer than this leaves the searches to the next redirect. */
const HINT_QUICK_MS = 500;
/** A request that waited longer than this for its turn in Ether is sent round at once: a search on top (`BRIEF_SEARCH_MS`) would pass the player's 5 s. */
const QUEUED_MS = 1200;
/** So many times at most in one Play: the redirects left are for the search. */
const SENT_ROUND_AT_ONCE = 3;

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
 * Do a part of the search, and answer the `wait` to send the player back with; null when Ether is to
 * answer, as there is something to open or no more to do here. `waited` is the one the player came
 * with: how many redirects it has had, and a `q` for each that was sent at once; `queued`, how long this request waited before the plugin had it (`queuedMs`). Never throws: Ether then answers, as it would have.
 */
export async function waitForSearch(host: Host, item: KindItemInput, waited = "0", queued = 0, now = Date.now(), clock: () => number = Date.now): Promise<string | null> {
  try {
    const [, count, atOnce = ""] = /^(\d)(q*)$/.exec(waited) ?? [];
    const redirects = Number(count);
    if (!(redirects < REDIRECTS) || !(await mustSearch(host, item.id, now))) return null;
    const next = `${redirects + 1}${atOnce}`;
    if (queued > QUEUED_MS && atOnce.length < SENT_ROUND_AT_ONCE) return `${next}q`;
    if (redirects === atOnce.length) {
      // No search made yet: the Hint providers first, as for any Play.
      const startedAt = clock();
      if (await fromHint(host, item, await new ReleaseStore(host).get(item.id), now, false)) return next;
      if (clock() - startedAt > HINT_QUICK_MS) return next;
    }
    const { leftToJob, done } = await prepareCall(host, { item }, now, clock, false, true);
    return leftToJob || done ? null : next;
  } catch {
    return null;
  }
}
