// The cover of a JAVStash Scene whose shop has no picture the plugin knows the address of (`shop.ts`), as its item has it.
// JAVStash's pictures are on its own host, whose rules hold for them too (`client.ts`), and Ether fetches an item's artwork
// itself when it is an address. So the item never has JAVStash's: its hints name the picture (`StashHints.cover`), and its
// artwork is the plugin's own copy once that is kept (`covers.ts`, `covers-task.ts`).

import { heldSceneItem } from "../catalogue/held-item.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { Host, KindItemInput } from "../host.ts";
import { hasBlob } from "../index/bytes.ts";

export interface SceneCover {
  /** JAVStash's id of the picture. */
  id: string;
  /** The picture's own size, of which the copy kept has the shape. */
  width: number;
  height: number;
  /** The size of the copy kept, for the limit of what is fetched ahead. */
  bytes?: number;
  /** When JAVStash had no picture there that can be shown (ms). */
  none?: number;
}

type Covered = Pick<KindItemInput, "hints" | "art">;

/** When an item was last written whose cover is not kept (ms): Background work goes through the items again. */
export const COVERS_NEW_KEY = "javstash/covers/new";
/** How long a picture JAVStash had not is not asked for again. */
const NONE_MS = 7 * 86_400_000;

/** The picture's id, when its address is one of JAVStash's own pictures: nothing else is ever fetched. */
export const coverIdOf = (url: string): string | null => /^https:\/\/javstash\.org\/images\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(url)?.[1]?.toLowerCase() ?? null;

export const saidOf = (item: Pick<KindItemInput, "hints"> | null): SceneCover | undefined => (item?.hints as { stash?: { cover?: SceneCover } } | undefined)?.stash?.cover;

/** Its cover; null without one, and when JAVStash lately had none there. */
export function coverOf(item: Pick<KindItemInput, "hints">): SceneCover | null {
  const cover = saidOf(item);
  return cover && !(cover.none && Date.now() - cover.none < NONE_MS) ? cover : null;
}

/** Where the copy kept is in Ether's cache, from which it may have gone since; null when none was kept. */
export const keptCover = (item: Covered): string | null => (coverOf(item) && item.art?.find((a) => a.role === "poster")?.blobRef) || null;

/** Whether Ether's cache still has it. Only its saying that it has not counts: a cache that cannot be asked now may have it. */
export function isCached(host: Host, ref: string): boolean {
  try {
    return hasBlob(host, ref);
  } catch {
    return true;
  }
}

/** Whether no copy of its cover was ever kept. */
export const lacksCover = (item: Covered & Pick<KindItemInput, "id">): boolean => sourceOfId(item.id) === "javstash" && coverOf(item) !== null && keptCover(item) === null;

/** What was fetched of a Scene's cover: where the copy is; no `ref` when JAVStash had none. */
export interface FetchedCover {
  id: string;
  cover: string;
  ref?: string;
  bytes?: number;
}

function withSaid<I extends KindItemInput>(item: I, cover: SceneCover, art: KindItemInput["art"]): I {
  const { art: _, ...rest } = item;
  const { stash, ...hints } = item.hints as { stash: object };
  return { ...rest, ...(art ? { art } : {}), hints: { ...hints, stash: { ...stash, cover } } } as I;
}

/** The item with what was fetched of its cover. */
export function withCover<I extends KindItemInput>(item: I, { ref, bytes }: Pick<FetchedCover, "ref" | "bytes">): I {
  const { id, width, height } = saidOf(item)!;
  if (!ref) return withSaid(item, { id, width, height, none: Date.now() }, undefined);
  const art = { blobRef: ref, width, height };
  return withSaid(item, { id, width, height, ...(bytes === undefined ? {} : { bytes }) }, [{ role: "poster", ...art }, { role: "thumb", ...art }]);
}

/** These items about to be written, each with what Ether's item of it says of its cover: one built from JAVStash's answer knows nothing. */
export async function withKeptCovers(host: Host, items: KindItemInput[]): Promise<KindItemInput[]> {
  if (!items.some(lacksCover)) return items;
  const out: KindItemInput[] = [];
  for (const item of items) {
    const held = lacksCover(item) ? await heldSceneItem(host, item.id) : null;
    const said = saidOf(held);
    out.push(held && said && said.id === saidOf(item)!.id ? withSaid(item, said, held.art) : item);
  }
  return out;
}

/** Tells Background work of items written whose covers are to be fetched. */
export async function noteNewCovers(host: Host, items: KindItemInput[]): Promise<void> {
  if (!items.some(lacksCover)) return;
  try {
    await host.kv.put(COVERS_NEW_KEY, String(Date.now()));
  } catch {
    // Storage full or busy: it is fetched when somebody looks at it.
  }
}
