// How many Scenes a Studio, Performer or Tag has, from the Scene index (docs/scene-index/spec.md):
// exactly what its page lists, whether Ether holds them or not.
//
// - **The Scenes of a row** (`groupOf`) are what `sceneQuery` asks for its page: a Studio's own and its
//   sub-studios', under its ThePornDB twins' names too; a Performer's under each of their ids; a Tag's
//   under the names it had. So a number and the list it opens cannot differ in what they ask.
// - **The Scenes listed** are a list's (`rowsListed`): What to import, Local files, the Scenes the
//   Viewer touched, dates after today; and none hidden. A Rule is not applied, as to no count here.
//
// Null (`indexCounts`) until the index answers lists: Ether's own counts stand till then (`counts.ts`).

import { readFilters } from "../catalogue/filters.ts";
import { indexAnswersLists } from "../catalogue/index-state.ts";
import type { BrowseFacetAlt, Host, KindBrowseQuery, KvService } from "../host.ts";
import { inGroups } from "../http-many.ts";
import { sceneIndex, type IndexAsk, type IndexView } from "../index/scene-index.ts";
import { hidingStamp } from "../local/hidden.ts";
import { performerTwins } from "../theporndb/performer-pair-store.ts";
import { studioTwins } from "../theporndb/stashdb-lists.ts";
import { heldOnlySources, ofAnySource, rowsListed } from "./rows-listed.ts";
import { sceneQuery, type NameLookup } from "./scenes.ts";
import { otherNamesOf } from "./tag-ids.ts";

export type Kind = "performer" | "studio" | "tag";
/** A Studio, Performer or Tag to count: a Tag no source has an id for has its name as one. */
export interface CountedRow {
  id: string;
  name: string;
}

export interface IndexCounts {
  view: IndexView;
  /** What its counts ask of every Scene. */
  ask: IndexAsk;
  /** The Scenes of each row, in order. */
  of(kind: Kind, rows: CountedRow[]): Promise<number[]>;
  /** The Scenes of each group of values, any of them. */
  any(groups: BrowseFacetAlt[][]): Promise<number[]>;
}

/** Groups one question of the index holds: about 1.5 s of its time (docs/scene-index/spec.md, "The index as built"). A page is one question. */
const GROUPS_AT_ONCE = 200;
const CRITERION: Record<Kind, string> = { performer: "performers", studio: "studios", tag: "tags" };

/** The counts for a Viewer who touched these Scenes; null while Ether's own stand. `names`: of the ids beside the rows' own. `mark`: of that state of the index, while it is kept. */
export async function indexCounts(host: Host, names: NameLookup, touched: () => Promise<string[]> = async () => [], mark?: string): Promise<IndexCounts | null> {
  if (!(await indexAnswersLists(host))) return null;
  const view = await sceneIndex(host).at(mark);
  const filters = await readFilters(host);
  const rows = await rowsListed(host, view, filters, touched);
  const { query } = await sceneQuery({}, {}, { names, hideMissing: (await hidingStamp(host.kv)) !== "" });
  const { sort: _sort, desc: _desc, ...every } = query;
  const ask: IndexAsk = { query: every, sources: ofAnySource(rows, await heldOnlySources(host)), listed: filters.list };
  // The twins are kept in 256 keys: each is read once for all the rows of an answer.
  const read = new Map<string, Promise<string | null>>();
  const kv: Pick<KvService, "get"> = {
    get: (key) => {
      if (!read.has(key)) read.set(key, Promise.resolve(host.kv.get(key)));
      return read.get(key)!;
    },
  };
  const any = async (groups: BrowseFacetAlt[][]): Promise<number[]> => {
    const out: number[] = [];
    for (const some of inGroups(groups, GROUPS_AT_ONCE)) out.push(...(await view.counts(some, ask)));
    return out;
  };
  return {
    view,
    ask,
    any,
    async of(kind, list) {
      const own = new Map(list.map((r) => [r.id, r.name]));
      const known: NameLookup = async (of, ids) => (await Promise.all(ids.map(async (id) => own.get(id) ?? (await names(of, [id]))[0] ?? []))).flat();
      const groups: BrowseFacetAlt[][] = [];
      for (const row of list) groups.push(await groupOf(host, kv, kind, row, known));
      return any(groups);
    },
  };
}

/** What the page of a row asks, as one any-of. */
async function groupOf(host: Host, kv: Pick<KvService, "get">, kind: Kind, { id }: CountedRow, names: NameLookup): Promise<BrowseFacetAlt[]> {
  const { query } = await sceneQuery({}, { [CRITERION[kind]]: { value: [id], modifier: "INCLUDES" } }, {
    names,
    performerIds: true,
    performerTwins: (ids) => performerTwins(kv, ids),
    studioTwins: (ids) => studioTwins(kv, ids),
    otherTagNames: (tag) => otherNamesOf(host, tag),
    // Asked as a network whether or not it is one: no Scene is then missed, nor counted twice.
    isNetwork: async () => true,
  });
  return groupIn(query);
}

const groupIn = (q: KindBrowseQuery): BrowseFacetAlt[] => q.anyOf?.[0] ?? Object.entries(q.facets ?? {}).map(([field, values]) => ({ field, values }));
