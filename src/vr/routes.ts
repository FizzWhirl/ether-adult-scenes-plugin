// The requests of a VR player (docs/vr-players/spec.md). Ether lets one in only from the home network, as the Viewer the Owner
// picked (`auth: "none_lan"`, ADR-0011).
//
// The Owner's name and password for them, when set, are asked for in one place (`lock.ts`), before anything is looked up: a request is refused
// unless it is let in there. What a player posts goes no further than that.

import type { Host } from "../host.ts";
import { json, notFound, text, type Response } from "../http.ts";
import { count } from "../numbers.ts";
import { instanceMemory } from "../instance-memory.ts";
import { localPictureReply } from "../local/picture-reply.ts";
import { isIdLeftOut } from "../catalogue/index-held.ts";
import { isLocalSceneId } from "../catalogue/scene-id.ts";
import { coverOf } from "../javstash/cover.ts";
import { coverReply, pictureBy } from "../javstash/covers.ts";
import { artReply } from "../stash/stash-scene.ts";
import { viewerWords } from "../plain-failure.ts";
import { headerOf } from "../request-headers.ts";
import { isAway, originHeader } from "../playback/away.ts";
import { playReply } from "../playback/play-reply.ts";
import { isVersionId, vrSource } from "../playback/vr-play.ts";
import type { Item } from "../stash/scene-browse.ts";
import { viewerOf } from "../stash/viewer-state.ts";
import { APP_SERVED, noteSetup, playAsked } from "../status/setup.ts";
import { redirected } from "../theporndb/merged.ts";
import { linksFor, madeToPublicIp } from "./address.ts";
import { noteAsked, type AskedRow } from "./asked.ts";
import { deovrLibrary, deovrNotice, deovrRefused, deovrScene, deovrSignIn } from "./deovr.ts";
import { vrLists } from "./lists.ts";
import { listsFilled } from "./lists-record.ts";
import { type Lock, vrLock } from "./lock.ts";
import { findVrScene, vrScene, vrTiles } from "./scene.ts";
import { noteViewerAsking } from "../work/viewer-asking.ts";

interface VrRequest {
  method: string;
  /** Under the adapter's mount: `/` for `/deovr` with and without a last slash. */
  path: string;
  query: Record<string, string | string[]>;
  bodyBase64?: string | undefined;
  headers?: Record<string, string | string[]>;
}

/** The library is on its way by then, for a player that gives up on it; how long DeoVR waits is not known. */
const LIBRARY_MS = 4_500;
/** Of that, kept back from the lists for the Scenes' titles, which take what the lists leave. */
const TITLES_MS = 500;
/** Ether tells no address that begins as its containers' do (`containerHost`, plugins/frontendadapter/headers.go, v0.4.2-beta.10); a name it tells. */
const NO_ADDRESS = "Type this server's name, not its 172 address";
const FETCHING = "VR Scenes are being fetched: look again in a few minutes";
const NONE = "No VR Scenes, or this Viewer's Rules hide them";

/** What a path asks for, with the Scene and the version it names. */
function askedFor(path: string): { what: AskedRow["what"]; sceneId?: string; version?: string } {
  if (path === "/") return { what: "library" };
  const [, sceneId, part, version] = /^\/scene\/([^/]+)(?:\/(play|picture)|\/play\/([^/]+))?$/.exec(path) ?? [];
  if (sceneId === undefined) return { what: "other" };
  if (version !== undefined) return { what: "file", sceneId, version };
  return { what: part === "play" ? "file" : part === "picture" ? "picture" : "scene", sceneId };
}

/** Each request is answered, and noted for Diagnostics with its answer in words. */
export async function vrRoute(host: Host, request: VrRequest): Promise<Response> {
  const at = Date.now();
  const asked = askedFor(request.path);
  let said = "";
  const note = (answer: string) => noteAsked(host, { ...asked, method: request.method, headers: request.headers, answer, at });
  try {
    const reply = await answer(host, request, asked, (words) => void (said = words));
    // Ether serves the file after this answer, and may still refuse it: nothing here can say that it played.
    if (reply.media) await note("Handed to Ether, which sends the file or refuses it");
    else await note([reply.status, reply.status < 400 ? said : reply.body].filter(Boolean).join(", "));
    return reply;
  } catch (caught) {
    await note("500, the plugin failed: its log says why");
    throw caught;
  }
}

async function answer(host: Host, request: VrRequest, { what, sceneId, version }: ReturnType<typeof askedFor>, say: (words: string) => void): Promise<Response> {
  const { method, headers } = request;
  if (madeToPublicIp(headers)) return text(403, "Only for the home network: use this server's address there");
  const refused = (shown: ReturnType<typeof deovrNotice>, status: number) => {
    const words = shown.scenes[0]!.name;
    if (what !== "library" && what !== "scene") return text(status, words);
    say(words);
    return json(200, shown);
  };
  let lock: Lock;
  try {
    const code = request.query.code;
    lock = await vrLock(host, { path: request.path, code: Array.isArray(code) ? code[0] : code, signIn: () => deovrSignIn(request.bodyBase64) }, Date.now());
  } catch (caught) {
    return refused(deovrNotice(viewerWords(host, "VR players' sign-in", caught)), 500);
  }
  if (lock.refusal) return refused(deovrRefused(lock.refusal), 401);
  if (!["GET", "HEAD", "POST"].includes(method)) return text(405, "Method not allowed");
  // Not a file's requests: a film sends them from start to end.
  if (what === "library" || what === "scene") noteViewerAsking(host);
  if (what === "library") {
    const shown = await library(host, headers, lock);
    // Set-up step 5: a VR player reached this plugin and was let in.
    await noteSetup(host, APP_SERVED);
    const scenes = shown.scenes.reduce((sum, { list }) => sum + list.length, 0);
    say(scenes > 0 ? `${count(shown.scenes.length, "list")} with ${count(scenes, "Scene")}` : `empty: ${shown.scenes[0]?.name}`);
    return json(200, shown);
  }
  if (sceneId === undefined) return notFound("page");
  if (version !== undefined && !isVersionId(version)) return notFound("version");
  // A Merged ThePornDB Scene's id is its StashDB twin's (`theporndb/merge.ts`).
  const id = await redirected(host.kv, sceneId);
  if (what === "file") {
    const item = await openedScene(host, viewerOf(headers), id);
    if (!item) return notFound("scene");
    // Set-up step 6, as for Kodi: the Play counts once Ether is handed sources for it. Free once one did.
    if (method === "GET") await playAsked(host, id);
    const source = version ?? (await vrSource(host, id, headerOf(headers, "range")));
    // Ether answers a POST for the file 405 itself (`writeHostMedia`, plugins/frontendadapter/hostmedia.go, v0.4.2-beta.10).
    return playReply(host, id, { origin: originHeader(headers), source, lookUp: async () => item });
  }
  const item = await findVrScene(host, id);
  if (!item) return notFound("scene");
  if (what === "picture") return isLocalSceneId(id) ? localPictureReply(host, id) : coverOf(item) ? coverReply(host, item, pictureBy(headerOf(headers, "x-ether-deadline"))) : (artReply(id) ?? notFound("picture"));
  const links = await linksFor(host, headers, id, lock.coded);
  return links ? json(200, deovrScene(await vrScene(host, item, links, { away: isAway(originHeader(headers)) }))) : text(503, NO_ADDRESS);
}

/** The library, or one empty list whose name says why there is none: a player shows no other words. */
async function library(host: Host, headers: VrRequest["headers"], { coded }: Lock) {
  try {
    const until = Date.now() + LIBRARY_MS;
    const lists = await vrLists(host, viewerOf(headers), until - TITLES_MS);
    if (lists.length === 0) return deovrNotice((await listsFilled(host, viewerOf(headers))) ? NONE : FETCHING);
    const links = await linksFor(host, headers, lists[0]!.scenes[0]!.id, coded);
    if (!links) return deovrNotice(NO_ADDRESS);
    const scenes = [...new Set(lists.flatMap((list) => list.scenes))];
    const tiles = await vrTiles(host, scenes, links, { away: isAway(originHeader(headers)), until });
    return deovrLibrary(lists.map(({ name, scenes }) => ({ name, scenes: scenes.flatMap(({ id }) => tiles.get(id) ?? []) })));
  } catch (caught) {
    return deovrNotice(viewerWords(host, "VR library", caught));
  }
}

const OPENED_MS = 5 * 60_000;
const openedOf = instanceMemory(() => new Map<string, { until: number; item: Item }>());

/** `findVrScene` for the file, kept a few minutes: each range asked for comes here, and Ether checks the Viewer's Rules on each itself. */
async function openedScene(host: Host, viewer: string | null, id: string): Promise<Item | null> {
  const [opened, key, now] = [openedOf(host), `${viewer} ${id}`, Date.now()];
  const known = opened.get(key);
  if (known && known.until > now) return (await isIdLeftOut(host, id)) ? null : known.item;
  const item = await findVrScene(host, id);
  if (opened.size >= 200) opened.clear();
  if (item) opened.set(key, { until: now + OPENED_MS, item });
  return item;
}
