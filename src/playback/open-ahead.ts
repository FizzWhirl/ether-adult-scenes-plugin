// What a Play is handed first, opened by the prepare job ahead of it.
//
// A cached torrent is added to the debrid account and its link fetched when it is opened (1 to 3.3 s with TorBox), and an NZB is
// fetched from its indexer (1.2 to 2.6 s); reading the file comes after. Measured on 2027-01-01, a first open took up to 5 s, and
// StashFlow's player gives up after 5 (`search-wait.ts`). Ether keeps both, so a Play after the job has only the file to read.
//
// Only for a player that waits and gives up within seconds (`hastilyWaitedFor`): the torrent is added for a Play under way, as the Play itself
// would add it. From a job Ether reads no torrent that is not in the account (`core.ErrForegroundOnly`, v0.4.2), so it is added
// first (`debrid_acquire`, which needs `permissions.sources: "acquire"`); then its running time is checked as well (`length-check.ts`),
// and one of the wrong length gives way to the next before the player is handed anything. Whatever Ether refuses is left to the Play.

import type { Host, KindItemInput } from "../host.ts";
import { lengthFor } from "./agreed-length.ts";
import { awayCap } from "./away.ts";
import { checkLength, probeOf } from "./length-check.ts";
import { isUsenet, playsNow } from "./readiness.ts";
import { handOrder } from "./resolve.ts";
import { debridTorrent, releaseKey, type Candidate } from "./search.ts";
import { ReleaseStore, type SceneReleases } from "./store.ts";

/** A Release opened this long ago is opened ahead again: Ether's link may be gone. */
const OPENED_MS = 12 * 60 * 60 * 1000;
/** So many are opened in one call, each after the one before it turned out the wrong length. */
const MOST_OPENED = 3;

/** What a Play that names no version is handed first: away from home, one at or below the Owner's limit (`away.ts`). */
const handedFirst = async (host: Host, id: string, record: SceneReleases, now: number): Promise<Candidate | undefined> =>
  handOrder(record, now, await awayCap(host, id, now).catch(() => 0))[0]?.release;

/** What a Play is handed first has not been opened lately, and opening it may take longer than some players wait. */
export async function opensSlowly(host: Host, id: string, record: SceneReleases, now: number): Promise<boolean> {
  const first = await handedFirst(host, id, record, now);
  if (!first || !playsNow(first)) return false;
  const opened = record.opened?.key === releaseKey(first) ? record.opened.at : 0;
  // A check of an NZB fetches it (`usenet_check`).
  return now - Math.max(opened, record.servedAt ?? 0, first.usenetCheckedAt ?? 0) >= OPENED_MS;
}

/** Opens what a Play would be handed first, unless it was lately. Never throws. */
export async function openFirst(host: Host, item: KindItemInput, now: number): Promise<void> {
  const store = new ReleaseStore(host);
  for (let n = 0; n < MOST_OPENED; n++) {
    const record = await store.get(item.id).catch(() => null);
    if (!record || !(await opensSlowly(host, item.id, record, now))) return;
    const first = (await handedFirst(host, item.id, record, now))!;
    await open(host, item, record, first, now);
    await store.update(item.id, (latest) => ({ ...latest, opened: { key: releaseKey(first), at: now } })).catch(() => undefined);
  }
}

async function open(host: Host, item: KindItemInput, record: SceneReleases, first: Candidate, now: number): Promise<void> {
  try {
    if (isUsenet(first)) {
      await host.sources?.resolve({ kind: "release_files", candidate: first, skipProbe: true });
    } else if (debridTorrent(first)) {
      await Promise.resolve(host.sources?.resolve({ kind: "debrid_acquire", candidate: first })).catch(() => undefined);
      if (host.media?.probe) await (lengthFor(item, record) ? checkLength(host, item, now) : probeOf(host, first));
    }
  } catch {
    // The Play opens it itself.
  }
}
