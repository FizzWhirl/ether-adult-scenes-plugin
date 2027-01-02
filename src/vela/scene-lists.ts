// The Scenes of the plugin's screen in Vela (`vela/screen.ts`): a page of a grid (`scenes`), and a row of Home (`row`).
//
// - **What a Stash app's list is found with finds these too** (`stash/scene-finder.ts`): Ether draws a card only for a Scene it holds, and only where the
//   Viewer may see it, so those that are not held are fetched and kept first.
// - **A grid** comes piecemeal (`Piecemeal`): Vela does not ask again by itself for a further page that failed, so an answer has the Scenes that are there, few
//   or none, and a cursor for those after (`Place`).
// - **A row** is not paged by Vela, and Home is opened often. So it is the list's first Scenes alone (`PageAsked.alone`), those that come in `ROW_MS`: Background
//   work is left the others, and Ether asks for the row again soon until it has them. Until then it is as it was last (`kept-rows.ts`).

import type { NameKind } from "../catalogue/kind.ts";
import { isoDay } from "../catalogue/upcoming.ts";
import type { Host } from "../host.ts";
import type { Response } from "../http.ts";
import { boundedBy } from "../lookups/answer-time.ts";
import { FAVOURITES_GROUP, groupById, MATCHED_GROUP, PREPARED_GROUP, TRENDING_GROUP, UNMATCHED_GROUP, type GroupContext } from "../stash/groups.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";
import { searchReader } from "../stash/name-reader.ts";
import { rowsInVela } from "../stash/rows-listed.ts";
import { sceneFinder } from "../stash/scene-finder.ts";
import type { FindFilter } from "../stash/scenes.ts";
import { readingOf } from "../stash/search-words.ts";
import { keepRow, lastRow } from "./kept-rows.ts";
import { AGAIN_SEC, answer, askAgain, type Asking, cards, cursorTo, KEPT_SEC, late, moreAtOnce, namesUntil, PAGE, placeOf, READ_MS, roughly, SOON_SEC, whyNone } from "./asking.ts";

/** Scenes a row of Home has at most: about three widths of a wide window. */
const ROW = 16;
/** What a row has for its answer. Vela asks for the rows together and draws none before the last has come. */
const ROW_MS = 2_500;

/** The newest Scenes are mostly of the last days, and the index finds those without going into every title (`fewReleased`, `index/match.ts`). */
const LATEST_DAYS = [7, 60];

const SORTS = [
  { id: "date", label: "Newest", direction: "DESC" },
  { id: "trending", label: "Trending", direction: "DESC" },
  { id: "title", label: "Title", direction: "ASC" },
  { id: "duration", label: "Longest", direction: "DESC" },
] as const;

/** What a list can be cut down to: Available is StashFlow's Organized (`sceneQuery`, `stash/scenes.ts`). */
const FILTERS: { id: string; label: string; criteria?: Record<string, unknown> }[] = [
  { id: "all", label: "All" },
  { id: "available", label: "Available", criteria: { organized: true } },
];

/** A list Home has a row of. `group`: of one of the plugin's Groups, whose own name it has without a plainer one here; `isOrdered`: in the Group's own order, whatever sort is asked; `isPlayable`: each of its Scenes plays, so there is nothing to cut it down to. */
interface HomeList {
  name?: string;
  group?: string;
  isOrdered?: true;
  isPlayable?: true;
}
const HOME_LISTS: Record<string, HomeList> = {
  latest: { name: "Latest Scenes" },
  trending: { group: TRENDING_GROUP, isOrdered: true },
  favourites: { name: "New from your favourites", group: FAVOURITES_GROUP, isOrdered: true },
  ready: { name: "Ready to play", group: PREPARED_GROUP, isOrdered: true, isPlayable: true },
  files: { name: "Your files with a match", group: MATCHED_GROUP, isPlayable: true },
  unmatched: { name: "Your files without a match", group: UNMATCHED_GROUP, isPlayable: true },
};
const homeList = (id: string): HomeList | undefined => (Object.hasOwn(HOME_LISTS, id) ? HOME_LISTS[id] : undefined);

const groupsOf = async (host: Host, { viewer, state, now }: Asking): Promise<GroupContext> => ({ host, viewer, favourites: await state.favourites(), names: namesUntil(host, now + READ_MS), vr: "held" });

/** The name of a list Home has a row of; null when the Viewer has no such list. */
export async function homeListName(host: Host, asking: Asking, id: string): Promise<string | null> {
  const list = homeList(id);
  if (!list) return null;
  return list.name ?? (await groupById(await groupsOf(host, asking), list.group!))?.name ?? null;
}

const CRITERIA: Record<NameKind, string> = { studio: "studios", performer: "performers", tag: "tags" };
/** `studio:<id>`, `performer:<id>` or `tag:<id>`, taken apart; null when it is none. */
export function narrowedBy(by: string): { kind: NameKind; id: string } | null {
  const at = by.indexOf(":");
  const kind = by.slice(0, Math.max(0, at));
  return Object.hasOwn(CRITERIA, kind) ? { kind: kind as NameKind, id: by.slice(at + 1) } : null;
}
/** The criteria of a list named so: a Home list's, or a Studio's, Performer's or Tag's; every Scene for none. */
function criteriaOf(by: string): Record<string, unknown> {
  const [narrowed, group] = [narrowedBy(by), homeList(by)?.group];
  const among = (id: string) => ({ value: [id], modifier: "INCLUDES" });
  return narrowed ? { [CRITERIA[narrowed.kind]]: among(narrowed.id) } : group ? { groups: among(group) } : {};
}

async function finderOf(host: Host, asking: Asking, q: string, answerBy: number, atOnce: number) {
  const { viewer, state, now } = asking;
  const { reader, words } = readingOf(boundedBy(host, now + READ_MS), q, undefined, true);
  const finder = sceneFinder(host, {
    id: viewer, names: namesUntil(host, now + READ_MS), history: () => state.history(), understand: searchReader(host, undefined, reader), answerBy,
    groups: await groupsOf(host, asking), piecemeal: { of: "vela", rows: rowsInVela, atOnce },
  });
  return { finder, words };
}

/** A page of the list named `by`, or of every Scene. `head`: what the first page says besides. */
export async function scenes(given: Host, asking: Asking, by: string, head: object): Promise<Response> {
  const { seen, now, answerBy, said } = asking;
  const [q, cursor] = [said("q"), said("after")];
  const at = placeOf(cursor);
  const host = boundedBy(given, answerBy);
  const { finder, words } = await finderOf(host, asking, q, answerBy, at.atOnce);
  const sort = SORTS.find(({ id }) => id === said("sort")) ?? SORTS[0];
  const filter: FindFilter = { ...(q ? { q } : {}), sort: sort.id, direction: sort.direction, page: at.page, per_page: PAGE };
  const sorts = homeList(by)?.isOrdered ? [] : SORTS.map(({ id, label }) => ({ id, label }));
  const offered = homeList(by)?.isPlayable ? [] : FILTERS;
  const filters = offered.map(({ id, label }) => ({ id, label }));
  const cutTo = offered.find(({ id }) => id === said("only"))?.criteria;
  /** With both the words and the filter, either may be what leaves none. */
  const whyEmpty = async () => {
    const why = q ? "words" : by === "" ? await whyNone(host, seen) : "none";
    return cutTo && why !== "soon" && why !== "key" ? "available" : why;
  };

  /** Vela keeps what the first answer says for the pages after. */
  const show = async (items: { id: string }[], next?: string, count?: number): Promise<Response> => {
    const shows = items[0] ?? seen;
    // Vela would go on asking for a list it may not show.
    if (cursor === "" && !shows && next) return late();
    const empty = cursor !== "" || items.length > 0 || next ? undefined : await whyEmpty();
    const first = cursor !== "" ? {} : { ...head, of: "scene", sorts, filters, ...(shows ? { shows: cards([shows]), ...(count ? { count: roughly(count, "Scene") } : {}) } : {}), ...(empty ? { empty } : {}) };
    const isSoon = empty === "soon";
    return answer({ items: cards(items), ...first, ...(next ? { next } : {}) }, isSoon || (next && items.length < PAGE) ? SOON_SEC : KEPT_SEC, isSoon ? AGAIN_SEC : undefined);
  };

  try {
    const { items, count, more, hides } = await finder.find(filter, { ...criteriaOf(by), ...cutTo }, { words });
    const isQuick = (Date.now() - now) * 2 < answerBy - now;
    const next = more ? cursorTo({ page: at.page + 1, atOnce: isQuick ? moreAtOnce(at) : at.atOnce }) : undefined;
    // A Rule may hide some of these, or of the rest of a page that is not full: a count, which has them too, would say so.
    return await show(items, next, hides || (more && items.length < PAGE) ? undefined : count);
  } catch (caught) {
    return askAgain(at, caught, (next) => show([], next));
  }
}

/** A row of Home: its name, and the first of its Scenes. One without any is not drawn, name and all. */
export async function row(given: Host, asking: Asking): Promise<Response> {
  const id = asking.said("of");
  const answerBy = Math.min(asking.now + ROW_MS, asking.answerBy);
  const host = boundedBy(given, answerBy);
  const name = await homeListName(host, asking, id);
  if (name === null) return answer({ items: [], empty: "none" }, KEPT_SEC);
  const { finder, words } = await finderOf(host, asking, "", answerBy, PAGE);
  const first = (criteria: Record<string, unknown>) => finder.find({ sort: "date", direction: "DESC", page: 1, per_page: ROW }, criteria, { words, alone: true });
  const find = async () => {
    for (const days of id === "latest" ? LATEST_DAYS : []) {
      const page = await first({ date: { value: isoDay(asking.now - days * 86_400_000), modifier: "GREATER_THAN" } });
      // The count has those a Rule hides too.
      if (page.items.length >= ROW || (page.waits && page.count >= ROW)) return page;
    }
    return first(criteriaOf(id));
  };
  const page = await find().catch((caught: unknown) => {
    if (caught instanceof PageNotFoundYet) return { items: [], waits: true };
    throw caught;
  });
  const { items } = page;
  const empty = items.length > 0 ? undefined : page.waits ? "soon" : await whyNone(host, asking.seen);
  if (page.waits || empty === "soon") return laterRow(given, asking.viewer, id, { name, items }, asking.now);
  await keepRow(given.kv, asking.viewer, id, name, items.map((item) => item.id), asking.now);
  return answer({ name, items: cards(items), ...(empty ? { empty } : {}) }, KEPT_SEC);
}

/** A row not all there yet, which Ether asks for again soon: as it was last, where it had more then; else what it has is kept, as an instance that has read nothing may be asked next. */
export async function laterRow(host: Host, viewer: string, id: string, found: { name?: string; items: { id: string }[] }, now: number): Promise<Response> {
  const kept = await lastRow(host.kv, viewer, id, now);
  if (found.name !== undefined && found.items.length > (kept?.ids.length ?? 0)) await keepRow(host.kv, viewer, id, found.name, found.items.map((item) => item.id), now);
  const [name, items] = kept && kept.ids.length > found.items.length ? [kept.name, kept.ids.map((one) => ({ id: one }))] : [found.name, found.items];
  return answer({ ...(name === undefined ? {} : { name }), items: cards(items), ...(items.length > 0 ? {} : { empty: "soon" }) }, SOON_SEC, AGAIN_SEC);
}
