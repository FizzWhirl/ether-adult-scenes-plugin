// What StashDB and JAVStash call their Studios, Performers and Tags, so that their pages open and list by name, while the
// source is down or its key is gone too: remembered per instance as its answers name them, and after a restart (`keptNames`)
//
// - a **Performer's** from a Scene Ether holds;
// - a **Tag's** from the ids kept by name (`tag-ids.ts`), which are StashDB's;
// - a **Studio's**, and a Tag's of JAVStash, from a store of its own (`stash/names/<studio or tag>/<hex>`): no Scene, held or
//   indexed, can be asked for by its id.
//
// They change by a StashDB rename, whose Scenes the sync reads again and notes here (`noteNamesOf`). A name not kept is asked of
// its source (`nameLookup`).

import { KIND, type NameKind } from "../catalogue/kind.ts";
import { isJavStashId, isStashDbId, javStashUuidOf, sourceOfId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { latinIn, type Person } from "../javstash/names.ts";
import { withKeptLists } from "../javstash/kept-lists.ts";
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

/** Names by `<kind>:<id>`, their source's own whatever name is shown (`javstash/names.ts`). */
const namesOf = instanceMemory(() => new Map<string, string>());
/** By id, the Latin names of JAVStash's Performers. */
const latinOf = instanceMemory(() => new Map<string, string>());

function put(names: Map<string, string>, key: string, name: string): void {
  if (names.size >= MAX_NAMES) names.delete(names.keys().next().value!);
  names.set(key, name);
}

const remember = (host: Host, kind: NameKind, id: string, name: string): void => put(namesOf(host), `${kind}:${id}`, name);

function rememberPerformer(host: Host, p: Person): void {
  remember(host, "performer", p.id, p.name);
  if (p.latin) put(latinOf(host), p.id, p.latin);
}

/** A Performer's Latin name (`Person`), as far as it is known since `keptNames` or `nameLookup` named them. */
export function keptLatin(host: Host, id: string): Pick<Person, "latin"> {
  const latin = latinOf(host).get(id);
  return latin ? { latin } : {};
}

/** Whether the id is of a source whose names are kept here: a stash-box's (ThePornDB's are in `theporndb/names.ts`). */
const keptHere = (id: string) => sourceOfId(id) === "stashdb" || sourceOfId(id) === "javstash";

/** The names by id, 16 keys a kind by the first digit of the id at its source. */
const storedNames = kvRecords<Record<string, string>>(isKeyed, () => ({}));
const storePrefix = (kind: "studio" | "tag") => `stash/names/${kind}/`;
const storeKey = (kind: "studio" | "tag", id: string) => storePrefix(kind) + (isJavStashId(id) ? javStashUuidOf(id) : id)[0]!.toLowerCase();
/** The names this instance knows to be stored. */
const storedOf = instanceMemory(() => new Map<string, string>());

/** Remembers the names of these rows of StashDB's and JAVStash's, and stores those with no other place to be read from. Never throws: they come again with their next Scene. */
export async function noteNames(host: Host, kind: NameKind, rows: Iterable<Person & { aliases?: string[] | null }>): Promise<void> {
  const stored = storedOf(host);
  const given = new Map<string, Record<string, string>>();
  for (const row of rows) {
    const { id, name } = row;
    if (!keptHere(id)) continue;
    if (kind === "performer") {
      rememberPerformer(host, { ...latinIn(row), ...row });
      continue;
    }
    remember(host, kind, id, name);
    if ((kind === "tag" && !isJavStashId(id)) || stored.get(id) === name) continue;
    const key = storeKey(kind, id);
    given.set(key, { ...given.get(key), [id]: name });
  }
  for (const [key, names] of given) {
    const some = Object.entries(names);
    try {
      await storedNames.change(host.kv, key, (had) => (some.every(([id, name]) => had[id] === name) ? null : { ...had, ...names }));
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
    for (const { performer } of s.performers) rememberPerformer(host, { id: performer.id, name: performer.name, ...latinIn(performer) });
    for (const t of s.tags) tags.set(t.name, t.id);
  }
  await noteNames(host, "studio", scenes.flatMap(({ studio }) => (studio ? [studio, ...(studio.parent ? [studio.parent] : [])] : [])));
  await noteNames(host, "tag", [...tags].map(([name, id]) => ({ id, name })));
  await noteTagIds(host, tags, now);
}

/** The names of these ids of StashDB's or JAVStash's that ask neither; one unknown is left out. Never throws. */
export async function keptNames(host: Host, kind: NameKind, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unknown = kind === "performer" ? ids.filter((id) => keptHere(id) && !namesOf(host).has(`performer:${id}`)) : [];
  // Most of a page of them are in as many Scenes; the rest are read one by one below.
  if (unknown.length > 1) {
    const credited = await creditedWith(host, unknown.slice(0, MOST_SCENES)).catch(() => []);
    const wanted = new Set(unknown);
    for (const p of credited) if (wanted.has(p.id)) rememberPerformer(host, p);
  }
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
  if (kind === "studio" || (kind === "tag" && isJavStashId(id))) return (await storedNames.read(host.kv, storeKey(kind, id)))[id];
  if (kind === "tag") return tagNameOf(host, id);
  const found = (await creditedWith(host, [id], 1)).find((p) => p.id === id);
  if (found) rememberPerformer(host, found);
  return found?.name;
}

/** The most Scenes read for names at once. */
const MOST_SCENES = 100;
/** The Performers of held Scenes with any of these. A job may not browse, and finds none: it asks StashDB. */
async function creditedWith(host: Host, ids: string[], limit = MOST_SCENES): Promise<Person[]> {
  const held = await host.kinds?.browse?.(KIND, { facets: { performerIds: ids }, limit, total: "none" });
  return (held?.items ?? []).flatMap(({ hints }) => (hints as { stash?: { performers?: Person[] } } | undefined)?.stash?.performers ?? []);
}

/** JAVStash's ids of the Studios or Tags whose names are stored, by name. */
export async function javStashIdsNamed(host: Host, kind: "studio" | "tag"): Promise<Map<string, string>> {
  const all = await Promise.all([..."0123456789abcdef"].map((digit) => storedNames.read(host.kv, storePrefix(kind) + digit)));
  return new Map(all.flatMap((names) => Object.entries(names)).flatMap(([id, name]) => (isJavStashId(id) ? [[name, id] as const] : [])));
}

/** No Catalogue source can be asked for a list: words an app may show. `thePornDB`: its token is saved, beside StashDB's Scenes whose key was removed. */
export class NoCatalogueSource extends Error {
  constructor(thePornDB: boolean) {
    super(`Performers, Studios and Tags cannot be listed: this server has no StashDB key${thePornDB ? " any more" : " and no ThePornDB token"}. Ask the person who runs it to add ${thePornDB ? "it again" : "one"}.`);
    this.name = "NoCatalogueSource";
  }
}

/** The StashDB to read, from the saved key; tests hand one in. */
export async function stashdbOf(host: Host, given?: StashDB): Promise<StashDB> {
  if (given) return given;
  const key = await readApiKey(host);
  if (!key) throw new NoCatalogueSource((await readThePornDBKey(host)) !== null);
  return stashdbFor(host, key);
}

/** The JAVStash to read for someone waiting, ending by `until`, what it lists kept a while (`kept-lists.ts`); null without a key, or while its card is off. */
export async function javStashOf(host: Host, until = viewerAnswerBy(undefined, Date.now())): Promise<StashDB | null> {
  const key = await keyWhileAsked(host, "javstash");
  return key ? withKeptLists(host, javStashNow(boundedBy(host, until), key)) : null;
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
      // Read whole: their Latin name is an alias.
      const performer = kind === "performer" ? await site!.performer(id).catch(() => null) : null;
      if (performer) rememberPerformer(host, { id, name: performer.name, ...latinIn(performer) });
      if (kind === "performer") continue;
      const [name] = await site!.names(kind, [id]).catch(() => []);
      if (name) remember(host, kind, id, name);
    }
    return ids.flatMap((id) => {
      const name = names.get(`${kind}:${id}`);
      return name ? [name] : [];
    });
  };
}
