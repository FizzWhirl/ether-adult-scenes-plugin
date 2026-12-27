// Local Scenes made for a headset that no Tag says so of: their file's name has a mark that players go by (`hasPlayersMark`).

import { isLocalSceneId } from "../catalogue/scene-id.ts";
import { isVrScene } from "../catalogue/vr.ts";
import type { Host, KindItemInput } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { LocalFileStore } from "../local/store.ts";
import { hasPlayersMark } from "./projection.ts";

const nameOf = (path: string) => path.split("/").pop()!;

/** Whether a Scene is a VR Scene: by its Tags, or a Local Scene by its file's name. */
export async function isVrSceneOrMarked(host: Host, item: KindItemInput): Promise<boolean> {
  if (isVrScene(item)) return true;
  if (!isLocalSceneId(item.id)) return false;
  return (await new LocalFileStore(host.kv).forScene(item.id).catch(() => [])).some((r) => hasPlayersMark(nameOf(r.path)));
}

const REMEMBERED_MS = 60_000;
const markedOf = instanceMemory(() => ({ until: 0, ids: [] as string[] }));

/** More in one house have most likely been given Tags, and every list asks for these by id. */
const MOST_MARKED = 256;

/** The Local Scenes marked so, for the lists: the Scene index knows Tags and no file's name. Kept, as a player asks for its library again and again. */
export async function markedScenes(host: Host): Promise<string[]> {
  const known = markedOf(host);
  if (known.until < Date.now()) {
    const paths = await new LocalFileStore(host.kv).pathsOfLocalScenes();
    known.ids = [...paths].filter(([, of]) => of.some((path) => hasPlayersMark(nameOf(path)))).map(([id]) => id).slice(0, MOST_MARKED);
    known.until = Date.now() + REMEMBERED_MS;
  }
  return known.ids;
}
