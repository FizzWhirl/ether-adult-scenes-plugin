// Which rows of the Scene index a Viewer's lists show, whatever the list asks: each must pass one of
// these queries (`IndexAsk.sources`). A count beside a list is of the same rows, so it asks here too.
//
// - **What to import** as it is now, so changing it shows at once, less the Scenes dated after today
//   unless the Owner lists those (`catalogue/upcoming.ts` holds them back from Ether; the index has them), and less the JAV titles
//   and movies held from when their switch was on. A creator site's stay listed while held: no field of a row tells them.
// - **A source that is asked nothing** (its key removed, or its card off) has only its held Scenes listed: the others
//   could not be shown. They are listed again once it is back, as its rows stay.
// - **A Local file**, or the Viewer's touch: listed whatever What to import says.
// - **Hidden** (`local/file-marks.ts`): never listed.
// - **VR Scenes** are left to VR players while the Owner says so, whatever else would list them; a VR player's own lists always have them (`rowsWithVr`),
//   and the plugin's screen in Vela those Ether holds (`rowsInVela`).

import { filtersForViewer, type CatalogueFilters } from "../catalogue/filters.ts";
import { releasedAt, SCENE_TYPE_FIELD } from "../catalogue/item.ts";
import { settingsForViewer } from "../catalogue/settings.ts";
import { CATALOGUE_SOURCES, type CatalogueSourceName } from "../catalogue/source.ts";
import { sourceAsked } from "../catalogue/source-asked.ts";
import { SHOW_UPCOMING_SETTING, isoDay } from "../catalogue/upcoming.ts";
import { isVrLeftOut, markedScenes, VR_TAGS } from "../catalogue/vr.ts";
import type { Host, KindBrowseQuery } from "../host.ts";
import { HELD_ONLY } from "../index/marks.ts";
import { INDEX_SOURCES, type IndexAsk, type IndexSource, type IndexView } from "../index/scene-index.ts";
import { whatToImport } from "../index/what-to-import.ts";
import { namesShown } from "../javstash/names.ts";
import { LOCAL_FILE_FIELD } from "../local/file-marks.ts";
import { typesLeftOut } from "../theporndb/jav-movies.ts";
import { writeRange } from "../browse/number-range.ts";
import { bothOf } from "./query-both.ts";

/** What a list asks of the rows beside its own query, and a count beside it the same: `any`, one of these. */
export interface RowsAsked {
  any: KindBrowseQuery[];
  /** Sources whose Scenes cannot be fetched, as they are not asked (`sourceAsked`): lists have only those held. */
  heldOnly: IndexSource[];
  /** The genders the Performers screens list. */
  listed: CatalogueFilters["list"];
  /** JAVStash's titles are shown as it has them, so a list by title goes by those. */
  ownTitles?: true;
}

/** The same as the index takes it: rows of every source that pass any of `any`. */
export const askOfRows = ({ any, heldOnly, listed, ownTitles }: RowsAsked): Omit<IndexAsk, "query"> => ({ sources: Object.fromEntries(INDEX_SOURCES.map((source) => [source, any])), heldOnly, listed, ...(ownTitles ? { ownTitles } : {}) });

/** VR Scenes are for VR players alone. */
export const leavesVrOut = async (host: Host): Promise<boolean> => isVrLeftOut(await settingsForViewer(host));

/** Every Scene but the VR Scenes; null while those are not for VR players alone. */
async function flatAlone(host: Host): Promise<KindBrowseQuery | null> {
  if (!(await leavesVrOut(host))) return null;
  const marked = await markedScenes(host, Infinity, Infinity);
  return { excludeFacets: { tags: [...VR_TAGS], ...(marked.length > 0 ? { stashId: marked } : {}) } };
}

/** `rows`, of them those that pass one of `among`. */
const amongThese = (rows: RowsAsked, among: KindBrowseQuery[]): RowsAsked => ({ ...rows, any: among.flatMap((one) => rows.any.map((q) => bothOf(q, one))) });

/** The rows of a Viewer's lists in an app that is no VR player: as `rowsWithVr` has them, less the VR Scenes while those are for VR players alone. */
export async function rowsAsked(...asked: Parameters<typeof rowsWithVr>): Promise<RowsAsked> {
  const [rows, flat] = [await rowsWithVr(...asked), await flatAlone(asked[0])];
  return flat ? amongThese(rows, [flat]) : rows;
}

/** The rows of the plugin's screen in Vela (`vela/screen.ts`): the same, with the VR Scenes Ether holds, as the library's page beside it is Ether's and shows them. */
export async function rowsInVela(...asked: Parameters<typeof rowsWithVr>): Promise<RowsAsked> {
  const [rows, flat] = [await rowsWithVr(...asked), await flatAlone(asked[0])];
  return flat ? amongThese(rows, [flat, { facets: HELD_ONLY }]) : rows;
}

/** The rows of a Viewer's lists, VR Scenes among them. `touched`: the Scenes the Viewer touched, read only when What to import leaves any out. `given`: a source whose client was handed in, so it is asked. */
export async function rowsWithVr(host: Host, view: IndexView, touched: () => Promise<string[]>, given: CatalogueSourceName[] = []): Promise<RowsAsked> {
  const filters = await filtersForViewer(host);
  const heldOnly: IndexSource[] = [];
  // One that cannot be told is asked.
  for (const source of CATALOGUE_SOURCES) if (!given.includes(source) && !(await sourceAsked(host, source).catch(() => true))) heldOnly.push(source);
  return { any: await rowsListed(host, view, filters, touched), heldOnly, listed: filters.list, ...((await namesShown(host)) === "javstash" ? { ownTitles: true as const } : {}) };
}

/** Whether the index has a Scene of one of these values: few installs have, and one that has none reads no Viewer's history for them. */
const anyOfThese = async (view: IndexView, facets: Record<string, string[]>, { list }: CatalogueFilters): Promise<boolean> =>
  (await view.counts([Object.entries(facets).map(([field, values]) => ({ field, values }))], { query: {}, listed: list }))[0]! > 0;

/** What a row must pass one of to be listed. */
async function rowsListed(host: Host, view: IndexView, filters: CatalogueFilters, touched: () => Promise<string[]>): Promise<KindBrowseQuery[]> {
  const settings = await settingsForViewer(host);
  const types: Record<string, string[]> = { [SCENE_TYPE_FIELD]: settings ? typesLeftOut(settings) : [] };
  const chosen = bothOf(whatToImport(filters), (await anyOfThese(view, types, filters)) ? { excludeFacets: types } : {});
  const later = writeRange(releasedAt(isoDay(Date.now()))! + 1, Infinity);
  const shown: KindBrowseQuery = { excludeFacets: { [LOCAL_FILE_FIELD]: ["no"], ...(settings?.[SHOW_UPCOMING_SETTING] === true ? {} : { released: [later] }) } };
  const imported = bothOf(chosen, shown);
  const local: KindBrowseQuery = { facets: { [LOCAL_FILE_FIELD]: ["yes"] } };
  if (![chosen.facets, chosen.excludeFacets, chosen.empty].some((asked) => Object.keys(asked ?? {}).length > 0)) return [imported, local];
  // Those the rest leaves out are named, as few are: a scroll keeps this question.
  const known = [...(await view.known(await touched())).keys()];
  if (known.length === 0) return [imported, local];
  const { ids } = await view.page({ query: { facets: { stashId: known } }, ...askOfRows({ any: [imported, local], heldOnly: [], listed: filters.list }), offset: 0, limit: known.length });
  const listed = new Set(ids);
  const others = known.filter((id) => !listed.has(id));
  return others.length > 0 ? [imported, local, { facets: { stashId: others }, excludeFacets: { [LOCAL_FILE_FIELD]: ["no"] } }] : [imported, local];
}
