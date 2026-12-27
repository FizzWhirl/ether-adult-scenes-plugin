// The pictures of JAVStash's Performers and Studios (docs/javstash/spec.md, "Pictures"), by the way of its covers (`covers.ts`): an app's
// request for one asks JAVStash for it, waits, keeps the copy and answers with it. Nothing is fetched before somebody looks.
//
// - **Where a copy is** goes beside those of StashDB's images (`stash/images.ts`), by the picture's id: no item of Ether's has these
//   rows. The copy stays as long as Ether's cache keeps it, and is fetched again at the next look once it has gone.
// - **One JAVStash had not** is noted for a week, and no row says it has it meanwhile (`kept-lists.ts`).
// - **A list's pictures leave room in the minute** for the page one of its rows is opened on (`MOST_FOR_A_LIST`).

import { javStashUuidOf } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { notFound, type Response } from "../http.ts";
import { instanceMemory } from "../instance-memory.ts";
import { blobReply, cachedImage, type Cached, notNow, rememberImage } from "../stash/images.ts";
import { readJSON } from "../storage.ts";
import { isCached } from "./cover.ts";
import { fetchPictures } from "./covers.ts";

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
  const lacking = [...copies].flatMap(([picture, copy]) => (copy ? [] : [[picture, Date.now()] as const]));
  if (lacking.length > 0) {
    const all = [...(await lackingNow(host)), ...lacking].slice(-MOST_LACKING);
    // Storage full or busy: it is asked for at the next look.
    await Promise.resolve(host.kv.put(LACKING_KEY, JSON.stringify(Object.fromEntries(all)))).catch(() => undefined);
  }
  return copies;
}

/** Whose picture is which, of the Performers whose own page or Scene's page was opened, by their id at JAVStash: 16 keys, the first noted dropped first. */
const WHOSE_PREFIX = "javstash/portraits/";
const MOST_A_KEY = 200;
/** How long an instance goes by what it read. */
const READ_AGAIN_MS = 60_000;
type Whose = Record<string, string>;
const whoseOf = instanceMemory(() => new Map<string, { at: number; whose: Whose }>());

const readWhose = async (host: Host, key: string): Promise<Whose> => {
  const whose = (await readJSON<Whose>(host.kv, key, (v) => typeof v === "object" && !Array.isArray(v))) ?? {};
  whoseOf(host).set(key, { at: Date.now(), whose });
  return whose;
};
const byKey = (ids: string[]): Map<string, string[]> => {
  const keys = new Map<string, string[]>();
  for (const id of ids) {
    const key = WHOSE_PREFIX + javStashUuidOf(id)[0]!.toLowerCase();
    keys.set(key, [...(keys.get(key) ?? []), id]);
  }
  return keys;
};

/** Notes the pictures of these rows, for lists of Scenes. Never throws. */
export async function notePortraits(host: Host, rows: Iterable<{ id: string; picture?: string }>): Promise<void> {
  const pictures = new Map([...rows].flatMap(({ id, picture }) => (picture ? [[id, picture] as const] : [])));
  for (const [key, ids] of byKey([...pictures.keys()])) {
    const whose = await readWhose(host, key);
    const changed = ids.filter((id) => whose[javStashUuidOf(id)] !== pictures.get(id));
    if (changed.length === 0) continue;
    const all = { ...whose, ...Object.fromEntries(changed.map((id) => [javStashUuidOf(id), pictures.get(id)!])) };
    const stays = Object.fromEntries(Object.entries(all).slice(-MOST_A_KEY));
    whoseOf(host).set(key, { at: Date.now(), whose: stays });
    // Storage full or busy: a list has no picture of them.
    await Promise.resolve(host.kv.put(key, JSON.stringify(stays))).catch(() => undefined);
  }
}

/** The pictures of those of these Performers of which a copy is kept, by their id here: showing one asks JAVStash nothing. */
export async function keptPortraits(host: Host, ids: string[]): Promise<Map<string, string>> {
  const kept = new Map<string, string>();
  for (const [key, some] of byKey(ids)) {
    const known = whoseOf(host).get(key);
    const whose = known && Date.now() - known.at < READ_AGAIN_MS ? known.whose : await readWhose(host, key);
    for (const id of some) {
      const picture = whose[javStashUuidOf(id)];
      if (picture && (await keptPicture(host, picture))) kept.set(id, picture);
    }
  }
  return kept;
}

/** The answer to an app that asks for this picture. `ownPage`: for the page of whose it is, or a Scene's. */
export async function portraitReply(host: Host, picture: string, ownPage: boolean, until: number): Promise<Response> {
  const copy = (await keptPicture(host, picture)) ?? (await fetchPortraits(host, [picture], until, !ownPage).catch(() => null))?.get(picture);
  return copy ? blobReply(copy) : copy === null ? notFound("picture") : notNow();
}
