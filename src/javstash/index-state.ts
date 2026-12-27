// How far JAVStash's part of the Scene index is (docs/javstash/spec.md, "In the Scene index"): its walk, and since when
// its sync keeps it in step (`catalogue/job.ts`). Apart from the task that fills it (`index-task.ts`), so a list can ask
// whether the walk has finished without the task's imports.

import type { IndexProgress } from "../catalogue/index-filling.ts";
import type { BoxWalk } from "../catalogue/index-walk.ts";
import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { kvRecords } from "../kv-records.ts";
import { n } from "../numbers.ts";
import { JAVSTASH_REJECTED } from "./rejected-key.ts";

const JAVSTASH_INDEX_KEY = "javstash/index/state";
/** Scenes a page of the walk: JAVStash gives up to 1,000 at once, and took about 1 s for 100 with their names (2026-12-28). One that is late or too large is asked for in halves (`stashdb/sync.ts`). */
export const PAGE_SIZE = 500;

export interface JavStashIndex {
  v: 1;
  /** Absent: not begun. Its `since` moves on with each sync that brought the changes in. */
  walk?: BoxWalk;
  /** A sync has brought in what changed while the walk ran: nothing is missed from here on. */
  caughtUp?: true;
  /** Raised with each put: the pages an instance has in memory follow the state of that number (`index-task.ts`). */
  saved: number;
  /** An instance is gathering pages from here on. */
  gathering?: true;
  /** How many Scenes it gathers for a put; absent: `SCENES_A_PUT`. */
  atOnce?: number;
  /** Why it stands still, as the Status page says it, and whether something is wrong; absent while it goes on. */
  waits?: { why: string; wrong: boolean };
  /** The filling of the index this is of (`IndexStatus.begun`); absent: the first. */
  begun?: string;
}

const nothing = (): JavStashIndex => ({ v: 1, saved: 0 });
const indexes = kvRecords<JavStashIndex>((v) => v.v === 1, nothing);
/** Of an index that began again since (`SceneIndex.begun`), as one nothing was read into. */
const ofFilling = (begun: string) => (state: JavStashIndex): JavStashIndex => ((state.begun ?? "") === begun ? state : { ...nothing(), begun });
export async function readJavStashIndex(host: Host): Promise<JavStashIndex> {
  const [begun, state] = [await sceneIndex(host).begun(), await indexes.read(host.kv, JAVSTASH_INDEX_KEY)];
  return ofFilling(begun)(state);
}
/** `to` answers null to leave it as it is. */
export async function changeJavStashIndex(host: Host, to: (state: JavStashIndex) => JavStashIndex | null): Promise<void> {
  const now = ofFilling(await sceneIndex(host).begun());
  await indexes.change(host.kv, JAVSTASH_INDEX_KEY, (state) => to(now(state)));
}

/** From when JAVStash's changes are still to go into the index by a sync; null while its walk is not finished. */
export async function javStashFollowedFrom(host: Host): Promise<string | null> {
  const { walk } = await readJavStashIndex(host);
  return walk?.cursor === null ? walk.since : null;
}

/** JAVStash's walk has finished, and no sync has brought in yet what changed while it ran. */
export async function javStashWaitsForSync(host: Host): Promise<boolean> {
  const { walk, caughtUp } = await readJavStashIndex(host);
  return walk?.cursor === null && !caughtUp;
}

/** A sync that read JAVStash's changes from `from` on has finished, started at `startedAt`. A walk begun again meanwhile is not told. */
export async function noteJavStashFollowed(host: Host, from: string, startedAt: string): Promise<void> {
  await changeJavStashIndex(host, (state) => (state.walk?.cursor === null && state.walk.since === from ? { ...state, walk: { ...state.walk, since: startedAt }, caughtUp: true } : null));
}

/** Whether the Scene index has every Scene of JAVStash. Once so it stays so, through an outage or a key removed. False when storage fails. */
export async function javStashWalked(host: Host): Promise<boolean> {
  return (await readJavStashIndex(host).catch(() => null))?.caughtUp === true;
}

/** How far JAVStash's part is, for the Status page; `waits`: for the Owner (`waitsForOwner`); `rejected`: its key. Null without a key, with nothing read for it: the page keeps to few reads. */
export async function javStashIndexProgress(host: Host, saved: boolean, waits: string | null, rejected: boolean): Promise<IndexProgress | null> {
  if (!saved) return null;
  const { walk, caughtUp, waits: stood } = await readJavStashIndex(host);
  const stoodStill = rejected ? { why: JAVSTASH_REJECTED, wrong: true } : stood;
  const why = waits ?? stoodStill?.why;
  const stands = waits !== null || stoodStill?.wrong === true;
  const says = why === undefined ? "" : `. ${why}`;
  if (!walk) return { text: why === undefined ? "JAVStash: starts soon" : `JAVStash: not started${says}`, stands, grows: why === undefined };
  const all = walk.total ?? walk.walked;
  if (walk.cursor === null) return { text: `All ${n(all)} JAVStash Scenes${caughtUp ? "" : ", but for changes the next sync brings in"}${waits === null ? says : ""}`, stands: waits === null && stands, grows: false };
  const left = Math.max(0, all - walk.walked);
  const text = walk.total === null ? "JAVStash: 0 Scenes so far" : `JAVStash: ${n(walk.walked)} of ${n(all)} Scenes, ${n(left)} to go`;
  return { text: `${text}${says}`, stands, grows: why === undefined };
}
