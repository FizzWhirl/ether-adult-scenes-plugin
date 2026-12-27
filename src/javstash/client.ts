// JAVStash's client: a stash-box, as StashDB is, so `createStashDB` asks it (`stashdb/client.ts`), over a
// `fetch` that keeps JAVStash's rules for applications (docs/javstash/spec.md, "JAVStash's rules"; from its Discord,
// 2026-12-28). Breaking one loses the Owner's access at once, so they are kept here, where no caller can go round them:
//
// - **Every request names the plugin, its version and the Owner's JAVStash username** (`User-Agent`). The username
//   is JAVStash's own answer to the key (`me`), asked once and kept; the request that asks it is the one that cannot carry it.
// - **No `searchScenes` or `searchPerformers`,** nor the older `searchScene` and `searchPerformer`: refused before anything is sent.
// - **At most 60 requests a minute:** one each `JAVSTASH_GAP_MS` from the whole pool (`pace.ts`), 50 a minute. A 429 or a
//   `Retry-After` rests all of it.
//
// A request whose turn has not come throws a `StashDBError` ("paced") saying how long to wait.

import { fnv1a } from "../fnv.ts";
import type { HostFetchRequest, HostFetchResponse, HttpService, KvService } from "../host.ts";
import { paceClient, untilNextTurn, type PaceOf } from "../pace.ts";
import { PLUGIN_VERSION } from "../plugin-id.ts";
import { retryAfterMs } from "../retry-after.ts";
import { createStashDB, StashDBError, type StashDB } from "../stashdb/client.ts";
import { readJSON } from "../storage.ts";

export const JAVSTASH_URL = "https://javstash.org/graphql";
/** 50 requests a minute, of the 60 JAVStash allows. */
export const JAVSTASH_GAP_MS = 1_200;
/** How far ahead of the pool's turns the Owner's request may go (`aheadMs`): four gaps, so no minute holds more than 54. */
export const OWNER_AHEAD_MS = 4 * JAVSTASH_GAP_MS;
const JAVSTASH_PACE_KEY = "javstash/pace";
/** Whose key it is, as JAVStash named them. */
const JAVSTASH_USER_KEY = "javstash/user";

const PACE: PaceOf = {
  name: "JAVStash",
  key: JAVSTASH_PACE_KEY,
  waiterKey: "javstash/viewer-wait",
  refusedKey: "javstash/pace-refused",
  gapMs: JAVSTASH_GAP_MS,
  refusal: (kind, message, retryInMs) => new StashDBError(kind === "paced" ? "paced" : "unreachable", message, kind === "paced" ? undefined : 429, retryInMs),
};

const BARRED = /\bsearch(?:Scene|Performer)s?\b/;

/** The `User-Agent` JAVStash asks for (`myscript/0.6.7 (user: your_javstash_username)`). A header takes ASCII alone. */
const userAgent = (user: string | null) => `ether-adult-scenes/${PLUGIN_VERSION}${user === null ? "" : ` (user: ${user.replace(/[^\x20-\x7e]+/g, encodeURIComponent)})`}`;

interface KeptUser {
  v: 1;
  /** Which key was asked: another's user is another. */
  key: string;
  name: string;
}

interface JavStashOptions {
  fetch: HttpService["fetch"];
  /** The install's storage, where the pool's pace and the username are kept. */
  kv: KvService;
  apiKey: string;
  /** How far ahead of the pool's turns its requests may go, for someone waiting on them. */
  aheadMs?: number;
  /** For who makes rows of the Scenes and nothing else (`StashDBOptions.withoutSisters`): each call is one request. */
  rowsAlone?: true;
  now?: () => number;
}

/** How long a task that asked JAVStash something waits before its next request (`pace.ts`). */
export const untilJavStashTurn = (kv: KvService): Promise<number> => untilNextTurn(PACE, kv);

export function createJavStash({ fetch, kv, apiKey, aheadMs = 0, rowsAlone, now = Date.now }: JavStashOptions): StashDB {
  const pace = paceClient(PACE, { kv, now });
  const keyMark = fnv1a(apiKey).toString(36);
  let user: string | null = null;

  async function send(request: HostFetchRequest): Promise<HostFetchResponse> {
    const { query } = JSON.parse(String(request.body)) as { query: string };
    if (BARRED.test(query)) throw new StashDBError("bad_response", "JAVStash allows applications no search of its own; nothing was asked");
    await pace.takeTurn(aheadMs);
    const response = await fetch({ ...request, headers: { ...request.headers, "User-Agent": userAgent(user) } });
    const saysMs = response.status === 429 || response.status === 503 ? retryAfterMs(response.headers, now()) : null;
    if (response.status === 429 || saysMs !== null) return pace.rest(saysMs);
    // A wrong key is a 401 (stash-box): a 403 comes from what stands before the site, and says nothing of the key.
    if (response.status === 403) throw new StashDBError("unreachable", "JAVStash answered HTTP 403", 403);
    if (response.status < 400) await pace.answered();
    return response;
  }

  async function knownUser(): Promise<void> {
    if (user !== null) return;
    const kept = await readJSON<KeptUser>(kv, JAVSTASH_USER_KEY, (v) => v.v === 1 && typeof v.name === "string").catch(() => null);
    if (kept?.key === keyMark) user = kept.name;
  }

  const asked = { name: "JAVStash", url: JAVSTASH_URL, apiKey };
  /** Asks who the key's user is, which any other request has to say. */
  const first = createStashDB({ ...asked, fetch: send });
  async function check(): Promise<Awaited<ReturnType<StashDB["check"]>>> {
    await knownUser();
    const answer = await first.check();
    if (answer.name && answer.name !== user) {
      user = answer.name;
      await kv.put(JAVSTASH_USER_KEY, JSON.stringify({ v: 1, key: keyMark, name: user } satisfies KeptUser));
    }
    return answer;
  }
  const db = createStashDB({
    ...asked,
    rowsInFull: true,
    ...(rowsAlone ? { withoutSisters: true as const } : {}),
    fetch: async (request) => {
      await knownUser();
      if (user === null) await check();
      return send(request);
    },
  });
  return { ...db, check };
}
