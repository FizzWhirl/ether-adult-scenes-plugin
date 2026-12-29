// The rows of a page of Performers, Studios or Tags as an app is shown them: which they are, the lists' own table says (`directory/find.ts`);
// their details come from their sources now, in one request each at most.
//
// - **A row that several sources share** has StashDB's details and picture first, then JAVStash's, then ThePornDB's. JAVStash and ThePornDB are asked
//   for their own rows, and for the picture of one the sources before them have none of.
// - **JAVStash is asked for the page's own rows alone**, as each takes it some 40 ms more. It counts requests too, so those of the pages after are left to Background
//   work, a hundred in one (`javstash/people-task.ts`), and kept a page at a time: who scrolls on finds them.
// - **A source that cannot be asked** leaves its rows with what the table knows: their names, birthday and number of Scenes.

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { keyWhileAsked, sourceAsked } from "../catalogue/source-asked.ts";
import { bornText, NO_GENDER } from "../directory/facts.ts";
import type { Listed } from "../directory/find.ts";
import { notePairs } from "../directory/known-pairs.ts";
import { LENT } from "../directory/table.ts";
import type { Host } from "../host.ts";
import { inGroups } from "../http-many.ts";
import { type Names, namesShown, rowNamedIn } from "../javstash/names.ts";
import { noteLooked } from "../javstash/people-task.ts";
import { boundedBy } from "../lookups/answer-time.ts";
import type { StashDB, StashPerformer, StashStudio, StashTag } from "../stashdb/client.ts";
import { stashdbFor } from "../stashdb/key.ts";
import { rememberThePornDBNames } from "../theporndb/names.ts";
import type { IndexCounts } from "./index-counts.ts";
import { chooseLogos, toStashPerformer, toStashStudio, toStashTag, withRelatives } from "./directory-rows.ts";
import { javStashOf, keptNames, noteNames } from "./known-names.ts";
import { KEPT_AT, thePornDBPictures } from "./theporndb-directory.ts";

/** The sources a list may ask for someone waiting; null for one that is not asked now. */
export interface ListSources {
  stashdb: StashDB | null;
  javstash: StashDB | null;
  theporndb: boolean;
  answerBy: number | undefined;
  /** SVG logos not converted yet that an answer may link, for an app whose pictures the plugin does not serve. */
  newLogos?: number;
}
/** `until`: when a source has to have answered. `given`: the StashDB a test hands in. */
export async function listSources(host: Host, until: number, answerBy: number | undefined, given?: StashDB): Promise<ListSources> {
  const key = given ? null : await keyWhileAsked(host, "stashdb").catch(() => null);
  return {
    stashdb: given ?? (key === null ? null : stashdbFor(boundedBy(host, until), key)),
    javstash: await javStashOf(host, until).catch(() => null),
    theporndb: await sourceAsked(host, "theporndb").catch(() => false),
    answerBy,
  };
}

export interface RowOf {
  performer: StashPerformer;
  studio: StashStudio;
  tag: StashTag;
}
/** A Performer, Studio or Tag of which only the id and name are known. */
const performerOf = (id: string, name: string): StashPerformer => ({
  id, name, created: KEPT_AT, updated: KEPT_AT, disambiguation: null, aliases: [], gender: null, urls: [], birth_date: null, death_date: null,
  ethnicity: null, country: null, eye_color: null, hair_color: null, height: null, cup_size: null, band_size: null, waist_size: null, hip_size: null,
  breast_type: null, tattoos: null, piercings: null, images: [], scene_count: 0,
});
const studioOf = (id: string, name: string): StashStudio => ({ id, name, created: KEPT_AT, updated: KEPT_AT, aliases: [], urls: [], images: [], parent: null, performers: { count: 0 } });
export const tagOf = (id: string, name: string, description: string | null = null): StashTag => ({ id, name, description, created: KEPT_AT, updated: KEPT_AT, aliases: [] });
export const NAMED = { performer: performerOf, studio: studioOf, tag: (id: string, name: string) => tagOf(id, name) };

/** A row as the table alone knows it, by the names the Owner chose. */
function known(listed: Listed, row: number, by: Names): RowOf[NameKind] {
  const { kind } = listed;
  const { note } = listed.named(row);
  const { name, also, latin } = listed.ownNames(row);
  const added = listed.number("added", row);
  const created = added === 0 ? KEPT_AT : new Date(added * 86_400_000).toISOString();
  const told = { ...NAMED[kind](listed.idOf(row), name), aliases: also, created, updated: created };
  if (kind === "tag") return told;
  if (kind === "studio") {
    const above = listed.above(row);
    return { ...told, parent: above === -1 ? null : { id: listed.idOf(above), name: listed.named(above).name } } as StashStudio;
  }
  const gender = listed.word("gender", row);
  const career = listed.number("career", row);
  const performer = rowNamedIn({ ...(told as StashPerformer), ...(latin ? { latin } : {}) }, by);
  return {
    ...performer,
    disambiguation: note || null, gender: gender === NO_GENDER ? null : gender, birth_date: bornText(listed.number("born", row)),
    ethnicity: listed.word("ethnicity", row), country: listed.word("country", row), hair_color: listed.word("hair", row), eye_color: listed.word("eyes", row), breast_type: listed.word("breasts", row),
    ...(career === 0 ? {} : { career_start_year: 1900 + career }),
  };
}

/** The rows a stash-box is asked of in one request. */
const ASKED_AT_ONCE = 100;
/** A stash-box's own rows of these, by id: a Performer by it, a Studio or Tag by its name there. One it does not tell of now is left out. */
export async function boxRows<K extends NameKind>(db: StashDB, kind: K, asked: { id: string; name: string }[]): Promise<Map<string, RowOf[K]>> {
  const read = (some: typeof asked): Promise<(RowOf[NameKind] | null)[]> =>
    kind === "performer" ? db.performersListed(some.map((r) => r.id)) : kind === "studio" ? db.studiosNamed(some.map((r) => r.name)) : db.tagsNamed(some.map((r) => r.name));
  const found = await Promise.all(inGroups(asked, ASKED_AT_ONCE).map((some) => read(some).then((rows) => some.map((r, i) => [r, rows[i]] as const), () => [])));
  // A Tag a Scene gave by its name alone has no other id than that.
  return new Map(found.flat().flatMap(([r, row]) => (row && (row.id === r.id || r.id === r.name) ? [[r.id, row as RowOf[K]] as const] : [])));
}

/** These of JAVStash's by id: a Studio or Tag by the name kept for it. */
export async function javStashRows<K extends NameKind>(host: Host, site: StashDB, kind: K, ids: string[]): Promise<Map<string, RowOf[K]>> {
  const names = kind === "performer" ? new Map(ids.map((id) => [id, ""])) : await keptNames(host, kind, ids);
  return boxRows(site, kind, [...names].map(([id, name]) => ({ id, name })));
}

/** What the asking Viewer has of their own for one kind: stars and (Performers, Studios) ratings. */
export interface Mine {
  starred: string[];
  ratings?: Record<string, number>;
  indexed: IndexCounts;
}
export type StashRow = ReturnType<typeof toStashPerformer> | ReturnType<typeof toStashStudio> | ReturnType<typeof toStashTag>;

/** Each of these rows with those it is shown for: it first. */
export const membersOf = (listed: Listed, rows: number[]) => rows.map((row) => listed.allOf(row).map((at) => ({ row: at, id: listed.idOf(at), name: listed.ownName(at) })));
/** How many Scenes each of these rows has, as its page lists them. */
export function scenesOf(listed: Listed, rows: number[], { indexed }: Mine): Promise<number[]> {
  return indexed.of(listed.kind, membersOf(listed, rows));
}

/** Those of these rows that came to be one with another since the table was made: their pages have the Scenes of both from now on, as it says at its next making. */
export async function notePairsBeside(host: Host, listed: Listed, rows: number[]): Promise<void> {
  const since = rows.flatMap((row) => listed.allOf(row).slice(1).filter((one) => listed.isSince(one)).map((one) => ({ id: listed.idOf(one), as: listed.idOf(row) })));
  await notePairs(host, listed.kind, since).catch(() => undefined);
}

type Members = ReturnType<typeof membersOf>;
/** JAVStash's own of these rows, those it has. */
const javStashAmong = (all: Members) => all.flatMap((ids) => ids.find(({ id }) => sourceOfId(id) === "javstash") ?? []);

/** Leaves the pages after a page to Background work, and the pictures of them all. One that StashDB has too shows StashDB's. */
async function noteAhead(host: Host, kind: NameKind, page: Members, found: ReadonlyMap<string, { picture?: string }>, later: Members[]): Promise<void> {
  await noteLooked(host, kind, {
    page: page.flatMap(([{ id } = { id: "" }]) => {
      const picture = found.get(id)?.picture;
      return picture ? [{ id, picture }] : [];
    }),
    next: later.map((rows) => {
      const shown = new Set(rows.map((ids) => ids[0]!.id));
      return javStashAmong(rows).map(({ id, name }) => ({ id, name, drawn: shown.has(id) }));
    }),
  });
}

/** These rows of the list, in their order, with their numbers of Scenes. `later`: of a page of a list, those of the pages after it that Background work is to ask for. */
export async function drawnRows(host: Host, listed: Listed, rows: number[], scenes: number[], mine: Mine, sources: ListSources, later?: number[][]): Promise<StashRow[]> {
  const { kind } = listed;
  const idsOf = (some: number[]) => membersOf(listed, some);
  const all = idsOf(rows);
  /** What a source tells of the row shown itself. */
  const details = new Map<number, RowOf[NameKind]>();
  /** The picture of a row, as an app is given it, by the row shown. */
  const pictures = new Map<number, string>();
  const urls = new Map<number, string>();
  /** The rows to ask a source of, each with the one it is shown as: its own, and those that lack a picture yet. */
  const asked = (source: ReturnType<typeof sourceOfId>) =>
    all.flatMap(([shown, ...others]) => {
      if (sourceOfId(shown!.id) === source) return [{ ...shown!, as: shown!.row }];
      const other = kind === "tag" || pictures.has(shown!.row) ? undefined : others.find(({ id }) => sourceOfId(id) === source);
      return other ? [{ ...other, as: shown!.row }] : [];
    });
  const logos = new Map<number, Awaited<ReturnType<typeof chooseLogos>>>();
  for (const [source, db] of [["stashdb", sources.stashdb], ["javstash", sources.javstash]] as const) {
    const wanted = db ? asked(source) : [];
    if (wanted.length === 0) continue;
    // All it has of the page, whichever are wanted: the same question each time, which the answer is kept by.
    const found = await boxRows(db!, kind, source === "javstash" ? javStashAmong(all) : wanted);
    if (later && source === "javstash") await noteAhead(host, kind, all, found as Map<string, { picture?: string }>, later.map(idsOf));
    await noteNames(host, kind, found.values());
    const choice = kind === "studio" ? await chooseLogos(host, withRelatives([...found.values()] as StashStudio[]), sources.newLogos) : () => false;
    for (const { id, row, as } of wanted) {
      const told = found.get(id);
      if (!told) continue;
      if (row === as) details.set(as, told);
      if (row === as && kind === "studio") logos.set(as, choice);
      const picture = kind === "performer" ? toStashPerformer(told as StashPerformer, 0).image_path : kind === "studio" ? toStashStudio(told as StashStudio, 0, false, null, choice).image_path : null;
      if (picture) pictures.set(as, picture);
    }
  }
  const theirs = kind !== "tag" && sources.theporndb ? asked("theporndb") : [];
  if (theirs.length > 0) {
    const shown = await thePornDBPictures(host, kind as "performer" | "studio", theirs, mine.indexed, sources.answerBy);
    for (const { id, row, as } of theirs) {
      const { image, url } = shown.get(id) ?? {};
      if (image) pictures.set(as, image);
      if (url && row === as) urls.set(as, url);
    }
  }
  await notePairsBeside(host, listed, rows);
  // Their pages open by the names kept.
  const everyOne = all.flat();
  await rememberThePornDBNames(host, everyOne.flatMap(({ id, name }): [NameKind, string, string][] => (sourceOfId(id) === "theporndb" ? [[kind, id, name]] : []))).catch(() => undefined);
  await noteNames(host, kind, everyOne.filter(({ id, name }) => id !== name));

  const by = await namesShown(host);
  const starred = new Set(mine.starred);
  return all.map((ids, i): StashRow => {
    const { row, id } = ids[0]!;
    const url = urls.get(row);
    const its = { ...(details.get(row) ?? { ...known(listed, row, by), ...(url ? { urls: [{ url }] } : {}) }), ...(by === "javstash" && listed.number("own", row) === LENT ? { shownAs: listed.named(row).name } : {}) };
    const isStarred = starred.has(its.id) || ids.some((one) => starred.has(one.id));
    const rating = [its.id, ...ids.map((one) => one.id)].map((one) => mine.ratings?.[one]).find((n) => n !== undefined) ?? null;
    if (kind === "tag") return toStashTag(its as StashTag, scenes[i]!, isStarred);
    const drawn = kind === "performer" ? toStashPerformer(its as StashPerformer, scenes[i]!, isStarred, rating) : toStashStudio(its as StashStudio, scenes[i]!, isStarred, rating, logos.get(row));
    return { ...drawn, image_path: pictures.get(row) ?? null, id: drawn.id || id };
  });
}
