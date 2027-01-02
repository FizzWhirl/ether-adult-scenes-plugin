// The Tag **Unavailable**, which is the plugin's and no source's: the Scenes whose last search found nothing that plays, until one finds a
// Release. A Scene never searched for is not one of them. StashFlow shows a Scene's Tags, and filters by any, so this needs nothing of it.
//
// It is not among the Tags of the item: its `unavailable` says it. Its id is its name, as that of a Tag no source has (`tag-ids.ts`).

import type { KindItemInput } from "../host.ts";
import { UNAVAILABLE_FIELD } from "../local/file-marks.ts";

export const UNAVAILABLE = "Unavailable";
/** The facet that asks for its Scenes. */
export const UNAVAILABLE_FACET = { field: UNAVAILABLE_FIELD, values: ["yes"] };

export const isUnavailable = (item: KindItemInput): boolean => item.fields?.[UNAVAILABLE_FIELD] === "yes";

/** Whether a search of the Tags means it: the beginning of its name. */
export const meansUnavailable = (q: string | null | undefined): boolean => !!q?.trim() && UNAVAILABLE.toLowerCase().startsWith(q.trim().toLowerCase());
