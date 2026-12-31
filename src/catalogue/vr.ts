// What a VR Scene is: one carrying any of StashDB's VR Tags or JAVStash's, or a Local Scene whose file's name has a mark that players go by
// (`vr-marks.ts`), as no Tag says so of a file that matched nothing. Ether leaves a Release it reads as 3D out of an automatic
// Play unless the resolve reply allows it (`allowStereo`, `playback/resolve.ts`), and the VR lists have no other Scenes.
//
// The Tags, confirmed by the Owner on 2026-12-06 after a count of live's Catalogue (995,987 Scenes):
// Virtual Reality is on 37,584 Scenes; the others add 1,913 more, nearly all from VR Studios. Share
// of each Tag's Scenes also tagged Virtual Reality: 180° 95%, 190° 96%, 200° 97%, 220° 86%,
// 360° 81%, Fisheye 96%, 3D Available 90% (the rest mostly a Studio's 3D versions, which Ether
// reads as 3D too), Augmented Reality 93%. Not VR: Reality Porn (0.1%), Virtual Sex (0.4%),
// Virtual Date, Side-by-Side (a position), Spatial Audio (sound). No Studio or title words.
//
// JAVStash has one, VR専用 (VR only): on 245 of 5,000 titles sampled 2026-12-28, 243 of them with VR in the title too. Of 183 on live with VR in
// their title, Studio or a Tag (2026-12-29) each has that one or Virtual Reality.

import type { Host, KindItemInput } from "../host.ts";
import { ownTags } from "../javstash/names.ts";
import { LocalFileStore } from "../local/store.ts";
import { isLocalSceneId } from "./scene-id.ts";
import { hasPlayersMark } from "./vr-marks.ts";

/** The setting that leaves VR Scenes to VR players: no other app lists them (`stash/rows-listed.ts`). */
const VR_ONLY_SETTING = "vrOnly";
/** On as installed. */
export const isVrLeftOut = (settings: Record<string, unknown> | null): boolean => settings?.[VR_ONLY_SETTING] !== false;

export const VR_TAGS: ReadonlySet<string> = new Set(["Virtual Reality", "180°", "190°", "200°", "220°", "360°", "Fisheye", "3D Available", "Augmented Reality", "VR専用"]);

/** Whether a Scene item's Tags, its own source's whichever are shown, alone make it a VR Scene. */
export const hasVrTag = (item: Pick<KindItemInput, "fields" | "hints">): boolean => ownTags(item).some((t) => VR_TAGS.has(t));

/** Whether a Scene is a VR Scene. */
export async function isVrScene(host: Host, item: KindItemInput): Promise<boolean> {
  if (hasVrTag(item)) return true;
  if (!isLocalSceneId(item.id)) return false;
  return (await new LocalFileStore(host.kv).forScene(item.id).catch(() => [])).some((r) => hasPlayersMark(r.path));
}

/** More in one house have most likely been given Tags, and every list asks for these by id. */
const MOST_MARKED = 256;

/** The Local Scenes that are VR Scenes by their files' names, for the lists: the Scene index knows Tags and no file's name. `most`: of those, for a list that leaves them out all. */
export const markedScenes = async (host: Host, until = Infinity, most = MOST_MARKED): Promise<string[]> => (await new LocalFileStore(host.kv).markedScenes(until)).slice(0, most);
