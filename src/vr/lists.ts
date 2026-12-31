// The lists a VR player shows, whichever player it is, with the Scenes of each as Ether gives them to the Viewer, so their Rules are
// Ether's own. Only Scenes Ether holds are in them: a player waits a few seconds, and nobody has to have opened a Scene for Background
// work to have fetched it (`lists-task.ts`).

import { hasVrTag, markedScenes } from "../catalogue/vr.ts";
import type { Host } from "../host.ts";
import { heldScenes, type Item } from "../stash/scene-browse.ts";
import { LIST_SIZE, listsOf, MOST_LISTS, type ViewerList } from "./viewer-lists.ts";
import { noteViewer } from "./viewers.ts";

interface VrList {
  name: string;
  scenes: Item[];
}

/**
 * In all the lists together, a Scene in two of them counted twice. Ether lets a Viewer make 600 requests at once and 10 a second after,
 * and DeoVR asks for every Scene twice, 16 s apart: a library of 250 can be opened again after 25 s with none refused, one of 350 not within a minute.
 */
const MOST_TILES = 250;
/** Kept back from the answer's end to read the Scenes. */
const READ_MS = 500;
/** For the Local Scenes whose files' names say what they are, on the first day before Background work has kept a record of them. */
const MARKED_MS = 1_000;

/** A list being filled, and the place it goes on at. */
interface Filling extends VrList {
  list: ViewerList;
  count: number;
  /** Its first ids. */
  first: string[];
  at: number;
}

/** The Viewer's lists, an empty one left out. Where Rules hide much, a list ends with what was found by `answerBy`. */
export async function vrLists(host: Host, viewer: string | null, answerBy: number): Promise<VrList[]> {
  await noteViewer(host, viewer, Date.now());
  const lists: Filling[] = [];
  const marked = await markedScenes(host, Date.now() + MARKED_MS).catch(() => []);
  // Those of Studios come last, so they are the ones left out for the Viewer's saved filters.
  for (const list of await listsOf(host, viewer, { held: true, marked })) {
    if (lists.length === MOST_LISTS || (lists.length > 0 && Date.now() >= answerBy - READ_MS)) break;
    const { ids, count } = await list.ids(0, LIST_SIZE);
    if (count > 0) lists.push({ name: list.name, scenes: [], list, count, first: ids, at: 0 });
  }
  await fill(host, lists, new Set(marked), sizeOf(lists.map((l) => l.count)), answerBy);
  return lists.flatMap(({ name, scenes }) => (scenes.length > 0 ? [{ name, scenes }] : []));
}

/** The most Scenes a list may have for all to have `MOST_TILES` at most. */
function sizeOf(counts: number[]): number {
  let size = LIST_SIZE;
  while (counts.reduce((sum, n) => sum + Math.min(n, size), 0) > MOST_TILES) size--;
  return size;
}

/** Fills the lists side by side, a Scene in several read once; again for those a Rule hid some of, while there is time. */
async function fill(host: Host, lists: Filling[], marked: Set<string>, size: number, answerBy: number): Promise<void> {
  const looked = new Map<string, Item | null>();
  for (let again = false; ; again = true) {
    const short = lists.filter((l) => l.scenes.length < size && l.at < l.count);
    if (short.length === 0 || (again && Date.now() >= answerBy)) return;
    const next = again ? Math.max(size, Math.floor(MOST_TILES / short.length)) : size;
    const parts: [Filling, string[]][] = [];
    for (const l of short) {
      parts.push([l, again ? (await l.list.ids(l.at, next)).ids : l.first.slice(0, next)]);
      l.at += next;
    }
    const unread = [...new Set(parts.flatMap(([, ids]) => ids))].filter((id) => !looked.has(id));
    for (const id of unread) looked.set(id, null);
    for (const item of await heldScenes(host, unread)) if (hasVrTag(item) || marked.has(item.id)) looked.set(item.id, item);
    for (const [{ scenes }, ids] of parts) scenes.push(...ids.flatMap((id) => looked.get(id) ?? []).slice(0, size - scenes.length));
  }
}
