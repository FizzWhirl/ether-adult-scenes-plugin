// JAVStash after it did not answer a lookup by product code (`by-code.ts`): when it is asked by code again. One record for New releases, the
// folder scan and every instance, as each would else find out for itself, a request a time. Again after 20 minutes, from the fourth failure
// in a row on after an hour, or as long as it says. A rejected key is no matter of this: `rejected-key.ts`.

import type { Host, KvService } from "../host.ts";
import { StashDBError } from "../stashdb/client.ts";
import { readJSON } from "../storage.ts";

const REST_KEY = "javstash/by-code-rest";
const FIRST_MS = 20 * 60_000;
const LATER_MS = 60 * 60_000;
const SOON_FAILURES = 3;

export interface JavStashRest {
  v: 1;
  /** Not asked before then (ms). */
  until: number;
  /** Failures in a row. */
  failures: number;
}

/** The last lookup by code failed; null when it did not. It may be asked again once `until` is past. */
export const javStashRest = (host: Host): Promise<JavStashRest | null> =>
  readJSON<JavStashRest>(host.kv, REST_KEY, (r) => r.v === 1 && typeof r.until === "number").catch(() => null);

/** A lookup failed: how long none is made. */
export async function noteJavStashFailed(host: Host, caught: unknown): Promise<void> {
  const failures = ((await javStashRest(host))?.failures ?? 0) + 1;
  const wait = Math.max(failures > SOON_FAILURES ? LATER_MS : FIRST_MS, caught instanceof StashDBError ? caught.retryInMs : 0);
  await host.kv.put(REST_KEY, JSON.stringify({ v: 1, until: Date.now() + wait, failures } satisfies JavStashRest));
}

/** It answered. */
export const noteJavStashAnswered = async (kv: KvService): Promise<void> => {
  if (await kv.get(REST_KEY)) await kv.delete(REST_KEY);
};
