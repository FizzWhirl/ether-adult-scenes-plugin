// The Scenes of the page after the one a Viewer scrolled to (`stash/index-list.ts`), fetched ahead by
// Background work, so that it answers from what is held; and those of a page a list showed without keeping them
// (`listed-scenes.ts`), kept here.
//
// One small record: the latest page of each of the lists last scrolled, `MOST_PAGES` at most, each
// forgotten after `KEPT_MS`. A step fetches one, the latest first. Between pages the task stays under way
// `WATCHED_MS` longer, looking every `LOOK_EVERY_MS`: wants are read once a minute at most (`work/job.ts`),
// and a Viewer scrolls on sooner. A page a source does not answer is dropped: the Viewer's own request asks again.

import { saidHeld } from "../catalogue/index-held.ts";
import type { Host } from "../host.ts";
import { count } from "../numbers.ts";
import { readJSON } from "../storage.ts";
import { FIRST } from "../work/chooser.ts";
import { stopped, wantedAs, type Task, type TaskStep } from "../work/task.ts";
import { fetchToKeep, keepFetched } from "./by-id.ts";
import { listedScenes } from "./listed-scenes.ts";

const AHEAD_KEY = "scene-index/ahead";
const MOST_PAGES = 16;
/** Scenes noted of a page, at most. */
const MOST_SCENES = 100;
/** Scenes a step fetches, at most: one request's, written in some two seconds, as it goes on while an app is in use (`Task.forViewers`). */
const MOST_A_STEP = 40;
const KEPT_MS = 10 * 60_000;
const WATCHED_MS = 2 * 60_000;
const LOOK_EVERY_MS = 3_000;
const FETCH_MS = 20_000;

/** The page after the last one shown of a list; `ids`: those still to fetch. `hides`: the Viewer's Rules hide many of them. */
interface NextPage {
  list: string;
  ids: string[];
  at: number;
  hides?: true;
  /** Those of them that failed for the Viewer (`Asked.apart`). */
  apart?: string[];
}

/** The pages noted lately, the latest first. */
const noted = async (host: Host, now: number): Promise<NextPage[]> => ((await readJSON<NextPage[]>(host.kv, AHEAD_KEY, (v) => Array.isArray(v))) ?? []).filter((p) => now - p.at < KEPT_MS);

/** Leaves a list's next page to Background work, in place of the one before it; `hides`: the list notes as looked up those of it that it shows. Best effort. */
export async function fetchAhead(host: Host, list: string, ids: string[], { hides = false, apart = [] }: { hides?: boolean; apart?: string[] } = {}): Promise<void> {
  if (ids.length === 0) return;
  const now = Date.now();
  try {
    const others = (await noted(host, now)).filter((p) => p.list !== list);
    await host.kv.put(AHEAD_KEY, JSON.stringify([{ list, ids: hides ? ids : ids.slice(0, MOST_SCENES), at: now, ...(hides ? { hides } : {}), ...(apart.length > 0 ? { apart } : {}) }, ...others].slice(0, MOST_PAGES)));
  } catch {
    // The page fetches its Scenes itself.
  }
}

async function fetchAheadStep(host: Host, now: number): Promise<TaskStep> {
  const pages = await noted(host, now);
  const next = pages.find((p) => p.ids.length > 0);
  if (!next) {
    const scrolling = pages.some((p) => now - p.at < WATCHED_MS);
    return scrolling ? { done: false, progress: "Waiting for the next page.", continueInMs: LOOK_EVERY_MS } : { done: true, progress: "No page to fetch ahead." };
  }
  // One wrongly said to be held is fetched by the page itself, and kept once it is opened.
  const held = await saidHeld(host, next.ids);
  const toFetch = next.ids.filter((id) => !held.has(id));
  const some = toFetch.slice(0, MOST_A_STEP);
  const shown = await listedScenes(host, some, now);
  const got = await fetchToKeep(host, some.filter((id) => !shown.has(id)), now + FETCH_MS, { apart: new Set(next.apart) });
  const scenes = [...shown.values(), ...[...got.scenes.values()].filter((s) => s !== null)];
  await keepFetched(host, scenes, now, { lookedUp: !next.hides });
  // Read again: a Viewer may have scrolled on meanwhile.
  const later = await noted(host, now);
  await host.kv.put(AHEAD_KEY, JSON.stringify(later.map((p) => (p.list === next.list && p.at === next.at ? { ...p, ids: toFetch.slice(MOST_A_STEP) } : p))));
  return { done: false, progress: `Fetched ${count(scenes.length, "Scene")} of the next page.`, continueInMs: 0 };
}

const anyAhead = async (host: Host, now: number) => (await noted(host, now)).some((p) => p.ids.length > 0);

export const fetchAheadTask: Task = {
  id: "fetch-ahead",
  name: "The next page of lists",
  does: "Fetches the Scenes of the page a Viewer scrolls to next",
  periodMs: 15 * 60_000,
  forViewers: true,
  wanted: wantedAs(FIRST, anyAhead),
  step: (host, now) => fetchAheadStep(host, now).catch(stopped("Fetching the next page")),
  runNow: anyAhead,
};
