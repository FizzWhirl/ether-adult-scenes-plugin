// The lists of JAVStash's own that an app's list is of, by the Studio, the Performers or the Tags it was asked with: a page of it may be asked for as a
// stretch of one (`javstash/stretch.ts`). Each may have more than the app's list: which Scenes a page has is the Scene index's to say.

import { sourceOfId } from "../catalogue/scene-id.ts";
import type { KindBrowseQuery, KvService } from "../host.ts";
import type { ListOf } from "../javstash/stretch.ts";
import { studioTwins } from "../theporndb/stashdb-lists.ts";
import { idsOf } from "./criteria.ts";

/** Performers of one list, at most: a list of all a Viewer's Favourites was not measured. */
const MOST_PERFORMERS = 10;
const isTheirs = (id: string): boolean => sourceOfId(id) === "javstash";

/** `query`: the list as the index is asked it, which has the ids of a Performer on every source, and the names of a Studio and a Tag. */
export async function javStashLists(kv: Pick<KvService, "get">, criteria: Record<string, unknown>, query: KindBrowseQuery): Promise<ListOf[]> {
  const out: ListOf[] = [];
  /** The ids asked, any of them. */
  const anyOf = (key: string): string[] => {
    const ids = idsOf(criteria[key]);
    const { modifier = "INCLUDES" } = (criteria[key] ?? {}) as { modifier?: string };
    return modifier === "INCLUDES" || (modifier === "INCLUDES_ALL" && ids.length === 1) ? ids : [];
  };
  const people = (query.facets?.performerIds ?? []).filter(isTheirs);
  if (people.length > 0 && people.length <= MOST_PERFORMERS) out.push({ filter: { by: "performers", ids: people }, rows: { facets: { performerIds: people } } });
  const [studio, another] = anyOf("studios");
  const ofStudio = query.anyOf?.find((group) => group.some(({ field }) => field === "network"));
  const names = query.facets?.studio;
  if (studio && !another && (ofStudio || names)) {
    // JAVStash takes one, and gives the Scenes of its child Studios too, as the index is asked for them.
    const [theirs, more] = isTheirs(studio) ? [studio] : (await studioTwins(kv, [studio])).filter(isTheirs);
    if (theirs && !more) out.push({ filter: { by: "parentStudio", id: theirs }, rows: ofStudio ? { anyOf: [ofStudio] } : { facets: { studio: names! } } });
  }
  // A Tag is known on another source by its name alone, and JAVStash's id of it is not kept.
  const tags = anyOf("tags");
  const tagNames = query.facets?.tags ?? query.allFacets?.tags;
  if (tags.length > 0 && tags.every(isTheirs) && tagNames) out.push({ filter: { by: "tags", ids: tags }, rows: { facets: { tags: tagNames } } });
  return out;
}
