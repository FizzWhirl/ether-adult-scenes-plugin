// A pace for a site's requests, one for the whole pool: at most one each `gapMs`, and a rest when the site
// says that it was asked too often. ThePornDB's client keeps its site's limit by it. JAVStash's paces Background work by it, and
// counts each minute's requests besides (`javstash/minute.ts`).
//
// Both live in KV, since Ether runs up to four instances of the plugin over one storage and
// a request lands on any of them. KV has no compare-and-set, so two instances reading the pace at the same
// moment can both take one turn: a pair at most a turn, which the gap has to leave room for.
//
// **Each rest is a key of its own,** which says until when and is never written again: the longest there is holds. In the pace's own value, what
// was sent beside the refused request and answered after it would write back the pace it had read, without the rest. A rest is taken away only by the answer to a
// request sent after it was over (`Gone`).
//
// Someone waiting on the answer (an Owner's picker, a Viewer's list or search) takes the pool's next turn at
// once (`borrow`), the turns after it moving a gap later, so the pace over a minute stays the same. With a
// `deadline` a later turn is taken and waited for (`pause`, a spin: no timers, no host call that waits) when it
// comes in time.
//
// Otherwise nobody waits: a request whose turn has not come is refused, with how long to wait, and a job
// comes back then (`continueInMs`), and one that had its turn comes back at the next (`untilNextTurn`).

import type { KvService } from "./host.ts";
import { LEAST_FETCH_MS, pause } from "./lookups/wait.ts";
import { LONGEST_RETRY_AFTER_MS } from "./retry-after.ts";

/** One site's pace. */
export interface PaceOf {
  /** The site, as messages name it. */
  name: string;
  /** The KV key of the pace, which every instance reads. */
  key: string;
  /** What the keys of its rests begin with (`Rest`). */
  restKey: string;
  /** The key of the Viewer's request now waiting on the pace, if any: one at a time, so waits never fill the pool's lanes. */
  waiterKey: string;
  /** The key of when the pace last refused a request (ms): another than the one that has the turn is waiting (`untilNextTurn`). */
  refusedKey: string;
  gapMs: number;
  /** The site's own error for a turn not given: `paced` when it has not come, `cooling_down` while the site rests. */
  refusal(kind: "paced" | "cooling_down", message: string, retryInMs: number): Error;
}

const FIRST_COOLDOWN_MS = 60_000;
/** What a task leaves the others: after its turn while the pace refuses them, and after its step. More than a call of the job takes to start. */
const YIELD_MS = 1_000;

interface Pace {
  v: 1;
  /** When the next request may go. */
  next: number;
  /** Who took the last turn, read back to find two requests that took the same one. */
  by?: string;
}

const NO_PACE: Pace = { v: 1, next: 0 };

/** The site refused as asked too often: nothing is sent until then. */
interface Rest {
  key: string;
  until: number;
  /** How long it was, or would have been had the site not said: the next in a row is twice that. */
  cooldownMs: number;
}
const restsOf = async (of: PaceOf, kv: Pick<KvService, "list">): Promise<Rest[]> =>
  (await kv.list(of.restKey)).map((key) => {
    const [until, cooldownMs] = key.slice(of.restKey.length).split("_").map(Number);
    return { key, until: until || 0, cooldownMs: cooldownMs || 0 };
  });
const lastOf = (rests: Rest[]): number => Math.max(0, ...rests.map(({ until }) => until));
/** Until when the site rests; a time gone by when it does not. */
export const untilRested = async (of: PaceOf, kv: Pick<KvService, "list">): Promise<number> => lastOf(await restsOf(of, kv));

/** A request let go: the keys of the rests that were over then. What becomes of it says nothing of a rest begun since. */
export type Gone = ReadonlySet<string>;

/** A token naming one request's write, read back to tell it from another's (KV has no compare-and-set). */
const token = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

async function readPace(kv: KvService, key: string): Promise<Pace> {
  try {
    const raw = await kv.get(key);
    const parsed = raw ? (JSON.parse(raw) as Partial<Pace>) : null;
    if (parsed?.v !== 1) return NO_PACE;
    return { v: 1, next: Number(parsed.next) || 0, ...(typeof parsed.by === "string" ? { by: parsed.by } : {}) };
  } catch {
    return NO_PACE;
  }
}

/**
 * How long a step that asked the site something waits before its next: until the turn after its own,
 * which its request booked as it began. A whole gap from the step's end would leave a turn in four
 * unused (about 15 requests a minute, not 20, over 161 steps on live, 2026-12-25). While the pace refuses
 * others (`refusedKey`) it comes `YIELD_MS` after the turn: they come back as it starts, and at the same
 * moment the task in hand would take every one (`work/chooser.ts`, rule 4). Never sooner than `YIELD_MS`
 * from now: with steps longer than a gap the turn is always there, and a task always ready leaves
 * those of a lower level no step at all.
 */
export async function untilNextTurn(of: PaceOf, kv: KvService): Promise<number> {
  const [{ next }, until, refused] = await Promise.all([readPace(kv, of.key), untilRested(of, kv).catch(() => 0), Promise.resolve(kv.get(of.refusedKey)).catch(() => null)]);
  const at = Date.now();
  const contested = at - (Number(refused) || 0) < 2 * of.gapMs;
  return Math.max(YIELD_MS, Math.max(next, until) - at + (contested ? YIELD_MS : 0));
}

interface PaceClient {
  /** Throws while the site rests; takes no turn. */
  awake(): Promise<Gone>;
  /**
   * Takes the pool's next turn, or throws how long until there is one. `borrow`: takes it now if
   * the turns are no further ahead than that; `deadline`: a later turn is taken and waited for, if
   * it comes `LEAST_FETCH_MS` before then and no other Viewer's request is waiting
   * (`waiterKey`). Each turn taken is read back, and when another
   * request wrote the same turn after it, this one takes the next, once, when it has a `deadline`, else is `paced`. Two requests can still share a turn
   * when each reads its own write back before the other writes (a few milliseconds apart).
   */
  takeTurn(borrow?: number, deadline?: number): Promise<Gone>;
  /** The site refused this request as asked too often: the whole pool rests, as long as it said (`saysMs`), else a minute, doubling to an hour until a request succeeds. A rest there is already is only ever made longer. */
  rest(saysMs: number | null, gone: Gone): Promise<never>;
  /** This request was answered: the next rest is a short one again, unless one began since it was sent. */
  answered(gone: Gone): Promise<void>;
}

export function paceClient(of: PaceOf, { kv, now = Date.now, wait = (ms) => pause.until(now() + ms) }: { kv: KvService; now?: (() => number) | undefined; wait?: ((ms: number) => void) | undefined }): PaceClient {
  const read = () => readPace(kv, of.key);
  const write = (pace: Pace) => kv.put(of.key, JSON.stringify(pace));
  const coolingDown = (ms: number) => of.refusal("cooling_down", `${of.name} refused too many requests; waiting before asking again`, ms);
  const paced = (ms: number, why = `${of.name}'s pace: the next request is not due yet`) => of.refusal("paced", why, ms);

  /** The rests that are over; throws while there is one that is not. */
  async function rested(): Promise<Gone> {
    const rests = await restsOf(of, kv);
    const left = lastOf(rests) - now();
    if (left > 0) throw coolingDown(left);
    return new Set(rests.map(({ key }) => key));
  }

  async function turn(borrow: number, deadline: number | undefined, again: boolean): Promise<Gone> {
    const gone = await rested();
    const pace = await read();
    const at = now();
    const ahead = pace.next - at;
    const delay = ahead - borrow;
    if (delay > 0 && (deadline === undefined || at + delay > deadline - LEAST_FETCH_MS)) throw paced(ahead);
    const me = token();
    if (delay > 0 && !(await markWaiting(me, at + delay))) throw paced(ahead, `Another Viewer's request is waiting for ${of.name}'s pace`);
    const next = (delay > 0 ? pace.next : Math.max(pace.next, at)) + of.gapMs;
    await write({ ...pace, next, by: me });
    const back = await read();
    if (back.by !== me && back.next === next) {
      if (delay > 0) await unmarkWaiting(me);
      if (deadline !== undefined && !again) return turn(borrow, deadline, true);
      throw paced(of.gapMs, `Another request took the same turn of ${of.name}'s pace`);
    }
    if (delay <= 0) return gone;
    wait(delay);
    await unmarkWaiting(me);
    // A cooldown another instance started meanwhile holds this request too.
    return rested();
  }

  /** Marks this request as the one Viewer's request waiting on the pace; false when another is. */
  async function markWaiting(me: string, until: number): Promise<boolean> {
    const held = await readWaiter();
    if (held && held.until > now()) return false;
    await kv.put(of.waiterKey, JSON.stringify({ by: me, until }));
    return (await readWaiter())?.by === me;
  }

  async function unmarkWaiting(me: string): Promise<void> {
    if ((await readWaiter())?.by === me) await Promise.resolve(kv.delete(of.waiterKey)).catch(() => undefined);
  }

  async function readWaiter(): Promise<{ by: string; until: number } | null> {
    try {
      const raw = await kv.get(of.waiterKey);
      const parsed = raw ? (JSON.parse(raw) as { by?: unknown; until?: unknown }) : null;
      return parsed && typeof parsed.by === "string" ? { by: parsed.by, until: Number(parsed.until) || 0 } : null;
    } catch {
      return null;
    }
  }

  /** Takes away rests that were over. */
  async function forget(gone: Gone): Promise<void> {
    for (const key of gone) await kv.delete(key);
  }

  return {
    awake: rested,
    async takeTurn(borrow = 0, deadline) {
      try {
        return await turn(borrow, deadline, false);
      } catch (caught) {
        if ((caught as { failure?: unknown }).failure === "paced") await Promise.resolve(kv.put(of.refusedKey, String(now()))).catch(() => undefined);
        throw caught;
      }
    },
    async rest(saysMs, gone) {
      const rests = await restsOf(of, kv);
      const at = now();
      const until = lastOf(rests);
      // One begun since this request was sent is of the same round of requests: it is not doubled again.
      const same = rests.filter(({ key }) => !gone.has(key));
      const longest = (some: Rest[]) => Math.max(0, ...some.map(({ cooldownMs }) => cooldownMs));
      const cooldownMs = longest(same) || Math.min(2 * longest(rests), LONGEST_RETRY_AFTER_MS) || FIRST_COOLDOWN_MS;
      const mine = until > at && saysMs === null ? until : Math.max(until, at + (saysMs ?? cooldownMs));
      if (mine > until) await kv.put(`${of.restKey}${mine}_${cooldownMs}_${token()}`, "1");
      // This one's length has theirs in it.
      if (mine > until) await forget(gone);
      throw coolingDown(mine - at);
    },
    answered: forget,
  };
}
