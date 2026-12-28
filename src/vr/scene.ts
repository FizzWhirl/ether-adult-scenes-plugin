// A Scene as any VR player needs it, written from what is stored: no search, no request to a source and no write, as a
// player may ask for every Scene it lists the moment it opens. Each player's own shapes are elsewhere (`deovr.ts`).

import { isLocalSceneId, isSceneId, sourceOfId } from "../catalogue/scene-id.ts";
import { isVrScene, VR_TAGS } from "../catalogue/vr.ts";
import type { Host } from "../host.ts";
import { coverOf } from "../javstash/cover.ts";
import { itemWordedIn, namesShown, ownTags } from "../javstash/names.ts";
import { versionName } from "../playback/pc-order.ts";
import { type VrFile, type VrStored, vrStoredOf } from "../playback/vr-files.ts";
import { findScene, type Item } from "../stash/scene-browse.ts";
import { imageLink } from "../stash/stash-scene.ts";
import { trailersOf } from "../theporndb/trailers.ts";
import type { VrLinks } from "./address.ts";
import { markOf, noGuessOf, oneProjection, type Projection, projectionOf } from "./projection.ts";

/** A Scene in a list. */
export interface VrTile {
  id: string;
  title: string;
  /** Whole seconds; 0 when not known. */
  seconds: number;
  /** An address the player can show; "" for none. */
  picture: string;
  link: string;
}

/** One way to play a Scene, by a name for the player's menu. */
interface VrVersion {
  name: string;
  /** The picture's height; 0 when not known. */
  height: number;
  link: string;
}

export interface VrScene extends VrTile {
  /** The address of its trailer, on its Studio's own server; null for none. */
  trailer: string | null;
  /** Null when nothing says it, or the versions differ. */
  projection: Projection | null;
  /** At least one. The first falls back on others; each other is opened alone. */
  versions: VrVersion[];
}

/** More than a player's menu is read for, and as many as a search keeps. */
const MOST_VERSIONS = 5;

/** The VR Scene of this id, if the Viewer may see it. */
export async function findVrScene(host: Host, id: string): Promise<Item | null> {
  const item = isSceneId(id) ? await findScene(host, id) : null;
  return item && (await isVrScene(host, item)) ? item : null;
}

/** How what is stored is read: for a player at home or away from it, and by when. */
interface Reading {
  away: boolean;
  until?: number;
}

/** Scenes as a list has them, by id. One that cannot be written is left out, as a player that cannot read one shows none. */
export async function vrTiles(host: Host, items: Item[], links: VrLinks, reading: Reading): Promise<Map<string, VrTile>> {
  const all = await vrStoredOf(host, items, reading);
  const names = await namesShown(host);
  const out = new Map<string, VrTile>();
  for (const item of items.map((i) => itemWordedIn(i, names))) {
    const stored = all.get(item.id)!;
    try {
      out.set(item.id, vrTile(item, markFor(item, stored, projectionFor(item, stored)), links));
    } catch {
      // Left out.
    }
  }
  return out;
}

const versionsOf = (stored: VrStored): VrFile[] => stored.files.slice(0, MOST_VERSIONS);

/** Null when nothing says it or the versions differ, or not all that is stored was read. */
function projectionFor(item: Item, stored: VrStored): Projection | null {
  if (!stored.read) return null;
  const tags = ownTags(item).filter((t) => VR_TAGS.has(t));
  return oneProjection(versionsOf(stored).map(({ facts }) => projectionOf(facts, noGuessOf(tags))));
}

/**
 * What a player cannot show otherwise, after the title: that a press has first to search, or finds nothing, else the Projection when
 * it is known and not the usual one. DeoVR is reported to keep the Projection a title was first opened with, so a title that
 * changes when a file is found, or its Projection put right, starts anew. A title made of a file's name may have the mark already.
 */
function markFor(item: Item, { nothingFound }: VrStored, projection: Projection | null): string {
  if (item.fields?.availability !== "yes") return nothingFound ? " (nothing found)" : " (not Available yet)";
  const mark = projection ? markOf(projection) : "";
  const said = projectionOf({ names: [item.title] }, true);
  return mark && !(said && said !== "unusual" && markOf(said) === mark) ? ` [${mark}]` : "";
}

/** `mark`: what is said after the title. */
function vrTile(item: Item, mark: string, links: VrLinks): VrTile {
  const title = item.title.trim();
  if (title === "") throw new Error(`Scene ${item.id} has no title`);
  const duration = Number(item.fields?.duration ?? 0);
  return { id: item.id, title: title + mark, seconds: duration > 0 ? Math.round(duration) : 0, picture: pictureOf(item, links), link: links.scene(item.id) };
}

export async function vrScene(host: Host, given: Item, links: VrLinks, reading: Reading): Promise<VrScene> {
  const item = itemWordedIn(given, await namesShown(host));
  const stored = (await vrStoredOf(host, [item], reading)).get(item.id)!;
  const names = new Map<string, number>();
  const versions = versionsOf(stored).map(({ id, facts }, i): VrVersion => {
    const said = versionName(facts) || "Play";
    const alike = (names.get(said) ?? 0) + 1;
    names.set(said, alike);
    return { name: alike > 1 ? `${said} (${alike})` : said, height: facts.height ?? 0, link: links.play(item.id, i === 0 ? undefined : id) };
  });
  const trailer = (await trailersOf(host.kv, [item])).get(item.id) ?? null;
  const [first = { name: "Play", height: 0, link: links.play(item.id) }, ...others] = versions;
  const projection = projectionFor(item, stored);
  return { ...vrTile(item, markFor(item, stored, projection), links), trailer, projection, versions: [first, ...others] };
}

/** Its https address where it is, but for JAVStash's own, which no player asks for itself: DeoVR shows none over http; of ThePornDB's a JPEG or PNG first, as no player says it shows WebP. */
function pictureOf(item: Item, links: VrLinks): string {
  if (isLocalSceneId(item.id)) return links.picture(item.id);
  if (coverOf(item)) return links.picture(item.id);
  const stashDB = imageLink("scene", item.id, (item.hints as { stash?: { image?: string } } | undefined)?.stash?.image);
  if (stashDB) return stashDB;
  const pictures = (item.art ?? []).flatMap(({ url }) => (url && /^https:\/\//i.test(url) ? [url] : []));
  return pictures.find((url) => !/\.webp(?:[?#]|$)/i.test(url)) ?? pictures[0] ?? "";
}
