// The plugin's own screen in Vela, Ether's own app: **All Scenes** (`screens/scenes.json`), every Scene of the Scene index beside the library's page,
// which has the Scenes Ether holds. What a Stash app's list is found with finds these too (`stash/scene-finder.ts`).
//
// - **`scenes`** is a page of the list. Ether draws a card only for a Scene it holds, and only where the Viewer may see it, so those of the page that
//   are not held are fetched and kept first, as for any list (`lookups/by-id.ts`).
// - **In time:** Ether gives a source 4 s (`pluginSourceBudget`, internal/screens/data.go, v0.4.2), and Vela does not ask again by itself for a further
//   page that failed. So a page comes in parts: an answer has the Scenes that are there and a cursor for the rest of the page (`Place`). What did
//   not come and the pages after are left to Background work (`lookups/fetch-ahead.ts`), which has longer.
// - **`choices`** are the Studios, Performers or Tags to narrow by (`stash/directory.ts`).
// - **To whom:** Ether shows a screen to every Viewer its rating allows, whatever they may see of the library (`Screens`, internal/screens/documents.go).
//   So a Viewer whom Ether shows no Scene is told nothing (`closed`). Whether Vela shows the library Ether does not say, but it drops from an answer the
//   Scenes that Vela does not show: `shows` holds one, and without it the screen draws neither count, name nor list.

import { listedForViewer } from "../catalogue/filters.ts";
import { markedHeld, withoutLeftOut } from "../catalogue/index-held.ts";
import { KIND, type NameKind } from "../catalogue/kind.ts";
import type { Host } from "../host.ts";
import { json, pluginError, type Response } from "../http.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { boundedBy, WRITE_MS } from "../lookups/answer-time.ts";
import { fetchToKeep, keepFetched } from "../lookups/by-id.ts";
import { fetchAhead } from "../lookups/fetch-ahead.ts";
import { headerOf } from "../request-headers.ts";
import { noteLookedUp } from "../rolling-window/seen.ts";
import { listSources } from "../stash/directory-details.ts";
import { findRows } from "../stash/directory.ts";
import { indexCounts } from "../stash/index-counts.ts";
import { nameLookup } from "../stash/known-names.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";
import { searchReader } from "../stash/name-reader.ts";
import { rowsInVela } from "../stash/rows-listed.ts";
import { heldScenes } from "../stash/scene-browse.ts";
import { sceneFinder } from "../stash/scene-finder.ts";
import type { FindFilter } from "../stash/scenes.ts";
import { readingOf } from "../stash/search-words.ts";
import { etherStateOf, viewerOf, ViewerState } from "../stash/viewer-state.ts";

export const SCREEN_SOURCES = "/ether/v1/screens/scenes/sources/";

/** When the answer has to be on its way, of Ether's 4 s. */
const ANSWER_MS = 3_600;
/** Kept back from the answer's end, past the writing of what came. */
const AFTER_MS = 500;
/** What StashDB has to say what the words name. */
const READ_MS = 1_500;
/** What the sources have for the names to narrow by. */
const NAMES_MS = 2_000;
/** Scenes a page: three rows of a wide window. A source asked by id takes as long as there are Scenes. */
const PAGE = 12;
/** Pages after this one left to Background work. */
const PAGES_AHEAD = 3;
/** Asks for the last page of a list, before Vela is told it failed and offers its "Try again". */
const MOST_TRIES = 8;
/** Pages one after another that a Viewer's Rules hide whole, before the list ends. */
const MOST_EMPTY = 10;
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

/** Where a list is, as its cursor says. Each ask for the rest of a page has a cursor of its own, as Vela stops at one it had. */
interface Place {
  page: number;
  /** How often the page was asked for. */
  tries: number;
  /** The Scenes of it shown (`markOf`). */
  shown: string[];
  /** The pages before it with none. */
  empty: number;
  /** Scenes to ask of their source at once: halved when none came in time, doubled when they came with as much to spare. */
  atOnce: number;
}
const placeOf = (cursor: string): Place => {
  const [page, tries, shown = "", empty, atOnce] = cursor.split(".");
  return { page: Number(page) || 1, tries: Number(tries) || 0, shown: shown.match(/.{6}/g) ?? [], empty: Number(empty) || 0, atOnce: Number(atOnce) || PAGE };
};
const cursorTo = ({ page, tries = 0, shown = [], empty = 0, atOnce = PAGE }: Partial<Place> & { page: number }): string => [page, tries, shown.join(""), empty, atOnce].join(".");
/** An id's end, which tells the Scenes of a page apart: StashDB's ids begin with the time they were made. */
const markOf = (id: string): string => id.slice(-6);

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

async function scenes(host: Host, { viewer, state, seen, now, answerBy }: Asking, said: (name: string) => string): Promise<Response> {
  const [q, cursor, by] = [said("q"), said("after"), narrowedBy(said("by"))];
  const at = placeOf(cursor);
  const { page, shown } = at;
  const history = () => state.history();
  const { reader, words } = readingOf(boundedBy(host, now + READ_MS), q, undefined, true);
  const finder = sceneFinder(host, { id: viewer, names: nameLookup(host), history, understand: searchReader(host, undefined, reader), answerBy, rows: rowsInVela });
  const sort = SORTS.find(({ id }) => id === said("sort")) ?? SORTS[0];
  const filter: FindFilter = { ...(q ? { q } : {}), sort: sort.id, direction: sort.direction };
  const criteria = by ? { [by.kind.criterion]: { value: [by.id], modifier: "INCLUDES" } } : {};
  const isNew = ({ id }: { id: string }) => !shown.includes(markOf(id));

  /** `hid`: a Rule hid some of these; a count, which has them too, would say so. Vela keeps the first answer's `count` and `shows` for the pages after. */
  const show = (items: { id: string }[], { count, hid, next }: { count: number; hid: boolean; next?: string }): Response => {
    const shows = items[0] ?? seen;
    // Vela would go on asking for a list it may not show.
    if (cursor === "" && !shows && next) return late();
    const first = cursor === "" && shows ? { shows: cards([shows]), ...(count > 0 && !hid ? { count: roughly(count) } : {}) } : {};
    const inParts = shown.length > 0 || (next !== undefined && placeOf(next).page === page);
    return answer({ items: cards(items), ...first, ...(next ? { next } : {}) }, inParts ? SOON_SEC : KEPT_SEC);
  };

  const rows = await rowsInVela(host, await sceneIndex(host).at(), async () => Object.keys(await history()));
  const { ids, count } = await finder.ids(filter, criteria, rows, (page - 1) * PAGE, (1 + PAGES_AHEAD) * PAGE);
  const held = await markedHeld(host, ids);
  const own = ids.slice(0, PAGE);
  const wanted = own.filter((id) => !held.has(id));
  const { missing, atOnce } = await fetchSome(host, wanted, at.atOnce, answerBy);
  await fetchAhead(host, `vela ${viewer}`, [...missing, ...ids.slice(PAGE).filter((id) => !held.has(id))], { hides: true });
  const came = own.filter((id) => !missing.includes(id));
  const visible = await heldScenes(host, came);
  const hid = visible.length < came.length;
  const there = visible.filter(isNew);
  await noteLookedUp(host, there.map(({ id }) => id));
  if (missing.length > 0) {
    if (missing.length === wanted.length && at.atOnce === 1) return late();
    return show(there, { count, hid, next: cursorTo({ ...at, tries: at.tries + 1, shown: [...shown, ...there.map(({ id }) => markOf(id))], atOnce }) });
  }
  if (own.length === PAGE) {
    // Not filled up with later Scenes where a Rule hides some, as the finder's page is: a grid takes a short page, and 4 s are too few to look far.
    const empty = shown.length + there.length === 0 ? at.empty + 1 : 0;
    return show(there, { count, hid, ...(page * PAGE < count && empty < MOST_EMPTY ? { next: cursorTo({ page: page + 1, empty, atOnce }) } : {}) });
  }
  // The list's last page, or a search that finds few: its sources are asked beside the index.
  try {
    const found = await finder.find({ ...filter, page, per_page: PAGE }, criteria, { words });
    const more = page * PAGE < found.count;
    return show(found.items.filter(isNew), { count: found.count, hid: hid || found.items.length < Math.min(PAGE, found.count - (page - 1) * PAGE), ...(more ? { next: cursorTo({ page: page + 1 }) } : {}) });
  } catch (caught) {
    if (!(caught instanceof PageNotFoundYet)) throw caught;
    if (at.tries >= MOST_TRIES) return late();
    return show([], { count, hid, next: cursorTo({ ...at, tries: at.tries + 1 }) });
  }
}

/** Fetches and keeps so many of these, if they come in time: those still missing, and how many to ask at once the next time. */
async function fetchSome(host: Host, wanted: string[], atOnce: number, answerBy: number): Promise<{ missing: string[]; atOnce: number }> {
  const some = wanted.slice(0, atOnce);
  if (some.length === 0) return { missing: [], atOnce };
  const from = Date.now();
  const until = answerBy - AFTER_MS - some.length * WRITE_MS;
  const { scenes } = await fetchToKeep(host, some, until);
  if (scenes.size === 0) return { missing: wanted, atOnce: Math.max(1, Math.floor(some.length / 2)) };
  const quick = (Date.now() - from) * 2 < until - from;
  // A Rule may hide them: those shown are noted as looked up. When Ether writes nothing now, it is as if they had not come.
  const kept = await keepFetched(host, [...scenes.values()].filter((scene) => scene !== null), Date.now(), { lookedUp: false }).then(() => true, () => false);
  return { missing: kept ? wanted.filter((id) => !scenes.has(id)) : wanted, atOnce: quick ? Math.min(PAGE, 2 * atOnce) : atOnce };
}

async function choices(host: Host, { state, seen, now, answerBy }: Asking, said: (name: string) => string): Promise<Response> {
  const labels = (list: readonly { id: string; label: string }[]) => list.map(({ id, label }) => ({ id, label }));
  const show = (rows: object[], maxAgeSec: number) => answer({ sorts: labels(SORTS), kinds: labels(KINDS), rows }, maxAgeSec);
  // Ether holds none yet, so whether the Viewer may see any is not known.
  if (!seen) return show([], SOON_SEC);
  const { id: kind } = KINDS.find(({ id }) => id === said("kind")) ?? KINDS[0]!;
  const names = nameLookup(host);
  const indexed = await indexCounts(host, names, async () => Object.keys(await state.history()), rowsInVela);
  const row = (of: NameKind, { id, name }: { id: string; name: string }, count: number) => ({ id: `${of}:${id}`, name, count: String(count) });
  const q = said("find");
  const filter: FindFilter = { ...(q ? { q } : {}), per_page: CHOICES, page: 1, sort: "scenes_count", direction: "DESC" };
  const asked = { filter, criteria: {}, mine: { starred: (await state.favourites())[kind], indexed }, shown: kind === "performer" ? await listedForViewer(host) : [] };
  const found = await listSources(host, Math.min(now + NAMES_MS, answerBy), answerBy).then((sources) => findRows(host, kind, asked, sources)).catch((caught) => {
    if (caught instanceof PageNotFoundYet) return null;
    throw caught;
  });
  const listed = ((found?.rows ?? []) as { id: string; name: string; scene_count?: number }[]).map((r) => row(kind, r, r.scene_count ?? 0));
  // The one the list is narrowed by stays among them, whatever else is looked for: it is how the Viewer sees it, and lets it go.
  const by = narrowedBy(said("by"));
  if (by && !listed.some(({ id }) => id === said("by"))) {
    const [name] = await names(by.kind.id, [by.id]);
    if (name) listed.unshift(row(by.kind.id, { id: by.id, name }, (await indexed.of(by.kind.id, [{ id: by.id, name }]))[0] ?? 0));
  }
  return show(listed, found ? KEPT_SEC : SOON_SEC);
}
