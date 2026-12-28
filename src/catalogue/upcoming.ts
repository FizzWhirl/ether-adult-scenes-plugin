// Scenes StashDB or JAVStash dates after today, kept back until their release date (2026-12-11, as Ether keeps
// an unreleased film out of its own lists until its date passes). StashDB lists a few Scenes ahead
// of release (4 of 997,425 on 2026-12-10), JAVStash weeks of them (901 of 2,726 on 2026-12-28), and none can play yet.
//
// - A Scene dated after today (UTC) is not written: its id and date are kept here (`UPCOMING_KEYS`, a list for
//   each source, some 70 bytes a Scene), and it is removed from Ether in case an earlier write listed it. Its
//   Viewers have no history of it, as nothing could play it.
// - After its Scene walk, each run of the Catalogue job asks the source by id for those whose date has come
//   (`dueUpcoming`), many in a request and a request a step, and writes them as it writes a page's Scenes. So they
//   arrive within the hour of their date, as the source has them that day. One whose date it has moved on stays
//   kept with its new date, and one it has deleted leaves the list.
// - The kept list is stored when the step is done, after Ether has taken its Scenes (`store`): a step the source
//   does not answer, one Ether refuses or one stopped partway is done again, and finds the due Scenes still kept.
//   One Ether did not take (refused as an item, or too slow to write even alone) stays kept, and the next run of
//   the job hands it over again: not a later step of the same run, where one Ether cannot write would cost every
//   step the time of its failure (30 s for one too slow).
// - A Scene with a Local file is never kept back: the Owner has it.
// - The setting "List Scenes before their release date" (`showUpcoming`) turns this off, and the next run hands
//   every kept Scene over, over as many steps as they need. Turning it off again keeps back the Scenes written
//   from then on; one already listed stays until its source next changes it.

import type { Host, KvService } from "../host.ts";
import type { StashScene } from "../stashdb/client.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import { readSettings } from "./settings.ts";
import type { StashBoxName } from "./source.ts";

export const UPCOMING_KEYS: Readonly<Record<StashBoxName, string>> = { stashdb: "catalogue/upcoming", javstash: "javstash/upcoming" };
export const SHOW_UPCOMING_SETTING = "showUpcoming";

/** The kept Scenes by id, each with its date as its source last gave it. */
type Kept = Record<string, Pick<StashScene, "release_date">>;
/** Nothing else brings a kept Scene in on its day, so a list that cannot be read stops the write step. */
const keptScenes = kvRecords<Kept>(isKeyed, () => ({}), { dropEmpty: true });

/** A time's day in UTC, as both sources write a date (`YYYY-MM-DD`). */
export const isoDay = (nowMs: number) => new Date(nowMs).toISOString().slice(0, 10);

/**
 * Whether StashDB dates the Scene after `today`. A partial date (`2027`, `2027-01`) compares as
 * written: a year or month still to come is after today, the current one (a prefix of today) is not.
 */
export function isUpcoming(scene: Pick<StashScene, "release_date">, today: string): boolean {
  return (scene.release_date ?? "") > today;
}

/** Whether the Owner lists Scenes before their release date (off unless set). */
export async function readShowUpcoming(host: Host): Promise<boolean> {
  return (await readSettings(host))[SHOW_UPCOMING_SETTING] === true;
}

/** How a write step treats Scenes dated after today. */
export interface UpcomingRule {
  /** Whose Scenes they are. */
  source: StashBoxName;
  /** Today in UTC (`isoDay`). */
  today: string;
  /** The Owner lists Scenes before their release date: none is kept back. */
  showAll: boolean;
}

/**
 * The kept Scenes whose date has come, all of them with `showAll`; but for `leftKept`, which this run of the job
 * has already failed to get or to write (`Run.leftKept`).
 */
export async function dueUpcoming(kv: KvService, { source, today, showAll }: UpcomingRule, leftKept: readonly string[]): Promise<string[]> {
  const kept = Object.entries(await keptScenes.read(kv, UPCOMING_KEYS[source]));
  return kept.filter(([id, scene]) => (showAll || !isUpcoming(scene, today)) && !leftKept.includes(id)).map(([id]) => id);
}

interface UpcomingSplit {
  /** The step's Scenes to write now. */
  write: StashScene[];
  /** Those kept back: to remove from Ether in case an earlier write listed them. */
  keptBack: string[];
  /**
   * Stores the kept list as the step leaves it, once Ether holds the step's Scenes and not before:
   * a step Ether refuses, or one stopped partway, is done again, and a kept Scene
   * whose date has come is in no page, only here. `unwritten` names the Scenes of `write` Ether
   * does not hold after the step (refused as an item, or too slow to write): those that were kept
   * stay kept, and are the answer, for the run to leave them to the next one (`dueUpcoming`).
   * Stores only a list that changed.
   */
  store(unwritten: string[]): Promise<string[]>;
}

/**
 * Splits a write step's Scenes into those to write and those kept back: dated after `today`
 * (unless `showAll`, or the Scene has a Local file). The Scenes `gone`, deleted by their source or left
 * out, leave the kept list. Stores nothing itself: the caller does, after its write (`store`).
 */
export async function splitUpcoming(kv: KvService, upserts: StashScene[], gone: string[], local: Set<string>, { source, today, showAll }: UpcomingRule): Promise<UpcomingSplit> {
  if (upserts.length === 0 && gone.length === 0) return { write: [], keptBack: [], store: async () => [] };
  const kept: Kept = { ...(await keptScenes.read(kv, UPCOMING_KEYS[source])) };
  let changed = false;
  const keep = (id: string, release_date: string | null) => {
    if (id in kept && kept[id]!.release_date === release_date) return;
    kept[id] = { release_date };
    changed = true;
  };
  const write: StashScene[] = [];
  const keptBack: string[] = [];
  for (const scene of upserts) {
    const { id, release_date } = scene;
    if (showAll || local.has(id) || !isUpcoming(scene, today)) {
      write.push(scene);
      continue;
    }
    keptBack.push(id);
    keep(id, release_date);
  }
  const leave = (id: string) => {
    if (!(id in kept)) return;
    delete kept[id];
    changed = true;
  };
  gone.forEach(leave);
  const store = async (unwritten: string[]) => {
    const missed = new Set(unwritten);
    const staying: string[] = [];
    for (const { id, release_date } of write) {
      if (!missed.has(id)) leave(id);
      else if (id in kept) {
        // Its date may have been moved to today or before: the next run then finds it due.
        keep(id, release_date);
        staying.push(id);
      }
    }
    if (changed) await keptScenes.change(kv, UPCOMING_KEYS[source], () => kept);
    return staying;
  };
  return { write, keptBack, store };
}
