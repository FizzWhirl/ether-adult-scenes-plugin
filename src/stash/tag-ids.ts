// A Tag's id by its name, kept once for every Scene.
//
// StashFlow links a Scene's Tag to its page by the Tag's id. An item has its Tags' names alone (`tags`):
// with their ids its hints would be more than twice as long, about 1 KB a Scene more (2026-11-24).
//
// - **StashDB's** from one map, `stash/tag-ids` in KV: names StashFlow shows that the map lacks are
//   asked of StashDB in one request (`tagsNamed`, at most `ASK_AT_ONCE`) and kept. A Tag StashDB no
//   longer knows by that name (renamed since the Scene was written) is remembered as unknown for a day.
//   A Tag whose page shows it renamed lets go of its old names (`letGoOfOldNames`), which stay noted
//   as once its own, so its list has the held Scenes that still carry them (`otherNamesOf`).
// - **ThePornDB's** (`tpdb-`), for a name StashDB lacks, from the names kept Scenes gave them
//   (`theporndb/names.ts`). Without a StashDB key every Tag is ThePornDB's, one the map has too:
//   StashDB's page of it could not open, and the Tags tab lists ThePornDB's.
// - **JAVStash's** (`javs-`) for a name neither has, asked of it by name when its page is opened or it is starred.
// - **None known:** a Tag's id is its name (`isTagName`). It is never sent to a source as an id. The
//   Tag's page and its star ask the sources by that name (`tagNamed`), its Scene list filters by it
//   (`nameFacet`, `scenes.ts`), and one no source has shows its held Scenes alone (`heldTag`).

import type { Host } from "../host.ts";
import { isSourceId, sourceOfId } from "../catalogue/scene-id.ts";
import type { StashDB } from "../stashdb/client.ts";
import { isQuotaError } from "../storage.ts";
import { readThePornDBKey } from "../theporndb/key.ts";
import { thePornDBTagIds } from "../theporndb/names.ts";
import { UNAVAILABLE } from "./unavailable-tag.ts";
import { instanceMemory } from "../instance-memory.ts";

export const TAG_IDS_KEY = "stash/tag-ids";
/** Names asked of StashDB in one request. */
const ASK_AT_ONCE = 100;
/** An unknown name is asked again after this long. */
export const UNKNOWN_TTL_MS = 24 * 60 * 60 * 1000;
/** Names kept (StashDB has about 3,000 Tags; renamed ones linger until dropped). */
const MAX_NAMES = 6000;
/** How long an instance trusts the map it read. */
const HELD_MS = 5 * 60 * 1000;

/** id, or null with when it was found unknown, and the id it was the name of before StashDB renamed that Tag. */
type Entry = string | [null, number] | [null, number, string];
const heldOf = instanceMemory(() => ({ map: null as { at: number; ids: Record<string, Entry> } | null }));

/** The map the instance trusts still, or null. */
function heldIds(host: Host, now: number): Record<string, Entry> | null {
  const held = heldOf(host).map;
  return held && now - held.at < HELD_MS ? held.ids : null;
}

async function read(host: Host, now: number): Promise<Record<string, Entry>> {
  const held = heldIds(host, now);
  if (held) return held;
  let ids: Record<string, Entry> = {};
  try {
    const raw = await host.kv.get(TAG_IDS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) ids = parsed as Record<string, Entry>;
  } catch {
    // Unreadable: built again as names are asked.
  }
  heldOf(host).map = { at: now, ids };
  return ids;
}

/** What StashDB says of these Tag names: the ids of those it has, and the names it has no Tag of. One in neither could not be asked. */
interface StashDbSays {
  ids: Map<string, string>;
  lacks: Set<string>;
}

/**
 * Reads the map, so that `withTagIds` then starts its request before it awaits anything: started
 * together with others of one client, it goes to Ether in their call (`batchingFetch`).
 */
export const readTagIds = async (host: Host, now = Date.now()): Promise<void> => void (await read(host, now));

/** StashDB's Tags of these names: from the map, else asked (one request). Never throws. */
async function askStashDb(host: Host, db: StashDB, names: string[], now: number): Promise<StashDbSays> {
  const ids = heldIds(host, now) ?? (await read(host, now));
  const out: StashDbSays = { ids: new Map(), lacks: new Set() };
  const missing: string[] = [];
  for (const name of new Set(names)) {
    const e = ids[name];
    if (typeof e === "string") out.ids.set(name, e);
    else if (!e || now - e[1] >= UNKNOWN_TTL_MS) missing.push(name);
    else out.lacks.add(name);
  }
  if (missing.length === 0) return out;
  const ask = missing.slice(0, ASK_AT_ONCE);
  const found = await db.tagsNamed(ask).catch(() => null);
  if (!found) return out;
  // Read again before writing: another instance may have added names meanwhile.
  heldOf(host).map = null;
  const latest = { ...(await read(host, now)) };
  ask.forEach((name, i) => {
    const tag = found[i];
    // The map holds StashDB's ids only: an answer in another source's (`tpdb-`) counts as none.
    const id = tag?.id && sourceOfId(tag.id) === "stashdb" ? tag.id : null;
    const was = latest[name];
    latest[name] = id ?? (Array.isArray(was) && was[2] ? [null, now, was[2]] : [null, now]);
    if (id) out.ids.set(name, id);
    else out.lacks.add(name);
  });
  await write(host, latest, now);
  return out;
}

/** Keeps the ids StashDB gave these names itself, as its Scenes state them, that the map lacks. */
export async function noteTagIds(host: Host, tags: ReadonlyMap<string, string>, now = Date.now()): Promise<void> {
  const known = await read(host, now);
  const stated = [...tags].filter(([name, id]) => sourceOfId(id) === "stashdb" && known[name] !== id);
  if (stated.length === 0) return;
  // Read again before writing: another instance may have added names meanwhile.
  heldOf(host).map = null;
  await write(host, { ...(await read(host, now)), ...Object.fromEntries(stated) }, now);
}

async function write(host: Host, ids: Record<string, Entry>, now: number): Promise<void> {
  const names = Object.keys(ids);
  for (const k of names.slice(0, Math.max(0, names.length - MAX_NAMES))) delete ids[k];
  heldOf(host).map = { at: now, ids };
  try {
    await host.kv.put(TAG_IDS_KEY, JSON.stringify(ids));
  } catch (caught) {
    if (!isQuotaError(caught)) throw caught;
  }
}

/** Names that are this StashDB Tag's but for case are its own. */
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** StashDB calls this Tag `name` now: any other name the map had for it is noted as unknown, once its own. */
export async function letGoOfOldNames(host: Host, id: string, name: string, now = Date.now()): Promise<void> {
  const isOld = ([n, e]: [string, Entry]) => e === id && !sameName(n, name);
  if (!Object.entries(await read(host, now)).some(isOld)) return;
  // Read again before writing: another instance may have added names meanwhile.
  heldOf(host).map = null;
  const latest = { ...(await read(host, now)) };
  for (const entry of Object.entries(latest)) if (isOld(entry)) latest[entry[0]] = [null, now, id];
  await write(host, latest, now);
}

/** The name the map has for this StashDB Tag, the last noted when it has several. */
export async function tagNameOf(host: Host, id: string, now = Date.now()): Promise<string | undefined> {
  return Object.entries(await read(host, now)).filter(([, e]) => e === id).pop()?.[0];
}

/** Every name the map has, or had, for this StashDB Tag: held Scenes may still carry an old one. */
export async function otherNamesOf(host: Host, id: string, now = Date.now()): Promise<string[]> {
  if (sourceOfId(id) !== "stashdb") return [];
  return Object.entries(await read(host, now)).flatMap(([name, e]) => (e === id || (Array.isArray(e) && e[2] === id) ? [name] : []));
}

/** Each name a StashDB Tag had before StashDB renamed it, to the name it has. */
export async function renamedTags(host: Host, now = Date.now()): Promise<Map<string, string>> {
  const ids = Object.entries(await read(host, now));
  const names = new Map(ids.flatMap(([name, e]) => (typeof e === "string" ? [[e, name] as const] : [])));
  return new Map(ids.flatMap(([old, e]) => {
    const name = Array.isArray(e) && e[2] ? names.get(e[2]) : undefined;
    return name ? [[old, name] as const] : [];
  }));
}

/**
 * Ids for these Tag names: StashDB's, and ThePornDB's for those StashDB lacks (`db` null, no key
 * saved: for them all). Never asks ThePornDB. A name without an id is left out.
 */
export async function tagIds(host: Host, db: StashDB | null, names: string[], now = Date.now()): Promise<Map<string, string>> {
  const { ids, lacks } = db ? await askStashDb(host, db, names, now) : { ids: new Map<string, string>(), lacks: new Set(names) };
  return new Map([...(await thePornDBTagIds(host, [...lacks], now)), ...ids]);
}

/** Whether a Tag's id is its name, no source's id being known for it. */
export const isTagName = (id: string): boolean => id !== "" && !isSourceId(id);

/** What a bare Tag name is: a source's Tag, or none, with why it cannot be starred when each source saved was asked. */
type NamedTag = { id: string } | { id: null; why: string | null };

/** A source's Tag of this name, by id: null, it has none; undefined, it did not answer in time. */
type AskTag = (name: string) => Promise<string | null | undefined>;

/**
 * The Tag a Viewer means by its bare name: StashDB's, else ThePornDB's, by the names kept Scenes
 * gave it, else asked of ThePornDB by name (`askThePornDB`), else JAVStash's (`askJavStash`; null while its key is not asked by).
 */
export async function tagNamed(host: Host, db: StashDB | null, name: string, askThePornDB: AskTag, askJavStash: AskTag | null, now = Date.now()): Promise<NamedTag> {
  const stashDb = db ? await askStashDb(host, db, [name], now) : null;
  const known = stashDb?.ids.get(name);
  if (known) return { id: known };
  // StashDB may have it: its Tag is not taken for ThePornDB's meanwhile.
  if (stashDb && !stashDb.lacks.has(name)) return { id: null, why: null };
  const kept = (await thePornDBTagIds(host, [name], now)).get(name);
  if (kept) return { id: kept };
  const asked = (await readThePornDBKey(host)) !== null;
  const found = asked ? await askThePornDB(name) : null;
  if (found) return { id: found };
  const theirs = askJavStash ? await askJavStash(name) : null;
  if (theirs) return { id: theirs };
  if (found === undefined || theirs === undefined) return { id: null, why: null };
  const all = [...(db ? ["StashDB"] : []), ...(asked ? ["ThePornDB"] : []), ...(askJavStash ? ["JAVStash"] : [])];
  const lacked = all.length > 2 ? "no Catalogue source has a Tag" : all.length === 2 ? `neither ${all.join(" nor ")} has a Tag` : `${all[0] ?? "the Catalogue source"} has no Tag`;
  return { id: null, why: `This Tag cannot be starred: ${lacked} of this name.` };
}

/** Scenes with their Tags' ids at their source (a Tag's id is its name until one is known). */
export async function withTagIds<T extends { tags: { id: string; name: string }[] }>(host: Host, db: StashDB | null, scenes: T[], now = Date.now()): Promise<T[]> {
  const names = scenes.flatMap((s) => s.tags.flatMap((t) => (t.name === UNAVAILABLE ? [] : [t.name])));
  if (names.length === 0) return scenes;
  const ids = await tagIds(host, db, names, now).catch(() => new Map<string, string>());
  return scenes.map((s) => ({ ...s, tags: s.tags.map((t) => ({ ...t, id: ids.get(t.name) ?? t.id })) }));
}
