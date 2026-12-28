// The pictures of JAVStash's Performers and Studios (docs/javstash/spec.md, "Pictures"), by the way of its covers (`covers.ts`): an app's
// request for one asks JAVStash for it, waits, keeps the copy and answers with it. Those most looked at are kept before anybody looks (`people-task.ts`).
//
// - **Where a copy is** goes beside those of StashDB's images (`stash/images.ts`), by the picture's id: no item of Ether's has these
//   rows. The copy stays as long as Ether's cache keeps it, and is fetched again at the next look once it has gone.
// - **One JAVStash had not** is noted for a week, and no row says it has it meanwhile (`kept-lists.ts`).
// - **A list's pictures leave room in the minute** for the page one of its rows is opened on (`MOST_FOR_A_LIST`).

import { javStashUuidOf } from "../catalogue/scene-id.ts";
import { fnv1a } from "../fnv.ts";
import type { Host } from "../host.ts";
import { notFound, type Response } from "../http.ts";
import { instanceMemory } from "../instance-memory.ts";
import { blobReply, cachedImage, type Cached, notNow, rememberImage } from "../stash/images.ts";
import { StashDBError } from "../stashdb/client.ts";
import { readJSON } from "../storage.ts";
import { isCached } from "./cover.ts";
import { fetchPictures, keepPicture } from "./covers.ts";
import { javStashPictures } from "./key.ts";

/** By picture: when JAVStash had none there that can be shown (ms). */
const LACKING_KEY = "javstash/pictures-lacking";
const LACKING_MS = 7 * 86_400_000;
const MOST_LACKING = 500;

const lackingNow = async (host: Host): Promise<[string, number][]> =>
  Object.entries((await readJSON<Record<string, number>>(host.kv, LACKING_KEY, (v) => typeof v === "object" && !Array.isArray(v))) ?? {}).filter(([, at]) => Date.now() - at < LACKING_MS);

/** The pictures JAVStash lately had not. */
export const picturesLacking = async (host: Host): Promise<ReadonlySet<string>> => new Set((await lackingNow(host)).map(([picture]) => picture));

/** The copy kept of a picture, while Ether's cache has it. */
export async function keptPicture(host: Host, picture: string): Promise<Cached | undefined> {
  const copy = await cachedImage(host, picture);
  return copy && isCached(host, copy[0]) ? copy : undefined;
}

/** Asks for these pictures together, and keeps them; the copy of each, null where JAVStash has none. Without those that do not come by `until`. */
export async function fetchPortraits(host: Host, pictures: string[], until: number, forList: boolean): Promise<Map<string, Cached | null>> {
  const came = await fetchPictures(host, pictures, until, async (picture) => (await keptPicture(host, picture))?.[0], forList);
  const copies = new Map<string, Cached | null>();
  for (const [picture, copy] of came) {
    const kept: Cached | null = copy && [copy.ref, "image/jpeg"];
    copies.set(picture, kept);
    if (kept && copy!.bytes !== undefined) await rememberImage(host, picture, kept);
  }
  await noteLacking(host, [...copies].flatMap(([picture, copy]) => (copy ? [] : [picture])));
  return copies;
}

async function noteLacking(host: Host, pictures: string[]): Promise<void> {
  if (pictures.length === 0) return;
  const all = [...(await lackingNow(host)), ...pictures.map((picture) => [picture, Date.now()] as const)].slice(-MOST_LACKING);
  // Storage full or busy: it is asked for at the next look.
  await Promise.resolve(host.kv.put(LACKING_KEY, JSON.stringify(Object.fromEntries(all)))).catch(() => undefined);
}

/** Asks for one picture at Background work's pace, and keeps it: its bytes, 0 where JAVStash has none, or why it did not come. */
export async function fetchPortraitAhead(host: Host, key: string, picture: string): Promise<number | StashDBError> {
  const answer = (await javStashPictures(host, key)([picture]))[0]!;
  if (answer instanceof StashDBError) return answer;
  if (answer === null) await noteLacking(host, [picture]);
  else await rememberImage(host, picture, [await keepPicture(host, picture, answer.bodyBase64), "image/jpeg"]);
  return answer?.bytes ?? 0;
}

/**
 * Whose picture is which, of the Performers whose own page or Scene's page was opened or whose picture is fetched ahead, by their id at JAVStash, and once it is known where the copy is (`<picture> <ref>`), so
 * that a card costs no read of its own: 16 keys by a hash of the whole id, as newer ids all begin alike; the first noted dropped first.
 */
const WHOSE_PREFIX = "javstash/portraits/";
const MOST_A_KEY = 300;
/** How long an instance goes by what it read. */
const READ_AGAIN_MS = 60_000;
type Whose = Record<string, string>;
const whoseOf = instanceMemory(() => new Map<string, { at: number; whose: Whose }>());

const readWhose = async (host: Host, key: string): Promise<Whose> => {
  const whose = (await readJSON<Whose>(host.kv, key, (v) => typeof v === "object" && !Array.isArray(v))) ?? {};
  whoseOf(host).set(key, { at: Date.now(), whose });
  return whose;
};
const pictureIn = (noted: string | undefined): string | undefined => noted?.split(" ")[0];
const byKey = (ids: string[]): Map<string, string[]> => {
  const keys = new Map<string, string[]>();
  for (const id of ids) {
    const key = WHOSE_PREFIX + (fnv1a(javStashUuidOf(id).toLowerCase()) % 16).toString(16);
    keys.set(key, [...(keys.get(key) ?? []), id]);
  }
  return keys;
};

/** Notes the pictures of these rows, for lists of Scenes. Never throws. */
export async function notePortraits(host: Host, rows: Iterable<{ id: string; picture?: string }>): Promise<void> {
  const pictures = new Map([...rows].flatMap(({ id, picture }) => (picture ? [[id, picture] as const] : [])));
  for (const [key, ids] of byKey([...pictures.keys()])) {
    const whose = await readWhose(host, key);
    const changed = ids.filter((id) => pictureIn(whose[javStashUuidOf(id)]) !== pictures.get(id));
    if (changed.length === 0) continue;
    await writeWhose(host, key, { ...whose, ...Object.fromEntries(changed.map((id) => [javStashUuidOf(id), pictures.get(id)!])) });
  }
}
async function writeWhose(host: Host, key: string, all: Whose): Promise<void> {
  const stays = Object.fromEntries(Object.entries(all).slice(-MOST_A_KEY));
  whoseOf(host).set(key, { at: Date.now(), whose: stays });
  // Storage full or busy: a list has no picture of them, or looks for the copy again.
  await Promise.resolve(host.kv.put(key, JSON.stringify(stays))).catch(() => undefined);
}

/** The pictures of those of these Performers of which a copy is kept, by their id here: showing one asks JAVStash nothing. Notes where a copy is that it had to look for. */
export async function keptPortraits(host: Host, ids: string[]): Promise<Map<string, string>> {
  const kept = new Map<string, string>();
  for (const [key, some] of byKey(ids)) {
    const known = whoseOf(host).get(key);
    const whose = known && Date.now() - known.at < READ_AGAIN_MS ? known.whose : await readWhose(host, key);
    const found: Whose = {};
    for (const id of some) {
      const [picture, ref] = whose[javStashUuidOf(id)]?.split(" ") ?? [];
      if (!picture) continue;
      const copy = ref && isCached(host, ref) ? ref : (await keptPicture(host, picture))?.[0];
      if (!copy) continue;
      kept.set(id, picture);
      if (copy !== ref) found[javStashUuidOf(id)] = `${picture} ${copy}`;
    }
    if (Object.keys(found).length > 0) await writeWhose(host, key, { ...(await readWhose(host, key)), ...found });
  }
  return kept;
}

/** The answer to an app that asks for this picture. `ownPage`: for the page of whose it is, or a Scene's. */
export async function portraitReply(host: Host, picture: string, ownPage: boolean, until: number): Promise<Response> {
  const copy = (await keptPicture(host, picture)) ?? (await fetchPortraits(host, [picture], until, !ownPage).catch(() => null))?.get(picture);
  return copy ? blobReply(copy) : copy === null ? notFound("picture") : notNow();
}
