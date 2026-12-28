// What a sync leaves to the next one: an edit stream or a re-fetch that a stash-box does not answer for though it
// answers otherwise. Seen on 2026-12-29: StashDB did not answer for its merged Tags within Ether's 30 s for hours,
// and the sync, kept waiting there, brought in none of its new Scenes.
//
// A stream left keeps the time its edits were to be read from, so none is lost. The changed Scenes are never left:
// they are what a sync is for.

import type { SceneFilter } from "../stashdb/client.ts";
import type { Stream } from "../stashdb/sync.ts";
import type { CatalogueState, LeftTask, Run, RunTask } from "./state.ts";

type Left = Pick<CatalogueState, "left">;

const same = (left: LeftTask, task: RunTask): boolean =>
  "walk" in left ? "walk" in task && task.walk === left.walk : "refetch" in task && JSON.stringify(task.refetch) === JSON.stringify(left.refetch);

/** What a sync can go on without. */
export const canBeLeft = (task: RunTask): boolean => "refetch" in task || ("walk" in task && task.walk !== "scenes");

/** Whether the sync before left it: it is then asked for by the smallest page. */
export const wasLeft = ({ left }: Left, task: RunTask): boolean => (left ?? []).some((one) => same(one, task));

/** From when a stream left is read; undefined for one that was not. */
export const leftSince = ({ left }: Left, walk: Stream): string | undefined => left?.flatMap((one) => ("walk" in one && one.walk === walk ? [one.since] : []))[0];

export const refetchesLeft = ({ left }: Left): SceneFilter[] => (left ?? []).flatMap((one) => ("refetch" in one ? [one.refetch] : []));

/**
 * The run's head is left. Its other re-fetches are left with it, unasked and before it, so that a sync spends itself
 * on one that fails, and the next begins with another. `since`: from when the walk that failed read.
 */
export function leaveHead(run: Run, since: string): void {
  const [head, ...rest] = run.tasks;
  const refetches: RunTask[] = head && "refetch" in head ? rest.filter((task) => "refetch" in task) : [];
  const left = [...refetches, ...(head ? [head] : [])].flatMap((task): LeftTask[] => ("refetch" in task ? [{ refetch: task.refetch }] : "walk" in task ? [{ walk: task.walk, since }] : []));
  // An edit just before the last sync's start is read twice (`OVERLAP_MS`): each re-fetch once, where it comes last.
  run.left = [...(run.left ?? []), ...left].filter((one, i, all) => !all.slice(i + 1).some((other) => same(one, other)));
  run.tasks = rest.filter((task) => !refetches.includes(task));
}

/** A run that read the edits is over: what it left is all there is. Until then what the one before left stands, as a run may begin again. */
export function keepLeft(state: Left, run: Run): void {
  if (run.kind === "import") return;
  if (run.left) state.left = run.left;
  else delete state.left;
}

const WORDS: Readonly<Record<Stream, string>> = {
  scenes: "changed Scenes",
  "scene-destroys": "deleted Scenes",
  "performer-merges": "merged Performers",
  "tag-merges": "merged Tags",
  "studio-merges": "merged Studios",
  "performer-renames": "renamed Performers",
  "tag-renames": "renamed Tags",
  "studio-renames": "renamed Studios",
};

export const inWords = (task: RunTask | LeftTask): string => ("walk" in task ? WORDS[task.walk] : "Scenes of what was merged or renamed");

/** "merged Tags, renamed Studios"; null with none left. */
export function leftInWords({ left }: Left): string | null {
  return left?.length ? [...new Set(left.map(inWords))].join(", ") : null;
}
