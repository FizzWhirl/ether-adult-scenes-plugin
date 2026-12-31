// The pictures of JAVStash's Performers on Scenes: a Scene's item names them, and has no picture of them (docs/javstash/spec.md, "Pictures").
//
// - **On a Scene's page** all of them are read from JAVStash in one request, which tells their birthdays too (`births.ts`), and each picture is
//   asked for as on their own page. One known to be StashDB's Performer too has StashDB's photo.
// - **In a list of Scenes** StashFlow draws three on a card, 120 for the 40 of a page, where JAVStash allows 60 requests a minute and the covers
//   come first. So a card has only those whose copy is kept already: they ask nothing.

import { sourceOfId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { keptPortraits, notePortraits } from "../javstash/people-pictures.ts";
import type { StashDB, StashPerformer } from "../stashdb/client.ts";
import { stashDbPerformerOf } from "../theporndb/performer-pair-store.ts";
import { javStashRows } from "./directory-details.ts";
import { javStashOf } from "./known-names.ts";
import { stashDbPhotos } from "./performer-photos.ts";
import { onOwnPage, portraitLink } from "./stash-scene.ts";

interface Credited {
  id: string;
  image_path: string | null;
}
const lacks = (p: Credited) => !p.image_path && sourceOfId(p.id) === "javstash";

/** The Performers of a Scene's page with their pictures, and JAVStash's rows of them; `rows` is absent when none was to be asked for. Never throws. */
export async function portraitsOnPage<P extends Credited>(host: Host, stashdb: StashDB | null, performers: P[], until: number): Promise<{ performers: P[]; rows?: ReadonlyMap<string, StashPerformer> }> {
  const ids = performers.filter(lacks).map((p) => p.id);
  if (ids.length === 0) return { performers };
  const [rows, photoOf] = await Promise.all([rowsOf(host, ids, until), photosOnStashDb(host, stashdb, ids)]);
  await notePortraits(host, rows.values());
  return {
    rows,
    performers: performers.map((p) => {
      const picture = lacks(p) ? rows.get(p.id)?.picture : undefined;
      const link = lacks(p) ? (photoOf(p.id) ?? (picture ? portraitLink("performer", p.id, picture) : null)) : p.image_path;
      return onOwnPage({ ...p, image_path: link })!;
    }),
  };
}

async function rowsOf(host: Host, ids: string[], until: number): Promise<ReadonlyMap<string, StashPerformer>> {
  const site = await javStashOf(host, until).catch(() => null);
  return site ? javStashRows(host, site, "performer", ids) : new Map();
}

/** StashDB's photo of those who are known to be its Performers too. */
async function photosOnStashDb(host: Host, stashdb: StashDB | null, ids: string[]): Promise<(id: string) => string | null> {
  if (!stashdb) return () => null;
  const paired = new Map<string, string>();
  for (const id of ids) {
    const other = await stashDbPerformerOf(host.kv, id).catch(() => null);
    if (other && sourceOfId(other) === "stashdb") paired.set(id, other);
  }
  const photoOf = await stashDbPhotos(host, async () => stashdb, [...paired.values()]);
  return (id) => (paired.has(id) ? photoOf(paired.get(id)!) : null);
}

/** The Scenes of a list with the pictures that ask JAVStash nothing. */
export async function withKeptPortraits<S extends { performers: Credited[] }>(host: Host, scenes: S[]): Promise<S[]> {
  const ids = new Set(scenes.flatMap((s) => s.performers.filter(lacks).map((p) => p.id)));
  if (ids.size === 0) return scenes;
  const pictures = await keptPortraits(host, [...ids]).catch(() => new Map<string, string>());
  if (pictures.size === 0) return scenes;
  return scenes.map((s) => ({ ...s, performers: s.performers.map((p) => (lacks(p) && pictures.has(p.id) ? { ...p, image_path: portraitLink("performer", p.id, pictures.get(p.id)!) } : p)) }));
}
