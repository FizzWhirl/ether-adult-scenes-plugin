// StashDB as a Catalogue source (`catalogue/source.ts`): the client's Scene queries under the
// interface's names. Another source's id or a Local Scene's is never sent to StashDB. JAVStash is a
// stash-box too, and its adapter this one but for JAVStash's own search (`javstash/source.ts`).
//
// Each call reads the client's method when made, not when the adapter is built, so a test that
// swaps a method on its fake after handing it over is still heard.

import { sourceOfId } from "../catalogue/scene-id.ts";
import type { CatalogueSource } from "../catalogue/source.ts";
import type { StashDB } from "./client.ts";

/** Performers asked of StashDB for one name: the exact one is near the top of a name search. */
const NAMED_PERFORMERS = 10;

export const stashdbSource = (db: StashDB): CatalogueSource => stashBoxSource("stashdb", db);

export function stashBoxSource(name: "stashdb" | "javstash", db: StashDB): CatalogueSource {
  const owns = (id: string) => sourceOfId(id) === name;
  const source: CatalogueSource = {
    name,
    owns,
    async performersNamed(who) {
      const key = who.toLowerCase();
      const { performers } = await db.performers({ name: who, page: 1, per_page: NAMED_PERFORMERS, sort: "NAME", direction: "ASC" });
      return performers.filter((p) => [p.name, ...(p.aliases ?? [])].some((n) => n.toLowerCase() === key)).map((p) => p.id);
    },
    studioScenes: (id, page, perPage) => (owns(id) ? db.scenesByCreated(page, perPage, { by: "parentStudio", id }) : Promise.resolve({ count: 0, scenes: [] })),
    performerScenes: (id, page, perPage) => (owns(id) ? db.scenesByCreated(page, perPage, { by: "performers", ids: [id] }) : Promise.resolve({ count: 0, scenes: [] })),
    scene: (id) => (owns(id) ? db.scene(id) : Promise.resolve(null)),
    search: (term, perPage) => db.searchScenes(term, perPage),
    scenesByHashes: (files) => db.scenesByFingerprints(files),
    // A stash-box cannot ask by time: newest updated first, and the caller stops at `since`.
    changesSince: (_since, page, perPage) => db.scenesByUpdated(page, perPage),
  };
  // The client's optional queries stay optional: a caller that finds one missing skips its step.
  if (db.scenesOn) {
    source.scenesOn = (date, performerIds, perPage) => {
      const ids = performerIds.filter(owns);
      return ids.length > 0 ? db.scenesOn!(date, ids, perPage) : Promise.resolve([]);
    };
  }
  // Each Studio is one a pairing with StashDB named (`theporndb/studio-pairs.ts`), so StashDB's.
  if (db.studioScenesOn) source.studioScenesOn = (days) => db.studioScenesOn!(days);
  if (db.studiosByWord) source.studiosByWord = (text) => db.studiosByWord!(text);
  if (db.studiosLike) source.studiosLike = (wanted) => db.studiosLike!(wanted);
  if (db.performersByName) source.performersByName = (names) => db.performersByName!(names);
  if (db.performersById) source.performersById = (ids) => db.performersById!(ids.filter(owns));
  if (db.studioScenesNear) {
    source.studioScenesNear = (date, studioIds, perPage) => {
      const ids = studioIds.filter(owns);
      return ids.length > 0 ? db.studioScenesNear!(date, ids, perPage) : Promise.resolve([]);
    };
  }
  return source;
}
