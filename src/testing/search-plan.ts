// What a search asks of the Scene index, for a test of how it is read.

import { readTrending } from "../catalogue/trending.ts";
import type { Host } from "../host.ts";
import { searchReader } from "../stash/name-reader.ts";
import { nameLookup } from "../stash/known-names.ts";
import { namesListed } from "../stash/scene-orders.ts";
import { sceneQuery, type NameLookup, type ScenePlan } from "../stash/scenes.ts";
import type { StashDB } from "../stashdb/client.ts";

export const searchPlan = (host: Host, db: StashDB, q: string, criteria: Record<string, unknown> = {}, names: NameLookup = nameLookup(host, db)): Promise<ScenePlan> =>
  sceneQuery({ q, per_page: 50 }, criteria, { names, featured: ["FEMALE"], understand: searchReader(host, db), tagNames: () => namesListed(host, "tag"), trending: async () => (await readTrending(host.kv)).ids });
