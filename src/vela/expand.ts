// A Studio's or Performer's page in Vela, Ether's own app, filled when someone opens it (#252,
// `browse.expand`, `upstream/contract.md`): their newest Scenes that What to import lists and Ether does
// not hold, from the Scene index.
//
// Ether asks for page after page, a cursor each, and stores what it is given. The first is small, as
// the Viewer waits for it. Each is fetched by id and kept as any Scene looked up, and answered as Ether then has it, so
// Ether changes nothing of it and it leaves as others do (`rolling-window/removal.ts`). A cursor is a place in the list.

import { saidHeld } from "../catalogue/index-held.ts";
import type { Host } from "../host.ts";
import { json, pluginError, type Response } from "../http.ts";
import { HELD_ONLY } from "../index/marks.ts";
import { type IndexView, sceneIndex } from "../index/scene-index.ts";
import { ALSO_NAMED } from "../index/terms.ts";
import type { Person } from "../javstash/names.ts";
import { fetchToKeep, keepFetched } from "../lookups/by-id.ts";
import { fetchAhead } from "../lookups/fetch-ahead.ts";
import { askOfRows, rowsAsked } from "../stash/rows-listed.ts";
import { heldItems } from "./held.ts";
import { anySourceAsked } from "./live-search.ts";

/** The facets the manifest names (`browse.expand`). */
const FACETS = ["studio", "performers"];
/** How far down the list a page is filled: the newest. */
const MOST_SCENES = 200;
/** Scenes the first page fetches: Ether has a Viewer wait 1.8 s for them. */
const FIRST = 20;
/** Scenes any other fetches, a request's worth (`SCENES_BY_ID`, `GRAPH_SCENES`). */
const NEXT = 100;
/** What the sources have to answer a page. */
const FETCH_MS = 8_000;

/** Held Scenes looked through for whose name it is. */
const MOST_READ = 40;

/** JAVStash's Performers of this name, which Ether has from its items: their Latin one mostly, which the index has among a Scene's words, but not whose it is. */
async function javStashNamed(host: Host, view: IndexView, name: string): Promise<string[]> {
  const { ids } = await view.page({ query: { facets: HELD_ONLY, anyOf: [[{ field: ALSO_NAMED, values: [name] }]] }, sources: { javstash: [] }, everyRow: true, offset: 0, limit: MOST_READ });
  const found = new Set<string>();
  for (const item of await heldItems(host, ids)) for (const p of (item.hints as { stash?: { performers?: Person[] } } | undefined)?.stash?.performers ?? []) if (p.latin === name) found.add(p.id);
  return [...found];
}

export async function expandFacet(host: Host, asked: Record<string, unknown>, now = Date.now()): Promise<Response> {
  const { facet, value } = asked;
  if (typeof facet !== "string" || !FACETS.includes(facet) || typeof value !== "string" || !value || !(await anySourceAsked(host))) return json(200, { items: [] });
  const from = Number(asked.cursor) || 0;
  const view = await sceneIndex(host).at();
  // No Viewer is named, so none is asked what they touched.
  const rows = askOfRows(await rowsAsked(host, view, async () => []));
  const theirs = facet === "performers" ? await javStashNamed(host, view, value) : [];
  const named = theirs.length > 0 ? { anyOf: [[{ field: facet, values: [value] }, { field: "performerIds", values: theirs }]] } : { facets: { [facet]: [value] } };
  const { ids } = await view.page({ query: { ...named, sort: "released:desc" }, ...rows, offset: from, limit: MOST_SCENES - from });
  const held = await saidHeld(host, ids);
  const wanted = ids.filter((id) => !held.has(id)).slice(0, from === 0 ? FIRST : NEXT);
  if (wanted.length === 0) return json(200, { items: [] });
  const { scenes: fetched } = await fetchToKeep(host, wanted, now + FETCH_MS);
  // Those that did not come in time are held when the page is asked for again.
  await fetchAhead(host, `vela/${facet}/${value}`, wanted.filter((id) => !fetched.has(id)));
  if (fetched.size === 0) return pluginError(502, "not_answered", "The Catalogue sources did not answer in time");
  await keepFetched(host, [...fetched.values()].filter((s) => s !== null), now, { listed: true });
  const items = await heldItems(host, wanted.filter((id) => fetched.get(id)));
  // One source may be down: its Scenes are passed over, and the page is asked for again another day.
  const gone = ids.indexOf(wanted.at(-1)!) + 1;
  return json(200, { items, ...(gone < ids.length ? { cursor: String(from + gone) } : {}) });
}
