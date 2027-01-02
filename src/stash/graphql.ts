// `POST /graphql` for StashFlow, the release `.github/stashflow-release` pins (plan §7).
//
// StashFlow sends a fixed set of named operations (`test/fixtures/stashflow-<pin>-contract.json`),
// so the adapter answers by operation name rather than executing GraphQL. Extra fields are
// harmless to the client; a missing one is not, even a nullable one: StashFlow's cache takes a
// selected field absent from `data` as a broken result and asks again forever. So every reply is
// then filled to its request's selection (`selection.ts`), which keeps a newer client's fields
// from breaking a screen (live 2026-11-22: a StashFlow newer than v1.42.0 asked a Performer for
// `career_start`, `custom_fields`, `stash_ids`…).
//
// Built so far: the connection test and stats, Scene lists and details, streams, Performers,
// Studios and Tags (`directory.ts`), and empty answers for what the plugin does not have
// (galleries, images, markers, jobs), plus each Viewer's watch history and favourites
// (`viewer-state.ts`), saved filters, and the plugin's own Groups (`groups.ts`).

import { trendingTexts } from "../catalogue/trending.ts";
import { isBarredTag } from "../catalogue/adults-only.ts";
import type { NameKind } from "../catalogue/kind.ts";
import { viewerWords } from "../plain-failure.ts";
import { playAsked, noteSetup } from "../status/setup.ts";
import type { Host } from "../host.ts";
import { type StashDB } from "../stashdb/client.ts";
import { isLocalSceneId, isSceneId, isSourceId, sourceOfId, THEPORNDB_PREFIX } from "../catalogue/scene-id.ts";
import { findOrHold } from "../lookups/by-id.ts";
import { boundedBy, viewerAnswerBy } from "../lookups/answer-time.ts";
import { thePornDBPerformer, thePornDBStudio, thePornDBTag, thePornDBTagNamed } from "./theporndb-directory.ts";
import { editsDetails, localSceneUpdate, mayEditLocalScenes, OWNER_EDITS } from "../local/stashflow-edit.ts";
import { withArguments } from "./arguments.ts";
import { indexCounts, type IndexCounts } from "./index-counts.ts";
import { findPerformer, findRows, findStudio, findTag, heldTag, idsOfRow, keptRow, listSizes, MAX_DIRECTORY_PAGE, withPicture, unavailableTag } from "./directory.ts";
import { javStashRows, listSources, type ListSources } from "./directory-details.ts";
import { readJavStashKey } from "../javstash/key.ts";
import { readThePornDBKey } from "../theporndb/key.ts";
import { stats } from "./stats.ts";
import { studioLogos } from "./directory-rows.ts";
import { searchReader } from "./name-reader.ts";
import { javStashOf, NoCatalogueSource, nameLookup, noteNames, stashdbOf } from "./known-names.ts";
import { isTagName, readTagIds, tagNamed, withTagIds } from "./tag-ids.ts";
import { isUnavailable, meansUnavailable, UNAVAILABLE } from "./unavailable-tag.ts";
import { stashIdOf } from "./stash-ids.ts";
import { etherStateOf, PresetRefused, ViewerState, type Favourites, type Preset } from "./viewer-state.ts";
import type { FindFilter, NameLookup } from "./scenes.ts";
import { findScene } from "./scene-browse.ts";
import type { IndexedPage } from "./index-list.ts";
import { withPerformerPhotos } from "./performer-photos.ts";
import { settle } from "../playback/availability.ts";
import { lastFoundNothing, noticeText, playsNothing } from "../playback/notice.ts";
import { mustSearch } from "../playback/search-wait.ts";
import { notePageOpened } from "../work/viewer-asking.ts";
import { sceneStreams, sharedTicketURL, storedReleases, ticketURL, onOwnPage, portraitOf, streamWhileSearched, toStashScene, withLocalFileDetails, withReleaseFile } from "./stash-scene.ts";

import { UnsupportedFilter } from "./criteria.ts";
import { PageNotFoundYet } from "./list-places.ts";
import { listedForViewer } from "../catalogue/filters.ts";
import { forKodi, KODI_OPERATIONS } from "./kodi.ts";
import { kodiPictures } from "./kodi-pictures.ts";
import { leftoverWords, type Understood } from "./understand.ts";
import { recordMiss } from "../words/learned.ts";
import { isTitleOf } from "./title-search.ts";
import { sceneFinder } from "./scene-finder.ts";
import { readingOf } from "./search-words.ts";
import { learnInline } from "../words/inline.ts";
import { fieldsAsked, fillSelection, type Derive } from "./selection.ts";
import { findGroup, findGroups, listGroups, type GroupContext, type SceneRunner } from "./groups.ts";
import { askForReleases } from "../playback/asked.ts";
import { mergeFoldsFor } from "../local/fold.ts";
import { mergeThePornDBFor } from "../theporndb/merge.ts";
import { noteLookedUp } from "../rolling-window/seen.ts";
import { mergedInto } from "../theporndb/merged.ts";
import { isLocalSourceId, localFileSources } from "../local/sources.ts";
import { chosenVersion } from "./versions.ts";
import { defaultRelease } from "../playback/resolve.ts";
import { birthDates } from "./births.ts";
import { namesShown, titlesOf } from "../javstash/names.ts";
import { notePortraits } from "../javstash/people-pictures.ts";
import { portraitsOnPage, withKeptPortraits } from "./scene-portraits.ts";
import { favouriteHistoryChanged } from "../theporndb/favourites.ts";
import { boxFavouriteChanged } from "../stashdb/history.ts";
import { readApiKey } from "../stashdb/key.ts";
import { stashDbPerformerOf } from "../theporndb/performer-pair-store.ts";

/** The Stash version StashFlow's contract was validated against (Phase 0). */
export const STASH_VERSION = "v0.32.1";
/**
 * What a list's Scenes are filled in with (Studio logos, photos, Tag ids) is asked of StashDB for this
 * long at most: the Scenes answer without it. One logo request took 15.7 s, and the search with it 29 s
 * (2026-12-25, #176).
 */
const DETAILS_MS = 2_000;
/** Kept back from a Studio's, Performer's or Tag's own answer for making it from its kept name. */
const KEPT_ROW_MS = 1_500;

export interface GraphQLRequest {
  operationName?: string | null;
  query?: string;
  variables?: Record<string, unknown> | null;
}

interface GraphQLResult {
  data?: unknown;
  errors?: { message: string; extensions?: Record<string, unknown> }[];
}

/** The operation's name: the request's `operationName`, else the first one in the document. */
export function operationOf(request: GraphQLRequest): string | null {
  if (request.operationName) return request.operationName;
  const m = /\b(?:query|mutation)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(request.query ?? "");
  return m ? m[1]! : null;
}

const error = (message: string, code: string): GraphQLResult => ({ errors: [{ message, extensions: { code } }] });

/** Mutations StashFlow can send that would change the catalogue: the plugin is read-only. */
const READ_ONLY = new Set([
  "ScenesDestroy", "SceneDestroy", "SceneMerge", "CreatePerformer", "CreateTag", "UpdateGalleryRating", "UpdateImageRating",
  "CreateSceneMarker", "DeleteSceneMarker", "CreateMarkerPrimaryTag", "MetadataGenerate", "StartLibraryGenerate",
  "StartLibraryScan", "StopAllLibraryJobs", "StopLibraryJob", "SaveLibraryTaskOptions", "ScrapeSceneURL",
  "ScrapeSingleScene", "ScrapePerformerURL", "ScrapeSinglePerformer", "ScrapeSingleStudio",
]);

/** The answers for Galleries and images: there are none. */
const NO_GALLERIES: Record<string, unknown> = {
  FindGalleries: { findGalleries: { __typename: "FindGalleriesResultType", count: 0, galleries: [] } },
  FindGallery: { findGallery: null },
  FindImages: { findImages: { __typename: "FindImagesResultType", count: 0, images: [] } },
  FindImage: { findImage: null },
};

/** Answers for what the plugin does not have: valid, empty pages. */
const EMPTY: Record<string, unknown> = {
  FindSceneMarkers: { findSceneMarkers: { __typename: "FindSceneMarkersResultType", count: 0, scene_markers: [] } },
  FindDuplicateScenes: { findDuplicateScenes: [] },
  CountScenesMissingPhash: { findScenes: { __typename: "FindScenesResultType", count: 0 } },
  LibraryTaskJobs: { jobQueue: [] },
  FindLibraryTaskJob: { findJob: null },
  ListScrapers: { listScrapers: [] },
  // Stash keeps default filters in its UI config now; Kodi's add-on still asks, and lists all Scenes on null.
  FindDefaultFilter: { findDefaultFilter: null },
  GetStashBoxes: { configuration: { __typename: "ConfigResult", general: { __typename: "ConfigGeneralResult", stashBoxes: [] } } },
};

/** Direct's link: Kodi's absolute ticket, else the Viewer's shared one (`sharedTicketURL`, #98). */
const directTicket = (host: Host, id: string, chosen: string | undefined, options: GraphQLOptions) =>
  options.kodi ? ticketURL(host, id, true, chosen) : sharedTicketURL(host, id, options.viewer, chosen, options.now?.());

export interface GraphQLOptions {
  /** Names for StashDB ids (tests); otherwise StashDB through Ether. */
  names?: NameLookup;
  /** The StashDB to list Performers, Studios and Tags from (tests); otherwise the saved key's. */
  stashdb?: StashDB;
  /** The Ether Viewer asking (`X-Ether-Viewer`); null when none, so nothing personal is kept. */
  viewer?: string | null;
  /** Set for Kodi's add-on (`kodi.ts`), whose Scenes keep one stream each. */
  kodi?: boolean;
  /** The app asked from away from home (`X-Ether-Origin`, `away.ts`): Play puts the owner's cap first. */
  away?: boolean;
  /** The time of a play or an O the Viewer reports (tests set it; otherwise the clock). */
  now?: () => number;
  /** When the answer must be on its way, StashFlow giving up at 15 s (`viewerAnswerBy`); otherwise 13 s from now. */
  answerBy?: number;
}

/**
 * Whether a history mutation says a Scene played: a play counted, or activity saved with some of
 * the Scene watched. Set-up step 6 is done by the first (`status/setup.ts`).
 */
const reportsPlay = (op: string, vars: Record<string, unknown>) =>
  op === "SceneAddPlay" || op === "SceneIncrementPlayCount" || (op === "SceneSaveActivity" && typeof vars.play_duration === "number" && vars.play_duration > 0);

/** What a play's reports answer when it is not kept, by the Scene's plays so far. */
const NOT_PLAYED: Record<string, (plays: number) => Record<string, unknown>> = {
  SceneSaveActivity: () => ({ sceneSaveActivity: true }),
  SceneAddPlay: (count) => ({ sceneAddPlay: { __typename: "HistoryMutationResult", count, history: [] } }),
  SceneIncrementPlayCount: (sceneIncrementPlayCount) => ({ sceneIncrementPlayCount }),
};

/** A history or favourite answer, which needs a Viewer and a StashDB id. */
type Personal = (state: ViewerState, id: string) => Promise<unknown>;

/** History and favourite mutations: each changes only the asking Viewer's own record. */
const PERSONAL: Record<string, (vars: Record<string, unknown>, now: number, same?: string[]) => Personal | string> = {
  SceneSaveActivity: (v) => async (s, id) => {
    const resume = typeof v.resume_time === "number" ? v.resume_time : undefined;
    const watched = typeof v.play_duration === "number" && v.play_duration > 0 ? v.play_duration : 0;
    await s.update(id, (w) => ({ ...w, ...(resume !== undefined ? { resume } : {}), duration: (w.duration ?? 0) + watched }));
    return { sceneSaveActivity: true };
  },
  SceneAddPlay: (_v, now) => async (s, id) => {
    const w = await s.update(id, (w) => ({ ...w, plays: (w.plays ?? 0) + 1, playedAt: now }));
    return { sceneAddPlay: { __typename: "HistoryMutationResult", count: w.plays ?? 0, history: [] } };
  },
  SceneIncrementPlayCount: (_v, now) => async (s, id) => {
    const w = await s.update(id, (w) => ({ ...w, plays: (w.plays ?? 0) + 1, playedAt: now }));
    return { sceneIncrementPlayCount: w.plays ?? 0 };
  },
  // Kodi's add-on counts an O from a Scene's context menu and shows the new count.
  SceneIncrementO: (_v, now) => async (s, id) => {
    const w = await s.update(id, (w) => ({ ...w, o: (w.o ?? 0) + 1, oAt: now }));
    return { sceneIncrementO: w.o ?? 0 };
  },
  SceneAddO: (_v, now) => async (s, id) => {
    const w = await s.update(id, (w) => ({ ...w, o: (w.o ?? 0) + 1, oAt: now }));
    return { sceneAddO: { __typename: "HistoryMutationResult", count: w.o ?? 0, history: [] } };
  },
  UpdateSceneRating: (v) => rate(v.rating),
  // StashFlow rates a Scene with `SceneUpdate({id, rating100})` (graphql_scene_repository.dart:755).
  // Anything more would edit the catalogue, which is read-only; only a Local Scene's details can be
  // edited, and `answerData` hands those to `localSceneUpdate` before this.
  SceneUpdate: (v) => {
    const input = (v.input ?? {}) as Record<string, unknown>;
    const keys = Object.keys(input).filter((k) => k !== "id");
    if (keys.length !== 1 || keys[0] !== "rating100") return "This server is read-only: only a Scene's rating can be changed.";
    return rate(input.rating100);
  },
  // StashFlow rates a Performer or Studio with `PerformerUpdate({id, rating100})`
  // (performer_details_page.dart:274); anything more would edit StashDB's data.
  PerformerUpdate: (v) => rateOnly(v, "performer", "performerUpdate", "Performer"),
  StudioUpdate: (v) => rateOnly(v, "studio", "studioUpdate", "Studio"),
  UpdatePerformerFavorite: (v) => star("performer", "performerUpdate", "Performer", v.favorite),
  UpdateStudioFavorite: (v) => star("studio", "studioUpdate", "Studio", v.favorite),
  UpdateTagFavorite: (v, _now, same) => star("tag", "tagUpdate", "Tag", v.favorite, same),
};

/** The favourite mutations whose ThePornDB Studio or Performer has its history walked. */
const FAVOURITE_KIND: Record<string, "studio" | "performer"> = { UpdateStudioFavorite: "studio", UpdatePerformerFavorite: "performer" };

/** The personal mutations on a Scene, whose id may be a Local Scene's (`scene-id.ts`). */
const SCENE_PERSONAL = new Set(Object.keys(PERSONAL).filter((op) => op.startsWith("Scene") || op === "UpdateSceneRating"));

function rate(value: unknown): Personal {
  return async (s, id) => {
    // Stash takes 1–100; null or 0 clears it.
    const rating = typeof value === "number" && value > 0 ? Math.min(100, Math.round(value)) : undefined;
    const w = await s.update(id, (w) => ({ ...w, rating }));
    return { sceneUpdate: { __typename: "Scene", id, rating100: w.rating ?? null } };
  };
}

function rateOnly(v: Record<string, unknown>, kind: "performer" | "studio", root: string, type: string): Personal | string {
  const input = (v.input ?? {}) as Record<string, unknown>;
  const keys = Object.keys(input).filter((k) => k !== "id");
  if (keys.length !== 1 || keys[0] !== "rating100") return `This server is read-only: only a ${type}'s rating can be changed.`;
  const value = input.rating100;
  const rating = typeof value === "number" && value > 0 ? Math.min(100, Math.round(value)) : undefined;
  return async (s, id) => {
    await s.setRating(kind, id, rating);
    return { [root]: { __typename: type, id, rating100: rating ?? null } };
  };
}

/** `same`: every id of what the lists show as one with it. */
function star(kind: NameKind, root: string, type: string, favorite: unknown, same?: string[]): Personal {
  return async (s, id) => {
    await s.setFavourite(kind, id, favorite === true, same);
    return { [root]: { __typename: type, id, favorite: favorite === true } };
  };
}

/** A stored preset in Stash's `SavedFilter` shape. */
const toSavedFilter = (p: Preset) => ({
  __typename: "SavedFilter",
  id: p.id,
  mode: p.mode,
  name: p.name,
  find_filter: p.find_filter ? { __typename: "SavedFindFilterType", q: null, page: null, per_page: null, sort: null, direction: null, ...p.find_filter } : null,
  object_filter: p.object_filter ?? null,
  ui_options: p.ui_options ?? null,
});

/**
 * Presets every Viewer has, listed before their own and read-only. "Available to play" is
 * StashFlow's Organized criterion, which the adapter answers as Available (`sceneQuery`), written
 * as StashFlow saves a boolean (`saved_filter_config.dart`), so loading it sets the Organized
 * chips. "Everything" clears them. "Trending" searches for the word, which lists the
 * trending Scenes in their order; it is listed under the Group's name, while there is one (`catalogue/trending.ts`). Ids are words, so
 * they never meet a Viewer's numbered ones.
 */
const BUILT_IN_PRESETS: readonly Preset[] = [
  {
    id: "available",
    mode: "SCENES",
    name: "Available to play",
    find_filter: { sort: "date", direction: "DESC", page: 1 },
    object_filter: { organized: { value: "true", modifier: "EQUALS" } },
    ui_options: {},
  },
  {
    id: "everything",
    mode: "SCENES",
    name: "Everything",
    find_filter: { sort: "date", direction: "DESC", page: 1 },
    object_filter: {},
    ui_options: {},
  },
  {
    id: "trending",
    mode: "SCENES",
    name: "Trending",
    // The word for StashFlow, the sort for Kodi's add-on, which keeps a preset's sort but not its words.
    find_filter: { q: "trending", sort: "trending", direction: "DESC", page: 1 },
    object_filter: {},
    ui_options: {},
  },
];
const isBuiltIn = (id: unknown) => BUILT_IN_PRESETS.some((p) => p.id === String(id ?? ""));

/**
 * StashFlow's presets (Stash's saved filters), kept per Viewer as sent, after the built-in ones.
 * Null when `op` is not one. Without a Viewer only the built-ins are listed and saving is refused.
 * `trending`: what the Trending one is called now; null leaves it out.
 */
async function answerPresets(op: string, vars: Record<string, unknown>, state: ViewerState | null, trending: () => Promise<string | null>): Promise<GraphQLResult | null> {
  switch (op) {
    case "FindSavedFiltersByMode":
    case "FindSceneSavedFilters": {
      const mode = op === "FindSceneSavedFilters" ? "SCENES" : typeof vars.mode === "string" ? vars.mode : null;
      const called = await trending();
      const builtIn = BUILT_IN_PRESETS.flatMap((p) => (p.id !== "trending" ? [p] : called === null ? [] : [{ ...p, name: called }]));
      const list = [...builtIn, ...(state ? await state.presets() : [])];
      return { data: { findSavedFilters: list.filter((p) => !mode || p.mode === mode).map(toSavedFilter) } };
    }
    case "SaveSavedFilter":
    case "SaveSceneSavedFilter": {
      if (!state) return error("Sign in with an Ether token to save this.", "UNAUTHENTICATED");
      const input = (vars.input ?? {}) as Partial<Preset>;
      if (isBuiltIn(input.id)) return error(`"${BUILT_IN_PRESETS.find((p) => p.id === String(input.id))!.name}" is built in and cannot be changed; save it under a new name instead.`, "READ_ONLY");
      if (typeof input.name !== "string" || !input.name.trim() || typeof input.mode !== "string") return error("A saved filter needs a name and a mode.", "BAD_REQUEST");
      try {
        const saved = await state.savePreset({
          id: input.id == null ? null : String(input.id),
          mode: input.mode,
          name: input.name.trim(),
          find_filter: (input.find_filter ?? null) as Record<string, unknown> | null,
          object_filter: input.object_filter ?? null,
          ui_options: input.ui_options ?? null,
        });
        return { data: { saveFilter: toSavedFilter(saved) } };
      } catch (caught) {
        if (caught instanceof PresetRefused) return error(caught.message, "BAD_REQUEST");
        throw caught;
      }
    }
    case "DestroySavedFilter": {
      if (!state) return error("Sign in with an Ether token to delete this.", "UNAUTHENTICATED");
      const id = String(((vars.input ?? {}) as { id?: unknown }).id ?? "");
      if (isBuiltIn(id)) return error("Built-in saved filters cannot be deleted.", "READ_ONLY");
      return { data: { destroySavedFilter: await state.deletePreset(id) } };
    }
    default:
      return null;
  }
}

/** Types whose ids are a Catalogue source's own, so their `stash_ids` can be told (`stash-ids.ts`). */
const FROM_SOURCE = new Set(["Scene", "Performer", "Studio", "Tag"]);

/**
 * Real values for fields a reply lacks, where the adapter knows them without asking anything:
 * a Scene's, Performer's, Studio's or Tag's id at its source, and an O-count of
 * 0 where none is kept. Everything else missing gets its type's empty value (`selection.ts`).
 */
const derived: Derive = (type, field, object) => {
  if (field === "stash_ids" && FROM_SOURCE.has(type) && typeof object.id === "string") {
    const at = stashIdOf(object.id);
    if (at) return [{ __typename: "StashID", ...at }];
  }
  if (field === "o_counter") return 0;
  return undefined;
};

const NO_FAVOURITES: Favourites = { performer: [], studio: [], tag: [] };

/**
 * Answer one GraphQL request. Never throws: failures become GraphQL errors.
 *
 * StashFlow's client adds `__typename` to every selection, the operation root included
 * (`query GetVersion { version { version __typename } __typename }`, seen 2026-11-20), and
 * rejects a reply without it as invalid. So every `data` carries its root type's name.
 */
export async function answer(host: Host, request: GraphQLRequest, options: GraphQLOptions = {}): Promise<GraphQLResult> {
  // Kodi's add-on is known by its camelCase operation names (`kodi.ts`).
  const name = operationOf(request);
  const kodi = name ? KODI_OPERATIONS[name] : undefined;
  const result = await answerData(host, kodi ? { ...request, operationName: kodi } : request, { ...options, kodi: Boolean(kodi) });
  // Before Kodi's reshaping, so a filled-in null image becomes the empty string Kodi needs.
  if (result.data) result.data = fillSelection(result.data, request.query, request.operationName, derived);
  if (kodi && result.data) result.data = forKodi(result.data, await kodiPictures(host, result.data, options.answerBy));
  if (result.data && typeof result.data === "object") {
    const root = /^\s*mutation\b/.test(request.query ?? "") ? "Mutation" : "Query";
    result.data = { __typename: root, ...(result.data as object) };
  }
  return result;
}

/**
 * The request's Scene ids as the StashDB Scenes they were Merged into, when one is a Merged
 * ThePornDB Scene's (`theporndb/merge.ts`): a play, resume point, rating, O-count or look-up
 * of the old id acts on its twin. Throws when storage cannot say which were Merged.
 */
export async function toMergedTwins(host: Host, vars: Record<string, unknown>): Promise<Record<string, unknown>> {
  // Wherever a Scene id is (`id`, `input.id`, `ids`, `scene_ids`, a filter's `id` criterion): any
  // string that is a Merged id. A Performer's or Studio's `tpdb-` id is never one.
  const found: string[] = [];
  const collect = (v: unknown): void => {
    if (typeof v === "string") {
      if (v.toLowerCase().startsWith(THEPORNDB_PREFIX)) found.push(v);
    } else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") Object.values(v).forEach(collect);
  };
  collect(vars);
  const into = found.length > 0 ? await mergedInto(host.kv, found) : new Map<string, string>();
  if (into.size === 0) return vars;
  const swap = (v: unknown): unknown => {
    if (typeof v === "string") return into.get(v.toLowerCase()) ?? v;
    if (Array.isArray(v)) return v.map(swap);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
    return v;
  };
  return swap(vars) as Record<string, unknown>;
}

async function answerData(host: Host, request: GraphQLRequest, options: GraphQLOptions): Promise<GraphQLResult> {
  const op = operationOf(request);
  // Each root argument under its own name, however the client named its variables (`arguments.ts`).
  const given = withArguments(request.query, op, request.variables);
  const twins = await toMergedTwins(host, given).catch(() => null);
  // Which Scene the id is of now cannot be read: a list or a look goes by the id given, but a change
  // to a Scene is refused, since on a Merged Scene's id it would be kept where no list shows it.
  // Performers and Studios are never Merged.
  if (!twins && op !== null && (SCENE_PERSONAL.has(op) || op === "SceneUpdate")) return error("Nothing was saved: the plugin's storage is busy. Try again in a minute.", "INTERNAL");
  const vars = twins ?? given;
  if (!op) return error("The request names no operation.", "BAD_REQUEST");
  if (READ_ONLY.has(op)) return error("This server is read-only: the Catalogue cannot be changed from an app.", "READ_ONLY");
  if (op in EMPTY) return { data: EMPTY[op] };
  // Folds this Viewer's history has not been merged for yet are merged first (`local/fold.ts`).
  if (options.viewer) await mergeFoldsFor(host, options.viewer).catch(() => undefined);
  // So are ThePornDB Scenes Merged into StashDB's (`theporndb/merge.ts`).
  if (options.viewer) await mergeThePornDBFor(host, options.viewer).catch(() => undefined);
  const state = options.viewer ? new ViewerState(host.kv, options.viewer, etherStateOf(host)) : null;
  try {
    // StashFlow's edit screen saves a Scene's details with `SceneUpdate`: a Local Scene takes
    // them (`stashflow-edit.ts`); a StashDB Scene's goes on to the rating-only answer below.
    const update = op === "SceneUpdate" ? ((vars.input ?? {}) as Record<string, unknown>) : null;
    if (update && isLocalSceneId(String(update.id ?? "")) && editsDetails(update)) {
      const id = String(update.id);
      // From the Viewer the Owner named only (#208), and only a Scene Ether lists for them: a
      // Local Scene their Rules hide is not found, as one that does not exist is not.
      if (!(await mayEditLocalScenes(host, options.viewer))) return error(OWNER_EDITS, "READ_ONLY");
      if (!(await findScene(host, id))) return error(`Nothing was saved. No Local Scene has the id ${id}.`, "NOT_FOUND");
      const out = await localSceneUpdate(host, id, update, options.names ?? nameLookup(host, options.stashdb));
      if (!out.ok) return error(out.reason, out.code);
      if (update.rating100 !== undefined && state) await rate(update.rating100)(state, id);
      return { data: { sceneUpdate: { __typename: "Scene", id } } };
    }
    const personal = PERSONAL[op];
    if (personal) {
      let id = String(vars.id ?? ((vars.input ?? {}) as { id?: unknown }).id ?? "");
      if (!state) return error("Sign in with an Ether token to save this.", "UNAUTHENTICATED");
      if (op === "UpdateTagFavorite" && id === UNAVAILABLE) return error(`${UNAVAILABLE} is this plugin's own Tag, and cannot be starred.`, "READ_ONLY");
      if (op === "UpdateTagFavorite" && isTagName(id)) {
        const tag = await namedTag(host, id, options);
        if (tag.id === null) return error(tag.why ?? "This Tag was not starred: its Catalogue source did not answer. Try again shortly.", "NOT_FOUND");
        id = tag.id;
      }
      // A Scene's id may be a Local or ThePornDB Scene's; a Performer's, Studio's or Tag's is a Catalogue source's.
      if (!(SCENE_PERSONAL.has(op) ? isSceneId(id) : isSourceId(id))) return error(`No such item: ${id}`, "NOT_FOUND");
      const now = options.now?.() ?? Date.now();
      const run = personal(vars, now, op === "UpdateTagFavorite" ? await idsOfRow(host, "tag", id).catch(() => [id]) : undefined);
      if (typeof run === "string") return error(run, "READ_ONLY");
      // StashFlow counts a play of what says that there is none (`notice.ts`).
      const unplayed = NOT_PLAYED[op];
      if (unplayed && (await playsNothing(host, id).catch(() => false))) return { data: unplayed((await state.records([id]))[id]?.plays ?? 0) };
      const data = await run(state, id);
      // A Favourite's whole history is walked while any Viewer favours it: ThePornDB's
      // (`theporndb/favourites.ts`), and StashDB's or JAVStash's (`stashdb/history.ts`).
      const starred = FAVOURITE_KIND[op];
      if (starred) {
        // The star is saved either way: a history not noted now is wanted by the walks' daily upkeep.
        await favouriteHistoryChanged(host, starred, id, now).catch(() => undefined);
        await boxFavouriteChanged(host, starred, id, now).catch(() => undefined);
      }
      if (reportsPlay(op, vars)) await noteSetup(host, "scenePlayed");
      return { data };
    }
    /** When a source has to have answered for its row or list, for the answer to be in time without it. */
    const untilKept = () => (options.answerBy ?? viewerAnswerBy(undefined, Date.now())) - KEPT_ROW_MS;
    const presets = await answerPresets(op, vars, state, async () => (await trendingTexts(host, options.stashdb ? ["stashdb"] : []))?.name ?? null);
    if (presets) return presets;
    const favourites = state ? await state.favourites() : NO_FAVOURITES;
    const ratings = state && /Performer|Studio/.test(op) ? await state.ratings() : { performer: {}, studio: {} };
    const names = options.names ?? nameLookup(host, options.stashdb);
    // The rows' Scene counts, as this Viewer's lists have them.
    let counts: Promise<IndexCounts> | undefined;
    const counted = () => (counts ??= indexCounts(host, names, async () => Object.keys((await state?.history()) ?? {})));
    const mine = async <K extends NameKind>(kind: K) => ({ starred: favourites[kind], ...(kind === "tag" ? {} : { ratings: ratings[kind as "performer" | "studio"] }), indexed: await counted() });
    /** JAVStash's rows a picker asks for by several ids at once, read in one request. */
    let picked: Map<string, unknown> | undefined;
    const pick = async (kind: NameKind, ids: string[]) => {
      const theirs = ids.filter((id) => sourceOfId(id) === "javstash");
      const site = theirs.length > 1 ? await javStashOf(host, untilKept()).catch(() => null) : null;
      if (site) picked = await javStashRows(host, site, kind, theirs);
    };
    /** One of StashDB's or JAVStash's by its id: as its source has it, or by its kept name while the source is down or has no key. */
    const orKept = async <K extends NameKind, T>(kind: K, id: string, find: (host: Host, db: StashDB, id: string, own: Awaited<ReturnType<typeof mine<K>>>) => Promise<T>) => {
      const own = await mine(kind);
      try {
        const db = sourceOfId(id) === "javstash" ? await javStashOf(host, untilKept()) : await stashdbOf(boundedBy(host, untilKept()), options.stashdb);
        const row = db && picked?.has(id) ? { ...db, [kind]: async () => picked!.get(id)! } : db;
        return row ? await find(host, row, id, own) : await keptRow(host, kind, id, own);
      } catch (caught) {
        const kept = await keptRow(host, kind, id, own);
        if (kept) return kept;
        throw caught;
      }
    };
    let asking: Promise<ListSources> | undefined;
    const sources = () => (asking ??= listSources(host, untilKept(), options.answerBy, options.stashdb));
    const performerById = async (id: string) => {
      if (!isSourceId(id)) return null;
      // One several sources have is shown as StashDB's, else JAVStash's (`theporndb/performer-pair-store.ts`), while that one has a key.
      const shownAs = await stashDbPerformerOf(host.kv, id).catch(() => null);
      const key = shownAs === null ? null : await { stashdb: readApiKey, javstash: readJavStashKey, theporndb: readThePornDBKey, local: async () => null }[sourceOfId(shownAs)](host).catch(() => null);
      const meant = shownAs !== null && key !== null ? shownAs : id;
      const own = await mine("performer");
      if (sourceOfId(meant) === "theporndb") return thePornDBPerformer(host, meant, favourites.performer, options.answerBy, own.indexed);
      return withPicture(host, "performer", (await orKept("performer", meant, findPerformer)) as { id: string; image_path: string | null } | null, own, await sources());
    };
    /** A Studio or Tag opened by an id another source has for it has the Viewer's star and rating of the row that is shown. */
    const asListed = async (kind: "studio" | "tag", id: string) => {
      const given = kind === "tag" ? {} : ratings.studio;
      if (favourites[kind].length === 0 && Object.keys(given).length === 0) return;
      const ids = await idsOfRow(host, kind, id).catch(() => [id]);
      if (!favourites[kind].includes(id) && ids.some((one) => favourites[kind].includes(one))) favourites[kind].push(id);
      const rated = ids.find((one) => given[one] !== undefined);
      if (rated !== undefined) given[id] ??= given[rated]!;
    };
    const tagById = async (given: string) => {
      if (given === UNAVAILABLE) return unavailableTag(await counted());
      const shown = await tagOpened(given);
      return shown && isBarredTag(shown.name) ? null : shown;
    };
    const tagOpened = async (given: string) => {
      const tag = isTagName(given) ? await namedTag(host, given, options) : { id: given };
      if (tag.id === null) return heldTag(given, tag.why, await counted());
      await asListed("tag", tag.id);
      if (sourceOfId(tag.id) === "theporndb") return thePornDBTag(host, tag.id, favourites.tag, options.answerBy, await counted());
      return orKept("tag", tag.id, findTag);
    };
    const asked = (criteria: "performer_filter" | "studio_filter" | "tag_filter") => [(vars.filter ?? {}) as FindFilter, (vars[criteria] ?? {}) as Record<string, unknown>] as const;
    /** A page of the one list of every source (`directory.ts`). */
    const listed = async (kind: NameKind) => {
      const [filter, criteria] = asked(`${kind}_filter`);
      return findRows(host, kind, { filter, criteria, mine: await mine(kind), shown: kind === "performer" ? await listedForViewer(host) : [] }, await sources());
    };
    const groups: GroupContext = { host, viewer: options.viewer ?? null, favourites, names, stashdb: options.stashdb !== undefined };
    // StashFlow's search box is read for names; Kodi's add-on searches as before.
    const reading = readingOf(host, ((vars.filter ?? {}) as FindFilter).q ?? "", options.stashdb, !options.kodi);
    const reader = options.kodi ? null : searchReader(host, options.stashdb, reading.reader);
    const finder = sceneFinder(host, {
      id: options.viewer ?? null,
      names,
      favouritePerformers: favourites.performer,
      ...(state ? { history: () => state.history() } : {}),
      ...(options.answerBy !== undefined ? { answerBy: options.answerBy } : {}),
      ...(reader ? { understand: reader } : {}),
      groups,
      ...(options.stashdb ? { stashdb: options.stashdb } : {}),
      ...(options.kodi ? { shortPages: true } : {}),
      showsUnheld: true,
    });
    const runForGroups: SceneRunner = (filter, sceneFilter) => finder.find(filter, sceneFilter, { words: reading.words, newest: true });
    if (["FindPerformer", "FindStudio", "FindTag"].includes(op) && !options.kodi) await notePageOpened(host, null);
    switch (op) {
      case "GetVersion":
        return { data: { version: { __typename: "Version", version: STASH_VERSION, hash: "", build_time: "" } } };
      case "FindScenes": {
        const filter = (vars.filter ?? {}) as FindFilter;
        const page = filter.page ?? 1;
        const sceneFilter = (vars.scene_filter ?? {}) as Record<string, unknown>;
        // How the search box was read, so a poor search with words no rule understood can be
        // learned from (`src/words/`): asked about at once on page 1 (`inline.ts`), else later.
        let heard: { q: string; meant: Understood | null } | null = null;
        const hear = (q: string, meant: Understood | null) => {
          heard = { q, meant };
        };
        // A poor search on page 1: words the rules left, and not answered by the fallback or a
        // title (`title-search.ts`), nor a Scene's title being the search. `recordMiss` and
        // `learnInline` then also want fewer than 10 Scenes and a word not yet learned or tried.
        const poor = (found: IndexedPage) => {
          const h = heard as { q: string; meant: Understood | null } | null;
          if (!h || page > 1) return null;
          if (found.count > 0 && (found.answeredBy !== "read" || found.items.some((i) => titlesOf(i).some((title) => isTitleOf(h.q, title))))) return null;
          return { q: h.q, left: leftoverWords(h.q, h.meant) };
        };
        const find = () => finder.find(filter, sceneFilter, { words: reading.words, heard: hear });
        let found = await find();
        const first = poor(found);
        if (first) {
          // Ask the model about this search's words now (Ether v0.3.18, `complete+search`); when it
          // learned something in time, read the search again with it.
          const inline = await learnInline(host, first.q, first.left, found.count, { ...(options.stashdb ? { db: options.stashdb } : {}), ...(options.answerBy !== undefined ? { answerBy: options.answerBy } : {}) });
          heard = null;
          if (inline.learned > 0) found = await find();
          // What is still poor is recorded for the learning job, as before.
          const after = inline.learned > 0 ? poor(found) : first;
          if (after && !inline.nothingToAsk) await recordMiss(host, after.q, after.left, found.count);
        }
        const { items, count } = found;
        const names = await namesShown(host);
        const states = state ? await state.scenes(items.map((i) => i.id)) : new Map();
        const scenes = await filledIn(boundedBy(host, Math.min(Date.now() + DETAILS_MS, options.answerBy ?? Infinity)), options.stashdb, items.map((i) => toStashScene(i, states.get(i.id), undefined, options.kodi, names)));
        return { data: { findScenes: { __typename: "FindScenesResultType", count, scenes: options.kodi ? scenes : await withKeptPortraits(host, scenes) } } };
      }
      case "FindScene": {
        const id = String(vars.id ?? "");
        if (!options.kodi) await notePageOpened(host);
        const item = await findOrHold(host, id, options.answerBy, options.stashdb);
        if (!item) return { data: { findScene: null } };
        // Opened: its lookup record restarts its Rolling window (`rolling-window/seen.ts`).
        await noteLookedUp(host, [item.id]);
        // Kodi asks for one Scene only to play it, and reports no play (`status/setup.ts`).
        if (options.kodi) await playAsked(host, item.id);
        const states = state ? await state.scenes([item.id]) : new Map();
        // The Scene's Local files, best first; the Viewer's remembered version plays as Direct
        // (`versions.ts`). Opening a Scene with a Local file has its Releases searched in the
        // background (`asked.ts`), so the menu can offer them next time.
        const local = await localFileSources(host, item.id);
        if (local.length > 0) await askForReleases(host, item);
        const chosen = await chosenVersion(host, options.viewer, item.id);
        const ticket = await directTicket(host, item.id, chosen, options);
        // Kodi's add-on selects the streams on the Scene itself; it gets Direct alone, as before
        // (it plays `paths.stream`, or a stream labelled DASH).
        const releases = options.kodi ? [] : await storedReleases(host, item.id);
        // The file details name the Release Direct play tries first (`withReleaseFile`), in Play's own order.
        // A Local file plays first, unless the Viewer chose a Release: then its probed details show.
        const localFirst = chosen && !isLocalSourceId(chosen) ? undefined : (local.find((l) => l.id === chosen) ?? local[0]);
        const first = options.kodi || localFirst ? null : await defaultRelease(host, item.id, options.away === true);
        // StashFlow plays this address. A ticket goes past the plugin, which keeps the player waiting while
        // a Scene is searched for first (`search-wait.ts`).
        // Nor does one where nothing was found, which says so there and on the page (`notice.ts`).
        const now = options.now?.() ?? Date.now();
        const notice = options.kodi ? null : await lastFoundNothing(host, item.id, now).catch(() => null);
        const said = notice !== null && notice.until > now;
        // One last searched for by 2.0.0 gets its Tag **Unavailable** here.
        if (notice?.why === "none" && !isUnavailable(item)) await settle(host, item.id, "search", { item }).catch(() => null);
        const plays = said || (!options.kodi && (await mustSearch(host, item.id, now).catch(() => false))) ? streamWhileSearched(item.id) : ticket;
        const whole = toStashScene(item, states.get(item.id), plays, options.kodi, await namesShown(host));
        // Its player would go to the place the Viewer left the Scene at, past the end of what it is given.
        const shown = notice ? { ...whole, details: [noticeText(notice, now), whole.details].filter(Boolean).join("\n\n"), ...(said ? { resume_time: null } : {}) } : whole;
        const scene = (await filledIn(host, options.stashdb, [localFirst ? withLocalFileDetails(shown, localFirst) : withReleaseFile(shown, first)]))[0]!;
        // Birth dates, so StashFlow shows each Performer's age on the Scene's date (`births.ts`).
        const db = await stashdbOf(host, options.stashdb).catch(() => null);
        const shownThere = options.kodi ? { performers: scene.performers } : await portraitsOnPage(host, db, scene.performers, untilKept());
        const births = await birthDates(host, db, { id: item.id, date: scene.date }, scene.performers.map((p) => p.id), Date.now(), shownThere.rows).catch(() => new Map<string, string | null>());
        if (births === "left out") return { data: { findScene: null } };
        const performers = shownThere.performers.map((p) => ({ ...p, birthdate: births.get(p.id) ?? null }));
        // Kodi's add-on asks for a DASH stream of a file higher than its own resolution setting (`play`, `plugin.py`), and there is none.
        const files = options.kodi ? scene.files.map((f) => ({ ...f, height: 0, width: 0 })) : scene.files;
        return { data: { findScene: { ...scene, files, performers, sceneStreams: sceneStreams(item.id, ticket, releases, options.kodi ? [] : local, !options.kodi) } } };
      }
      case "SceneStreams":
      case "SceneStreamsForPlayer": {
        const id = String(vars.id ?? "");
        const item = await findOrHold(host, id, options.answerBy, options.stashdb);
        const chosen = item && !options.kodi ? await chosenVersion(host, options.viewer, id) : undefined;
        const streams = item ? sceneStreams(id, await directTicket(host, id, chosen, options), await storedReleases(host, id), options.kodi ? [] : await localFileSources(host, id), !options.kodi) : [];
        const findScene_ = item ? { __typename: "Scene", id, sceneStreams: streams } : null;
        return { data: op === "SceneStreams" ? { findScene: findScene_ } : { findScene: findScene_, sceneStreams: streams } };
      }
      case "FindPerformers": {
        const ids = idsAsked(vars);
        if (ids) {
          await pick("performer", ids);
          const performers = await eachById(ids, performerById);
          return { data: { findPerformers: { __typename: "FindPerformersResultType", count: performers.length, performers } } };
        }
        const { count, rows } = await listed("performer");
        return { data: { findPerformers: { __typename: "FindPerformersResultType", count, performers: rows } } };
      }
      case "FindPerformer": {
        const shown = await performerById(String(vars.id ?? ""));
        const picture = portraitOf(shown?.image_path ?? "");
        if (shown && picture) await notePortraits(host, [{ id: shown.id, picture }]);
        return { data: { findPerformer: onOwnPage(shown) } };
      }
      case "FindStudios": {
        const { count, rows } = await listed("studio");
        return { data: { findStudios: { __typename: "FindStudiosResultType", count, studios: rows } } };
      }
      case "FindStudio":
        if (!isSourceId(String(vars.id ?? ""))) return { data: { findStudio: null } };
        await asListed("studio", String(vars.id));
        if (sourceOfId(String(vars.id ?? "")) === "theporndb") return { data: { findStudio: await thePornDBStudio(host, String(vars.id), favourites.studio, options.answerBy, await counted()) } };
        return { data: { findStudio: onOwnPage(await withPicture(host, "studio", (await orKept("studio", String(vars.id ?? ""), findStudio)) as { id: string; image_path: string | null } | null, await mine("studio"), await sources())) } };
      // The marker editor's Tag picker asks the same question with fewer fields.
      case "FindTags":
      case "FindMarkerPrimaryTag": {
        const ids = idsAsked(vars);
        if (ids) {
          await pick("tag", ids);
          const tags = await eachById(ids, tagById);
          return { data: { findTags: { __typename: "FindTagsResultType", count: tags.length, tags } } };
        }
        const { count, rows } = await listed("tag");
        const { q, page } = (vars.filter ?? {}) as FindFilter;
        if (meansUnavailable(q)) {
          const own = (page ?? 1) === 1 ? [await unavailableTag(await counted())] : [];
          return { data: { findTags: { __typename: "FindTagsResultType", count: count + 1, tags: [...own, ...rows] } } };
        }
        return { data: { findTags: { __typename: "FindTagsResultType", count, tags: rows } } };
      }
      case "FindTag":
        return { data: { findTag: await tagById(String(vars.id ?? "")) } };
      case "GetStats":
        return {
          data: {
            stats: await stats(fieldsAsked(request.query, op, "stats"), {
              scenes: async () => {
                const { view, ask } = await counted();
                return (await view.page({ ...ask, offset: 0, limit: 1 })).count;
              },
              sizes: async () => listSizes(host, await listedForViewer(host)),
              groups: async () => (await listGroups(groups)).length,
              ...(state ? { history: () => state.history() } : {}),
            }),
          },
        };
      // The plugin's own Groups (`groups.ts`); Kodi's add-on asks for none.
      case "FindGroups":
        return { data: { findGroups: await findGroups(groups, (vars.filter ?? {}) as FindFilter, runForGroups, (vars.group_filter ?? {}) as Record<string, unknown>) } };
      case "FindGroup":
        return { data: { findGroup: await findGroup(groups, String(vars.id ?? ""), runForGroups) } };
      // No Galleries or images (removed 2026-11-25: a Scene's StashDB images as one Gallery added
      // nothing its own page did not show): valid empty answers, so StashFlow shows none.
      case "FindGalleries":
      case "FindGallery":
      case "FindImages":
      case "FindImage":
        return { data: NO_GALLERIES[op] };
      default:
        return error(`This server does not support ${op}.`, "NOT_IMPLEMENTED");
    }
  } catch (caught) {
    if (caught instanceof UnsupportedFilter) return error(caught.message, caught.code);
    if (caught instanceof PageNotFoundYet) return error(caught.message, "PAGE_NOT_FOUND_YET");
    if (caught instanceof NoCatalogueSource) return error(caught.message, "NO_CATALOGUE_SOURCE");
    return error(viewerWords(host, op, caught), "INTERNAL");
  }
}

/**
 * The Performers or Tags a list is asked for by id: StashFlow's pickers read the ones already chosen
 * so (`entity_picker.dart`, v1.48). Null for an ordinary list; as Stash does, an empty `ids` is one.
 */
function idsAsked(vars: Record<string, unknown>): string[] | null {
  const ids = Array.isArray(vars.ids) ? [...new Set(vars.ids.map(String))].slice(0, MAX_DIRECTORY_PAGE) : [];
  return ids.length > 0 ? ids : null;
}

/**
 * Each id's own answer, in the order asked, under the id asked: a picker drops a choice it does not
 * find by it, and a paired Performer or a Tag's bare name is answered as another. One no source has,
 * or whose source has no key now, is left out. One at a time: ThePornDB is asked so.
 */
async function eachById<T extends object>(ids: string[], byId: (id: string) => Promise<T | null>): Promise<T[]> {
  const rows: T[] = [];
  for (const id of ids) {
    const row = await byId(id).catch((caught) => {
      if (caught instanceof NoCatalogueSource) return null;
      throw caught;
    });
    if (row !== null) rows.push({ ...row, id });
  }
  return rows;
}

/** The Tag a Viewer means by its bare name (`tag-ids.ts`). */
async function namedTag(host: Host, name: string, options: GraphQLOptions) {
  const site = await javStashOf(host, options.answerBy).catch(() => null);
  return tagNamed(host, await stashdbOf(host, options.stashdb).catch(() => null), name, (named) => thePornDBTagNamed(host, named, options.answerBy), site && (async (named) => {
    const [found] = await site.tagsNamed([named]).catch(() => [undefined]);
    if (found) await noteNames(host, "tag", [found]);
    return found && found.id;
  }));
}

/**
 * Scenes as FindScenes and FindScene answer them: Studio logos, a Local Scene's Performers' photos,
 * Tag ids (`tag-ids.ts`; a Tag's name stands in while none is known). Asked beside each other, so a
 * slow answer for a logo leaves no Tag without its id.
 */
async function filledIn(host: Host, given: StashDB | undefined, scenes: ReturnType<typeof toStashScene>[]) {
  await readTagIds(host);
  // One client for all, so their requests go to Ether as one call (`stashdbFor`).
  let client: Promise<StashDB> | undefined;
  const connect = () => (client ??= stashdbOf(host, given));
  const [tagged, logos, photos] = await Promise.all([
    connect().then((db) => withTagIds(host, db, scenes), () => withTagIds(host, null, scenes)),
    withStudioLogos(host, connect, scenes),
    withPerformerPhotos(host, connect, scenes),
  ]);
  return tagged.map((s, i) => ({ ...s, studio: logos[i]!.studio, performers: photos[i]!.performers }));
}

/** Scenes with their Studio's logo (`studioLogos`); unchanged when StashDB cannot be asked. */
async function withStudioLogos<T extends { studio: { id: string; image_path: string | null } | null }>(host: Host, connect: () => Promise<StashDB>, scenes: T[]): Promise<T[]> {
  const ids = scenes.flatMap((s) => (s.studio && sourceOfId(s.studio.id) === "stashdb" ? [s.studio.id] : []));
  if (ids.length === 0) return scenes;
  const logos = await connect()
    .then((db) => studioLogos(host, db, ids))
    .catch(() => new Map<string, string | null>());
  return scenes.map((s) => (s.studio && logos.get(s.studio.id) ? { ...s, studio: { ...s.studio, image_path: logos.get(s.studio.id)! } } : s));
}


