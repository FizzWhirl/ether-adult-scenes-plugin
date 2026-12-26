// A single creator's own Studio on ThePornDB: a creator site that ThePornDB lists as a Studio of
// its own, told apart by structure alone (no Studio is named here; the Owner's decision of
// 2026-12-20, #83). Measured on 2026-11-18's whole day (docs/stashdb-scopes/spec.md, "Creator
// sites"): about 18–33% of the Scenes the colon test (`keep.ts`, `platformsShown`) leaves as
// studios' are a single creator's, and none of those sampled Matched a Release on the Owner's
// indexers.
//
// - **Rule A** (each Scene): the Studio's name, case, spaces and punctuation aside, is the
//   name, an alias or the credited name of one of the Scene's Performers (`Lelu Love`, `Sara Jay`).
// - **Rule B** (a Studio's first page, asked once by the Scene index's walk, `index-walk.ts`): a Studio with no parent and no network
//   whose newest 25 Scenes have one Performer in 80% of them or more (`Grande Ricardo`, Ricardo
//   Grande in 25 of 25). Only those under nobody: on Studios with a parent it caught POV studios
//   whose producer is in every Scene (Hardcore Holiday, TSPOV). The directory of sites keeps the answer
//   (`index-studios.ts`); until the walk is there such a Studio counts as a studio.

import { plain } from "../matching/fold-name.ts";
import type { StashScene } from "../stashdb/client.ts";
import type { TpdbScene } from "./client.ts";

/** Rule A: the Scene's Studio is named after one of its Performers. */
export function namedAfterItsPerformer(scene: StashScene): boolean {
  const studio = plain(scene.studio?.name);
  if (!studio) return false;
  return scene.performers.some(({ as, performer }) => [performer.name, ...(performer.aliases ?? []), as].some((name) => plain(name) === studio));
}

/** Rule B: one Performer in this share of a Studio's newest Scenes or more. */
const ONE_PERFORMER_SHARE = 0.8;
/** Fewer Scenes than this cannot show one Performer in nearly all: such a Studio is a studio. */
const FEWEST_SCENES = 4;

/** Rule B's verdict from a Studio's newest Scenes: whether one Performer is in `ONE_PERFORMER_SHARE` of them. */
export function oneCreatorIn(scenes: TpdbScene[]): boolean {
  if (scenes.length < FEWEST_SCENES) return false;
  const counts = new Map<string, number>();
  for (const s of scenes) for (const id of new Set((s.performers ?? []).map((p) => p.parent?.id ?? p.id))) counts.set(id, (counts.get(id) ?? 0) + 1);
  return Math.max(0, ...counts.values()) >= ONE_PERFORMER_SHARE * scenes.length;
}
