// Local Scenes made for a headset that no Tag says so of: their file's name has a mark that players go by (`hasPlayersMark`).

import { isLocalSceneId } from "../catalogue/scene-id.ts";
import { isVrScene } from "../catalogue/vr.ts";
import type { Host, KindItemInput } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { LocalFileStore } from "../local/store.ts";
import { heldScenes, type Item } from "../stash/scene-browse.ts";
import { hasPlayersMark } from "./projection.ts";

const nameOf = (path: string) => path.split("/").pop()!;

/** Whether a Scene is a VR Scene: by its Tags, or a Local Scene by its file's name. */
export async function isVrSceneOrMarked(host: Host, item: KindItemInput): Promise<boolean> {
  if (isVrScene(item)) return true;
  if (!isLocalSceneId(item.id)) return false;
  return (await new LocalFileStore(host.kv).forScene(item.id).catch(() => [])).some((r) => hasPlayersMark(nameOf(r.path)));
}

const REMEMBERED_MS = 5 * 60_000;
const markedOf = instanceMemory(() => ({ until: 0, ids: [] as string[] }));

/** The Local Scenes marked so, as a player asks for its library again and again. */
async function markedScenes(host: Host): Promise<string[]> {
  const known = markedOf(host);
  if (known.until < Date.now()) {
    const paths = await new LocalFileStore(host.kv).pathsOfLocalScenes();
    known.ids = [...paths].filter(([, of]) => of.some((path) => hasPlayersMark(nameOf(path)))).map(([id]) => id);
    known.until = Date.now() + REMEMBERED_MS;
  }
  return known.ids;
}

interface VrList {
  name: string;
  scenes: Item[];
}
const READY = "Ready to play";
const LIST_SIZE = 50;
/** Read for one library; more in one house have most likely been given Tags. */
const MOST_READ = 256;

/** The lists with these Scenes in Ready to play, by date as the others: the lists are chosen by Tag from the Scene index, which knows no file's name. */
export async function withMarked(host: Host, lists: VrList[]): Promise<VrList[]> {
  const ids = (await markedScenes(host)).slice(0, MOST_READ);
  if (ids.length === 0) return lists;
  const ready = lists.find(({ name }) => name === READY)?.scenes ?? [];
  const there = new Set(ready.map(({ id }) => id));
  const marked = (await heldScenes(host, ids.filter((id) => !there.has(id)))).filter((item) => item.fields?.availability === "yes");
  const scenes = [...ready, ...marked].sort((a, b) => (b.released ?? 0) - (a.released ?? 0)).slice(0, LIST_SIZE);
  return scenes.length > 0 ? [{ name: READY, scenes }, ...lists.filter(({ name }) => name !== READY)] : lists;
}
