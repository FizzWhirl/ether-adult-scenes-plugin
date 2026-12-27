// The lists a VR player shows, whichever player it is: which Scenes, under which name, in which order.
// A Scene in one is as Ether gives it to the Viewer, so their Rules are Ether's own.

import { isVrScene, VR_TAGS } from "../catalogue/vr.ts";
import type { Host } from "../host.ts";
import { HELD_ONLY } from "../index/marks.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { askOfRows, rowsAsked } from "../stash/rows-listed.ts";
import { heldScenes, type Item } from "../stash/scene-browse.ts";
import { etherStateOf, ViewerState } from "../stash/viewer-state.ts";

interface VrList {
  name: string;
  scenes: Item[];
}

const LIST_SIZE = 50;
/** Scenes read at once after the first, where Rules hide some of those: Ether's most in one browse. */
const MORE_AT_ONCE = 256;

/** The Viewer's lists, an empty one left out. Where Rules hide much, a list ends with what was found by `answerBy`. */
export async function vrLists(host: Host, viewer: string | null, answerBy: number): Promise<VrList[]> {
  const lists = [{ name: "Ready to play", scenes: await readyToPlay(host, viewer, answerBy) }];
  return lists.filter(({ scenes }) => scenes.length > 0);
}

/** The newest VR Scenes that are Available or have a Local file, which the index marks as Available too. */
async function readyToPlay(host: Host, viewer: string | null, answerBy: number): Promise<Item[]> {
  const view = await sceneIndex(host).at();
  const touched = async () => (viewer ? Object.keys(await new ViewerState(host.kv, viewer, etherStateOf(host)).history()) : []);
  const ask = { query: { facets: { tags: [...VR_TAGS], ...HELD_ONLY, availability: ["yes"] }, sort: "released:desc" }, ...askOfRows(await rowsAsked(host, view, touched)) };
  const found: Item[] = [];
  for (let offset = 0, limit = LIST_SIZE; ; offset += limit, limit = MORE_AT_ONCE) {
    const { ids, count } = await view.page({ ...ask, offset, limit });
    found.push(...(await heldScenes(host, ids)).filter(isVrScene));
    if (found.length >= LIST_SIZE || offset + limit >= count || Date.now() >= answerBy) return found.slice(0, LIST_SIZE);
  }
}
