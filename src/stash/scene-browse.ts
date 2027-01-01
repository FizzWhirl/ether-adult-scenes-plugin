// Scenes read from Ether by id, through the Viewer's own request (`kinds.browse`), so a Rule hides
// what it hides. Which Scenes a list has is the Scene index's to say (`index-list.ts`). A Scene the
// plugin leaves out for a Performer's age is not there, though Ether may hold it until it is removed.

import { heldInEther } from "../catalogue/held-counts.ts";
import { withoutLeftOut } from "../catalogue/index-held.ts";
import { KIND } from "../catalogue/kind.ts";
import type { Host, KindItemInput } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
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
    for (const item of got.items) byId.set(item.id, item);
  }
  // The list of a scroll was cut before: a Scene left out since is still named by it.
  return withoutLeftOut(host, ids.flatMap((id) => byId.get(id) ?? []));
}

/** Whether this instance saw lately that Ether holds a Scene that is not Available. */
const unavailableHeld = instanceMemory(() => ({ until: 0 }));
const SEEN_MS = 3_600_000;
const unavailableAlone = { excludeFacets: { availability: ["yes"] }, limit: 1, total: "none" as const };

/**
 * Whether the Viewer sees every Scene Ether holds, so that no Rule hides any of them: Ether tells a plugin nothing of a Rule. One that
 * would hide the first Scene of its kind shows with that Scene's write, by Background work or as somebody opens it; but where all that Ether holds
 * is Available, as no Scene it does not hold is, the answer is no, for the Rule that shows Available Scenes alone. Never throws.
 */
export async function seesEveryScene(host: Host): Promise<boolean> {
  try {
    // No total at all: Ether's content safety went through the items (`KindBrowse`, `internal/app/plugin_kinds.go`, v0.4.2).
    const { total } = await host.kinds!.browse!(KIND, { limit: 1, total: "exact" });
    if (total === undefined || total === 0 || total !== (await heldInEther(host))) return false;
    const seen = unavailableHeld(host);
    if (Date.now() < seen.until) return true;
    if ((await host.kinds!.browse!(KIND, unavailableAlone)).items.length === 0) return false;
    seen.until = Date.now() + SEEN_MS;
    return true;
  } catch {
    return false;
  }
}

/** One Scene by its id (StashDB's, or a Local Scene's: `scene-id.ts`), if the Viewer may see it. */
export const findScene = async (host: Host, id: string): Promise<Item | null> => (await heldScenes(host, [id]))[0] ?? null;
