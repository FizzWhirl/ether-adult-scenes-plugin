// The key JAVStash rejected, in one record for every caller and instance, written by its client from each answer
// (`client.ts`). Two things go by it:
//
// - **What is sent** (`isLeftAlone`): nothing with that key for a day, as asking on and on with a refused key could cost the
//   Owner their access. The sync, the histories and the index's walk are not wanted meanwhile (`keyWhileAsked`).
// - **What the Owner is told** (`isRejected`): that it is rejected, until JAVStash accepts it, however long ago that was. Set-up,
//   Status, Test, health and Needs attention all have it from `sourceKeys` (`status/setup.ts`).
//
// Another key is another matter at once, and JAVStash accepting one ends the record.

import { JAVSTASH_KEY_PLACE } from "../catalogue/integration.ts";
import { fnv1a } from "../fnv.ts";
import type { KvService } from "../host.ts";
import { readJSON } from "../storage.ts";

const REJECTED_KEY = "javstash/key-rejected";
const REJECTED_MS = 24 * 60 * 60_000;

/** The fact alone, where what to do about it is said beside it. */
export const JAVSTASH_REJECTED = "JAVStash rejected the API key";
/** What the Owner is told, without a full stop. */
export const JAVSTASH_KEY_REJECTED = `${JAVSTASH_REJECTED}; correct it on ${JAVSTASH_KEY_PLACE}, or press Test connection there to ask again`;

interface Rejected {
  v: 1;
  /** Which key (`keyMark`). */
  key: string;
  /** Nothing is sent with it before then (ms). */
  until: number;
}

/** Tells one key from another without holding it. */
export const keyMark = (apiKey: string): string => fnv1a(apiKey).toString(36);

async function rejectionOf(kv: KvService, apiKey: string): Promise<Rejected | null> {
  const rejected = await readJSON<Rejected>(kv, REJECTED_KEY, (r) => r.v === 1 && typeof r.until === "number").catch(() => null);
  return rejected?.key === keyMark(apiKey) ? rejected : null;
}

/** Whether JAVStash's last answer to this key was that it rejects it. */
export const isRejected = async (kv: KvService, apiKey: string): Promise<boolean> => (await rejectionOf(kv, apiKey)) !== null;

/** Whether nothing is sent with this key now: JAVStash rejected it within the last day. */
export const isLeftAlone = async (kv: KvService, apiKey: string, now: number): Promise<boolean> => ((await rejectionOf(kv, apiKey))?.until ?? 0) > now;

export async function noteRejected(kv: KvService, apiKey: string, now: number): Promise<void> {
  await kv.put(REJECTED_KEY, JSON.stringify({ v: 1, key: keyMark(apiKey), until: now + REJECTED_MS } satisfies Rejected));
}

export const noteAccepted = async (kv: KvService): Promise<void> => {
  if (await kv.get(REJECTED_KEY)) await kv.delete(REJECTED_KEY);
};
