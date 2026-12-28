// A Scene with a Performer recorded as under 18 on its date is left out of the plugin, always,
// whatever its Catalogue source, and no setting changes it (ADR-0013).
//
// - **`leftOutByAge` is the rule**: any Performer of any gender, or none, whose Age in the Scene is
//   under `MIN_AGE`, a recorded age of 0 and a birth after the Scene included. A wrong date leaves a
//   Scene out rather than in. No birth date or no Scene date is no age, and leaves nothing out; where
//   only a year or a month is known, only a Performer certainly under 18 does (`ageAt`).
// - **What a Catalogue source answers is marked** (`marked`: StashDB's client, ThePornDB's
//   `sceneFromThePornDB` and `sceneFromGraph`), as deleted, so whatever passes over a deleted Scene
//   passes over it, while the page it came on keeps its length and the walks theirs.
// - **What writes an item refuses one** (`write-scenes.ts`, `job.ts`), marked or not.
// - **Its row stays in the Scene index**, in no list, search or count (`IndexState.unlisted`): it keeps
//   the same Scene on ThePornDB, perhaps without the birth date, out as its twin (`index/twins.ts`).
// - **An item written before the rule** is refused by what it says itself (`itemLeftOutByAge`) and what
//   the index says of it (`IndexView.leftOutByAge`), and removed (`rolling-window/removal.ts`).

import type { KindItemInput } from "../host.ts";
import type { RowScene, StashScene } from "../stashdb/client.ts";
import { AGE_FIELDS, ageAt, MIN_AGE } from "./ages.ts";

type Judged = Pick<RowScene, "release_date" | "production_date" | "underAge"> & { performers: { performer: { birth_date?: string | null } }[] };

/** Whether the plugin leaves this Scene out: a Performer in it is recorded as under 18 on its date. */
export function leftOutByAge(scene: Judged): boolean {
  if (scene.underAge) return true;
  const date = scene.release_date ?? scene.production_date;
  if (!date) return false;
  return scene.performers.some(({ performer: { birth_date: birth } }) => {
    const age = birth ? ageAt(birth, date) : null;
    return age !== null && age < MIN_AGE;
  });
}

/** The Scene as it is, or marked as one left out. */
export const marked = (scene: StashScene): StashScene => (leftOutByAge(scene) ? { ...scene, deleted: true, underAge: true } : scene);

/** Whether its source has deleted the Scene, rather than this rule leaving it out: a Local file of one left out stays that Scene's, and is shown nowhere. */
export const goneAtSource = (scene: StashScene): boolean => scene.deleted && !leftOutByAge(scene);

/** Whether a Scene's item, however long ago it was written, says of a Performer in it that they were under 18. A birth after the Scene is not on an item; its row in the index has it. */
export function itemLeftOutByAge(item: Pick<KindItemInput, "fields">): boolean {
  const fields = item.fields ?? {};
  const under = (age: unknown) => age !== undefined && age !== null && age !== "" && Number(age) < MIN_AGE;
  return Object.values(AGE_FIELDS).some(({ youngest }) => under(fields[youngest])) || (Array.isArray(fields.ages) && fields.ages.some(under));
}
