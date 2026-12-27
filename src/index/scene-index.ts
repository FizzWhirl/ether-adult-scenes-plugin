// The Scene index: what every Scene list is filtered, searched and sorted by, for all of StashDB,
// ThePornDB's studio Scenes walked so far, and everything held (ADR-0010, docs/scene-index/spec.md).
//
// This is the whole interface. `sceneIndex(host)` gives the index:
//   - `put`, `mark` and `remove` change it; `upkeep` is one step of its own housekeeping, for Background work;
//   - `at()` is the index as it stands, a state nothing written later changes; `at(mark)` is the
//     state an earlier request saw, so the pages of one scroll are cut from the same Scenes;
//   - on that state, `page` answers a `KindBrowseQuery` with ids in order and the exact count,
//     `counts` says how many Scenes have each of some values, `values` which values there are, and
//     `known` what it holds of some ids.
//
// **It answers a query as Ether's browse does** (`testing/ether-browse.ts` is the reference), but for
// three things: a text search takes the sort it is asked (Ether ignores it; with no sort it is best
// first, as Ether's); `added` is when the Scene's source recorded it, as most are never in Ether; and a
// ThePornDB Scene surely the same as a StashDB one it holds is neither listed nor counted (`twins.ts`).
// `known` and `status` still have it, as they have a Scene with a Performer under 18, which no list or count has either (`leftOutByAge`). One of the two just put may show until upkeep has folded both in.

import type { CatalogueFilters } from "../catalogue/filters.ts";
import type { BrowseFacetAlt, Host, KindBrowseQuery, KindItemInput } from "../host.ts";
import type { RowScene } from "../stashdb/client.ts";
import { LISTED_FIELDS, type ListedField } from "./row.ts";
import { durableIndex } from "./durable-index.ts";

/**
 * Whose row it is: a Scene its source's walk holds, or one only held in Ether (a Local Scene, a JAV
 * title, a movie, a creator site's Scene looked up). An id has one row, and once a walk's it stays
 * that walk's: whoever writes or deletes a held Scene says "held" and need not know of the walks.
 */
export type IndexSource = "stashdb" | "theporndb" | "held";
export const INDEX_SOURCES: readonly IndexSource[] = ["stashdb", "theporndb", "held"];

/**
 * A Scene to index: as its source gives it; or, when all there is of it is its item (a Local
 * Scene), that; or a Scene held, with the fields its item alone has (`availability`, `localFile`,
 * `localScene`, `guessed`, and `held`). A row is replaced whole, so a Scene put again without its marks has none (`mark` changes those alone).
 * An item says what its Featured Performers look like for the genders listed as it was written, so
 * give the Scene itself wherever there is one.
 */
export type SceneToIndex = RowScene | KindItemInput | { scene: RowScene; fields: Record<string, unknown> };

export interface IndexAsk {
  /** What the list asks: filters, text and `sort` as Ether takes them. `cursor`, `limit` and `total` are not read. */
  query: KindBrowseQuery;
  /**
   * The sources asked, and what each one's rows must pass besides `query`: any one of these
   * queries (What to import as `whatToImport` writes it, or a Local file, or `stashId` one of
   * those a Viewer touched). An empty list asks nothing more. A source left out is not listed.
   * Absent: every row of every source.
   */
  sources?: Partial<Record<IndexSource, KindBrowseQuery[]>>;
  /** Sources of which only the Scenes held in Ether are listed, as the others cannot be fetched: such a StashDB Scene hides no twin of it either. */
  heldOnly?: IndexSource[];
  /** The genders the Performers screens list (`CatalogueFilters.list`), for `featured`, `ages` and the looks; empty or absent: every Performer. */
  listed?: CatalogueFilters["list"];
}

export interface PageAsk extends IndexAsk {
  offset: number;
  limit: number;
  /** A random order in place of `sort`: the same for the same number, on the same state. */
  random?: number;
}

interface IndexPage {
  ids: string[];
  /** How many Scenes the whole list has, exactly. */
  count: number;
}

export { LISTED_FIELDS, type ListedField };

/** What the index holds of one Scene. Times in Unix seconds. */
export interface KnownScene {
  source: IndexSource;
  /** Its item's `released`; 0 with no date. */
  released: number;
  /** Seconds; 0 when not known. */
  duration: number;
}

/** One state of the index. Reading it again later gives the same, whatever was put meanwhile. */
export interface IndexView {
  /** Names this state for `at`. It is kept for `MARK_KEPT_MS` after a newer one took its place. */
  readonly mark: string;
  /** About how many Scenes it has: those not listed are among them, and those replaced until upkeep has tidied them. */
  readonly size: number;
  page(ask: PageAsk): Promise<IndexPage>;
  /** For each group, how many of the list's Scenes have any of its values (one group is one entry of a query's `anyOf`). The query's sort is not read. Up to a few hundred groups in one call. */
  counts(groups: BrowseFacetAlt[][], ask: IndexAsk): Promise<number[]>;
  /**
   * Every value of one of these fields that the list's Scenes have, with how many have it; in no order.
   * For Background work, as it goes through every value: a share of them a time, each whole, and as many shares as
   * are begun before `until` (ms), one at least. Asked again with `next` until that is null, on the same state.
   */
  values(field: ListedField, ask: IndexAsk, from?: number, until?: number): Promise<{ values: string[]; counts: number[]; next: number | null }>;
  /** The Scenes of these ids it holds, by id. */
  known(ids: string[]): Promise<Map<string, KnownScene>>;
  /** The StashDB Scene that each of these of ThePornDB's surely is (`twins.ts`), by ThePornDB's id: one not in the index, or with no such Scene or several, is absent. */
  stashDbTwins(ids: string[]): Promise<Map<string, string>>;
  /** Those of these ids the plugin leaves out for a Performer's age (`catalogue/adults-only.ts`), as the rows say: in no list, search or count. */
  leftOutByAge(ids: string[]): Promise<Map<string, LeftOutRow>>;
}

export interface LeftOutRow {
  /** Whether Ether holds it. */
  held: boolean;
  /** Its own row says it. */
  own: boolean;
  /** The row of the same Scene on the other source does (`twins.ts`). */
  twin: boolean;
}

export interface IndexStatus {
  rows: Record<IndexSource, number>;
  /** What it takes of the plugin's durable quota, replaced states still kept among it. */
  bytes: number;
  /**
   * Names this filling of the index; "" for the first. A file of it gone from Ether's storage makes it begin again, empty, for whoever
   * asks next; what fills it goes by this to read its sources from the start.
   */
  begun: string;
}

export interface SceneIndex {
  /**
   * Add Scenes, each in place of the row its id had. A Scene that has not changed costs next to nothing. Hundreds at a time: each call writes.
   * `marksOf`: the `mark` of the state before the marks given were read; a row whose marks changed since keeps those it has.
   */
  put(source: IndexSource, scenes: SceneToIndex[], marksOf?: string): Promise<void>;
  /** Change only the marks (`marks.ts`) of rows it holds: these in place of those it had. An id it does not hold is passed over. */
  mark(marks: Map<string, Record<string, unknown>>): Promise<void>;
  /** Take Scenes out; an id it does not hold is passed over. With "held", those only held: a walk's rows stay. */
  remove(ids: string[], only?: "held"): Promise<void>;
  /** The index as it stands, or as `mark` names it; as it stands when that state is no longer kept (its `mark` then differs). */
  at(mark?: string): Promise<IndexView>;
  /** One step of housekeeping (small parts made into large ones, replaced blobs deleted), most a few seconds, a large part made anew up to a minute or so; lists are asked meanwhile. True: there is more to do now. */
  upkeep(): Promise<boolean>;
  /** Whether so many small parts wait that upkeep is to come before its hour: a Viewer's request leaves it all to Background work. In one read of storage. */
  crowded(): Promise<boolean>;
  status(): Promise<IndexStatus>;
  /** `IndexStatus.begun`, in one read of storage. */
  begun(): Promise<string>;
}

/** How long a state can still be asked for by its mark after a newer one took its place: longer than a scroll pauses. */
export const MARK_KEPT_MS = 30 * 60_000;

/** The index in this host's storage. `until` (ms): when a change stops waiting for others to make theirs, and throws; without it, it waits. */
export const sceneIndex = (host: Host, until?: number): SceneIndex => durableIndex(host, until);
export { TurnTaken } from "./part-list.ts";
