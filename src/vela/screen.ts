// The plugin's own screen in Vela, Ether's own app: **All Scenes** (`screens/scenes.json`), every Scene of the Scene index beside the library's page,
// which has the Scenes Ether holds. What a Stash app's list is found with finds these too (`stash/scene-finder.ts`).
//
// - **`scenes`** is a page of the list, as a Stash app's lists have it (`stash/index-list.ts`): Ether draws a card only for a Scene it holds, and only
//   where the Viewer may see it, so those of the page that are not held are fetched and kept first.
// - **In time:** Ether gives a source 4 s (`pluginSourceBudget`, internal/screens/data.go, v0.4.2), and Vela does not ask again by itself for a further
//   page that failed. So the list comes in parts (`InParts`): an answer has the Scenes that are there, few or none, and a cursor for those after (`Place`).
// - **`choices`** are the Studios, Performers or Tags to narrow by (`stash/directory.ts`).
// - **To whom:** Ether shows a screen to every Viewer its rating allows, whatever they may see of the library (`Screens`, internal/screens/documents.go).
//   So a Viewer whom Ether shows no Scene is told nothing (`closed`). Whether Vela shows the library Ether does not say, but it drops from an answer the
//   Scenes that Vela does not show: `shows` holds one, and without it the screen draws neither count, name nor list.

import { listedForViewer } from "../catalogue/filters.ts";
import { withoutLeftOut } from "../catalogue/index-held.ts";
import { KIND, type NameKind } from "../catalogue/kind.ts";
import type { Host } from "../host.ts";
import { json, pluginError, type Response } from "../http.ts";
import { boundedBy } from "../lookups/answer-time.ts";
import { headerOf } from "../request-headers.ts";
import { listSources } from "../stash/directory-details.ts";
import { findRows } from "../stash/directory.ts";
import { indexCounts } from "../stash/index-counts.ts";
import { nameLookup, NoCatalogueSource } from "../stash/known-names.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";
import { searchReader } from "../stash/name-reader.ts";
import { rowsInVela } from "../stash/rows-listed.ts";
import { sceneFinder } from "../stash/scene-finder.ts";
import type { FindFilter, NameLookup } from "../stash/scenes.ts";
import { readingOf } from "../stash/search-words.ts";
import { etherStateOf, viewerOf, ViewerState } from "../stash/viewer-state.ts";
import { StashDBError } from "../stashdb/client.ts";

export const SCREEN_SOURCES = "/ether/v1/screens/scenes/sources/";

/** When the answer has to be on its way, of Ether's 4 s. */
const ANSWER_MS = 3_600;
/** What the sources have to say what the words name, and an id. */
const READ_MS = 1_500;
/** What the sources have for the names to narrow by. */
const NAMES_MS = 2_000;
/** Scenes a page: three rows of a wide window. A source asked by id takes as long as there are Scenes. */
const PAGE = 12;
/** Asks for a page in a row that got no further, before Vela is told it failed and offers its "Try again". */
const MOST_IN_VAIN = 8;
/** Names offered to narrow by. */
const CHOICES = 20;
/** Held Scenes looked at for one the Viewer may see: more than one, as the plugin may leave the first out. */
const LOOKED_AT = 5;
/** How long Ether keeps an answer: as long as it may, or as short, when there is more to come. */
const [KEPT_SEC, SOON_SEC] = [60, 5];

const SORTS = [
  { id: "date", label: "Newest", direction: "DESC" },
  { id: "trending", label: "Trending", direction: "DESC" },
  { id: "title", label: "Title", direction: "ASC" },
  { id: "duration", label: "Longest", direction: "DESC" },
] as const;
const KINDS: { id: NameKind; label: string; criterion: string }[] = [
  { id: "studio", label: "Studios", criterion: "studios" },
  { id: "performer", label: "Performers", criterion: "performers" },
  { id: "tag", label: "Tags", criterion: "tags" },
];

/** Where a list is, as its cursor says. Each ask for a page not found yet has a cursor of its own, as Vela stops at one it had. */
interface Place {
  page: number;
  /** How often the page was asked for, and how many of the last of those got no further. */
  tries: number;
  inVain: number;
  /** Scenes a request to StashDB asks for: half as many when some did not come, as one that is late or fails has none of its Scenes; twice when a page was quick. */
  atOnce: number;
}
const placeOf = (cursor: string): Place => {
  const [page, tries, inVain, atOnce] = cursor.split(".").map((n) => Math.max(0, Math.floor(Number(n)) || 0));
  return { page: page || 1, tries: tries ?? 0, inVain: inVain ?? 0, atOnce: Math.min(PAGE, atOnce || PAGE) };
};
const cursorTo = ({ page, tries = 0, inVain = 0, atOnce }: Partial<Place> & Pick<Place, "page" | "atOnce">): string => [page, tries, inVain, atOnce].join(".");

/** A large count without its end: Vela keeps the pages it added, and the Viewer's place, only while the first page's answer stays as it was, and the index grows by the hour. */
const roughly = (count: number): string => (count < 1_000 ? String(count) : `${String(Math.floor(count / 100) * 100).replace(/\B(?=(\d{3})+$)/g, ",")}+`);

const cards = (items: { id: string }[]) => items.map(({ id }) => ({ $item: { kind: KIND, id } }));
const answer = (value: object, maxAgeSec: number): Response => json(200, { maxAgeSec, value });
/** With a code of its own it does not count against the plugin's health. */
const late = (): Response => pluginError(502, "not_answered", "The Catalogue sources did not answer in time");

/** Who asks, and until when. */
interface Asking {
  viewer: string;
  state: ViewerState;
  /** A Scene the Viewer may see; absent while Ether holds none at all. */
  seen?: { id: string };
  now: number;
  answerBy: number;
}

export async function screenSource(host: Host, route: string, body: Record<string, unknown>, headers: Record<string, string | string[]> | undefined, now = Date.now()): Promise<Response> {
  const viewer = viewerOf(headers);
  if (!viewer) return pluginError(403, "no_viewer", "A screen's source is asked for a Viewer");
  if (route !== "scenes" && route !== "choices") return pluginError(404, "no_source", `no source ${route}`);
  const { items } = await host.kinds!.browse!(KIND, { limit: LOOKED_AT, total: "none" });
  const [seen] = await withoutLeftOut(host, items);
  // Asked with no Viewer's Rules: there are Scenes, and none for them.
  const closed = items.length === 0 && (await host.kinds!.items(KIND, "", 1)).items.length > 0;
  if (closed) return answer(route === "scenes" ? { items: [], shows: [] } : { sorts: [], kinds: [], rows: [] }, SOON_SEC);
  // Ether's 4 s began before the plugin was called (a cold start takes 1 to 2 s of them); its header says when they end, in whole seconds, never late.
  const end = Date.parse(headerOf(headers, "x-ether-deadline"));
  const asking: Asking = { viewer, state: new ViewerState(host.kv, viewer, etherStateOf(host)), ...(seen ? { seen } : {}), now, answerBy: Math.min(now + ANSWER_MS, Number.isFinite(end) ? end : Infinity) };
  const args = (body.args ?? {}) as Record<string, unknown>;
  const said = (name: string) => String(args[name] ?? "").trim();
  return route === "scenes" ? scenes(host, asking, said) : choices(host, asking, said);
}

/** `studio:<id>`, `performer:<id>` or `tag:<id>`, taken apart; null when it is none. */
function narrowedBy(by: string): { kind: (typeof KINDS)[number]; id: string } | null {
  const at = by.indexOf(":");
  const kind = KINDS.find(({ id }) => id === by.slice(0, at));
  return kind ? { kind, id: by.slice(at + 1) } : null;
}

/** Names by id, asked of their source until then. Without a source to ask one is not known; one that does not answer is asked again. */
const namesUntil = (host: Host, until: number): NameLookup => {
  const names = nameLookup(boundedBy(host, until));
  return (kind, ids) =>
    names(kind, ids).catch((caught: unknown) => {
      if (caught instanceof NoCatalogueSource) return [];
      throw caught instanceof StashDBError ? new PageNotFoundYet() : caught;
    });
};

async function scenes(given: Host, { viewer, state, seen, now, answerBy }: Asking, said: (name: string) => string): Promise<Response> {
  const [q, cursor, by] = [said("q"), said("after"), narrowedBy(said("by"))];
  const at = placeOf(cursor);
  const host = boundedBy(given, answerBy);
  const { reader, words } = readingOf(boundedBy(host, now + READ_MS), q, undefined, true);
  const finder = sceneFinder(host, {
    id: viewer, names: namesUntil(host, now + READ_MS), history: () => state.history(), understand: searchReader(host, undefined, reader), answerBy,
    inParts: { of: "vela", rows: rowsInVela, atOnce: at.atOnce },
  });
  const sort = SORTS.find(({ id }) => id === said("sort")) ?? SORTS[0];
  const filter: FindFilter = { ...(q ? { q } : {}), sort: sort.id, direction: sort.direction, page: at.page, per_page: PAGE };
  const criteria = by ? { [by.kind.criterion]: { value: [by.id], modifier: "INCLUDES" } } : {};

  /** Vela keeps the first answer's `count` and `shows` for the pages after. */
  const show = (items: { id: string }[], next?: string, count?: number): Response => {
    const shows = items[0] ?? seen;
    // Vela would go on asking for a list it may not show.
    if (cursor === "" && !shows && next) return late();
    const first = cursor === "" && shows ? { shows: cards([shows]), ...(count ? { count: roughly(count) } : {}) } : {};
    return answer({ items: cards(items), ...first, ...(next ? { next } : {}) }, next && items.length < PAGE ? SOON_SEC : KEPT_SEC);
  };

  try {
    const { items, count, more, hides } = await finder.find(filter, criteria, { words });
    const isQuick = (Date.now() - now) * 2 < answerBy - now;
    const next = more ? cursorTo({ page: at.page + 1, atOnce: isQuick ? Math.min(PAGE, 2 * at.atOnce) : at.atOnce }) : undefined;
    // A Rule may hide some of these, or of the rest of a page that is not full: a count, which has them too, would say so.
    return show(items, next, hides || (more && items.length < PAGE) ? undefined : count);
  } catch (caught) {
    if (!(caught instanceof PageNotFoundYet)) throw caught;
    const inVain = caught.got === "further" ? 0 : at.inVain + 1;
    if (inVain >= MOST_IN_VAIN) return late();
    return show([], cursorTo({ page: at.page, tries: at.tries + 1, inVain, atOnce: caught.got === "further" ? at.atOnce : Math.max(1, Math.floor(at.atOnce / 2)) }));
  }
}

async function choices(given: Host, { state, seen, now, answerBy }: Asking, said: (name: string) => string): Promise<Response> {
  const labels = (list: readonly { id: string; label: string }[]) => list.map(({ id, label }) => ({ id, label }));
  const show = (rows: object[], maxAgeSec: number) => answer({ sorts: labels(SORTS), kinds: labels(KINDS), rows }, maxAgeSec);
  // Ether holds none yet, so whether the Viewer may see any is not known.
  if (!seen) return show([], SOON_SEC);
  const host = boundedBy(given, answerBy);
  const { id: kind } = KINDS.find(({ id }) => id === said("kind")) ?? KINDS[0]!;
  const names = namesUntil(host, now + NAMES_MS);
  const indexed = await indexCounts(host, names, async () => Object.keys(await state.history()), rowsInVela);
  const row = (of: NameKind, { id, name }: { id: string; name: string }, count: number) => ({ id: `${of}:${id}`, name, count: String(count) });
  // A source that refuses or is late takes only its own names away: the sorts and kinds need none.
  let isWhole = true;
  const orNone = <T>(asked: Promise<T[]>): Promise<T[]> => asked.catch(() => ((isWhole = false), []));
  const q = said("find");
  const filter: FindFilter = { ...(q ? { q } : {}), per_page: CHOICES, page: 1, sort: "scenes_count", direction: "DESC" };
  const find = async () => {
    const asked = { filter, criteria: {}, mine: { starred: (await state.favourites())[kind], indexed }, shown: kind === "performer" ? await listedForViewer(host) : [] };
    const { rows } = await findRows(host, kind, asked, await listSources(host, Math.min(now + NAMES_MS, answerBy), answerBy));
    return (rows as { id: string; name: string; scene_count?: number }[]).map((r) => row(kind, r, r.scene_count ?? 0));
  };
  const listed = await orNone(find());
  // The one the list is narrowed by stays among them, whatever else is looked for: it is how the Viewer sees it, and lets it go.
  const by = narrowedBy(said("by"));
  const chosen = async () => {
    const [name] = by ? await names(by.kind.id, [by.id]) : [];
    const count = by && name ? (await indexed.of(by.kind.id, [{ id: by.id, name }]))[0] : 0;
    // Nobody is named whom the list shows no Scene of: a Performer may be left out for their age.
    return by && name && count ? [row(by.kind.id, { id: by.id, name }, count)] : [];
  };
  if (by && !listed.some(({ id }) => id === said("by"))) listed.unshift(...(await orNone(chosen())));
  return show(listed, isWhole ? KEPT_SEC : SOON_SEC);
}
