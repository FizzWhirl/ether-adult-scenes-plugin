// A Scene's trailer: a short video on its Studio's own server, whose address ThePornDB's REST API gives
// (`trailer`; 378 of 1,233 Scenes, on six servers, measured 2026-12-27). Its GraphQL has none, and StashDB neither.
//
// - **The address alone is kept.** The plugin fetches no trailer and does not try one: an app loads it from the
//   Studio's server, which so sees the Viewer's address.
// - **On the Scene's item** (`hints.trailer`), when the Scene came by REST. No shape of the items is raised for it, so no Scene
//   is written or fetched for its sake; one kept again from GraphQL keeps the one it had (`changed-scenes.ts`).
// - **Beside the items** (`theporndb/trailers/<n>`), where the item cannot have it: a StashDB Scene's, which is its ThePornDB
//   twin's and would go each time the Scene is written from StashDB; and one learned as a Scene's page was opened
//   (`stash/births.ts` asks ThePornDB for the Scene then, for its Performers' birthdays). No request is made for a trailer.
//
// **StashFlow is given none** (`stash-scene.ts`, `preview`): 1.48.0's player sends the Viewer's Ether token to whatever
// server the address names.

import { fnv1a } from "../fnv.ts";
import type { KindItemInput, KvService } from "../host.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";

/** 64 keys of 150 at some 150 bytes each: 1.4 MB at most, the oldest dropped. */
const KEYS = 64;
const TRAILERS_A_KEY = 150;
const LONGEST = 1_000;

/**
 * An address of a video file: https, the last part of its path ending as one does, or no more than the file's id
 * (`/0dda074642f8f8ea`), whatever query follows. A page with a video in it is neither.
 */
const VIDEO_FILE = /^https:\/\/[a-z0-9.-]+(?::\d+)?\/(?:[!"$->@-~]*\/)?(?:[^/?#]*\.(?:mp4|m4v|mov|webm)|[0-9a-f]{16,})(?:[?#][!-~]*)?$/i;

/** This address, when it is a trailer's that a player can open. */
export function trailerFile(address: string | null | undefined): string | null {
  const at = address?.trim() ?? "";
  return at.length <= LONGEST && VIDEO_FILE.test(at) ? at : null;
}

/** The trailer an item has itself. */
export const trailerOfItem = (item: Pick<KindItemInput, "hints">): string | null => trailerFile((item.hints as { trailer?: string } | undefined)?.trailer);

const beside = kvRecords<Record<string, string>>(isKeyed, () => ({}));

function byKey<T>(all: T[], idOf: (one: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const one of all) {
    const key = `theporndb/trailers/${fnv1a(idOf(one).toLowerCase()) % KEYS}`;
    out.set(key, [...(out.get(key) ?? []), one]);
  }
  return out;
}

/** Keeps trailers beside the items of these Scenes. Never throws: no Scene is to fail for one. */
export async function noteTrailers(kv: KvService, trailers: { id: string; trailer: string }[]): Promise<void> {
  for (const [key, some] of byKey(trailers, (t) => t.id)) {
    try {
      await beside.change(kv, key, (had) => {
        const fresh = some.filter((t) => had[t.id.toLowerCase()] !== t.trailer);
        if (fresh.length === 0) return null;
        const all = new Map(Object.entries(had));
        for (const { id, trailer } of fresh) {
          all.delete(id.toLowerCase());
          all.set(id.toLowerCase(), trailer);
        }
        return Object.fromEntries([...all].slice(-TRAILERS_A_KEY));
      });
    } catch {
      // Storage busy or full: noted when ThePornDB next gives the Scene.
    }
  }
}

/** These Scenes' trailers by id, from their items and what is kept beside them; one without a trailer is absent. Asks nobody, and never throws. */
export async function trailersOf(kv: Pick<KvService, "get">, items: Pick<KindItemInput, "id" | "hints">[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const item of items) {
    const own = trailerOfItem(item);
    if (own) out.set(item.id, own);
  }
  const others = byKey(items.filter((item) => !out.has(item.id)), (item) => item.id);
  await Promise.all([...others].map(async ([key, some]) => {
    const kept = await beside.read(kv, key).catch(() => ({}) as Record<string, string>);
    for (const { id } of some) {
      const trailer = trailerFile(kept[id.toLowerCase()]);
      if (trailer) out.set(id, trailer);
    }
  }));
  return out;
}
