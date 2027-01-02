// The item fields that mark Scenes with Local files and Local Scenes (`scenes.ts` explains them), apart from the
// Local library's writes so that ThePornDB's keep (`theporndb/keep.ts`) and the Merge mark an item
// without the scan's imports.

import type { KindItemInput } from "../host.ts";

/** "yes" on a Scene with at least one Local file (Available, and the console's filter). */
export const LOCAL_FILE_FIELD = "localFile";
/** "yes" on a Local Scene: the Unmatched Group, and the console's filter. */
export const LOCAL_SCENE_FIELD = "localScene";
/** The details of a Local Scene that are Guessed (`details.ts`). */
export const GUESSED_FIELD = "guessed";

/** "yes" on a Scene whose last search found nothing that plays: StashFlow's Tag **Unavailable** (`stash/unavailable-tag.ts`), and the console's filter. */
export const UNAVAILABLE_FIELD = "unavailable";

const withoutUnavailable = ({ [UNAVAILABLE_FIELD]: _, ...fields }: Record<string, unknown> = {}) => fields;

/** The item with its Local-file marks: Available, "has a Local file", and listed. */
export function withLocalFile({ hidden: _, ...item }: KindItemInput): KindItemInput {
  return { ...item, fields: { ...withoutUnavailable(item.fields), availability: "yes", [LOCAL_FILE_FIELD]: "yes" } };
}

/** Whether the item is hidden from every list (`hiddenFromLists`). */
export const isHiddenFromLists = (item: { fields?: Record<string, unknown> }): boolean => item.fields?.[LOCAL_FILE_FIELD] === "no";

/**
 * The item kept, with its id and Ether's state of it, but hidden from every list: `hidden` for
 * Ether's own library (v0.4.2), and for StashFlow's lists, which Ether still hands it to, not
 * Available and `localFile` "no", which every list leaves out
 * (`stash/rows-listed.ts`).
 */
export function hiddenFromLists(item: KindItemInput): KindItemInput {
  return { ...item, hidden: true, fields: { ...withoutUnavailable(item.fields), availability: "no", [LOCAL_FILE_FIELD]: "no" } };
}
