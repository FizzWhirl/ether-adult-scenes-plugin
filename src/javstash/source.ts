// JAVStash as a Catalogue source (`catalogue/source.ts`): StashDB's adapter, as both run stash-box, over a client that
// speaks the plugin's ids (docs/javstash/spec.md, "Ids and the source").
//
// **JAVStash's ids are bare UUIDs, as StashDB's are,** so each is kept as `javs-<uuid>`. `withJavStashIds` puts the
// prefix on whatever the client answers and takes it off whatever it is asked, for every caller of it (`key.ts`):
// a JAVStash id without it would be read as StashDB's.
//
// **JAVStash allows applications no search of its own** (`client.ts`), so what StashDB's adapter answers by one is
// answered otherwise or not at all: a Performer's name, but no alias, by `queryPerformers(names:)`, a search's words by nothing.

import { isJavStashId, isStashDbId, javStashId, javStashUuidOf } from "../catalogue/scene-id.ts";
import type { CatalogueSource } from "../catalogue/source.ts";
import type { StashDB } from "../stashdb/client.ts";
import { stashBoxSource } from "../stashdb/source.ts";

/** The keys an id stands under in what a stash-box answers. */
const ID_KEYS = new Set(["id", "merged_into_id"]);
/** What has none in it, and is most of a Scene. */
const NO_IDS = new Set(["fingerprints", "urls", "images", "aliases"]);

/** What JAVStash answers, with the plugin's ids. */
export const withPluginIds = <T>(answer: T): T => comingIn(answer, new Map()) as T;

/** One credited in an answer, and as it was made; `said`: all that was said of them, once another of the id came. */
interface Credited {
  as: object;
  said?: string;
  made: unknown;
}

/**
 * `people`: the Performers credited so far in this answer, by id, each once for all that is said of them: two that differ in anything, a birth date say, stay two. One
 * of many Scenes is one object: what is found out of them, as their Latin name (`names.ts`), is found out once. Text and numbers are not
 * passed here: a call for each is most of the work in Ether's engine.
 */
function comingIn(value: unknown, people: Map<string, Credited[]>): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return typeof value[0] === "string" ? value : value.map((v) => comingIn(v, people));
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, comingIn(v, people)]));
  const out: Record<string, unknown> = {};
  for (const k in value) {
    const v = (value as Record<string, unknown>)[k];
    if (typeof v === "string") out[k] = ID_KEYS.has(k) && isStashDbId(v) ? javStashId(v) : v;
    else if (typeof v !== "object" || v === null || NO_IDS.has(k)) out[k] = v;
    else out[k] = k === "performer" && typeof (v as { id?: unknown }).id === "string" ? credited(v as { id: string }, people) : comingIn(v, people);
  }
  return out;
}

function credited(person: { id: string }, people: Map<string, Credited[]>): unknown {
  const had = people.get(person.id);
  if (!had) {
    const made = comingIn(person, people);
    people.set(person.id, [{ as: person, made }]);
    return made;
  }
  const said = JSON.stringify(person);
  let one = had.find((h) => (h.said ??= JSON.stringify(h.as)) === said);
  if (!one) had.push((one = { as: person, said, made: comingIn(person, people) }));
  return one.made;
}

function goingOut(value: unknown): unknown {
  if (typeof value === "string") return isJavStashId(value) ? javStashUuidOf(value) : value;
  if (Array.isArray(value)) return value.map(goingOut);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, goingOut(v)]));
}

/** JAVStash's client with the plugin's ids: `javs-` on every id it answers, and off every one it is asked. */
export const withJavStashIds = (db: StashDB): StashDB =>
  Object.fromEntries(Object.entries(db).map(([name, ask]: [string, (...asked: unknown[]) => Promise<unknown>]) => [name, async (...asked: unknown[]) => withPluginIds(await ask(...asked.map(goingOut)))])) as unknown as StashDB;

/** Performers read for one name: `names` finds those whose name or disambiguation holds it, and reads no alias. */
const NAMED_PERFORMERS = 25;

/** `db`: the client with the plugin's ids (`withJavStashIds`). */
export function javStashSource(db: StashDB): CatalogueSource {
  const { performersByName: _bySearch, ...source } = stashBoxSource("javstash", db);
  return {
    ...source,
    ...(db.scenesByCode ? { scenesByCode: (codes: string[], ids: string[]) => db.scenesByCode!(codes, ids.filter(source.owns)) } : {}),
    async performersNamed(name) {
      const key = name.toLowerCase();
      const { performers } = await db.performers({ names: name, page: 1, per_page: NAMED_PERFORMERS, sort: "NAME", direction: "ASC" });
      return performers.filter((p) => p.name.toLowerCase() === key).map((p) => p.id);
    },
    search: async () => [],
  };
}
