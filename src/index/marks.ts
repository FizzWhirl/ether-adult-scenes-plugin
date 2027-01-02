// The marks of a row: what the index has of a Scene that no source says, but the plugin's own stores do.
// Each is a field of the Scene's item too, but for `held`, the index's own: "yes" while Ether holds an
// item of it. A part keeps them apart from the rest of a row, as they alone change without a new row.

import { availabilityFields, type Availability } from "../catalogue/item.ts";
import type { KindItemInput } from "../host.ts";
import { GUESSED_FIELD, LOCAL_FILE_FIELD, LOCAL_SCENE_FIELD, UNAVAILABLE_FIELD } from "../local/file-marks.ts";

type Marks = Record<string, unknown>;

const OF_ITEMS = ["availability", UNAVAILABLE_FIELD, LOCAL_FILE_FIELD, LOCAL_SCENE_FIELD, GUESSED_FIELD] as const;
export const MARKS: readonly string[] = [...OF_ITEMS, "held"];

/** The mark of a Scene held in Ether, and the facet that asks for it. */
export const HELD = { held: "yes" };
export const HELD_ONLY = { held: ["yes"] };

/** Either says that a Scene can be played: a ThePornDB one is then listed beside its StashDB twin all the same (`twins.ts`). */
export const PLAYABLE: Readonly<Record<string, string>> = { availability: "yes", [LOCAL_FILE_FIELD]: "yes" };

/** The marks of a Scene Ether holds this item of. */
export const marksOf = (item: KindItemInput): Marks => ({ ...HELD, ...Object.fromEntries(OF_ITEMS.flatMap((key) => (item.fields?.[key] === undefined ? [] : [[key, item.fields[key]]]))) });

/** The marks of a source's Scene, by what the plugin's stores have of it. */
export const marksFrom = (has: { held?: boolean; available?: Availability | undefined; localFile?: boolean }): Marks => ({ ...(has.held ? HELD : {}), ...(has.localFile ? PLAYABLE : availabilityFields(has.available ?? "no")) });
