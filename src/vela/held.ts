// The Scenes Ether holds, read for its own apps (Vela), whose calls name no Viewer.

import { heldSceneItem } from "../catalogue/held-item.ts";
import { withoutLeftOut } from "../catalogue/index-held.ts";
import type { Host, KindBrowseQuery, KindItemInput, KindsService } from "../host.ts";
import { sameInstance } from "../instance-memory.ts";

/** These Scenes as Ether holds them, in order; one it does not hold is left out, and one the plugin leaves out for a Performer's age. */
export async function heldItems(host: Host, ids: string[]): Promise<KindItemInput[]> {
  const out: KindItemInput[] = [];
  for (const id of ids) {
    const item = await heldSceneItem(host, id);
    if (item) out.push(item);
  }
  return withoutLeftOut(host, out);
}

/**
 * The host with `kinds.browse`, which Ether answers for a Viewer's request to the Stash server alone,
 * reading Scenes by id with no Viewer's Rules: Ether applies those itself to what an answer names.
 */
export function readingWithoutViewer(host: Host): Host {
  const kinds = Object.assign(Object.create(host.kinds!) as KindsService, {
    browse: async (_kind: string, { facets }: KindBrowseQuery) => ({ items: await heldItems(host, facets?.stashId ?? []) }),
  });
  sameInstance(kinds, host.kinds!);
  const view = Object.create(host) as Host;
  Object.defineProperty(view, "kinds", { value: kinds });
  return view;
}
