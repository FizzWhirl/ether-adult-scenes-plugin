// The Performers, Studios and Tags of the plugin's screen in Vela (`vela/screen.ts`): a page of a grid of them (`namePage`), and the one whose Scenes a
// page has, as its head (`nameHead`). Which they are, their numbers and their order are as a Stash app's lists have them (`stash/directory.ts`).
//
// **Pictures.** Ether fetches a picture a screen names itself, from the hosts the plugin may reach (`AllowNetworkHost`, internal/app/plugin_images.go, v0.4.2), and
// draws an SVG as a PNG (`GetUntrustedURL`, internal/artwork/images.go). So those of StashDB and ThePornDB are named as they are there. JAVStash's are not: its
// rules ask for the plugin's own name with each request and allow few a minute, and the copies the plugin keeps for StashFlow have no address Ether takes here.
// JAVStash is asked nothing for these pages, then, and a row it alone has is drawn by its name.

import { listedForViewer } from "../catalogue/filters.ts";
import type { NameKind } from "../catalogue/kind.ts";
import type { Host } from "../host.ts";
import type { Response } from "../http.ts";
import { boundedBy } from "../lookups/answer-time.ts";
import { type ListSources, listSources, type Mine } from "../stash/directory-details.ts";
import { FAVOURITES_FIRST, findRows, keptRow } from "../stash/directory.ts";
import { indexCounts } from "../stash/index-counts.ts";
import { NoCatalogueSource } from "../stash/known-names.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";
import { rowsInVela } from "../stash/rows-listed.ts";
import type { FindFilter } from "../stash/scenes.ts";
import { logoOf } from "../stash/stash-scene.ts";
import { StashDBError } from "../stashdb/client.ts";
import { AGAIN_SEC, againAt, answer, type Asking, cards, counted, cursorTo, KEPT_SEC, late, namesUntil, PAGE, placeOf, roughly, SOON_SEC } from "./asking.ts";

/** What the sources have for the details of a page. */
const DETAILS_MS = 2_000;
/** Rows a page: whole rows in any window. */
const NAMES = 48;

type Sort = { id: string; label: string } & Pick<FindFilter, "sort" | "direction">;
const MOST_SCENES: Sort = { id: "scenes", label: "Most Scenes", sort: "scenes_count", direction: "DESC" };
const BY_NAME: Sort = { id: "name", label: "Name", sort: "name", direction: "ASC" };
const STARRED_FIRST: Sort = { id: "favourites", label: "Favourites first", sort: FAVOURITES_FIRST, direction: "DESC" };
const WORD: Record<NameKind, string> = { performer: "Performer", studio: "Studio", tag: "Tag" };

/** A row's picture as Ether is to fetch it; none of JAVStash's. */
function pictureOf(link: string | null | undefined): { $image: string } | null {
  const svg = logoOf(link ?? "");
  const url = svg ? `https://stashdb.org/images/${svg}` : link;
  return url && /^https:\/\/(?:stashdb\.org|(?:[a-z]+\.)?theporndb\.net)\//.test(url) ? { $image: url } : null;
}

interface Asked {
  mine: Mine;
  sources: ListSources;
}
/** What the Viewer has of their own, and the sources whose pictures can be drawn. */
async function askedFor(host: Host, { state, now, answerBy }: Asking, kind: NameKind): Promise<Asked> {
  const until = Math.min(now + DETAILS_MS, answerBy);
  const indexed = await indexCounts(host, namesUntil(host, until), async () => Object.keys(await state.history()), rowsInVela);
  return { mine: { starred: (await state.favourites())[kind], indexed }, sources: { ...(await listSources(host, until, answerBy)), javstash: null, newLogos: Infinity } };
}

/** A page of the Performers, Studios or Tags. `head`: what the first page says besides. */
export async function namePage(given: Host, asking: Asking, kind: NameKind, head: object): Promise<Response> {
  const { seen, answerBy, said } = asking;
  // Ether holds no Scene yet, so whether the Viewer may see any is not known.
  if (!seen) return answer({ ...head, items: [], empty: "soon" }, SOON_SEC, AGAIN_SEC);
  const [q, cursor] = [said("q"), said("after")];
  const at = placeOf(cursor);
  const host = boundedBy(given, answerBy);
  const { mine, sources } = await askedFor(host, asking, kind);
  const sorts = [MOST_SCENES, BY_NAME, ...(mine.starred.length > 0 ? [STARRED_FIRST] : [])];
  const { sort, direction } = sorts.find(({ id }) => id === said("sort")) ?? sorts[0]!;
  // A search lists the best first.
  const filter: FindFilter = { ...(q ? { q } : { sort, direction }), page: at.page, per_page: NAMES };
  const show = (items: object[], maxAgeSec: number, next?: string, count = 0): Response => {
    const first = cursor !== "" ? {} : {
      ...head, of: kind, shows: cards([seen]), sorts: q ? [] : sorts.map(({ id, label }) => ({ id, label })), ...(count > 0 ? { count: roughly(count, WORD[kind]) } : {}),
      ...(items.length === 0 && !next ? { empty: q ? "words" : "none" } : {}),
    };
    return answer({ items, ...first, ...(next ? { next } : {}) }, maxAgeSec);
  };
  try {
    const { count, rows } = await findRows(host, kind, { filter, criteria: {}, mine, shown: kind === "performer" ? await listedForViewer(host) : [] }, sources);
    const items = (rows as { id: string; name: string; scene_count: number; image_path: string | null; favorite: boolean }[]).map((r) => ({
      id: `${kind}:${r.id}`, name: r.name, count: counted(r.scene_count, "Scene"), image: pictureOf(r.image_path), ...(r.favorite ? { favourite: true } : {}),
    }));
    // A source that was late leaves its rows without pictures.
    const isBare = kind !== "tag" && items.every(({ image }) => image === null);
    return show(items, isBare ? SOON_SEC : KEPT_SEC, items.length > 0 && at.page * NAMES < count ? cursorTo({ page: at.page + 1, atOnce: PAGE }) : undefined, count);
  } catch (caught) {
    if (caught instanceof NoCatalogueSource) return show([], SOON_SEC);
    if (!(caught instanceof PageNotFoundYet || caught instanceof StashDBError)) throw caught;
    const next = againAt(at, caught instanceof PageNotFoundYet && caught.got === "further");
    return next === null ? late() : show([], SOON_SEC, next);
  }
}

/** The name and picture of one of them. Nobody is named whom the lists show no Scene of: a Performer may be left out for their age. */
export async function nameHead(given: Host, asking: Asking, kind: NameKind, id: string): Promise<{ name: string; image: { $image: string } | null } | null> {
  const host = boundedBy(given, asking.answerBy);
  const { mine, sources } = await askedFor(host, asking, kind);
  const row = await keptRow(host, kind, id, mine, sources);
  return row && row.scene_count > 0 ? { name: row.name, image: pictureOf(row.image_path) } : null;
}
