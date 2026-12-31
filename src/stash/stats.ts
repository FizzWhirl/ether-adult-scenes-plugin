// The counts on StashFlow's home screen.

import type { Watched } from "./viewer-state.ts";

/** How many Performers, Studios and Tags there are. */
interface DirectorySizes {
  performers: number;
  studios: number;
  tags: number;
}

/** Where the home counts come from, each read only when a field of it is asked. */
interface StatsSources {
  /** How many Scenes a list of everything has. */
  scenes: () => Promise<number>;
  /** How many the lists have (`listSizes`). */
  sizes: () => Promise<DirectorySizes>;
  /** How many Groups the Viewer's Groups list has. */
  groups: () => Promise<number>;
  /** What the Viewer did (`ViewerState.history`); absent without one. */
  history?: () => Promise<Record<string, Watched>>;
}

/** StashFlow's home counts: the Scenes a Viewer's list shows, the directory's sizes, their Groups and what they played: every play and O, whether or not the Scene is listed now (one hidden or removed since was still played). `asked`: the fields wanted (`fieldsAsked`; null: all). */
export async function stats(asked: ReadonlySet<string> | null, from: StatsSources) {
  const wants = (...fields: string[]) => asked === null || fields.some((f) => asked.has(f));
  const [scenes, sizes, groups, history] = await Promise.all([
    wants("scene_count") ? from.scenes() : 0,
    wants("performer_count", "studio_count", "tag_count") ? from.sizes() : null,
    wants("group_count") ? from.groups() : 0,
    wants("total_play_count", "scenes_played", "total_o_count", "total_play_duration") && from.history ? from.history() : ({} as Record<string, Watched>),
  ]);
  const watched = Object.values(history);
  const sum = (field: "plays" | "o" | "duration") => watched.reduce((n, w) => n + (w[field] ?? 0), 0);
  return {
    __typename: "StatsResultType",
    scene_count: scenes,
    scenes_size: 0,
    scenes_duration: 0,
    scenes_played: watched.filter((w) => (w.plays ?? 0) > 0).length,
    image_count: 0,
    images_size: 0,
    gallery_count: 0,
    group_count: groups,
    performer_count: sizes?.performers ?? 0,
    studio_count: sizes?.studios ?? 0,
    tag_count: sizes?.tags ?? 0,
    total_o_count: sum("o"),
    total_play_count: sum("plays"),
    total_play_duration: sum("duration"),
  };
}
