// The Scene index: what every Scene list is filtered, searched and sorted by, for all of StashDB and JAVStash,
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
// six things: a text search takes the sort it is asked (Ether ignores it; with no sort it is best
// first, as Ether's); it finds any part of a run of Japanese letters (`cut-words.ts`), and a JAVStash Scene by its
// code and its Performers' aliases (`IndexRow.also`); `added` is when the Scene's source recorded it, as most are never in Ether; of
// the rows that are surely one title one is listed and counted (`twins.ts`), though `known` and `status` have them all;
// and one listed for another of its product code is found by that one's Performers, Studio, Tags and words too (`carried.ts`). Of a title told by
// product code the row listed is the first that passes `sources` (`chosen.ts`).
//
// A question that names a Scene by its id is of that Scene: it is listed though another of its product code would be in its place, unless
// that one is named too; and one that leaves a Scene out by its id leaves the title out.
//
// **A title with a Performer under 18, or a barred Tag, in any of its rows** (`catalogue/adults-only.ts`) is in no answer to a question, whatever it names, `everyRow` too:
// `known` and `status` have its rows, and `leftOutByAge` says which they are.

import type { CatalogueFilters } from "../catalogue/filters.ts";
import type { BrowseFacetAlt, Host, KindBrowseQuery, KindItemInput } from "../host.ts";
import type { RowScene, StashScene } from "../stashdb/client.ts";
import { LISTED_FIELDS, type ListedField } from "./row.ts";
import { durableIndex } from "./durable-index.ts";

/**
 * Whose row it is: a Scene its source's walk holds, or one only held in Ether (a Local Scene, a JAV
 * title, a movie, a creator site's Scene looked up). An id has one row, and once a walk's it stays
 * that walk's: whoever writes or deletes a held Scene says "held" and need not know of the walks.
 */
export type IndexSource = "stashdb" | "theporndb" | "held" | "javstash";
/** Stored by their place here (`part-list.ts`): a new one goes last. */
export const INDEX_SOURCES: readonly IndexSource[] = ["stashdb", "theporndb", "held", "javstash"];

/**
 * A Scene to index: as its source gives it; or, when all there is of it is its item (a Local
 * Scene), that; or a Scene held, with the fields its item alone has (`availability`, `localFile`,
 * `localScene`, `guessed`, and `held`). A row is replaced whole, so a Scene put again without its marks has none (`mark` changes those alone).
 * An item says what its Featured Performers look like for the genders listed as it was written, so
 * give the Scene itself wherever there is one.
 */
export type SceneToIndex = RowScene | KindItemInput | { scene: RowScene; fields: Record<string, unknown>; titleKeys?: TitleKeys };

/** What a StashDB row is told apart by (`twinKeys`, as a part takes them), and its date, which is part of that: for a row that is surely the same title, however its own source names it. */
export interface TitleKeys {
  released: number;
  keys: number[];
}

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
  /** Sources of which only the Scenes held in Ether are listed, as the others cannot be fetched: none of those hides another of its title either. */
  heldOnly?: IndexSource[];
  /** With those not listed for another of their title (`twins.ts`): for a caller that asks of the rows, not for a list. */
  everyRow?: boolean;
  /** In the order of titles, JAVStash's Scenes by their own though another title is shown of them (`shown-titles.ts`). */
  ownTitles?: boolean;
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

/** Whose English title and Tags a JAVStash Scene is shown with (`shown-titles.ts`): `key`, the title as `sortTitle` has it, and `count`, how many Tags, tell a record held from an earlier one. */
export interface EnglishRecords {
  /** These records as they are now: another once either changes. */
  mark: string;
  title?: { id: string; key: string };
  tags?: { id: string; count: number };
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
   * A title that two sources have by one product code counts for the values each gives it, and twice for one both give.
   */
  values(field: ListedField, ask: IndexAsk, from?: number, until?: number): Promise<{ values: string[]; counts: number[]; next: number | null }>;
  /** The Scenes of these ids it holds, by id. */
  known(ids: string[]): Promise<Map<string, KnownScene>>;
  /**
   * Of these ids, those that a list which asks so of its rows has as another of their title (`twins.ts`), each with the id it has: the first of the title that
   * passes. Of a title of which none does, none is here.
   */
  listedAs(ids: string[], ask?: Omit<IndexAsk, "query" | "everyRow">): Promise<Map<string, string>>;
  /** The StashDB Scene that each of these of ThePornDB's surely is (`twins.ts`), by ThePornDB's id: one not in the index, or with no such Scene or several, is absent. */
  stashDbTwins(ids: string[]): Promise<Map<string, string>>;
  /** `TitleKeys` of these of StashDB's, by id: one not in the index, or with none, is absent. */
  titleKeys(ids: string[]): Promise<Map<string, TitleKeys>>;
  /** Those of these ids the plugin leaves out for a Performer's age or a Tag (`catalogue/adults-only.ts`), as the rows say: in no list, search or count. */
  leftOutByAge(ids: string[]): Promise<Map<string, LeftOutRow>>;
  /** The ids of all that are left out so and held in Ether. */
  heldLeftOut(): Promise<string[]>;
  /** Those of these Scenes, as their source gives them now and in the index or not, that another of their title leaves out so (`titles.ts`). */
  leftOutBeside(scenes: StashScene[]): Promise<Set<string>>;
  /** Of these ids, JAVStash's Scenes shown with the English title or Tags of another record of theirs. `asPut`: and of these of JAVStash's, about to be put, as they will be. */
  english(ids: string[], asPut?: StashScene[]): Promise<Map<string, EnglishRecords>>;
}

export interface LeftOutRow {
  /** Whether Ether holds it. */
  held: boolean;
  /** Its own row says it; else another of its title does (`titles.ts`). */
  own: boolean;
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
  /**
   * Settle again (`titles.ts`) the titles of the Scenes left out by a Tag, as putting them does: for rows put before a Tag left one out. Some of them a time, by
   * id from `after` on ("": the first); answers where the next go on from, null after the last. It changes nothing where they are settled.
   */
  settleTagged(after: string): Promise<string | null>;
  /** The index as it stands, or as `mark` names it; as it stands when that state is no longer kept (its `mark` then differs). */
  at(mark?: string): Promise<IndexView>;
  /** One step of housekeeping (small parts made into large ones, replaced blobs deleted), most a few seconds, a large part made anew up to a minute or so; lists are asked meanwhile. True: there is more to do now. */
  upkeep(): Promise<boolean>;
  /** Whether so many small parts wait that upkeep is to come before its hour: a Viewer's request leaves it all to Background work. In one read of storage. */
  crowded(): Promise<boolean>;
  /** Whether a list waits for what of it was left unfinished (`kept-chosen.ts`): upkeep finishes it. */
  unfinished(): Promise<boolean>;
  status(): Promise<IndexStatus>;
  /** `IndexStatus.begun`, in one read of storage. */
  begun(): Promise<string>;
}

/** How long a state can still be asked for by its mark after a newer one took its place: longer than a scroll pauses. */
export const MARK_KEPT_MS = 30 * 60_000;

/** The index in this host's storage. `until` (ms): when a change stops waiting for others to make theirs, and throws; without it, it waits. */
export const sceneIndex = (host: Host, until?: number): SceneIndex => durableIndex(host, until);
export { TurnTaken } from "./part-list.ts";
