// JAVStash's lists of Performers, Studios and Tags, and one of them by id, as an app asks for them (docs/javstash/spec.md,
// "Performers, Studios and Tags"): each answer is kept a while (`stash/kept-answers.ts`), so that the next page of a list, a list seen again and a page
// opened again ask JAVStash nothing, on any instance. They share the minute with covers and lookups (`minute.ts`).
//
// **Of the pictures of people and Studios only an id is kept** (`picture`): they are on JAVStash's own host, no address of which goes to
// an app or to Ether, which has the plugin's copy instead (`people-pictures.ts`). One JAVStash lately had not is left out of the answer.

import type { Host } from "../host.ts";
import { keptAnswer as kept } from "../stash/kept-answers.ts";
import type { StashDB, StashPerformer, StashStudio } from "../stashdb/client.ts";
import { coverIdOf } from "./cover.ts";
import { latinIn, namesShown, rowNamedIn } from "./names.ts";
import { picturesLacking } from "./people-pictures.ts";

type Pictured = Pick<StashPerformer, "images" | "picture">;
type Change = <P extends Pictured>(row: P) => P;

/** The first picture an app can draw, by its id. */
export const pictureOf = ({ images }: Pick<StashPerformer, "images">): string | undefined => images.flatMap(({ url, width }) => (width === -1 ? [] : (coverIdOf(url) ?? [])))[0];
const named: Change = (row) => {
  const picture = pictureOf(row);
  return { ...row, images: [], ...(picture ? { picture } : {}) };
};
const ofPerformers = <R extends StashPerformer | null>(rows: R[], change: Change): R[] => rows.map((row) => row && change(row));
/** Performers as they are kept: with their Latin name, which takes some work to tell. */
const performersKept = <R extends StashPerformer | null>(rows: R[]): R[] => ofPerformers(rows, named).map((row) => row && { ...row, ...latinIn(row) });
/** Of Studios, those above and below them too. */
const ofStudios = <R extends StashStudio | null>(rows: R[], change: Change): R[] =>
  rows.map((s) => s && {
    ...change(s),
    parent: s.parent && change(s.parent),
    ...(s.sub_studios ? { sub_studios: { studios: s.sub_studios.studios.map(change) } } : {}),
  });

type Each<R> = (rows: R[], change: Change) => R[];

/** Kept rows as they are shown: without the pictures JAVStash has not. */
async function shown<R>(host: Host, rows: R[], each: Each<R>): Promise<R[]> {
  const lacking = await picturesLacking(host);
  if (lacking.size === 0) return rows;
  return each(rows, (row) => {
    if (!row.picture || !lacking.has(row.picture)) return row;
    const { picture: _, ...rest } = row;
    return rest as typeof row;
  });
}
/** By the names the Owner chose, which are not kept with an answer: a change of them shows at once. */
async function shownPerformers<R extends StashPerformer | null>(host: Host, rows: R[]): Promise<R[]> {
  const by = await namesShown(host);
  return (await shown(host, rows, ofPerformers)).map((row) => row && rowNamedIn(row, by));
}
const pictured = async <R>(host: Host, question: unknown[], ask: () => Promise<R[]>, each: Each<R>): Promise<R[]> => shown(host, await kept(host, question, async () => each(await ask(), named)), each);

/** JAVStash's client (`javStashNow`), its lists and single Performers, Studios and Tags kept. */
export const withKeptLists = (host: Host, db: StashDB): StashDB => ({
  ...db,
  performers: async (input, timeoutMs) => {
    const { count, rows } = await kept(host, ["performers", input], async () => {
      const { count, performers } = await db.performers(input, timeoutMs);
      return { count, rows: performersKept(performers) };
    });
    return { count, performers: await shownPerformers(host, rows) };
  },
  studios: async (input, timeoutMs) => {
    const { count, rows } = await kept(host, ["studios", input], async () => {
      const { count, studios } = await db.studios(input, timeoutMs);
      return { count, rows: ofStudios(studios, named) };
    });
    return { count, studios: await shown(host, rows, ofStudios) };
  },
  tags: (input, timeoutMs) => kept(host, ["tags", input], () => db.tags(input, timeoutMs)),
  performersListed: (ids) => kept(host, ["performers of", ids], async () => performersKept(await db.performersListed(ids))).then((rows) => shownPerformers(host, rows)),
  studiosNamed: (names) => pictured(host, ["studios of", names], () => db.studiosNamed(names), ofStudios),
  tagsNamed: (names) => kept(host, ["tags of", names], () => db.tagsNamed(names)),
  performer: async (id) => (await shownPerformers(host, await kept(host, ["performer", id], async () => performersKept([await db.performer(id)]))))[0]!,
  studio: async (id) => (await pictured(host, ["studio", id], async () => [await db.studio(id)], ofStudios))[0]!,
  tag: (id) => kept(host, ["tag", id], () => db.tag(id)),
});
