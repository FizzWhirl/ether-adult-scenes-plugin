// The adapter's own pictures as links Kodi can load: a Local Scene's frame or card, the plugin's copy of a JAVStash
// cover (`javstash/covers.ts`) or of a Performer or Studio there (`javstash/people-pictures.ts`), and a Studio logo Ether converted from SVG. Kodi's artwork loader sends no token, so a route of the adapter
// answers it 401; Ether v0.4.2 mints a link to a stored image that needs none (`frontend.artURL`,
// ether#1802).
//
// An image beside a video is a file, not a stored image, so its Local Scene shows the card. A cover
// with an address of its own needs nothing here: Kodi loads it from there (`artLink`).
//
// Kodi asks the plugin for no picture, so the list itself fetches those of JAVStash's that have no copy yet, several at once. Where a
// copy is, is on the Scene's item, so one the list shows without keeping it is held from then on, as when StashFlow asks for its picture.

import type { Host } from "../host.ts";
import { FETCH_PER_ORIGIN, inGroups } from "../http-many.ts";
import { fetchCovers } from "../javstash/covers.ts";
import { fetchPortraits, keptPicture } from "../javstash/people-pictures.ts";
import { findOrHold } from "../lookups/by-id.ts";
import { localFrame } from "../local/frames.ts";
import { localResolution, placeholderPicture } from "../local/pictures.ts";
import { IMAGE_TIMEOUT_MS, logoState, svgLogo, type Cached } from "./images.ts";
import { isAdapterPicture } from "./kodi.ts";
import { coverOfLink, localPictureOf, logoOf, portraitOf } from "./stash-scene.ts";

/** How long an answer goes on starting pictures: Kodi asks for up to 1,000 Scenes at once. The rest come blank. */
const KODI_PICTURES_MS = 3000;

/** The adapter's pictures in an answer, each with the title of the Scene it is under. */
function picturesIn(value: unknown, title = "", found = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(value)) for (const v of value) picturesIn(v, title, found);
  else if (value && typeof value === "object") {
    const own = (value as { title?: unknown }).title;
    const under = typeof own === "string" ? own : title;
    for (const [key, v] of Object.entries(value)) {
      if (isAdapterPicture(key, v)) found.set(v, under);
      else picturesIn(v, under, found);
    }
  }
  return found;
}

/** Each of the answer's adapter pictures as a link Kodi can load; one that has none, or no time left, is not in it. */
export async function kodiPictures(host: Host, data: unknown, answerBy = Infinity): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  const covers = new Map<string, string>();
  /** The links of each picture of a Performer or Studio of JAVStash's: a Studio is on its sub-studios' rows too. */
  const portraits = new Map<string, string[]>();
  const until = Math.min(Date.now() + KODI_PICTURES_MS, answerBy);
  const give = async (link: string, ref: string) => void links.set(link, (await host.frontend.artURL({ blobRef: ref, absolute: true })).url);
  for (const [link, title] of picturesIn(data)) {
    if (Date.now() >= until) break;
    const cover = coverOfLink(link);
    const portrait = portraitOf(link);
    try {
      const ref = cover ? cover.ref : (await (portrait ? keptPicture(host, portrait) : storedPicture(host, link, title, answerBy)))?.[0];
      if (ref) await give(link, ref);
    } catch {
      // Gone from the cache, or not for this Viewer: no picture.
    }
    if (cover && !links.has(link)) covers.set(cover.id, link);
    if (portrait && !links.has(link)) portraits.set(portrait, [...(portraits.get(portrait) ?? []), link]);
  }
  for (const ids of inGroups([...covers.keys()], FETCH_PER_ORIGIN)) {
    if (Date.now() >= until) break;
    const items = (await Promise.all(ids.map((id) => findOrHold(host, id, until).catch(() => null)))).filter((item) => item !== null);
    const copies = await fetchCovers(host, items, until).catch(() => new Map<string, string>());
    if (copies.size === 0) break;
    for (const [id, ref] of copies) await give(covers.get(id)!, ref).catch(() => undefined);
  }
  for (const pictures of inGroups([...portraits.keys()], FETCH_PER_ORIGIN)) {
    if (Date.now() >= until) break;
    const copies = await fetchPortraits(host, pictures, until, true).catch(() => new Map<string, Cached | null>());
    if (copies.size === 0) break;
    for (const [picture, copy] of copies) for (const link of copy ? portraits.get(picture)! : []) await give(link, copy![0]).catch(() => undefined);
  }
  return links;
}

/** Where the picture behind one of the adapter's links is stored, taken or converted first when it is not yet. */
async function storedPicture(host: Host, link: string, title: string, answerBy: number): Promise<Cached | undefined> {
  const id = localPictureOf(link);
  if (id) {
    return (await localFrame(host, id)) ?? (await placeholderPicture(host, id, title, await localResolution(host, id)));
  }
  const svg = logoOf(link);
  if (!svg) return undefined;
  // One not converted yet is read from StashDB first, when the answer can wait for it.
  if ((await logoState(host, svg)) !== "ready" && Date.now() + IMAGE_TIMEOUT_MS >= answerBy) return undefined;
  const png = await svgLogo(host, svg);
  return png === "none" ? undefined : png;
}
