// The requests of a VR player (docs/vr-players/spec.md). Ether lets one in only from the home network, as the Viewer the Owner
// picked (`auth: "none_lan"`, ADR-0011).
//
// A player posts a name and password where it was given them. What it posts is not taken here, so nothing can read or log it.

import type { Host } from "../host.ts";
import { json, notFound, text, type Response } from "../http.ts";
import { instanceMemory } from "../instance-memory.ts";
import { localPictureReply } from "../local/picture-reply.ts";
import { isLocalSceneId } from "../catalogue/scene-id.ts";
import { viewerWords } from "../plain-failure.ts";
import { originHeader } from "../playback/away.ts";
import { playReply } from "../playback/play-reply.ts";
import type { Item } from "../stash/scene-browse.ts";
import { viewerOf } from "../stash/viewer-state.ts";
import { redirected } from "../theporndb/merged.ts";
import { linksFor, madeToPublicIp } from "./address.ts";
import { deovrLibrary, deovrNotice, deovrScene } from "./deovr.ts";
import { vrLists } from "./lists.ts";
import { findVrScene, vrScene, vrTiles } from "./scene.ts";

interface VrRequest {
  method: string;
  /** Under the adapter's mount: `/` for `/deovr` with and without a last slash. */
  path: string;
  headers?: Record<string, string | string[]>;
}

/** The library is on its way by then, for a player that gives up on it; how long DeoVR waits is not known. */
const LIBRARY_MS = 4_000;
const NO_ADDRESS = "Set DeoVR's address in Ether";
const NOTHING_READY = "No VR Scene is ready to play yet";

export async function vrRoute(host: Host, { method, path, headers }: VrRequest): Promise<Response> {
  if (madeToPublicIp(headers)) return text(403, "Only for the home network: use this server's address there");
  if (!["GET", "HEAD", "POST"].includes(method)) return text(405, "Method not allowed");
  if (path === "/") return json(200, await library(host, headers));

  const asked = /^\/scene\/([^/]+)(?:\/(play|picture))?$/.exec(path);
  if (!asked) return notFound("page");
  // A Merged ThePornDB Scene's id is its StashDB twin's (`theporndb/merge.ts`).
  const id = await redirected(host.kv, asked[1]!);
  if (asked[2] === "play") {
    const item = await openedScene(host, viewerOf(headers), id);
    // Ether answers a POST for the file 405 itself (`writeHostMedia`, plugins/frontendadapter/hostmedia.go, v0.4.2-beta.10).
    return item ? playReply(host, id, { origin: originHeader(headers), lookUp: async () => item }) : notFound("scene");
  }
  const item = await findVrScene(host, id);
  if (!item) return notFound("scene");
  if (asked[2] === "picture") return isLocalSceneId(id) ? localPictureReply(host, id) : notFound("picture");
  const links = await linksFor(host, headers, id);
  return links ? json(200, deovrScene(await vrScene(host, item, links))) : text(503, NO_ADDRESS);
}

/** The library, or one empty list whose name says why there is none: DeoVR shows no other words. */
async function library(host: Host, headers: VrRequest["headers"]) {
  try {
    const lists = await vrLists(host, viewerOf(headers), Date.now() + LIBRARY_MS);
    if (lists.length === 0) return deovrNotice(NOTHING_READY);
    const links = await linksFor(host, headers, lists[0]!.scenes[0]!.id);
    return links ? deovrLibrary(lists.map(({ name, scenes }) => ({ name, scenes: vrTiles(scenes, links) }))) : deovrNotice(NO_ADDRESS);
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
  if (known && known.until > now) return known.item;
  const item = await findVrScene(host, id);
  if (opened.size >= 200) opened.clear();
  if (item) opened.set(key, { until: now + OPENED_MS, item });
  return item;
}
