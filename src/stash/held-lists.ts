// JAVStash's Performers, Studios and Tags while it is the only source with a key and is asked nothing: it rejected the key
// (`javstash/rejected-key.ts`), or its card is off (docs/javstash/spec.md, "Performers, Studios and Tags"). They are then those of the
// Scenes Ether holds, as the lists of Scenes are: who they are and their order from the Scene index (`scene-orders.ts`), and their names from
// what is kept (`known-names.ts`). Nothing else is known of them, so a filter by it finds none, and Performers are in order of their Scenes
// whatever the sort. A Performer is found by the name JAVStash lists or their Latin one: Ether's Scenes keep no other alias of theirs.

import { KIND, type NameKind } from "../catalogue/kind.ts";
import type { Host } from "../host.ts";
import { namesShown, type Person, rowNamedIn } from "../javstash/names.ts";
import type { DirectoryQuery, StashDB, StashPerformer, StashStudio, StashTag } from "../stashdb/client.ts";
import type { IndexCounts } from "./index-counts.ts";
import { javStashIdsNamed, keptLatin, keptNames, noteNames } from "./known-names.ts";
import { type ListPage, rowsFrom } from "./list-places.ts";
import { sceneOrder } from "./scene-orders.ts";
import type { FindFilter } from "./scenes.ts";
import { KEPT_AT } from "./theporndb-directory.ts";

/** A Performer, Studio or Tag of which only the id and name are known. */
const performerOf = (id: string, name: string): StashPerformer => ({
  id, name, created: KEPT_AT, updated: KEPT_AT, disambiguation: null, aliases: [], gender: null, urls: [], birth_date: null, death_date: null,
  ethnicity: null, country: null, eye_color: null, hair_color: null, height: null, cup_size: null, band_size: null, waist_size: null, hip_size: null,
  breast_type: null, tattoos: null, piercings: null, images: [], scene_count: 0,
});
export const studioOf = (id: string, name: string): StashStudio => ({ id, name, created: KEPT_AT, updated: KEPT_AT, aliases: [], urls: [], images: [], parent: null, performers: { count: 0 } });
export const tagOf = (id: string, name: string, description: string | null = null): StashTag => ({ id, name, description, created: KEPT_AT, updated: KEPT_AT, aliases: [] });
/** The same by the names kept, as the Owner chose to have them shown. */
export async function performerKept(host: Host, id: string, name: string): Promise<StashPerformer> {
  const { latin } = keptLatin(host, id);
  return rowNamedIn({ ...performerOf(id, name), ...(latin ? { latin, aliases: [latin] } : {}) }, await namesShown(host));
}
export const NAMED = { performer: performerOf, studio: studioOf, tag: (id: string, name: string) => tagOf(id, name) };

const present = <T>(list: (T | null | undefined)[]): T[] => list.flatMap((x) => x ?? []);
const notAsked = () => Promise.reject(new Error("JAVStash is asked nothing now"));

/** JAVStash's client as far as what is held answers for it: rows by id or name. */
export function heldJavStash(host: Host): StashDB {
  const byId = async <K extends NameKind>(kind: K, ids: string[]) => {
    const names = await keptNames(host, kind, ids);
    if (kind === "performer") return (await Promise.all(ids.map((id) => (names.has(id) ? performerKept(host, id, names.get(id)!) : null)))) as (ReturnType<(typeof NAMED)[K]> | null)[];
    return ids.map((id) => (names.has(id) ? (NAMED[kind](id, names.get(id)!) as ReturnType<(typeof NAMED)[K]>) : null));
  };
  const byName = async <K extends "studio" | "tag">(kind: K, names: string[]) => {
    const ids = await javStashIdsNamed(host, kind);
    return names.map((name) => (ids.has(name) ? (NAMED[kind](ids.get(name)!, name) as ReturnType<(typeof NAMED)[K]>) : null));
  };
  const rows: Partial<StashDB> = {
    performers: notAsked, studios: notAsked, tags: notAsked,
    performersListed: (ids) => byId("performer", ids),
    studiosNamed: (names) => byName("studio", names),
    tagsNamed: (names) => byName("tag", names),
    performer: async (id) => (await byId("performer", [id]))[0]!,
    studio: async (id) => (await byId("studio", [id]))[0]!,
    tag: async (id) => (await byId("tag", [id]))[0]!,
  };
  return rows as StashDB;
}

/** Scenes with the words of a name that are looked through for it. */
const MOST_NAMED = 100;

/** The Performers one of whose two names has these words, of the Scenes held. */
async function performersNamed(host: Host, { view, ask }: IndexCounts, words: string): Promise<string[]> {
  const { ids } = await view.page({ ...ask, query: { query: words }, offset: 0, limit: MOST_NAMED });
  if (ids.length === 0) return [];
  const held = await host.kinds!.browse!(KIND, { facets: { stashId: ids }, limit: MOST_NAMED, total: "none" });
  const people = held.items.flatMap((item) => (item.hints as { stash?: { performers?: Person[] } } | undefined)?.stash?.performers ?? []);
  const found = new Map(people.filter(({ name, latin }) => [name, latin ?? ""].some((n) => n.toLowerCase().includes(words.toLowerCase()))).map((p) => [p.id, p]));
  await noteNames(host, "performer", found.values());
  return [...found.keys()];
}

interface HeldList<T> {
  filter: FindFilter;
  /** The page and what is searched for, as JAVStash would be asked. */
  asked: DirectoryQuery;
  indexed: IndexCounts;
  /** The rows of these ids of Performers, or names of Studios or Tags. */
  read: (keys: string[]) => Promise<(T | null)[]>;
  /** Whether a row of so many Scenes is listed, and the criterion that says so. */
  lists: (scenes: number) => boolean;
  scenes: unknown;
  /** Whether a row passes the list's other criteria. */
  passes: (row: T) => boolean;
  deadlineMs: number;
}
const BATCH = 50;
const MOST_BATCHES = 20;

/** A page of such a list, less those with no Scene here. */
export async function heldPage<T extends { id: string; name: string }>(host: Host, kind: NameKind, { filter, asked, indexed, read, lists, scenes: test, passes, deadlineMs }: HeldList<T>): Promise<ListPage<T>> {
  const { page, per_page, ...query } = asked;
  const order = await sceneOrder(host, kind, "javstash", page <= 1);
  if (!order) return { count: 0, list: [] };
  const words = typeof asked.names === "string" ? asked.names : null;
  const bySize = kind === "performer" || filter.sort === "scenes_count";
  const fewest = filter.sort === "scenes_count" && filter.direction === "ASC";
  let keys: string[] | null = null;
  if (kind === "performer") keys = words === null ? null : await performersNamed(host, indexed, words);
  else if (words !== null || !bySize) {
    keys = (await order.slice(() => true, fewest, 0, order.count(() => true))).map((r) => r.key).filter((name) => name.toLowerCase().includes((words ?? "").toLowerCase()));
    if (!bySize) {
      keys.sort();
      if (filter.direction === "DESC") keys.reverse();
    }
  }
  const at = async (from: number) => keys?.slice(from, from + BATCH) ?? (await order.slice(() => true, fewest, from, BATCH)).map((r) => r.key);
  const question = JSON.stringify(["held", kind, order.stamp, bySize, fewest, query, test]);
  return rowsFrom<T | null, T>(host, question, {
    size: BATCH,
    read: async (n) => ({ rows: await read(await at((n - 1) * BATCH)), total: keys?.length ?? order.count(() => true) }),
    keep: async (rows) => {
      const found = present(rows).filter(passes);
      // The index credits by name those of the genders shown alone.
      const shown = kind === "performer" ? await indexed.any(found.map(({ name }) => [{ field: "featured", values: [name] }])) : [];
      const known = found.filter((_, i) => shown[i] !== 0);
      const scenes = await indexed.of(kind, known);
      return known.filter((_, i) => scenes[i]! > 0 && lists(scenes[i]!));
    },
    most: MOST_BATCHES,
    deadlineMs,
  }, (page - 1) * per_page, per_page);
}
