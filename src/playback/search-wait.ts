// StashFlow's player, kept waiting until there is a video to give it: while a Scene is searched for, its Usenet Releases are
// checked, and what it is handed first is opened ahead (`open-ahead.ts`, `playWouldWait`).
//
// Its player (mpv) gives up on a request that has had no byte for 5 s (`network-timeout` in its media_kit
// fork, `real.dart`), and does not ask again. Ether holds a Play that must be searched for first up
// to 18 s without one (`DefaultKindPreparingWait`, `internal/plugins/adapters/kindresolver_wait.go`
// at v0.4.2), and a search can take longer.
//
// So the player is answered with a playlist, whose addresses it opens in turn, each with a fresh 5 s:
//
// 1. one that only waits, `HOLDS` times over: an Ether ticket that holds `HOLD_S` at most while the Scene is searched for (`StreamWaitPolicy`), takes none of
//    the plugin's places, and never opens anything (`WAITING_SOURCE`, `resolve.ts`). It also starts the prepare job, as any Play does;
// 2. this one again: another such playlist while the search goes on, then the video.
//
// The player goes on to the next when one fails, however often, and a ticket may be used again (seen in StashFlow 1.49.1 on Android,
// 2027-01-01). The video is always the last address: one left after it would be opened at its end.

import { isLocalSceneId } from "../catalogue/scene-id.ts";
import type { Host, KindItemInput } from "../host.ts";
import type { Response } from "../http.ts";
import { PLUGIN_ID } from "../plugin-id.ts";
import { localFileSources } from "../local/sources.ts";
import { playWouldWait, searchIsDue, WAITING_SOURCE } from "./resolve.ts";
import { ReleaseStore } from "./store.ts";

/** How long one address is held: with the way there and back, under the player's 5 s. */
const HOLD_S = 3;
/** So many times in a row: the next playlist takes one of the plugin's places, and the lists of the page just opened have them all at first. */
const HOLDS = 4;
/** So many playlists at most in one Play, some twenty minutes: then Ether answers, whatever it says. */
const MOST_ROUNDS = 100;
/** Ether's own path under the plugin's address (`.ether-media`, `internal/plugins/frontendadapter/tickets.go` at v0.4.2). */
const TICKETS = "/.ether-media/";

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
 * The playlist that keeps StashFlow's player waiting for this Scene; null when Ether is to answer, as there is something to open or
 * nothing to wait for. `again` is the path of its second address under the plugin's own, for the round after `rounds`. Never throws: Ether then answers.
 */
export async function keptWaiting(host: Host, item: KindItemInput, rounds: number, again: (rounds: number) => string, now = Date.now()): Promise<Response | null> {
  try {
    if (!(rounds < MOST_ROUNDS) || !(await playWouldWait(host, item, now))) return null;
    const { url } = await host.frontend.streamURL(`pk:${PLUGIN_ID}:scene:${item.id}`, { source: WAITING_SOURCE, absolute: true, wait: { maxSeconds: HOLD_S } });
    // A player takes an address without a host for a file of its own.
    const at = url.indexOf(TICKETS);
    if (at < 0 || !/^https?:\/\//.test(url)) return null;
    return {
      status: 200,
      headers: { "Content-Type": "audio/x-mpegurl", "Cache-Control": "no-store" },
      body: `#EXTM3U\n${`${url}\n`.repeat(HOLDS)}${url.slice(0, at)}${again(rounds + 1)}\n`,
    };
  } catch {
    return null;
  }
}
