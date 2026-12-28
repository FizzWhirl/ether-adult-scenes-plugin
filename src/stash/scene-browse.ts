// Scenes read from Ether by id, through the Viewer's own request (`kinds.browse`), so a Rule hides
// what it hides. Which Scenes a list has is the Scene index's to say (`index-list.ts`). A Scene the
// plugin leaves out for a Performer's age is not there, though Ether may hold it until it is removed.

import { itemLeftOutByAge } from "../catalogue/adults-only.ts";
import { withoutLeftOut } from "../catalogue/index-held.ts";
import { KIND } from "../catalogue/kind.ts";
import type { Host, KindItemInput } from "../host.ts";
import { inGroups } from "../http-many.ts";

export type Item = KindItemInput & { unavailable?: unknown };

/** Ether's bound on facet values in one browse (`MaxBrowseFacetValues`, `pluginitems/limits.go`); past it the browse fails. */
const MAX_FACET_VALUES = 256;

/** Those of these Scenes the Viewer can see now, in the order given. */
export async function heldScenes(host: Host, ids: string[]): Promise<Item[]> {
  const browse = host.kinds?.browse;
  // Ether refuses `kinds.browse` outside a Viewer's request (in a job).
  if (!browse) throw new Error("kinds.browse is unavailable here: only a Viewer's request may browse");
  const byId = new Map<string, Item>();
  for (const part of inGroups(ids, MAX_FACET_VALUES)) {
    const got = await browse.call(host.kinds, KIND, { facets: { stashId: part }, limit: part.length, total: "none" });
    for (const item of got.items) if (!itemLeftOutByAge(item)) byId.set(item.id, item);
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** One Scene by its id (StashDB's, or a Local Scene's: `scene-id.ts`), if the Viewer may see it. */
export const findScene = async (host: Host, id: string): Promise<Item | null> => (await withoutLeftOut(host, await heldScenes(host, [id])))[0] ?? null;
