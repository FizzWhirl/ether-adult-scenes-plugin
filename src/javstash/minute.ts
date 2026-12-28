// How many requests JAVStash was sent in the last minute, by the whole pool, so that those somebody waits on may go together
// (docs/javstash/spec.md, "JAVStash's rules"): its rule is 60 a minute, however close.
//
// **Each request is a KV key of its own,** put before the others are read. KV has no compare-and-set, so a count in one value
// loses those that two instances write at once. Here the last of any that go at the same moment reads all the others, so there are
// never more than `MOST_A_MINUTE`, whatever the instances do. When there are too many, those that came last take their keys back.
//
// The key says when, and which picture was asked for: another request for the same one finds it there (`AlreadyAsked`).

import type { KvService } from "../host.ts";
import { StashDBError } from "../stashdb/client.ts";

const PREFIX = "javstash/sent/";
/** A minute, and what one request may take longer on its way than another. */
const MINUTE_MS = 65_000;
/** The most in it, of JAVStash's 60. */
export const MOST_A_MINUTE = 54;
/** Pictures of a list of Performers or Studios are asked for up to this many: the rest is for the page one of them is opened on. */
export const MOST_FOR_A_LIST = 45;
/** Background work sends none past half of those: the rest is for who looks. */
export const MOST_IN_BACKGROUND = MOST_A_MINUTE / 2;
const LOOKS = 10;
/** Keys past their minute that one request clears away. */
const CLEARED_AT_ONCE = 10;

/** The picture was asked for within the minute, by another request: it is on its way, or did not come. */
export class AlreadyAsked extends StashDBError {
  readonly at: number;
  constructor(at: number) {
    super("paced", "JAVStash was just asked for this picture");
    this.name = "AlreadyAsked";
    this.at = at;
  }
}

interface Sent {
  key: string;
  at: number;
  picture: string | undefined;
}

const sentOf = (key: string): Sent => {
  const [at, , picture] = key.slice(PREFIX.length).split("_");
  return { key, at: Number(at) || 0, picture };
};

const isIn = (at: number) => (s: Sent): boolean => Math.abs(at - s.at) < MINUTE_MS;

/** How many more somebody who waits may send in this minute. */
export const roomInMinute = async (kv: Pick<KvService, "list">, at: number): Promise<number> => Math.max(0, MOST_A_MINUTE - (await kv.list(PREFIX)).map(sentOf).filter(isIn(at)).length);

/** Counts one request about to be sent. Throws "paced", with how long to wait, when the minute has `most`. */
export async function countRequest(kv: KvService, at: number, most: number, picture?: string): Promise<void> {
  const mine = `${PREFIX}${at}_${Math.random().toString(36).slice(2, 12)}${picture ? `_${picture}` : ""}`;
  await kv.put(mine, "1");
  const isRecent = isIn(at);
  const refuse = async (refusal: StashDBError): Promise<never> => {
    await kv.delete(mine);
    throw refusal;
  };
  for (let look = 1; ; look++) {
    const all = (await kv.list(PREFIX)).map(sentOf);
    if (look === 1) for (const { key } of all.filter((s) => !isRecent(s)).slice(0, CLEARED_AT_ONCE)) await kv.delete(key);
    const recent = all.filter(isRecent).sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1));
    const other = picture ? recent.find((s) => s.picture === picture && s.key !== mine) : undefined;
    if (!other && recent.length <= most) return;
    const place = recent.findIndex((s) => s.key === mine);
    // The first of two for one picture, and any within the limit, looks again: those after it are taking theirs back. One that
    // stays was sent before this one's key was there.
    if (look < LOOKS && place < most && !(other && recent.indexOf(other) < place)) continue;
    if (other) return refuse(new AlreadyAsked(other.at));
    return refuse(new StashDBError("paced", "JAVStash was asked as often as it allows in a minute", undefined, Math.max(1, recent[recent.length - 1 - most]!.at + MINUTE_MS - at)));
  }
}
