// How far ThePornDB's part of the Scene index is (ADR-0010): the list of Studios read, the walk by
// rounds, and since when its changes are in. Apart from the task that fills it (`index-task.ts`), so a
// list can ask whether the walk has finished without the task's imports.

import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { kvRecords } from "../kv-records.ts";
import type { IndexProgress } from "../catalogue/index-filling.ts";
import { n, span } from "../numbers.ts";
import { REQUEST_GAP_MS } from "./client.ts";

export const THEPORNDB_INDEX_KEY = "theporndb/index/state";

/** ThePornDB's list of Studios being read, a page a request (`index-studios.ts`). */
interface ReadingStudios {
  /** The next page, and how many there are once the first is read. */
  page: number;
  of: number | null;
  /** Every page is read: they are to be sorted. */
  read?: true;
}

/** The walk by rounds (`index-walk.ts`): each round asks every list still going for its next page. */
export interface Rounds {
  /** From 1. */
  round: number;
  /** Where in this round's lists it is: which stored part of them, and the place in it. */
  part: number;
  at: number;
  /** The stored parts of this round's lists, and of the next one's so far. */
  parts: number;
  nextParts: number;
  /** The next round's lists not stored yet. */
  next: string[];
  /** How many of the next round's are stored. */
  going?: number;
  /** This round's lists, and those of them asked. */
  lists: number;
  asked: number;
  /** Pages known to be left of the lists asked, this round's too. */
  pages: number;
  /** The single Studios' lists asked in the first round, and the further pages those had: what the rest are taken to have. */
  single: { asked: number; pages: number };
}

/** ThePornDB's changes being read (`index-changes.ts`). */
export interface ChangesRun {
  startedAt: number;
  from: string;
  /** The next page of changed ids; null when there is none. */
  page: number | null;
  /** Changed Scenes still to fetch (UUIDs). */
  ids: string[];
  /** How many of them a request asks for: fewer after one that failed. */
  size: number;
  /** Sites the directory has not, to ask for before the Scenes that name them (UUIDs). */
  sites: string[];
  /** Scenes whose Performers' birthdays REST may have and GraphQL has not: asked of it one by one before they go in (UUIDs). */
  births?: string[];
  /** Those ThePornDB had an error for among others: asked for one by one at the run's end. */
  failed: string[];
  /** The number of a site just learnt that is under nobody: whether it is a single creator's own is asked next. */
  alone?: number;
  /** Some changes before or in this run were missed. */
  gap?: true;
}

export interface ThePornDBIndex {
  v: 1;
  /** Under way: the first of these there is. Neither: walked, or not begun (`changedFrom` absent). */
  studios?: ReadingStudios;
  rounds?: Rounds;
  /** Every list was walked to its end once. */
  walked?: true;
  /** Scenes put in the index by the walk, with those read twice. */
  read: number;
  /** The walk under way is one after a gap: Scenes released before this day are not asked for. */
  since?: string;
  /** Changes were missed: Scenes released since this day are to be walked once more. */
  owed?: string;
  /** The clip platforms, by ThePornDB UUID (`index-sites.ts`): what a changed Scene's Studio is judged by. */
  platforms: Record<string, string>;
  /** Everything ThePornDB changed from the beginning (`begin`) to this (ms) is in the index, or `owed`. Absent: nothing was begun. */
  changedFrom?: number;
  /** The index has every Scene released on this day or later, less what is being brought in (`widening.ts`); absent: only once `walked`. */
  from?: string;
  changes?: ChangesRun;
  /** The Owner pressed Run now: ThePornDB's changes are due. */
  asked?: true;
  /** Why it stands still, as the Status page says it, and whether something is wrong; absent while it goes on. */
  waits?: { why: string; wrong: boolean };
  /** The filling of the index this is of (`IndexStatus.begun`); absent: the first. */
  begun?: string;
}

const thePornDBIndexes = kvRecords<ThePornDBIndex>((v) => v.v === 1, () => ({ v: 1, read: 0, platforms: {} }));
/** Of an index that began again since (`SceneIndex.begun`), as one nothing was read into. What a step made of the state before that is of that one, and so is read as nothing too. */
const ofFilling = (begun: string) => (state: ThePornDBIndex): ThePornDBIndex => ((state.begun ?? "") === begun ? state : { v: 1, read: 0, platforms: {}, begun });
export async function changeThePornDBIndex(host: Host, to: (state: ThePornDBIndex) => ThePornDBIndex): Promise<void> {
  const now = ofFilling(await sceneIndex(host).begun());
  await thePornDBIndexes.change(host.kv, THEPORNDB_INDEX_KEY, (state) => to(now(state)));
}
export async function readThePornDBIndex(host: Host): Promise<ThePornDBIndex> {
  const [begun, state] = [await sceneIndex(host).begun(), await thePornDBIndexes.read(host.kv, THEPORNDB_INDEX_KEY)];
  return ofFilling(begun)(state);
}

/** ThePornDB's days to import or its walk begin: what it changes from now on is brought in. */
export const begin = (host: Host, now: number): Promise<void> => changeThePornDBIndex(host, (state) => (state.changedFrom === undefined ? { ...state, changedFrom: now } : state));

/** The list of sites was read: the directory made of it says which are creators' (`index-studios.ts`). */
export const directoryRead = ({ walked, rounds }: Pick<ThePornDBIndex, "walked" | "rounds">): boolean => walked === true || rounds !== undefined;

/** The index has all of ThePornDB's studio Scenes, but for what changed since `changedFrom`. */
export const hasEvery = ({ walked, studios, rounds, owed }: ThePornDBIndex): boolean => walked === true && !studios && !rounds && owed === undefined;

/**
 * Whether the Scene index has every studio Scene of ThePornDB, so that a list need not ask ThePornDB
 * itself for those. Once so it stays so, through a gap being caught up, an outage or a token removed.
 * False while the walk goes on, when it stopped for want of room, and when storage fails. Two storage reads.
 */
export async function thePornDBWalked(host: Host): Promise<boolean> {
  return (await readThePornDBIndex(host).catch(() => null))?.walked === true;
}

/** Requests of ThePornDB the walk still needs, about; null while too little is known. */
function requestsLeft({ rounds, since }: Pick<ThePornDBIndex, "rounds" | "since">): number | null {
  if (!rounds) return null;
  const toAsk = rounds.lists - rounds.asked;
  // After a gap most lists end at their first page.
  if (since) return toAsk + rounds.next.length;
  if (rounds.round > 1 || toAsk === 0) return Math.max(rounds.pages, toAsk);
  const { asked, pages } = rounds.single;
  return asked < 50 ? null : Math.round(rounds.pages + toAsk * (1 + pages / asked));
}

/** How far ThePornDB's part is, for the Status page: one line, and whether something is wrong. `afterStashDb`: whether StashDB's walk is not over yet, asked only while this one's rounds wait for it. */
export async function thePornDBIndexProgress(host: Host, afterStashDb: () => Promise<boolean>): Promise<IndexProgress> {
  const state = await readThePornDBIndex(host);
  if (state.changedFrom === undefined) return { text: "ThePornDB: starts soon", stands: false, grows: true };
  if (state.rounds && !state.studios && !state.walked && !state.waits && (await afterStashDb())) return { text: "ThePornDB: after StashDB's", stands: false, grows: true };
  const waits = state.waits ? `. ${state.waits.why}` : "";
  const stands = state.waits?.wrong === true;
  if (state.studios && !state.walked) {
    const { page, of } = state.studios;
    return { text: `ThePornDB: reading its list of Studios, page ${n(page)}${of === null ? "" : ` of ${n(of)}`}${waits}`, stands, grows: !state.waits };
  }
  const scenes = n((await sceneIndex(host).status()).rows.theporndb);
  const left = requestsLeft(state);
  const time = left === null || state.waits ? "" : `, about ${span(left * REQUEST_GAP_MS)} left`;
  if (!state.walked) return { text: `ThePornDB: ${scenes} studio Scenes so far, the newest first${time}${waits}`, stands, grows: !state.waits };
  const catching = state.studios || state.rounds ? `, catching up on what it missed${time}` : "";
  return { text: `All ${scenes} studio Scenes of ThePornDB${catching}${waits}`, stands, grows: false };
}
