// JAVStash's lists of Performers, Studios and Tags, and one of them by id, as an app asks for them (docs/javstash/spec.md,
// "Performers, Studios and Tags"): each answer is kept a while, so that the next page of a list, a list seen again and a page
// opened again ask JAVStash nothing, on any instance. They share the minute with covers and lookups (`minute.ts`).
//
// An answer is a blob in Ether's cache, which may drop it: it is then asked for again. A hundred Performers are some 100 KB, too
// much for a storage key beside others. Which there are is in 16 keys (`javstash/lists/<hex>`).
//
// **Of the pictures of people and Studios only an id is kept** (`picture`): they are on JAVStash's own host, no address of which goes to
// an app or to Ether, which has the plugin's copy instead (`people-pictures.ts`). One JAVStash lately had not is left out of the answer.

import { blobText } from "../ascii-json.ts";
import type { Host } from "../host.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { blobRef, LIBRARY_KEY } from "../stash/images.ts";
import type { StashDB, StashPerformer, StashStudio } from "../stashdb/client.ts";
import { readJSON } from "../storage.ts";
import { coverIdOf } from "./cover.ts";
import { latinIn, namesShown, rowNamedIn } from "./names.ts";
import { picturesLacking } from "./people-pictures.ts";

const LISTS_PREFIX = "javstash/lists/";
/** How long an answer is kept: as ThePornDB's are (`theporndb-directory.ts`). */
const KEEP_MS = 10 * 60_000;
/** Answers one of the 16 keys names, the oldest dropped. */
const ANSWERS_A_KEY = 12;

/** By question: when it was answered, and where the answer is. */
type Bucket = Record<string, { at: number; ref: string }>;

const readBucket = async (host: Host, key: string): Promise<Bucket> =>
  (await readJSON<Bucket>(host.kv, key, (v) => typeof v === "object" && !Array.isArray(v)).catch(() => null)) ?? {};

/** The answer kept for the question, else the one `ask` gives, kept. */
export async function kept<T>(host: Host, question: unknown[], ask: () => Promise<T>): Promise<T> {
  if (!host.cache) return ask();
  const id = sha256Hex(JSON.stringify(question)).slice(0, 32);
  const key = LISTS_PREFIX + id[0];
  const known = (await readBucket(host, key))[id];
  if (known && Date.now() - known.at < KEEP_MS) {
    try {
      return (JSON.parse(blobText(await host.cache.open(known.ref))) as { answer: T }).answer;
    } catch {
      // Ether's cache dropped it.
    }
  }
  const answer = await ask();
  try {
    // With its question's id, two answers alike are two blobs, and dropping one leaves the other.
    const ref = blobRef(await host.cache.put(LIBRARY_KEY, "javstash-list.json", { body: JSON.stringify({ id, answer }) }));
    if (ref) {
      const now = Date.now();
      const all = Object.entries({ ...(await readBucket(host, key)), [id]: { at: now, ref } }).sort(([, a], [, b]) => b.at - a.at);
      const stays = all.filter(([, a], i) => i < ANSWERS_A_KEY && now - a.at < KEEP_MS);
      await host.kv.put(key, JSON.stringify(Object.fromEntries(stays)));
      const refs = new Set(stays.map(([, a]) => a.ref));
      for (const [, a] of all) if (!refs.has(a.ref)) await Promise.resolve(host.cache.delete(a.ref)).catch(() => undefined);
    }
  } catch {
    // Storage or the cache is full or busy: asked again next time.
  }
  return answer;
}

type Pictured = Pick<StashPerformer, "images" | "picture">;
type Change = <P extends Pictured>(row: P) => P;

/** The first picture an app can draw, by its id alone. */
const named: Change = (row) => {
  const picture = row.images.flatMap(({ url, width }) => (width === -1 ? [] : (coverIdOf(url) ?? [])))[0];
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
