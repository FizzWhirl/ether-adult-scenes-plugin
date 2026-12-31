// Ether in front of the plugin's DeoVR adapter, for a player in a test (`compat/vr-player.ts`): a request as it leaves the
// player goes in, and what Ether would send back comes out. What Ether does was read at v0.4.2-beta.10
// (internal/plugins/frontendadapter/) and seen on a throwaway Ether (compat/vr-ether.ts):
//
// - 600 requests at once for a Viewer, 10 more each second, then 429 (`limits.go`).
// - Of the player's headers the few on its list, and a range when it is one well-formed piece (`headers.go`).
// - A `media` reply is a file it serves itself, to GET and HEAD alone (`hostmedia.go`). It asks `resolve` for the sources, holds the request
//   18 s at most while the plugin searches, then answers 503; the search goes on, whether or not the player is still there.
//   A source that opened is kept for 15 minutes (`ResolutionCacheMaxTTL`): a range after that has `resolve` asked anew. One that the reply
//   named is kept under that name, apart from the Scene's (`openExactPartSource`, adapters/kindresolver.go).
//
// The file is made up, the same bytes for the same source. Time is the test's: `now`, and `pass`, which lets some go by.

import type { MemoryHost } from "./memory-host.ts";
import { handle } from "../plugin.ts";
import type { ResolveRequest } from "../playback/resolve.ts";

interface Asked {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  giveUpMs: number;
}
interface Answered {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}

const AT_ONCE = 600;
const A_SECOND = 10;
/** How long Ether holds a request for a Scene being prepared (`kindresolver_wait.go`). */
const HOLD_MS = 18_000;
const KEPT_MS = 15 * 60_000;

/** Ether's limit on requests for one Viewer: whether one more is let in at `now`. */
export function etherLimit(): (now: number) => boolean {
  let [left, last] = [AT_ONCE, -Infinity];
  return (now) => {
    if (now > last) left = Math.min(AT_ONCE, left + ((now - last) / 1000) * A_SECOND);
    last = now;
    if (left < 1) return false;
    left--;
    return true;
  };
}

/** A made-up MP4 of 4 MiB for a source: it begins as one does, and no other source has the same bytes. */
function madeUpVideo(of: string): Uint8Array {
  const bytes = new Uint8Array(4 << 20);
  let x = [...of].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16_777_619), 0x811c9dc5) | 1;
  for (let i = 0; i < bytes.length; i++) bytes[i] = (x = Math.imul(x, 1_103_515_245) + 12_345) >>> 16;
  bytes.set([0, 0, 0, 24, ...[..."ftypisom"].map((c) => c.charCodeAt(0))]);
  return bytes;
}

interface Door {
  now: () => number;
  pass: (ms: number) => void;
  /** Runs the search a Play waits for, which takes `searchMs`. */
  search?: (request: ResolveRequest) => Promise<unknown>;
  searchMs?: number;
}

export function deovrDoor(host: MemoryHost, { now, pass, search, searchMs = 0 }: Door): (asked: Asked) => Promise<Answered | null> {
  const allowed = etherLimit();
  /** When the search each Scene's Play waits for ends. */
  const searching = new Map<string, number>();
  const kept = new Map<string, { until: number; bytes: Uint8Array }>();
  const say = (status: number, body: string | Uint8Array = "", headers: Record<string, string> = {}): Answered => ({ status, headers, body: typeof body === "string" ? new TextEncoder().encode(body) : body });

  /** The bytes of the first source `resolve` names; a status when there is none; null when the player hung up first. */
  async function opened(itemRef: string, source: string | undefined, giveUpMs: number): Promise<Uint8Array | number | null> {
    const id = itemRef.split(":").at(-1)!;
    const key = `${id} ${source ?? ""}`;
    const known = kept.get(key);
    if (known && known.until > now()) return known.bytes;
    const item = host.storedItems("scene").find((i) => i.id === id);
    const request = { item, ...(source ? { source } : {}) } as ResolveRequest;
    const sources = async () => (await handle({ method: "POST", path: "/ether/v1/kinds/scene/resolve", body: request }, host)).body as unknown as { sources?: { release?: unknown }[]; pending?: boolean };
    let answer = await sources();
    if (!answer.sources?.length && answer.pending && search) {
      const ends = searching.get(id) ?? now() + searchMs;
      searching.set(id, ends);
      const held = Math.min(Math.max(0, ends - now()), HOLD_MS);
      if (held > giveUpMs) return pass(giveUpMs), null;
      pass(held);
      if (ends > now()) return 503;
      searching.delete(id);
      await search(request);
      answer = await sources();
    }
    const [first] = answer.sources ?? [];
    if (!first) return 503;
    const bytes = madeUpVideo(JSON.stringify(first.release ?? first));
    kept.set(key, { until: now() + KEPT_MS, bytes });
    return bytes;
  }

  return async ({ method, url, headers, body, giveUpMs }) => {
    const { origin, hostname, pathname, searchParams } = new URL(url);
    if (!/^\/deovr(?:\/|$)/.test(pathname)) return say(200, "<!doctype html>");
    if (!allowed(now())) return say(429, "rate limited", { "retry-after": "60" });
    const range = /^bytes=(\d*)-(\d*)$/.exec(headers.Range ?? "");
    const passedOn: Record<string, string> = { "X-Ether-Viewer": "7" };
    for (const name of ["User-Agent", "Content-Type"]) if (headers[name]) passedOn[name] = headers[name]!;
    if (range && range[0] !== "bytes=-") passedOn.Range = headers.Range!;
    // An address of a Docker bridge is told to nobody (`requestOrigin`).
    if (!/^172\.(?:1[6-9]|2\d|3[01])\./.test(hostname)) passedOn["X-Ether-Origin"] = origin;
    const posted = body === undefined ? {} : { bodyBase64: Buffer.from(body).toString("base64") };
    [host.origin, host.mount] = [passedOn["X-Ether-Origin"] ?? null, "/deovr"];
    const reply = await handle({ method, path: `/ether/v1/frontend/vr${pathname.slice("/deovr".length) || "/"}`, query: Object.fromEntries(searchParams), headers: passedOn, ...posted }, host);
    const sent = Object.fromEntries(Object.entries(reply.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (!reply.media) return say(reply.status, method === "HEAD" ? "" : typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body), sent);
    if (method !== "GET" && method !== "HEAD") return say(405, "method not allowed");
    if (reply.media.source?.startsWith("p-")) return say(200, "", { "content-type": "image/jpeg" });
    const file = await opened(reply.media.itemRef, reply.media.source, giveUpMs);
    if (file === null) return null;
    if (typeof file === "number") return say(file, "", { "retry-after": "5" });
    const type = { "content-type": "video/mp4", "accept-ranges": "bytes" };
    if (!passedOn.Range) return say(200, method === "HEAD" ? "" : file, type);
    const from = range![1] === "" ? file.length - Number(range![2]) : Number(range![1]);
    const to = range![1] === "" || range![2] === "" ? file.length - 1 : Math.min(Number(range![2]), file.length - 1);
    return say(206, method === "HEAD" ? "" : file.slice(from, to + 1), { ...type, "content-range": `bytes ${from}-${to}/${file.length}` });
  };
}
