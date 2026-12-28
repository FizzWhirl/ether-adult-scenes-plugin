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

/** What JAVStash answers, with the plugin's ids. */
export const withPluginIds = <T>(answer: T): T => comingIn(answer) as T;

function comingIn(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comingIn);
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, comingIn(v)]));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, ID_KEYS.has(k) && typeof v === "string" && isStashDbId(v) ? javStashId(v) : comingIn(v)]));
}

function goingOut(value: unknown): unknown {
  if (typeof value === "string") return isJavStashId(value) ? javStashUuidOf(value) : value;
  if (Array.isArray(value)) return value.map(goingOut);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, goingOut(v)]));
}

/** JAVStash's client with the plugin's ids: `javs-` on every id it answers, and off every one it is asked. */
export const withJavStashIds = (db: StashDB): StashDB =>
  Object.fromEntries(Object.entries(db).map(([name, ask]: [string, (...asked: unknown[]) => Promise<unknown>]) => [name, async (...asked: unknown[]) => comingIn(await ask(...asked.map(goingOut)))])) as unknown as StashDB;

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
