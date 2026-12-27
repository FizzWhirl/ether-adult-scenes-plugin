// The answer to an app that asks for a Scene's file, whichever app it is.
//
// Ether serves the bytes at the app's own address itself (`media`): it checks the Scene is this
// plugin's and the Viewer may see it (404 otherwise), and every Range request re-authenticates, so a long
// Scene seeks after the 2-minute life of a ticket.

import type { Host } from "../host.ts";
import type { Response } from "../http.ts";
import { PLUGIN_ID } from "../plugin-id.ts";
import { noteLookedUp } from "../rolling-window/seen.ts";
import { findScene, type Item } from "../stash/scene-browse.ts";
import { askForReleases, wouldAsk } from "./asked.ts";
import { isAway, noteAway } from "./away.ts";
import { isVrSource } from "./vr-play.ts";

interface PlayAsk {
  /** The address the app used (`originHeader`). */
  origin: string | null;
  /** The version to open alone (`choice.ts`), or a VR player's Play (`vr-play.ts`); absent, the Scene's best with the others to fall back on. */
  source?: string | undefined;
  /** False: the app only gets ready for the next Scene. */
  opening?: boolean;
  /** The Scene, or null when the Viewer may not see it, where the caller has it already. */
  lookUp?: () => Promise<Item | null>;
}

export async function playReply(host: Host, id: string, { origin, source, opening = true, lookUp = () => findScene(host, id) }: PlayAsk): Promise<Response> {
  // Opened: the Scene's lookup record restarts its Rolling window (`rolling-window/seen.ts`).
  if (opening) await noteLookedUp(host, [id]);
  // The Scene is looked up only for what needs it, as every Range request comes here.
  // One browse at most: a look-up that failed rejects for each use, `noteAway` telling it from
  // a Scene not listed.
  let looked: Promise<Item | null> | undefined;
  const visibleScene = () => (looked ??= lookUp());
  // Playing a Scene with a Local file has its Releases searched in the background (`asked.ts`).
  if (await wouldAsk(host, id)) {
    const item = await visibleScene().catch(() => null);
    if (item) await askForReleases(host, item);
  }
  // Asked for from away (a Tailscale or public address): `resolve` puts lower resolutions first (`away.ts`).
  // Noted only for a Scene this Viewer can see: Ether's own check comes after this reply.
  if ((source === undefined || isVrSource(source)) && isAway(origin)) await noteAway(host, id, async () => (await visibleScene()) !== null);
  return { status: 200, body: "", media: { itemRef: `pk:${PLUGIN_ID}:scene:${id}`, ...(source === undefined ? {} : { source }) } };
}
