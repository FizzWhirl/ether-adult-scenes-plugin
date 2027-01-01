// Scenes a list showed that Ether does not hold, as their source gave them, so that opening one, asking for its picture,
// or showing it again asks its source nothing (`by-id.ts`, `stash/index-list.ts`).
//
// Ether takes some 40 ms to write a Scene, and a Scene's own page asks for a strip of 24 for its Studio and for each
// Performer, in a new random order each time: written within the answer they kept the player waiting behind them for 8 to
// 13 s, and it gives up after 5 (on a test Ether, 2027-01-01). So a list writes none of them.
//
// A page is one blob in Ether's cache, which may drop it, and one record names the pages. Two answers that note theirs at the
// same instant keep the later one's: the other's Scenes are asked of their source again.

import { asciiJson, blobText } from "../ascii-json.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import type { Host } from "../host.ts";
import type { StashScene } from "../stashdb/client.ts";
import { blobRef, LIBRARY_KEY } from "../stash/images.ts";
import { readJSON } from "../storage.ts";

const KEY = "lookups/listed";
const MOST_PAGES = 48;
const KEPT_MS = 6 * 3_600_000;

interface Page {
  ref: string;
  at: number;
  /** The ends of its Scenes' ids, which tell whether the blob is worth opening. */
  ids: string[];
}

const endOf = (id: string): string => id.slice(-10);

const pagesKept = async (host: Host): Promise<Page[]> => (await readJSON<Page[]>(host.kv, KEY, (v) => Array.isArray(v))) ?? [];
const isFresh = (now: number) => (page: Page): boolean => now - page.at < KEPT_MS;

/** Best effort: a Scene not kept is asked of its source again. */
export async function keepListed(host: Host, scenes: StashScene[], now = Date.now()): Promise<void> {
  if (scenes.length === 0 || !host.cache) return;
  try {
    const ref = blobRef(await host.cache.put(LIBRARY_KEY, "listed.json", { body: asciiJson(scenes) }));
    if (!ref) return;
    const others = (await pagesKept(host)).filter((p) => p.ref !== ref);
    const stay = others.filter(isFresh(now)).slice(0, MOST_PAGES - 1);
    await host.kv.put(KEY, JSON.stringify([{ ref, at: now, ids: scenes.map((s) => endOf(s.id)) }, ...stay]));
    for (const page of others) if (!stay.includes(page)) await host.cache.delete(page.ref);
  } catch {
    // Storage is full or busy.
  }
}

/** Those of these Scenes a list showed lately, by id; none of a source that is asked nothing now (`sourceAsked`), as it would give none. Never throws. */
export async function listedScenes(host: Host, ids: string[], now = Date.now()): Promise<Map<string, StashScene>> {
  const found = new Map<string, StashScene>();
  if (ids.length === 0 || !host.cache) return found;
  const wanted = new Set(ids);
  for (const page of (await pagesKept(host).catch((): Page[] => [])).filter(isFresh(now))) {
    if (![...wanted].some((id) => page.ids.includes(endOf(id)))) continue;
    try {
      for (const scene of JSON.parse(blobText(await host.cache.open(page.ref))) as StashScene[]) if (wanted.delete(scene.id)) found.set(scene.id, scene);
    } catch {
      // Ether's cache dropped it.
    }
  }
  for (const source of new Set([...found.keys()].map(sourceOfId))) {
    if (source !== "local" && (await keyWhileAsked(host, source).catch(() => null))) continue;
    for (const id of [...found.keys()]) if (sourceOfId(id) === source) found.delete(id);
  }
  return found;
}
