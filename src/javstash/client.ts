// JAVStash's client: a stash-box, as StashDB is, so `createStashDB` asks it (`stashdb/client.ts`), over a
// `fetch` that keeps JAVStash's rules for applications (docs/javstash/spec.md, "JAVStash's rules"; from its Discord,
// 2026-12-28). Breaking one loses the Owner's access at once, so they are kept here, where no caller can go round them:
//
// - **Every request names the plugin, its version and the Owner's JAVStash username** (`User-Agent`). The username
//   is JAVStash's own answer to the key (`me`), asked once and kept; the request that asks it is the one that cannot carry it.
// - **No `searchScenes` or `searchPerformers`,** nor the older `searchScene` and `searchPerformer`: refused before anything is sent.
// - **At most 60 requests a minute:** each is counted, and one too many is refused (`minute.ts`). What somebody waits on goes at
//   once; Background work's go one each `JAVSTASH_GAP_MS` (`pace.ts`). A 429, a 403 or a `Retry-After` rests the whole pool.
// - **A key it rejected is not sent again** for a day (`rejected-key.ts`): every request is refused here as `key_rejected`, its pictures
//   too. Only `check` asks all the same, for the Owner who tests the key. A picture's own refusal says nothing of the key, which it is not sent.
// - **Its pictures are on the same host,** so one is a request as any other (`pictures`).
//
// A request whose turn has not come throws a `StashDBError` ("paced") saying how long to wait.

import type { HostFetchRequest, HostFetchResponse, HttpService, KvService } from "../host.ts";
import { fetchAll } from "../http-many.ts";
import { paceClient, untilNextTurn, type Gone, type PaceOf } from "../pace.ts";
import { PLUGIN_VERSION } from "../plugin-id.ts";
import { retryAfterMs } from "../retry-after.ts";
import { createStashDB, type SistersAsked, StashDBError, type StashDB, type StashScene } from "../stashdb/client.ts";
import { readJSON } from "../storage.ts";
import { base64Decode } from "../sources/bytes.ts";
import { countRequest, MOST_A_MINUTE, MOST_FOR_A_LIST, MOST_IN_BACKGROUND } from "./minute.ts";
import { isLeftAlone, keyMark, noteAccepted, noteRejected } from "./rejected-key.ts";

export const JAVSTASH_URL = "https://javstash.org/graphql";
/** Where its pictures are, each by its id (`coverIdOf`, `cover.ts`). */
const PICTURES_URL = "https://javstash.org/images/";
/** Background work's requests: 25 a minute. */
export const JAVSTASH_GAP_MS = 2_400;
const JAVSTASH_PACE_KEY = "javstash/pace";
/** Whose key it is, as JAVStash named them. */
const JAVSTASH_USER_KEY = "javstash/user";

const PACE: PaceOf = {
  name: "JAVStash",
  key: JAVSTASH_PACE_KEY,
  restKey: "javstash/rest/",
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
  http: HttpService;
  /** The install's storage, where the pool's pace and the username are kept. */
  kv: KvService;
  apiKey: string;
  /** Somebody waits on its requests: they go at once, while the minute has room. */
  waitedOn?: true;
  /** For who makes rows of the Scenes and nothing else (`StashDBOptions.withoutSisters`): each call is one request. */
  rowsAlone?: true;
  /** A step's later requests wait for their turn, a few seconds, where they would be refused: for the few that need a second. */
  waits?: true;
  /** `StashDBOptions.sisters`. */
  sisters?: SistersAsked;
  /** `StashDBOptions.keyHeard`: told besides the record kept here (`rejected-key.ts`). */
  keyHeard?: (accepted: boolean) => Promise<void>;
  /** `StashDBOptions.agesHeard`. */
  agesHeard?: (scenes: StashScene[]) => Promise<void>;
  now?: () => number;
}

/** The longest one such request waits. */
const TURN_WAITS_MS = 20_000;

/** How long a task that asked JAVStash something waits before its next request (`pace.ts`). */
export const untilJavStashTurn = (kv: KvService): Promise<number> => untilNextTurn(PACE, kv);

/** Ether's own limit is longer than a call of the plugin has. */
const PICTURE_TIMEOUT_MS = 20_000;
/** The largest picture kept: a cover's original is some 0.3 MB, and what the plugin hands Ether is bounded. */
const MAX_PICTURE_BYTES = 2 * 1024 * 1024;
/** The width asked for, as of StashDB's covers (`stash/stash-scene.ts`). A stash-box that does not resize gives the original. */
const PICTURE_SIZE = 600;

/** A picture as `cache.put` takes it. */
interface Picture {
  bodyBase64: string;
  bytes: number;
}

/** The picture of an answer; null for what is no picture an app and Ether can both show, or too large a one. */
function pictureIn({ status, bodyBase64 }: HostFetchResponse): Picture | null {
  if (status !== 200 || !bodyBase64) return null;
  const bytes = Math.floor((bodyBase64.replace(/=+$/, "").length * 3) / 4);
  const head = String.fromCharCode(...base64Decode(bodyBase64.slice(0, 16)));
  return bytes <= MAX_PICTURE_BYTES && /^(?:\xff\xd8\xff|\x89PNG\r\n\x1a\n|GIF8[79]a|RIFF[^]{4}WEBP)/.test(head) ? { bodyBase64, bytes } : null;
}

/** What came of asking for a picture: null when JAVStash has none that can be shown. */
type PictureAnswer = Picture | null | StashDBError;

export interface JavStash extends StashDB {
  /** Its pictures of these ids, asked for together, each with its own answer: one may be refused, or be late, alone. `forList`: they leave room in the minute (`MOST_FOR_A_LIST`). */
  pictures(ids: string[], forList?: boolean): Promise<PictureAnswer[]>;
}

const asRefusal = (caught: unknown): StashDBError => {
  if (caught instanceof StashDBError) return caught;
  throw caught;
};

export function createJavStash({ http, kv, apiKey, waitedOn, rowsAlone, waits, sisters, keyHeard, agesHeard, now = Date.now }: JavStashOptions): JavStash {
  const pace = paceClient(PACE, { kv, now });
  const mark = keyMark(apiKey);
  let user: string | null = null;
  /** A rejection may be on record, for the first answer that accepts the key to end. */
  let mayStand = true;
  let hadTurn = false;

  /** Lets one request go, or throws how long until it may. */
  async function letGo(picture?: string, most = waitedOn ? MOST_A_MINUTE : MOST_IN_BACKGROUND): Promise<Gone> {
    const gone = await (waitedOn ? pace.awake() : pace.takeTurn(0, waits && hadTurn ? now() + TURN_WAITS_MS : undefined));
    hadTurn = true;
    await countRequest(kv, now(), most, picture);
    return gone;
  }
  const named = (request: HostFetchRequest): HostFetchRequest => ({ ...request, headers: { ...request.headers, "User-Agent": userAgent(user) } });
  async function heard(response: HostFetchResponse, gone: Gone): Promise<HostFetchResponse> {
    const saysMs = [403, 429, 503].includes(response.status) ? retryAfterMs(response.headers, now()) : null;
    // A wrong key is a 401 (stash-box): a 403 comes from what stands before the site, and says nothing of the key.
    if (response.status === 403) {
      return pace.rest(saysMs, gone).catch((caught) => {
        throw new StashDBError("unreachable", "JAVStash answered HTTP 403; waiting before asking again", 403, (caught as StashDBError).retryInMs);
      });
    }
    if (response.status === 429 || saysMs !== null) return pace.rest(saysMs, gone);
    if (response.status < 400) await pace.answered(gone);
    return response;
  }
  async function send(request: HostFetchRequest): Promise<HostFetchResponse> {
    if (request.method === "POST" && BARRED.test((JSON.parse(String(request.body)) as { query: string }).query)) throw new StashDBError("bad_response", "JAVStash allows applications no search of its own; nothing was asked");
    const gone = await letGo();
    return heard(await http.fetch(named(request)), gone);
  }

  async function knownUser(): Promise<void> {
    if (user !== null) return;
    const kept = await readJSON<KeptUser>(kv, JAVSTASH_USER_KEY, (v) => v.v === 1 && typeof v.name === "string").catch(() => null);
    if (kept?.key === mark) user = kept.name;
  }

  /** What each answer says of the key, for every caller: here, for what is sent next, and to set-up. Storage that fails must not hide the answer. */
  async function hears(accepted: boolean): Promise<void> {
    if (!accepted) {
      mayStand = true;
      await noteRejected(kv, apiKey, now()).catch(() => undefined);
    } else if (mayStand) mayStand = await noteAccepted(kv).then(() => false, () => true);
    await keyHeard?.(accepted);
  }
  const asked = { name: "JAVStash", url: JAVSTASH_URL, apiKey, keyHeard: hears };
  /** Asks who the key's user is, which any other request has to say. */
  const first = createStashDB({ ...asked, fetch: send });
  async function check(): Promise<Awaited<ReturnType<StashDB["check"]>>> {
    await knownUser();
    const answer = await first.check();
    if (answer.name && answer.name !== user) {
      user = answer.name;
      await kv.put(JAVSTASH_USER_KEY, JSON.stringify({ v: 1, key: mark, name: user } satisfies KeptUser));
    }
    return answer;
  }
  /** Before anything but `check`: the key may be used, and whose it is is known. */
  async function ready(): Promise<void> {
    if (await isLeftAlone(kv, apiKey, now())) throw new StashDBError("key_rejected", "JAVStash rejected the API key", 401);
    await knownUser();
    if (user === null) await check();
  }
  async function sendNamed(request: HostFetchRequest): Promise<HostFetchResponse> {
    await ready();
    return send(request);
  }
  async function pictures(ids: string[], forList = false): Promise<PictureAnswer[]> {
    const answers = new Map<string, PictureAnswer>();
    const going: string[] = [];
    try {
      await ready();
    } catch (caught) {
      const refusal = asRefusal(caught);
      return ids.map(() => refusal);
    }
    for (const id of ids) {
      try {
        await letGo(id, forList ? MOST_FOR_A_LIST : undefined);
        going.push(id);
      } catch (caught) {
        answers.set(id, asRefusal(caught));
      }
    }
    let gone: Gone;
    try {
      // They go together: a rest begun since the first was let go holds them all.
      gone = await pace.awake();
    } catch (caught) {
      const refusal = asRefusal(caught);
      return ids.map((id) => answers.get(id) ?? refusal);
    }
    const came = await fetchAll(http, going.map((id) => named({ method: "GET", url: `${PICTURES_URL}${id}?size=${PICTURE_SIZE}`, timeoutMs: PICTURE_TIMEOUT_MS })));
    for (const [i, { response }] of came.entries()) {
      const id = going[i]!;
      let answer: PictureAnswer;
      try {
        if (!response) throw new StashDBError("unreachable", "JAVStash's picture did not arrive");
        const { status } = await heard(response, gone);
        answer = status >= 500 ? new StashDBError("unreachable", `JAVStash answered HTTP ${status}`, status) : pictureIn(response);
      } catch (caught) {
        answer = asRefusal(caught);
      }
      answers.set(id, answer);
    }
    return ids.map((id) => answers.get(id)!);
  }
  return { ...createStashDB({ ...asked, agesHeard, inFull: true, ...(rowsAlone ? { withoutSisters: true as const } : {}), ...(sisters ? { sisters } : {}), fetch: sendNamed }), check, pictures };
}
