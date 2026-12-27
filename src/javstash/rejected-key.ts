// The key JAVStash rejected, in one record for every caller and instance: its client sends nothing with that key for a day
// (`client.ts`), as asking on and on with a refused key could cost the Owner their access. Another key is another matter,
// and one that JAVStash accepts when it is tested ends the record.

import { JAVSTASH_KEY_PLACE } from "../catalogue/integration.ts";
import { fnv1a } from "../fnv.ts";
import type { KvService } from "../host.ts";
import { readJSON } from "../storage.ts";

const REJECTED_KEY = "javstash/key-rejected";
const REJECTED_MS = 24 * 60 * 60_000;

/** What the Owner is told, without a full stop. */
export const JAVSTASH_KEY_REJECTED = `JAVStash rejected the API key; correct it on ${JAVSTASH_KEY_PLACE}, or press Test connection there to ask again`;

interface Rejected {
  v: 1;
  /** Which key (`keyMark`). */
  key: string;
  /** Nothing is sent with it before then (ms). */
  until: number;
}

/** Tells one key from another without holding it. */
export const keyMark = (apiKey: string): string => fnv1a(apiKey).toString(36);

/** Whether JAVStash rejected this key within the last day. */
export async function isRejected(kv: KvService, apiKey: string, now = Date.now()): Promise<boolean> {
  const rejected = await readJSON<Rejected>(kv, REJECTED_KEY, (r) => r.v === 1 && typeof r.until === "number").catch(() => null);
  return rejected?.key === keyMark(apiKey) && rejected.until > now;
}

export async function noteRejected(kv: KvService, apiKey: string, now: number): Promise<void> {
  await kv.put(REJECTED_KEY, JSON.stringify({ v: 1, key: keyMark(apiKey), until: now + REJECTED_MS } satisfies Rejected));
}

export const noteAccepted = async (kv: KvService): Promise<void> => {
  if (await kv.get(REJECTED_KEY)) await kv.delete(REJECTED_KEY);
};
