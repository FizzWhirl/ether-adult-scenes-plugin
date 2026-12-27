// The counts on StashFlow's home screen.

import { readJSON } from "../storage.ts";
import type { Watched } from "./viewer-state.ts";
import type { Host } from "../host.ts";
import type { StashBoxName } from "../catalogue/source.ts";
import type { StashDB } from "../stashdb/client.ts";

/** The directory's sizes on StashFlow's home screen. */
interface DirectorySizes {
  performers: number;
  studios: number;
  tags: number;
}

/** How long the home screen waits for StashDB's sizes. */
const SIZES_TIMEOUT_MS = 3_000;

/** A stash-box's directory sizes, in one wave of requests; gives up after `SIZES_TIMEOUT_MS`. */
export async function stashDbSizes(db: StashDB): Promise<DirectorySizes> {
  const one = { page: 1, per_page: 1, sort: "NAME", direction: "ASC" } as const;
  const [performers, studios, tags] = await Promise.all([db.performers(one, SIZES_TIMEOUT_MS), db.studios(one, SIZES_TIMEOUT_MS), db.tags(one, SIZES_TIMEOUT_MS)]);
  return { performers: performers.count, studios: studios.count, tags: tags.count };
}

const SIZES_KEYS: Record<StashBoxName, string> = { stashdb: "stash/sizes", javstash: "javstash/sizes" };
const SIZES_TTL_MS = 86_400_000;
/** After StashDB could not be asked, the old sizes stand this long before it is asked again: each home screen would wait for it. */
const SIZES_RETRY_MS = 600_000;

/** The directory's sizes, asked once a day; while they cannot be asked those kept before, or 0 with none, so the home screen still shows its own counts. */
export async function keptSizes(host: Host, source: StashBoxName, ask: () => Promise<DirectorySizes>, now = Date.now()): Promise<DirectorySizes> {
  const kept = await readJSON<DirectorySizes & { at: number }>(host.kv, SIZES_KEYS[source], (v) => typeof v === "object" && typeof v.at === "number").catch(() => null);
  if (kept && now - kept.at < SIZES_TTL_MS) return kept;
  const sizes = await ask().catch(() => null);
  const old = kept ?? { performers: 0, studios: 0, tags: 0 };
  try {
    await host.kv.put(SIZES_KEYS[source], JSON.stringify(sizes ? { ...sizes, at: now } : { ...old, at: now - SIZES_TTL_MS + SIZES_RETRY_MS }));
  } catch {
    // Storage full: asked again next time.
  }
  return sizes ?? old;
}

/** Where the home counts come from, each read only when a field of it is asked. */
interface StatsSources {
  /** How many Scenes a list of everything has. */
  scenes: () => Promise<number>;
  /** The directory's sizes: StashDB's or JAVStash's (`keptSizes`), or with ThePornDB alone `thePornDBSizes`. */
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
