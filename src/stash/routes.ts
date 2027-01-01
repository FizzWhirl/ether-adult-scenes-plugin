// The Stash adapter's HTTP routes (plan §7): GraphQL, a Scene's stream, and images.
//
// Paths arrive relative to the adapter's mount (`/graphql`, `/scene/<id>/stream`).

import { redirected } from "../theporndb/merged.ts";
import { isAway, originHeader } from "../playback/away.ts";
import type { Host } from "../host.ts";
import { notFound, type Response } from "../http.ts";
import { answer, type GraphQLOptions, type GraphQLRequest } from "./graphql.ts";
import { viewerAnswerBy } from "../lookups/answer-time.ts";
import { findScene } from "./scene-browse.ts";
import { viewerOf } from "./viewer-state.ts";
import { headerOf } from "../request-headers.ts";
import { sweepEtherState } from "../rolling-window/ether-touches.ts";
import { playReply } from "../playback/play-reply.ts";
import { waitForSearch } from "../playback/search-wait.ts";
import { noteViewerAsking } from "../work/viewer-asking.ts";
import { queuedMs } from "../lookups/answer-time.ts";
import { preparesAhead, queueItemsForPrewarm } from "../playback/prewarm-queue.ts";
import { chosenVersion, rememberVersion, sourceOfLink } from "./versions.ts";
import { BROWSE_PROBE_PATH, browseProbe } from "../status/browse-probe.ts";
import { APP_SERVED, noteSetup } from "../status/setup.ts";
import { blobRef, blobReply, cachedImage, IMAGE_TIMEOUT_MS, LIBRARY_KEY, notNow, rememberImage, svgLogo } from "./images.ts";
import { isIdLeftOut } from "../catalogue/index-held.ts";
import { isLocalSceneId, isSceneId, isStashDbId } from "../catalogue/scene-id.ts";
import { localPictureReply } from "../local/picture-reply.ts";
import { coverReply, pictureBy } from "../javstash/covers.ts";
import { portraitReply } from "../javstash/people-pictures.ts";
import { artReply, streamWhileSearched } from "./stash-scene.ts";

export { IMAGE_TIMEOUT_MS, LIBRARY_KEY } from "./images.ts";

/** StashFlow reads GraphQL replies as Stash sends them (Phase 0, finding 2). */
const graphqlReply = (body: unknown): Response => ({
  status: 200,
  headers: { "Content-Type": "application/graphql-response+json" },
  body: JSON.stringify(body),
});

function parseBody(body: unknown): GraphQLRequest {
  if (typeof body === "string") {
    try {
      return JSON.parse(body) as GraphQLRequest;
    } catch {
      return {};
    }
  }
  return (body && typeof body === "object" ? body : {}) as GraphQLRequest;
}

/**
 * A StashDB image, served through Ether rather than linked (decided 2026-11-20): the phone
 * never contacts StashDB, and images keep working while StashDB is unreachable from it.
 */
async function image(host: Host, imageId: string | undefined): Promise<Response> {
  if (!imageId || !isStashDbId(imageId)) return notFound("image");
  const id = imageId.toLowerCase();
  let cached = await cachedImage(host, id);
  if (!cached) {
    // `fetch` rather than `fetchToCache`, which reports no media type.
    let response;
    try {
      response = await host.http.fetch({ url: `https://stashdb.org/images/${id}`, timeoutMs: IMAGE_TIMEOUT_MS });
    } catch {
      return notNow();
    }
    if (response.status !== 200) return notFound("image");
    const data = response.bodyBase64 ? { bodyBase64: response.bodyBase64 } : { body: response.body };
    if (!host.cache) return notFound("image");
    const ref = blobRef(await host.cache.put(LIBRARY_KEY, `image-${id}`, data));
    if (!ref) return notFound("image");
    const type = Object.entries(response.headers ?? {}).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "image/jpeg";
    cached = [ref, String(type)];
    await rememberImage(host, id, cached);
  }
  return blobReply(cached);
}

/**
 * A Studio logo StashDB has only as SVG, as the PNG Ether converts it to (ether#630): converted on
 * first view, then served from the blob cache. A logo Ether cannot convert is a 404, so the app
 * shows no image; StashDB slow or unreachable is a 504 the app may ask again.
 */
async function logo(host: Host, imageId: string | undefined): Promise<Response> {
  if (!imageId || !isStashDbId(imageId)) return notFound("image");
  const png = await svgLogo(host, imageId.toLowerCase());
  if (png === "none") return notFound("image");
  return png ? blobReply(png) : notNow();
}

function queryValue(query: Record<string, string | string[]> | undefined, key: string): string | undefined {
  const v = query?.[key];
  return Array.isArray(v) ? v[0] : v;
}

/**
 * StashFlow's network warm-up of the Scene after the one playing (`StreamPrewarmer`, up to 1.47; 1.48
 * opens it in a player instead, see `NOT_AVAILABLE_STREAM` in `stash-scene.ts`): Dart's
 * own HTTP client asks for the first 2 MiB and gives up after 5 seconds. Its player asks with
 * another client. Given a Play, the warm-up started Ether's search for a Scene not ready yet and
 * cancelled it, a Failed Play each time ("The app stopped waiting").
 */
function isNextSceneWarmUp(headers: Record<string, string | string[]> | undefined): boolean {
  return headerOf(headers, "range") === "bytes=0-2097151" && headerOf(headers, "user-agent").startsWith("Dart/");
}

/** StashFlow's own player (mpv, seen from 1.49.1 on 2027-01-01). Kodi and a VR player wait longer, and ask under other names. */
const isStashFlowPlayer = (headers: Record<string, string | string[]> | undefined) => headerOf(headers, "user-agent").startsWith("libmpv");

interface AdapterRequest {
  method: string;
  path: string;
  query?: Record<string, string | string[]>;
  headers?: Record<string, string | string[]>;
  body?: unknown;
}

export async function stashRoute(host: Host, request: AdapterRequest, options: GraphQLOptions = {}): Promise<Response> {
  const { method, path } = request;
  const queued = queuedMs(headerOf(request.headers, "x-ether-deadline"), Date.now());
  // `/graphql`, and the adapter's own address too: that is the Server address Ether's Connect apps
  // and setup wizard give, and StashFlow posts to an address with a path exactly as typed.
  if ((path === "/graphql" || path === "/") && method === "POST") {
    noteViewerAsking(host);
    const answerBy = viewerAnswerBy(headerOf(request.headers, "x-ether-deadline"), Date.now());
    const reply = await answer(host, parseBody(request.body), { viewer: viewerOf(request.headers), away: isAway(originHeader(request.headers)), answerBy, ...options });
    // Set-up step 5: an app reached this plugin with a token Ether accepted (`status/setup.ts`).
    // Free once recorded: no stored read or write on the requests that follow.
    await noteSetup(host, APP_SERVED);
    // Once a day, the Viewer's touches in Ether's own apps, read after the answer is built (`rolling-window/ether-touches.ts`).
    const viewer = viewerOf(request.headers);
    if (viewer) await sweepEtherState(host, viewer, answerBy);
    return graphqlReply(reply);
  }

  // One browse, timed, for the owner's measuring (`status/browse-probe.ts`). Any Viewer's token
  // reaches it: Ether names the Viewer by a number and says nothing of who the Owner is
  // (`outboundHeaders`, internal/plugins/frontendadapter/headers.go, v0.4.1), so it cannot be kept
  // to the Owner. It shows a Viewer nothing a list of theirs would not: Ether runs the browse for
  // that Viewer, inside their Rules, and the reply is ids, titles, dates and the Scene fields named.
  if (path === BROWSE_PROBE_PATH && method === "POST") {
    return { status: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify(await browseProbe(host, (parseBody(request.body) ?? {}) as Record<string, unknown>)) };
  }

  const scene = /^\/scene\/([^/]+)\/(stream|stream\.video|stream\.m3u8|screenshot)$/.exec(path);
  if (scene && (method === "GET" || method === "HEAD")) {
    // A Merged ThePornDB Scene's id plays and pictures its StashDB twin (`theporndb/merge.ts`).
    const id = await redirected(host.kv, decodeURIComponent(scene[1]!));
    // One left out for a Performer's age is here no more, though Ether may hold it still.
    if (!isSceneId(id) || (await isIdLeftOut(host, id))) return notFound("scene");
    if (scene[2] === "screenshot") {
      // Not an opening: every card of a list asks for its picture (`rolling-window/seen.ts`).
      if (isLocalSceneId(id)) return localPictureReply(host, id);
      if (queryValue(request.query, "c") !== undefined) {
        const until = pictureBy(headerOf(request.headers, "x-ether-deadline"));
        const item = await findScene(host, id).catch(() => null);
        return item ? coverReply(host, item, until) : notFound("scene");
      }
      return artReply(id) ?? image(host, queryValue(request.query, "i"));
    }
    // `stream.m3u8?resolution=<token>` is one Release chosen in StashFlow's menu (plan §5.5): its
    // ticket names that Release's source (`r-<token>`, ether#661), which Ether passes to the
    // resolver and opens alone. Without a token, automatic.
    // StashFlow's `start=` (sent to a link it takes for a live transcode) is ignored: the redirect
    // is to the whole file, which the player seeks by range.
    // A Local file chosen in the menu names its `l-` id the same way (local library ticket 11).
    // StashFlow's warm-up of the next queued Scene (`isNextSceneWarmUp`): answered at once, without a Play,
    // and a StashDB Scene not ready yet joins Prepared ahead, so it is ready when the queue gets there.
    if (scene[2] !== "stream.m3u8" && !isLocalSceneId(id) && isNextSceneWarmUp(request.headers)) {
      const item = await findScene(host, id).catch(() => null);
      if (item && (await preparesAhead(host).catch(() => false))) await queueItemsForPrewarm(host.kv, [item], Date.now(), 1);
      return { status: 200, headers: { "Content-Type": "video/mp4" }, body: "" };
    }
    noteViewerAsking(host);
    const token = scene[2] === "stream.m3u8" ? queryValue(request.query, "resolution") : undefined;
    const picked = token === undefined ? undefined : sourceOfLink(token);
    if (picked === null) return notFound("stream");
    // A Viewer's pick is remembered for their next Play; a Play with no pick plays it (`versions.ts`).
    const viewer = viewerOf(request.headers);
    if (picked && viewer) await rememberVersion(host.kv, viewer, id, picked);
    // StashFlow's player gives up after 5 s without a byte, and a Scene that is searched for first takes
    // longer: it is sent round while the search goes on (`search-wait.ts`).
    if (method === "GET" && picked === undefined && isStashFlowPlayer(request.headers) && ["", "bytes=0-"].includes(headerOf(request.headers, "range"))) {
      const item = await findScene(host, id).catch(() => null);
      const again = item && (await waitForSearch(host, item, queryValue(request.query, "wait"), queued));
      if (again) return { status: 302, headers: { Location: streamWhileSearched(id, again), "Cache-Control": "no-store" }, body: "" };
    }
    const source = picked ?? (await chosenVersion(host, viewer, id).catch(() => undefined));
    return playReply(host, id, { origin: originHeader(request.headers), source, opening: !isNextSceneWarmUp(request.headers) });
  }

  if (/^\/studio\/[^/]+\/logo$/.test(path) && (method === "GET" || method === "HEAD")) {
    return logo(host, queryValue(request.query, "i"));
  }

  // Performer portraits and Studio logos: the image id alone says what to fetch, StashDB's (`i`) or JAVStash's (`c`).
  if (/^\/(performer|studio)\/[^/]+\/image$/.test(path) && (method === "GET" || method === "HEAD")) {
    const picture = queryValue(request.query, "c")?.toLowerCase();
    if (picture !== undefined) return isStashDbId(picture) ? portraitReply(host, picture, queryValue(request.query, "own") !== undefined, pictureBy(headerOf(request.headers, "x-ether-deadline"))) : notFound("image");
    return image(host, queryValue(request.query, "i"));
  }

  return { status: 404, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ detail: `no route for ${method} ${path}` }) };
}
