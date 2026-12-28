// What a Catalogue source answered for a list of Performers, Studios or Tags, kept a while: the same page asked again, and a list's next,
// ask it nothing, on any instance.
//
// An answer is a blob in Ether's cache, which may drop it: it is then asked for again. A hundred Performers are some 100 KB, too
// much for a storage key beside others. Which there are is in 16 keys (`stash/answers/<hex>`).

import { blobText } from "../ascii-json.ts";
import type { Host } from "../host.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { readJSON } from "../storage.ts";
import { blobRef, LIBRARY_KEY } from "./images.ts";

const ANSWERS_PREFIX = "stash/answers/";
/** How long an answer is kept. */
const KEEP_MS = 10 * 60_000;
/** Answers one of the 16 keys names, the oldest dropped. */
const ANSWERS_A_KEY = 12;

/** By question: when it was answered, and where the answer is. */
type Bucket = Record<string, { at: number; ref: string }>;

const readBucket = async (host: Host, key: string): Promise<Bucket> =>
  (await readJSON<Bucket>(host.kv, key, (v) => typeof v === "object" && !Array.isArray(v)).catch(() => null)) ?? {};

/** The answer kept for the question, else the one `ask` gives, kept. */
export async function keptAnswer<T>(host: Host, question: unknown[], ask: () => Promise<T>): Promise<T> {
  if (!host.cache) return ask();
  const id = sha256Hex(JSON.stringify(question)).slice(0, 32);
  const key = ANSWERS_PREFIX + id[0];
  const known = (await readBucket(host, key))[id];
  if (known && Date.now() - known.at < KEEP_MS) {
    try {
      return (JSON.parse(blobText(await host.cache.open(known.ref))) as { answer: T }).answer;
    } catch {
      // Ether's cache dropped it.
    }
  }
  const answer = await ask();
  try {
    // With its question's id, two answers alike are two blobs, and dropping one leaves the other.
    const ref = blobRef(await host.cache.put(LIBRARY_KEY, "answer.json", { body: JSON.stringify({ id, answer }) }));
    if (ref) {
      const now = Date.now();
      const all = Object.entries({ ...(await readBucket(host, key)), [id]: { at: now, ref } }).sort(([, a], [, b]) => b.at - a.at);
      const stays = all.filter(([, a], i) => i < ANSWERS_A_KEY && now - a.at < KEEP_MS);
      await host.kv.put(key, JSON.stringify(Object.fromEntries(stays)));
      const refs = new Set(stays.map(([, a]) => a.ref));
      for (const [, a] of all) if (!refs.has(a.ref)) await Promise.resolve(host.cache.delete(a.ref)).catch(() => undefined);
    }
  } catch {
    // Storage or the cache is full or busy: asked again next time.
  }
  return answer;
}
