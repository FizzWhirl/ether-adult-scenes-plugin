// The Catalogue sources that run stash-box, StashDB and JAVStash, as what they share is told which one it asks
// (docs/javstash/spec.md, "Kept in step"): the sync (`job.ts`) and Favourites' histories (`stashdb/history.ts`). What a
// source has of its own is here: its key, its card and its client, how large a page and how soon the next request may be,
// and how its walk into the Scene index stands.
//
// Where each keeps its state is said beside the state, by the source's name (`STATE_KEYS`, `UPCOMING_KEYS`): what only
// reads it needs no client.

import type { Host } from "../host.ts";
import { untilJavStashTurn } from "../javstash/client.ts";
import { javStashFollowedFrom, javStashWaitsForSync, noteJavStashFollowed, PAGE_SIZE } from "../javstash/index-state.ts";
import { javStashForSync, javStashOn, readJavStashKey } from "../javstash/key.ts";
import { JAVSTASH_KEY_REJECTED } from "../javstash/rejected-key.ts";
import type { StashDB } from "../stashdb/client.ts";
import { readApiKey, stashdbFor } from "../stashdb/key.ts";
import { FULL_PAGE_SIZE, INCREMENTAL_PAGE_SIZE } from "../stashdb/sync.ts";
import { indexFollowedFrom, indexWaitsForSync, noteIndexFollowed } from "./index-filling.ts";
import { JAVSTASH_KEY_PLACE, KEY_PLACE, stashdbOn } from "./integration.ts";
import type { StashBoxName } from "./source.ts";

export interface StashBox {
  source: StashBoxName;
  /** Its name, as every sentence has it. */
  name: string;
  /** Where the Owner saves, checks and turns off its key. */
  keyPlace: string;
  /** What the Owner is told of a key it rejected, without a full stop. */
  keyRejected: string;
  readKey(host: Host): Promise<string | null>;
  /** Whether its card is on. */
  isOn(host: Host): Promise<boolean>;
  /** Its client for Background work. */
  client(host: Host, apiKey: string): StashDB;
  /** Scenes a page of the days to import and of a re-fetch, and Scenes or edits a page of what changed. */
  pages: { full: number; changed: number };
  /**
   * From when the next sync reads the changed Scenes: the newest one this run saw, or the run's start. JAVStash adds many at once and then none for hours,
   * all of which would be read and written again each hour until something newer changed.
   */
  followsFrom: "newest" | "start";
  /** How long a step that asked it something waits before the next. */
  untilNext(host: Host): Promise<number>;
  /** Its walk into the Scene index: from when a sync brings its changes in (null while it is not finished), whether it waits for one, and that one did. */
  index: {
    followedFrom(host: Host): Promise<string | null>;
    waitsForSync(host: Host): Promise<boolean>;
    noteFollowed(host: Host, from: string, startedAt: string): Promise<void>;
  };
}

/** Pause between StashDB requests: one a second at most, to be a light client. */
export const REQUEST_GAP_MS = 1000;

export const STASHDB: StashBox = {
  source: "stashdb",
  name: "StashDB",
  keyPlace: KEY_PLACE,
  keyRejected: `StashDB rejected the API key; check it on ${KEY_PLACE}`,
  readKey: readApiKey,
  isOn: stashdbOn,
  client: stashdbFor,
  pages: { full: FULL_PAGE_SIZE, changed: INCREMENTAL_PAGE_SIZE },
  followsFrom: "newest",
  untilNext: async () => REQUEST_GAP_MS,
  index: { followedFrom: indexFollowedFrom, waitsForSync: indexWaitsForSync, noteFollowed: noteIndexFollowed },
};

export const JAVSTASH: StashBox = {
  source: "javstash",
  name: "JAVStash",
  keyPlace: JAVSTASH_KEY_PLACE,
  keyRejected: JAVSTASH_KEY_REJECTED,
  readKey: readJavStashKey,
  isOn: javStashOn,
  client: javStashForSync,
  // What changed in an hour is seldom a hundred Scenes.
  pages: { full: PAGE_SIZE, changed: 100 },
  followsFrom: "start",
  untilNext: (host) => untilJavStashTurn(host.kv),
  index: { followedFrom: javStashFollowedFrom, waitsForSync: javStashWaitsForSync, noteFollowed: noteJavStashFollowed },
};

/** In the order they are imported and named. */
export const STASH_BOXES: readonly StashBox[] = [STASHDB, JAVSTASH];

/** Why a source does not sync while its card is off. */
export const offText = ({ name, keyPlace }: { name: string; keyPlace: string }): string => `${name} is turned off on ${keyPlace}: the Catalogue does not sync until it is turned on again.`;
