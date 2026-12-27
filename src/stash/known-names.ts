// What StashDB and JAVStash call their Studios, Performers and Tags, so that their pages open and list by name, while the
// source is down or its key is gone too: remembered per instance as its answers name them, and after a restart (`keptNames`)
//
// - a **Performer's** from a Scene Ether holds;
// - a **Tag's** from the ids kept by name (`tag-ids.ts`);
// - a **Studio's** from a store of its own (`stash/names/studio/<hex>`): no Scene, held or indexed, can be asked for
//   by a Studio's id.
//
// They change by a StashDB rename, whose Scenes the sync reads again and notes here (`noteNamesOf`). A name not kept is asked of
// its source (`nameLookup`).

import { KIND, type NameKind } from "../catalogue/kind.ts";
import { isJavStashId, isStashDbId, javStashUuidOf, sourceOfId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { javStashNow } from "../javstash/key.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import { boundedBy, viewerAnswerBy } from "../lookups/answer-time.ts";
import type { StashScene, StashDB } from "../stashdb/client.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import { noteTagIds, tagNameOf } from "./tag-ids.ts";
import { readApiKey, stashdbFor } from "../stashdb/key.ts";
import { readThePornDBKey } from "../theporndb/key.ts";
import type { NameLookup } from "./scenes.ts";
import { thePornDBNames } from "../theporndb/names.ts";


const MAX_NAMES = 20_000;

/** Names by `<kind>:<id>`. */
const namesOf = instanceMemory(() => new Map<string, string>());

export function remember(host: Host, kind: NameKind, id: string, name: string): void {
  const names = namesOf(host);
  if (names.size >= MAX_NAMES) names.delete(names.keys().next().value!);
  names.set(`${kind}:${id}`, name);
}

/** Whether the id is of a source whose names are kept here: a stash-box's (ThePornDB's are in `theporndb/names.ts`). */
const keptHere = (id: string) => sourceOfId(id) === "stashdb" || sourceOfId(id) === "javstash";

/** The Studio names by id, 16 keys by the first digit of the id at its source. */
const STUDIO_NAMES = "stash/names/studio/";
const studioNames = kvRecords<Record<string, string>>(isKeyed, () => ({}));
const studioKey = (id: string) => STUDIO_NAMES + (isJavStashId(id) ? javStashUuidOf(id) : id)[0]!.toLowerCase();
/** The Studio names this instance knows to be stored. */
const storedOf = instanceMemory(() => new Map<string, string>());

/** Keeps the names of these Studios. Never throws: they come again with their next Scene. */
export async function noteStudioNames(host: Host, studios: Iterable<{ id: string; name: string }>): Promise<void> {
  const stored = storedOf(host);
  const given = new Map<string, Record<string, string>>();
  for (const { id, name } of studios) {
    if (!keptHere(id)) continue;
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

/** The names and Tag ids these Scenes state, so the answer that fetched them does not ask their source for them. */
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

/** The names of these ids of StashDB's or JAVStash's that ask neither; one unknown is left out. Never throws. */
export async function keptNames(host: Host, kind: NameKind, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const id of ids) {
    if (!keptHere(id)) continue;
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

/**
 * No StashDB key is saved to list from: words an app may show. `beside`: the source whose key is, ThePornDB's beside StashDB's
 * Scenes whose key was removed, or JAVStash's alone, which has no such list the plugin may ask for.
 */
export class NoCatalogueSource extends Error {
  constructor(beside: "theporndb" | "javstash" | null) {
    super(
      beside === "javstash"
        ? "Performers, Studios and Tags are listed only from StashDB and ThePornDB, and this server has a key of neither. JAVStash's Scenes still browse and play."
        : `Performers, Studios and Tags cannot be listed: this server has no StashDB key${beside ? " any more" : " and no ThePornDB token"}. Ask the person who runs it to add ${beside ? "it again" : "one"}.`,
    );
    this.name = "NoCatalogueSource";
  }
}

/** The StashDB to read, from the saved key; tests hand one in. */
export async function stashdbOf(host: Host, given?: StashDB): Promise<StashDB> {
  if (given) return given;
  const key = await readApiKey(host);
  if (!key) throw new NoCatalogueSource((await readThePornDBKey(host)) !== null ? "theporndb" : (await keyWhileAsked(host, "javstash")) !== null ? "javstash" : null);
  return stashdbFor(host, key);
}

/** The JAVStash to read for someone waiting, ending by `until`; null without a key, or while its card is off. */
export async function javStashOf(host: Host, until = viewerAnswerBy(undefined, Date.now())): Promise<StashDB | null> {
  const key = await keyWhileAsked(host, "javstash");
  return key ? javStashNow(boundedBy(host, until), key) : null;
}

/** Names by id, from what is kept (`keptNames`), else their source in one request. An id of no source (a bare name) is left out. */
export function nameLookup(host: Host, given?: StashDB): NameLookup {
  return async (kind, ids) => {
    const names = namesOf(host);
    // ThePornDB's ids are named by what kept Scenes said (`theporndb/keep.ts`), never by StashDB.
    const tpdb = ids.filter((id) => sourceOfId(id) === "theporndb" && !names.has(`${kind}:${id}`));
    if (tpdb.length > 0) for (const [id, name] of await thePornDBNames(host, kind, tpdb)) remember(host, kind, id, name);
    await keptNames(host, kind, ids.filter((id) => !names.has(`${kind}:${id}`)));
    const missing = ids.filter((id) => !names.has(`${kind}:${id}`) && sourceOfId(id) === "stashdb");
    if (missing.length > 0) {
      // No key is needed for bare names alone: the client leaves them out unasked.
      const db = given ?? (missing.some(isStashDbId) ? await stashdbOf(host) : null);
      // `names` leaves unknown ids out, so ask one at a time to keep ids and names paired.
      const found = await Promise.all(missing.map(async (id) => [id, (await db?.names(kind, [id]))?.[0]] as const));
      for (const [id, name] of found) if (name) remember(host, kind, id, name);
    }
    // JAVStash is asked one after another, at its pace; one it does not answer now has no name.
    const javs = ids.filter((id) => !names.has(`${kind}:${id}`) && sourceOfId(id) === "javstash");
    const site = javs.length > 0 ? await javStashOf(host).catch(() => null) : null;
    for (const id of site ? javs : []) {
      const [name] = await site!.names(kind, [id]).catch(() => []);
      if (name) remember(host, kind, id, name);
    }
    return ids.flatMap((id) => {
      const name = names.get(`${kind}:${id}`);
      return name ? [name] : [];
    });
  };
}
