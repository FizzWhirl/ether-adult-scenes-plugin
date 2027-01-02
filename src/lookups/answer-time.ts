// The time a Viewer's answer has, and the requests that may still be sent for it. What answers a request takes both from
// the host it is given (`boundedBy`), so a request deep in a keep ends in time without being told of the Viewer.

import type { Host, HostFetchManyResult, HostFetchRequest } from "../host.ts";
import type { Asking } from "../http-many.ts";

/** The requests that may still be sent, shared by whoever sends them (`boundedBy`). */
export interface RequestsLeft extends Asking {
  left: number;
  /** One sent now is waited for until then, or `SLOW_ASK_MS`, whichever is later: a search given longer does not spend it on a source that hangs. */
  patientTo?: number;
}

/** StashFlow's GraphQL timeout: it gives up on an answer this long after sending the request. */
const STASHFLOW_WAITS_MS = 15_000;
/** Ether's deadline for an adapter request, from when it took it: `X-Ether-Deadline` is that moment plus this. */
const ETHER_DEADLINE_MS = 30_000;
/** Kept back from StashFlow's 15 s: the rest of the answer, and its way back. */
const ANSWER_MARGIN_MS = 2_000;

/** Kept back from the answer's end for keeping the last page fetched (with StashDB's key, asking StashDB which it holds). */
export const KEEP_MS = 2_000;
/** What Ether takes to write a Scene, about (measured 2026-12-25). */
export const WRITE_MS = 30;

/** The most a request of a search given longer waits once the time it had before is over (`RequestsLeft.patientTo`). */
const SLOW_ASK_MS = 3_000;
/** The longest a request that asks about many is waited for (`Asking.trying`): StashDB answers one in 0.3 to 1.8 s, and what is left is for asking about fewer. */
const LARGE_ASK_MS = 3_000;

/**
 * When a Viewer's answer must be on its way: StashFlow's 15 s from when Ether took the request,
 * less a margin. Ether's deadline header (`X-Ether-Deadline`, RFC 3339) is 30 s after it took the
 * request, so time queued for a lane counts: on an adapter request Ether does not move the header
 * by a lane wait (only a resolve's, `wasm.go` `CallDetailed`). Its whole seconds put the moment up
 * to a second early, never late. Without the header, from `startedAt`.
 */
export function viewerAnswerBy(header: string | undefined, startedAt: number): number {
  const end = header ? Date.parse(header) : NaN;
  if (!Number.isFinite(end)) return startedAt + STASHFLOW_WAITS_MS - ANSWER_MARGIN_MS;
  const arrived = Math.min(startedAt, end - ETHER_DEADLINE_MS);
  return Math.min(end, arrived + STASHFLOW_WAITS_MS) - ANSWER_MARGIN_MS;
}

/** What is kept back from Ether's deadline for storing how far an answer got, and what one that waited for its turn until then has still: a short one is there by then. */
const STORE_MS = 4_000;
/** When an answer that is not there yet is to stop, though StashFlow waits no longer: what was found until then is stored, and Ether closes one that goes on past its deadline with all it found. */
export function stoppedBy(header: string | undefined, startedAt: number): number {
  return Math.max((Date.parse(header ?? "") || startedAt + ETHER_DEADLINE_MS) - STORE_MS, startedAt + STORE_MS);
}

/** The host with this HTTP. */
export function withHttp(host: Host, http: Host["http"]): Host {
  const view = Object.create(host) as Host;
  Object.defineProperty(view, "http", { value: http });
  return view;
}

const requestsOf = new WeakMap<Host, RequestsLeft>();

/** The requests a host may still send for one answer (`boundedBy`); a host bounded by none has its own each time. */
export const requestsLeft = (host: Host): RequestsLeft => requestsOf.get(host) ?? { left: Infinity };

/**
 * The host with every HTTP request ending by `until` (a StashDB request of a Viewer's keep): none
 * sent once it has passed, and each given at most the time left. Of `requests` no more are sent than
 * are left, the count shared by every host given it; those past it fail unsent, each alone, so what the others of a round answered counts.
 */
export function boundedBy(host: Host, until: number, requests: RequestsLeft = { left: Infinity }): Host {
  const http = host.http;
  const spent = "The most requests one answer may send were sent";
  const send = (request: HostFetchRequest) => {
    const sent = bound(request);
    if (requests.left < 1) throw new Error(spent);
    requests.left--;
    return http.fetch(sent);
  };
  const sendMany = async (given: HostFetchRequest[], options?: { concurrency?: number }) => {
    const sent = given.map(bound).slice(0, requests.left);
    requests.left -= sent.length;
    const answers = sent.length > 0 ? await http.fetchMany(sent, options) : [];
    return [...answers, ...given.slice(sent.length).map(() => ({ error: { code: "limit", message: spent } }))] as HostFetchManyResult[];
  };
  const bound = (request: HostFetchRequest): HostFetchRequest => {
    const now = Date.now();
    const time = Math.min(until - now, requests.patientTo === undefined ? Infinity : Math.max(requests.patientTo - now, SLOW_ASK_MS), requests.trying ? LARGE_ASK_MS : Infinity);
    if (time < 1) throw new Error("The Viewer's time ran out");
    return { ...request, timeoutMs: Math.min(request.timeoutMs ?? time, time) };
  };
  const bounded = withHttp(host, { ...http, fetch: send, fetchMany: sendMany });
  requestsOf.set(bounded, requests);
  return bounded;
}
