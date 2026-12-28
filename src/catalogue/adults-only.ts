// A Scene with a Performer recorded as under 18 on its date is left out of the plugin, always,
// whatever its Catalogue source, and no setting changes it (ADR-0013).
//
// - **`leftOutByAge` is the rule**: any Performer of any gender, or none, who may have been under
//   `MIN_AGE` by the dates known, a recorded age of 0 and a birth after the Scene included. In doubt a
//   Scene is out: a birth date's missing month or day is taken as its last, a Scene's as its first, and of a
//   release and a production date the earlier counts. No birth date or no Scene date is no age, and leaves
//   nothing out. The ages shown, sorted and filtered by are `ageAt`'s, which can be one more.
// - **What a Catalogue source answers is marked** (`marked`: the stash-boxes' client, StashDB's and JAVStash's, ThePornDB's
//   `sceneFromThePornDB` and `scenesFromGraph`), as deleted, so whatever passes over a deleted Scene
//   passes over it, while the page it came on keeps its length and the walks theirs.
// - **What writes an item refuses one** (`write-scenes.ts`, `job.ts`), marked or not.
// - **Its row stays in the Scene index**, in no list, search or count (`IndexState.absent`): it keeps
//   every other row of its title, perhaps without the birth date, out too (`index/titles.ts`). One its source has deleted
//   says nothing of the others and has no row: a stash-box says of no Scene which one it was merged into.
// - **An item written before the rule** is refused by what it says itself (`itemLeftOutByAge`) and what
//   the index says of it (`IndexView.leftOutByAge`), and removed (`rolling-window/removal.ts`).

import type { KindItemInput } from "../host.ts";
import type { RowScene, StashScene } from "../stashdb/client.ts";
import { AGE_FIELDS, MIN_AGE, youngestAt } from "./ages.ts";

type Judged<P> = Pick<RowScene, "release_date" | "production_date" | "underAge"> & { performers: { performer: P }[] };
type Born = { birth_date?: string | null };

/** The Performers of a Scene who may have been under 18 on its date, by their own birth dates. */
export function minorsIn<P extends Born>(scene: Judged<P>): P[] {
  const dates = [scene.release_date, scene.production_date].flatMap((d) => d || []);
  return scene.performers.flatMap(({ performer }) => {
    const birth = performer.birth_date;
    const under = birth && dates.some((date) => (youngestAt(birth, date) ?? MIN_AGE) < MIN_AGE);
    return under ? [performer] : [];
  });
}

/** Whether the plugin leaves this Scene out: a Performer in it is recorded as under 18 on its date. */
export const leftOutByAge = (scene: Judged<Born>): boolean => scene.underAge === true || minorsIn(scene).length > 0;

/** The Scene as it is, or marked as one left out. */
export const marked = (scene: StashScene): StashScene =>
  leftOutByAge(scene) ? { ...scene, deleted: true, underAge: true, ...(scene.deleted && !scene.underAge ? { deletedThere: true } : {}) } : scene;

/** Whether its source has deleted the Scene, rather than this rule leaving it out: a Local file of one left out stays that Scene's, and is shown nowhere. */
export const goneAtSource = (scene: StashScene): boolean => scene.deleted && !leftOutByAge(scene);

/** Whether a Scene's item, however long ago it was written, says of a Performer in it that they were under 18. A birth after the Scene is not on an item; its row in the index has it. */
export function itemLeftOutByAge(item: Pick<KindItemInput, "fields">): boolean {
  const fields = item.fields ?? {};
  const under = (age: unknown) => age !== undefined && age !== null && age !== "" && Number(age) < MIN_AGE;
  return Object.values(AGE_FIELDS).some(({ youngest }) => under(fields[youngest])) || (Array.isArray(fields.ages) && fields.ages.some(under));
}
