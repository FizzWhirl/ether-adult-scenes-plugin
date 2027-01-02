// The plugin's own Tags, which no source has: **Unavailable**, and those that say a Scene's type (`catalogue/type-tags.ts`). Whatever shows a Scene's Tags
// and filters by any, as StashFlow does, needs nothing else for them. A list of Tags begins with those a Scene is listed for (`findRows`, `directory.ts`).
// The id of each is its name, as that of a Tag no source has (`tag-ids.ts`).
//
// **Unavailable** has the Scenes whose last search found nothing that plays, until one finds a Release. A Scene never searched for is not one of them. It is
// not among the Tags of the item: its `unavailable` says it.

import type { BrowseFacetAlt, KindItemInput } from "../host.ts";
import { typeTagsOf } from "../catalogue/scene-types.ts";
import { JAV_TAG, MOVIE_TAG, VR_TAG } from "../catalogue/type-tags.ts";
import { UNAVAILABLE_FIELD } from "../local/file-marks.ts";

export const UNAVAILABLE = "Unavailable";
/** The facet that asks for its Scenes. */
export const UNAVAILABLE_FACET = { field: UNAVAILABLE_FIELD, values: ["yes"] };

export const isUnavailable = (item: KindItemInput): boolean => item.fields?.[UNAVAILABLE_FIELD] === "yes";

/** What each is, for its page, in the order a list has them. */
const ABOUT: Record<string, string> = {
  [JAV_TAG]: "JAV titles, from any of your Catalogue sources.",
  [MOVIE_TAG]: "Movies, from ThePornDB.",
  [VR_TAG]: "Scenes made for a VR headset.",
  [UNAVAILABLE]: "Nothing that plays was found when these Scenes were last searched for. Playing one searches again.",
};
export const aboutOwnTag = (name: string): string => ABOUT[name]!;

export const OWN_TAGS: readonly string[] = Object.keys(ABOUT);
export const isOwnTag = (name: string): boolean => OWN_TAGS.includes(name);

/** Those a Scene has. */
export const ownTagsOf = (item: KindItemInput): string[] => [...(isUnavailable(item) ? [UNAVAILABLE] : []), ...typeTagsOf(item)];

/** Those a search of the Tags means, by the beginning of any word of a name; all of them for no search. */
export function ownTagsMeant(q: string | null | undefined): string[] {
  const sought = q?.trim().toLowerCase() ?? "";
  return OWN_TAGS.filter((name) => [name, ...name.split(" ")].some((part) => part.toLowerCase().startsWith(sought)));
}

/** What asks for the Scenes of one. */
export const facetOf = (name: string): BrowseFacetAlt => (name === UNAVAILABLE ? UNAVAILABLE_FACET : { field: "tags", values: [name] });
