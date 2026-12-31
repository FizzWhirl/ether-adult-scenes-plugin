// What Background work keeps of the VR lists, for every Viewer alike: the day's choice, and its last run (`lists-task.ts`).

import type { Host } from "../host.ts";
import { readJSON } from "../storage.ts";

const KEY = "vr/lists";

/** What is chosen once a day: going through every Studio takes seconds, and a random order holds for one state of the index alone. */
export interface DayChoice {
  random: string[];
  /** The Studios with most VR Scenes, by name. */
  studios: string[];
}

interface ListsRecord extends DayChoice {
  /** The day it was chosen on, counted from 1970. */
  day: number;
  /** When the last run ended (ms), 0 before one has or when the Owner wants another; and the Viewers it was for. */
  at: number;
  viewers: string[];
}

const areWords = (v: unknown): boolean => Array.isArray(v) && v.every((w) => typeof w === "string");

/** Null before a VR player has asked, and when it cannot be read: the lists then go without. */
export const readLists = (host: Host): Promise<ListsRecord | null> =>
  readJSON<ListsRecord>(host.kv, KEY, (r) => areWords(r?.random) && areWords(r.studios) && areWords(r.viewers) && Number.isFinite(r.day) && Number.isFinite(r.at)).catch(() => null);

export const keepLists = (host: Host, record: ListsRecord) => host.kv.put(KEY, JSON.stringify(record));

/** Whether a run has gone through this Viewer's lists: until then more may be on its way. */
export const listsFilled = async (host: Host, viewer: string | null): Promise<boolean> => (await readLists(host))?.viewers.includes(viewer ?? "") === true;
