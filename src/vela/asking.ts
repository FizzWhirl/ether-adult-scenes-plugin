// What the pages of the plugin's screen in Vela share (`vela/screen.ts`): who asks, until when, and how an answer is made.

import type { Host } from "../host.ts";
import { json, pluginError, type Response } from "../http.ts";
import { KIND } from "../catalogue/kind.ts";
import { CATALOGUE_SOURCES } from "../catalogue/source.ts";
import { sourceAsked } from "../catalogue/source-asked.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { boundedBy } from "../lookups/answer-time.ts";
import { nameLookup, NoCatalogueSource } from "../stash/known-names.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";
import type { NameLookup } from "../stash/scenes.ts";
import type { ViewerState } from "../stash/viewer-state.ts";
import { StashDBError } from "../stashdb/client.ts";

/** Who asks, and until when. */
export interface Asking {
  viewer: string;
  state: ViewerState;
  /** A Scene the Viewer may see; absent while Ether holds none at all. */
  seen?: { id: string };
  now: number;
  answerBy: number;
  /** An argument of the source, "" without one. */
  said(name: string): string;
}

/** How long Ether keeps an answer: as long as it may, or as short, when there is more to come. */
export const [KEPT_SEC, SOON_SEC] = [60, 5];
/** When Ether is to ask again by itself for what is not all there: as soon as it does. */
export const AGAIN_SEC = 10;
/** What the sources have to say what the words name, and an id. */
export const READ_MS = 1_500;
/** Asks for a page in a row that got no further, before Vela is told it failed and offers its "Try again". */
const MOST_IN_VAIN = 8;
/** Scenes a page: three rows of a wide window. A source asked by id takes as long as there are Scenes. */
export const PAGE = 12;

export const answer = (value: object, maxAgeSec: number, nextRefreshSec?: number): Response => json(200, { maxAgeSec, ...(nextRefreshSec ? { nextRefreshSec } : {}), value });
/** With a code of its own it does not count against the plugin's health. */
export const late = (): Response => pluginError(502, "not_answered", "The Catalogue sources did not answer in time");

/** Scenes as Ether draws them: it leaves out one the Viewer may not see, or whose library Vela does not show. */
export const cards = (items: { id: string }[]) => items.map(({ id }) => ({ $item: { kind: KIND, id } }));

/** Where a list is, as its cursor says. Each ask for a page not found yet has a cursor of its own, as Vela stops at one it had. */
interface Place {
  page: number;
  /** How often the page was asked for, and how many of the last of those got no further. */
  tries: number;
  inVain: number;
  /** Scenes a request to StashDB asks for: half as many when some did not come, as one that is late or fails has none of its Scenes; twice when a page was quick, or an ask for it got further: a Rule may hide all it brought. */
  atOnce: number;
}
export const placeOf = (cursor: string): Place => {
  const [page, tries, inVain, atOnce] = cursor.split(".").map((n) => Math.max(0, Math.floor(Number(n)) || 0));
  return { page: page || 1, tries: tries ?? 0, inVain: inVain ?? 0, atOnce: Math.min(PAGE, atOnce || PAGE) };
};
export const cursorTo = ({ page, tries = 0, inVain = 0, atOnce }: Partial<Place> & Pick<Place, "page" | "atOnce">): string => [page, tries, inVain, atOnce].join(".");
export const moreAtOnce = ({ atOnce }: Pick<Place, "atOnce">): number => Math.min(PAGE, 2 * atOnce);
/** The cursor to ask for the same page again; null once it was asked for too often in vain. */
function againAt(at: Place, gotFurther: boolean): string | null {
  const inVain = gotFurther ? 0 : at.inVain + 1;
  return inVain >= MOST_IN_VAIN ? null : cursorTo({ page: at.page, tries: at.tries + 1, inVain, atOnce: gotFurther ? moreAtOnce(at) : Math.max(1, Math.floor(at.atOnce / 2)) });
}

/** The answer to an ask whose page is not found yet: the same page again, without a Scene so far, or none once that was in vain too often. */
export function askAgain(at: Place, caught: unknown, show: (next: string) => Response | Promise<Response>): Response | Promise<Response> {
  if (!(caught instanceof PageNotFoundYet)) throw caught;
  const next = againAt(at, caught.got === "further");
  return next === null ? late() : show(next);
}

/** Why the page has no Scene at all: they are yet to come ("soon"), no source is asked for any ("key"), or none is listed ("none"). */
export async function whyNone(host: Host, seen: Asking["seen"]): Promise<"soon" | "key" | "none"> {
  // One that cannot be told is asked.
  const asked = await Promise.all(CATALOGUE_SOURCES.map((source) => sourceAsked(host, source).catch(() => true)));
  if (!asked.includes(true)) return seen ? "none" : "key";
  const { count } = await (await sceneIndex(host).at()).page({ query: {}, offset: 0, limit: 1 });
  return count === 0 ? "soon" : "none";
}

const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
/** "1 Scene", "24 Scenes". */
export const counted = (n: number, one: string): string => `${grouped(n)} ${n === 1 ? one : `${one}s`}`;
/** The count of a list, a large one without its end: Vela keeps the pages it added, and the Viewer's place, only while the first page's answer stays as it was, and the index grows by the hour. */
export const roughly = (n: number, one: string): string => (n < 1_000 ? counted(n, one) : `${grouped(Math.floor(n / 100) * 100)}+ ${one}s`);

/** Names by id, asked of their source until then. Without a source to ask one is not known; one that does not answer is asked again. */
export const namesUntil = (host: Host, until: number): NameLookup => {
  const names = nameLookup(boundedBy(host, until));
  return (kind, ids) =>
    names(kind, ids).catch((caught: unknown) => {
      if (caught instanceof NoCatalogueSource) return [];
      throw caught instanceof StashDBError ? new PageNotFoundYet() : caught;
    });
};
