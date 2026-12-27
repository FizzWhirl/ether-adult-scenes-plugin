// A Scene as any VR player needs it, written from what is stored: no search, no request to a source and no write, as a
// player may ask for every Scene it lists the moment it opens. Each player's own shapes are elsewhere (`deovr.ts`).

import { isLocalSceneId, isSceneId } from "../catalogue/scene-id.ts";
import { VR_TAGS } from "../catalogue/vr.ts";
import type { Host } from "../host.ts";
import { versionName } from "../playback/pc-order.ts";
import { type VrFile, vrFilesOf } from "../playback/vr-files.ts";
import { findScene, type Item } from "../stash/scene-browse.ts";
import { imageLink } from "../stash/stash-scene.ts";
import { trailersOf } from "../theporndb/trailers.ts";
import type { VrLinks } from "./address.ts";
import { isVrSceneOrMarked } from "./marked.ts";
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
  return item && (await isVrSceneOrMarked(host, item)) ? item : null;
}

/** How a player asks: from away from home or not, and by when it wants its answer. */
interface Asked {
  away: boolean;
  until?: number;
}

/** Scenes as a list has them, by id. One that cannot be written is left out, as a player that cannot read one shows none. */
export async function vrTiles(host: Host, items: Item[], links: VrLinks, asked: Asked): Promise<Map<string, VrTile>> {
  const files = await vrFilesOf(host, items, asked);
  const out = new Map<string, VrTile>();
  for (const item of items) {
    try {
      out.set(item.id, vrTile(item, versionsOf(item, files), links));
    } catch {
      // Left out.
    }
  }
  return out;
}

const versionsOf = (item: Item, files: Map<string, VrFile[]>) => (files.get(item.id) ?? []).slice(0, MOST_VERSIONS);

function projectionFor(item: Item, versions: VrFile[]): Projection | null {
  const tags = Array.isArray(item.fields?.tags) ? item.fields.tags.filter((t) => VR_TAGS.has(t)) : [];
  return oneProjection(versions.map(({ facts }) => projectionOf(facts, noGuessOf(tags))));
}

function vrTile(item: Item, versions: VrFile[], links: VrLinks): VrTile {
  const title = item.title.trim();
  if (title === "") throw new Error(`Scene ${item.id} has no title`);
  // DeoVR is reported to keep the Projection a title was first opened with: with any but the usual one in the title, a corrected one has a new title.
  const projection = projectionFor(item, versions);
  const mark = projection ? markOf(projection) : "";
  const duration = Number(item.fields?.duration ?? 0);
  return { id: item.id, title: mark ? `${title} [${mark}]` : title, seconds: duration > 0 ? Math.round(duration) : 0, picture: pictureOf(item, links), link: links.scene(item.id) };
}

export async function vrScene(host: Host, item: Item, links: VrLinks, asked: Asked): Promise<VrScene> {
  const files = versionsOf(item, await vrFilesOf(host, [item], asked));
  const names = new Map<string, number>();
  const versions = files.map(({ id, facts }, i): VrVersion => {
    const said = versionName(facts) || "Play";
    const alike = (names.get(said) ?? 0) + 1;
    names.set(said, alike);
    return { name: alike > 1 ? `${said} (${alike})` : said, height: facts.height ?? 0, link: links.play(item.id, i === 0 ? undefined : id) };
  });
  const trailer = (await trailersOf(host.kv, [item])).get(item.id) ?? null;
  const [first = { name: "Play", height: 0, link: links.play(item.id) }, ...others] = versions;
  return { ...vrTile(item, files, links), trailer, projection: projectionFor(item, files), versions: [first, ...others] };
}

/** Its source's own https address, as DeoVR shows none over http; of ThePornDB's a JPEG or PNG first, as no player says it shows WebP. */
function pictureOf(item: Item, links: VrLinks): string {
  if (isLocalSceneId(item.id)) return links.picture(item.id);
  const stashDB = imageLink("scene", item.id, (item.hints as { stash?: { image?: string } } | undefined)?.stash?.image);
  if (stashDB) return stashDB;
  const pictures = (item.art ?? []).flatMap(({ url }) => (url && /^https:\/\//i.test(url) ? [url] : []));
  return pictures.find((url) => !/\.webp(?:[?#]|$)/i.test(url)) ?? pictures[0] ?? "";
}
