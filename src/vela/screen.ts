// The plugin's own screen in Vela, Ether's own app: **Scenes**, which takes the place of the library's page there (`libraryKind`, manifest.json) and has every
// Scene of the Scene index, whether Ether holds it or not. Two documents draw it, each from sources asked here:
//
// - **`screens/index.json`**, the page the entry opens: Home, Scenes, Performers, Studios and Tags. They are one page with a param (`view`), as Vela opens any other page
//   of a screen over the one before, without its navigation bar. `browse` is what the view has, a page at a time; `views` are its tabs; `row` is a row of Home (`scene-lists.ts`).
// - **`screens/scenes.json`**, a list opened from it: "See all" of a row, a Performer, a Studio or a Tag. `scenes` are its Scenes, `head` its name and picture.
//
// - **In time:** Ether gives a source 4 s (`pluginSourceBudget`, internal/screens/data.go, v0.4.2).
// - **To whom:** Ether shows a screen to every Viewer its rating allows, whatever they may see of the library (`Screens`, internal/screens/documents.go).
//   So a Viewer whom Ether shows no Scene is told nothing (`closed`). Whether Vela shows the library Ether does not say, but it drops from an answer the
//   Scenes that Vela does not show: `shows` holds one, and without it the pages draw neither count nor name.

import { withoutLeftOut } from "../catalogue/index-held.ts";
import { KIND, type NameKind } from "../catalogue/kind.ts";
import type { Host } from "../host.ts";
import { pluginError, type Response } from "../http.ts";
import { withinUnits } from "../index/units.ts";
import { headerOf } from "../request-headers.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";
import { etherStateOf, viewerOf, ViewerState } from "../stash/viewer-state.ts";
import { answer, type Asking, cards, KEPT_SEC, late, SOON_SEC } from "./asking.ts";
import { nameHead, namePage } from "./name-lists.ts";
import { homeListName, laterRow, narrowedBy, row, scenes } from "./scene-lists.ts";

export const SCREEN_SOURCES = "/ether/v1/screens/scenes/sources/";

/** When the answer has to be on its way, of Ether's 4 s. */
const ANSWER_MS = 3_600;
/** When the last of the index is read for it: what was under way then is still finished, and kept for the next ask. */
const LAST_READ_MS = 3_200;
/** What a source may spend of Ether's 40,000 units on time and on the index's reads (`index/units.ts`): the rest is for that, and what else it asks of Ether. */
const MOST_UNITS = 30_000;
/** Held Scenes looked at for one the Viewer may see: more than one, as the plugin may leave the first out. */
const LOOKED_AT = 5;

/** The views of the first page: as its tabs name them, and what its search field looks for. */
const VIEWS: { id: string; label: string; find: string; names?: NameKind }[] = [
  { id: "home", label: "Home", find: "Search Scenes" },
  { id: "scenes", label: "Scenes", find: "Search Scenes" },
  { id: "performers", label: "Performers", find: "Search Performers", names: "performer" },
  { id: "studios", label: "Studios", find: "Search Studios", names: "studio" },
  { id: "tags", label: "Tags", find: "Search Tags", names: "tag" },
];

type Source = (host: Host, asking: Asking) => Promise<Response>;
const SOURCES: Record<string, Source> = {
  browse,
  row,
  scenes: (host, asking) => scenes(host, asking, asking.said("by"), {}),
  head,
  // By itself, so that a view that fails leaves its tabs to choose another.
  views: async () => answer({ views: VIEWS.map(({ id, label }) => ({ id, label })) }, KEPT_SEC),
};

export async function screenSource(host: Host, route: string, body: Record<string, unknown>, headers: Record<string, string | string[]> | undefined, now = Date.now()): Promise<Response> {
  const viewer = viewerOf(headers);
  if (!viewer) return pluginError(403, "no_viewer", "A screen's source is asked for a Viewer");
  const source = Object.hasOwn(SOURCES, route) ? SOURCES[route] : undefined;
  if (!source) return pluginError(404, "no_source", `no source ${route}`);
  try {
    return await withinUnits(host, { units: MOST_UNITS, until: now + LAST_READ_MS }, () => asked(host, route, source, viewer, body, headers, now));
  } catch (caught) {
    if (!(caught instanceof PageNotFoundYet)) throw caught;
    // Before the source had anything to say; Ether asks for a row again by itself.
    return route === "row" ? laterRow(host, viewer, String((body.args as { of?: unknown } | undefined)?.of ?? ""), { items: [] }, now) : late();
  }
}

async function asked(host: Host, route: string, source: Source, viewer: string, body: Record<string, unknown>, headers: Record<string, string | string[]> | undefined, now: number): Promise<Response> {
  const { items } = await host.kinds!.browse!(KIND, { limit: LOOKED_AT, total: "none" });
  const [seen] = await withoutLeftOut(host, items);
  const args = (body.args ?? {}) as Record<string, unknown>;
  const said = (name: string) => String(args[name] ?? "").trim();
  // Asked with no Viewer's Rules: there are Scenes, and none for them.
  const closed = items.length === 0 && (await host.kinds!.items(KIND, "", 1)).items.length > 0;
  if (closed) return answer({ ...(route === "browse" ? { view: said("view") } : {}), items: [], shows: [] }, SOON_SEC);
  // Ether's 4 s began before the plugin was called (a cold start takes 1 to 2 s of them); its header says when they end, in whole seconds, never late.
  const end = Date.parse(headerOf(headers, "x-ether-deadline"));
  const answerBy = Math.min(now + ANSWER_MS, Number.isFinite(end) ? end : Infinity);
  return source(host, { viewer, state: new ViewerState(host.kv, viewer, etherStateOf(host)), ...(seen ? { seen } : {}), now, answerBy, said });
}

/** What a view of the first page has, and which it is: Vela knows no param nobody chose yet. Home has its rows' sources for that, until words are typed. */
async function browse(host: Host, asking: Asking): Promise<Response> {
  const { seen, said } = asking;
  const view = VIEWS.find(({ id }) => id === said("view")) ?? VIEWS[0]!;
  const head = { view: view.id, find: view.find };
  if (view.names) return namePage(host, asking, view.names, head);
  if (view.id === "home" && said("q") === "") return answer({ ...head, items: [], ...(seen ? { shows: cards([seen]) } : {}) }, seen ? KEPT_SEC : SOON_SEC);
  return scenes(host, asking, "", head);
}

/** What a list opened from the first page is called, and the picture of whom it is of; nothing for one that has no Scene listed. */
async function head(host: Host, asking: Asking): Promise<Response> {
  const by = asking.said("by");
  const narrowed = narrowedBy(by);
  if (narrowed) return answer({ of: narrowed.kind, ...(await nameHead(host, asking, narrowed.kind, narrowed.id)) }, KEPT_SEC);
  const name = await homeListName(host, asking, by);
  return answer({ ...(name === null ? {} : { name }) }, KEPT_SEC);
}
