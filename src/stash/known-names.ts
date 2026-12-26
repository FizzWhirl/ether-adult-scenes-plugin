// What StashDB calls its Studios, Performers and Tags, so that their pages open and list by name, while StashDB
// is down or its key is gone too: remembered per instance as its answers name them, and after a restart (`keptNames`)
//
// - a **Performer's** from a Scene Ether holds;
// - a **Tag's** from the ids kept by name (`tag-ids.ts`);
// - a **Studio's** from a store of its own (`stash/names/studio/<hex>`): no Scene, held or indexed, can be asked for
//   by a Studio's id.
//
// They change by a StashDB rename, whose Scenes the sync reads again and notes here (`noteNamesOf`).

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { KIND } from "../catalogue/kind.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import type { StashScene } from "../stashdb/client.ts";
import { noteTagIds, tagNameOf } from "./tag-ids.ts";


const MAX_NAMES = 20_000;

/** Names by `<kind>:<id>`. */
export const namesOf = instanceMemory(() => new Map<string, string>());

export function remember(host: Host, kind: NameKind, id: string, name: string): void {
  const names = namesOf(host);
  if (names.size >= MAX_NAMES) names.delete(names.keys().next().value!);
  names.set(`${kind}:${id}`, name);
}

/** StashDB's Studio names by id, 16 keys by the id's first digit. */
const STUDIO_NAMES = "stash/names/studio/";
const studioNames = kvRecords<Record<string, string>>(isKeyed, () => ({}));
const studioKey = (id: string) => STUDIO_NAMES + id[0]!.toLowerCase();
/** The Studio names this instance knows to be stored. */
const storedOf = instanceMemory(() => new Map<string, string>());

/** Keeps StashDB's names of these Studios. Never throws: they come again with their next Scene. */
export async function noteStudioNames(host: Host, studios: Iterable<{ id: string; name: string }>): Promise<void> {
  const stored = storedOf(host);
  const given = new Map<string, Record<string, string>>();
  for (const { id, name } of studios) {
    if (sourceOfId(id) !== "stashdb") continue;
    remember(host, "studio", id, name);
    if (stored.get(id) !== name) given.set(studioKey(id), { ...given.get(studioKey(id)), [id]: name });
  }
  for (const [key, names] of given) {
    const some = Object.entries(names);
    try {
      await studioNames.change(host.kv, key, (had) => (some.every(([id, name]) => had[id] === name) ? null : { ...had, ...names }));
      for (const [id, name] of some) stored.set(id, name);
    } catch {
      // Storage full or busy.
    }
  }
}

/** The names and Tag ids StashDB's Scenes state, so the answer that fetched them does not ask StashDB for them. */
export async function noteNamesOf(host: Host, scenes: StashScene[], now: number): Promise<void> {
  const tags = new Map<string, string>();
  for (const s of scenes) {
    for (const { performer } of s.performers) remember(host, "performer", performer.id, performer.name);
    for (const t of s.tags) tags.set(t.name, t.id);
  }
  await noteStudioNames(host, scenes.flatMap(({ studio }) => (studio ? [studio, ...(studio.parent ? [studio.parent] : [])] : [])));
  for (const [name, id] of tags) remember(host, "tag", id, name);
  await noteTagIds(host, tags, now);
}

/** The names of these StashDB ids that need no StashDB; one unknown is left out. Never throws. */
export async function keptNames(host: Host, kind: NameKind, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const id of ids) {
    if (sourceOfId(id) !== "stashdb") continue;
    const name = namesOf(host).get(`${kind}:${id}`) ?? (await storedName(host, kind, id).catch(() => undefined));
    if (!name) continue;
    remember(host, kind, id, name);
    out.set(id, name);
  }
  return out;
}

async function storedName(host: Host, kind: NameKind, id: string): Promise<string | undefined> {
  if (kind === "studio") return (await studioNames.read(host.kv, studioKey(id)))[id];
  if (kind === "tag") return tagNameOf(host, id);
  // A job may not browse: it asks StashDB.
  const held = await host.kinds?.browse?.(KIND, { facets: { performerIds: [id] }, limit: 1, total: "none" });
  const { stash } = (held?.items[0]?.hints ?? {}) as { stash?: { performers?: { id: string; name: string }[] } };
  return stash?.performers?.find((p) => p.id === id)?.name;
}
