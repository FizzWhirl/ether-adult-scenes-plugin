// A Scene whose source's answer, or whose Performer's pairing, shows only now that the plugin leaves it out for a
// Performer's age (`adults-only.ts`): out of Ether, whatever held it there, and out of every list, as its row in the
// index says so from now on. Whoever fetches a Scene the index listed calls this, or it would stay counted there,
// be shown nowhere, and be asked for again at every look.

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
