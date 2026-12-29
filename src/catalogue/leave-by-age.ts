// A Scene whose source's answer, or whose Performer's pairing, shows only now that the plugin leaves it out for a
// Performer's age or a Tag (`adults-only.ts`): out of Ether, whatever held it there, and out of every list, as its row in the
// index says so from now on.
//
// **What a source says of an age, or by a Tag, is noted as its answer comes** (`hearsAges`), whatever becomes of the Scene after (Merged into
// StashDB's, a creator's own, of a kind that is not kept, Matched to nothing), as the same title is another source's too. A Scene comes in by:
// - **a stash-box's client** (`stashdb/client.ts`, `asAnswered`), every answer with whole Scenes;
// - **ThePornDB's REST** (`theporndb/source.ts`, `scenesAnswered`), every answer but the pages of the walk of its sites;
// - **ThePornDB's GraphQL**, which has some of the birth dates (`scenesFromGraph`, and `putChanged` for those that changed);
// - **a walk into the Scene index**, which puts a row for each it reads: a stash-box's rows, and ThePornDB's pages, whose Scenes that get none are noted here (`indexThePornDBScenes`).
//
// A caller whose Scenes say more by then, as a Performer was paired with StashDB's, calls `leaveByAge` itself.

import { isBackgroundWork } from "../call-kind.ts";
import type { Host } from "../host.ts";
import type { StashScene } from "../stashdb/client.ts";
import { noteMinors } from "../theporndb/minors.ts";
import { leftOutByAge } from "./adults-only.ts";
import { heldSceneIds } from "./held-item.ts";
import { indexLeftOut } from "./index-writes.ts";
import { deleteScenes } from "./scene-writes.ts";

/** Takes those of these Scenes that are left out by age out of Ether and out of every list; the others are left as they are. */
export async function leaveByAge(host: Host, scenes: StashScene[]): Promise<void> {
  const barred = scenes.filter(leftOutByAge);
  if (barred.length === 0) return;
  await noteMinors(host, barred);
  const held = await heldSceneIds(host, barred.map((s) => s.id));
  if (held.size > 0) await deleteScenes(host, [...held]);
  await indexLeftOut(host, barred);
}

/** What a source's client tells of the Scenes it answers. Background work throws when it cannot be noted; a Viewer's request goes on, and the next answer notes it. */
export const hearsAges = (host: Host) => (scenes: StashScene[]): Promise<void> =>
  isBackgroundWork(host) ? leaveByAge(host, scenes) : leaveByAge(host, scenes).catch(() => undefined);
