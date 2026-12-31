// A stash-box's walk into the Scene index, a page at a time: every Scene of it, newest released first, as much of each
// as its row is made of. StashDB's (`index-task.ts`) and JAVStash's (`javstash/index-task.ts`) both go through their
// Scenes by it; each keeps how far it is, and puts what it read in the index, in its own way.
//
// **No page is missed as the list moves under the walk.** A stash-box pages by offset. A Scene added or dated
// anew moves the others down: some are read twice. One deleted, or dated older, moves them up, and the
// next page would begin past a Scene never read. So each page begins a little before the end of the
// one before (`overlapping`; it takes a page number, so by the page's size) and must hold one of that
// page's last Scenes; one that does not, after a long pause, begins the walk again, once.

import type { RowScene, StashDB } from "../stashdb/client.ts";
import { rowsStep, startWalk, type WalkCursor } from "../stashdb/sync.ts";

/** How far a stash-box's walk is. */
export interface BoxWalk {
  /**
   * Everything the source changed before this (ISO) is in the index once the walk's pages are: the
   * walk's start, then the start of each run that read its changes from then on.
   */
  since: string;
  /** The next page; null once every page is in. */
  cursor: WalkCursor | null;
  /** The last ids of the page before, looked for in the next. */
  tail: string[];
  /** Scenes read so far, and the source's count of them. */
  walked: number;
  total: number | null;
  /** It began again once, as the page after a pause did not follow the one before: not again. */
  again?: true;
}

/** A page's last Scenes, one of which the next must hold: more than one, as one may be deleted meanwhile. */
const TAIL = 5;

/** The same place, by a page size that begins a twentieth of a page or more before it: of the sizes near the asked one, that which brings most Scenes past it. */
function overlapping(cursor: WalkCursor): WalkCursor {
  if (cursor.offset === 0) return cursor;
  const size = cursor.pageSize;
  const least = Math.max(1, Math.ceil(size / 20));
  let best = { pageSize: size, past: 0 };
  for (let pageSize = size; pageSize > size * 0.8; pageSize--) {
    const over = cursor.offset % pageSize;
    if (over >= least && pageSize - over > best.past) best = { pageSize, past: pageSize - over };
  }
  return { ...cursor, pageSize: best.pageSize };
}

const fromTheTop = (size: Pick<WalkCursor, "pageSize" | "fullSize">): WalkCursor => ({ ...startWalk("scenes", null), ...size, byDate: true });

/** A walk not begun: what the source changes from `now` on is brought in once its last page is in. */
export const walkFrom = (now: number, pageSize: number): BoxWalk => ({ since: new Date(now).toISOString(), cursor: fromTheTop({ pageSize }), tail: [], walked: 0, total: null });

interface WalkedPage<W extends BoxWalk> {
  walk: W;
  scenes: RowScene[];
  /** The list moved while the walk stood still: it begins again, and these are no Scenes to keep. */
  moved?: true;
  /** The page did not arrive in time: the source has said nothing. */
  late?: true;
}

/** The next page of a walk that has one, and the walk after it. */
export async function nextPage<W extends BoxWalk>(db: StashDB, walk: W): Promise<WalkedPage<W>> {
  const cursor = walk.cursor!;
  const asked = overlapping(cursor);
  const step = await rowsStep(db, asked);
  const scenes = step.changes;
  // The size to ask for is the walk's own, unless this page changed it (`pageStep`).
  const { fullSize, ...at } = cursor;
  const changed = step.next !== null && step.next.pageSize !== asked.pageSize ? step.next : null;
  const full = changed && changed.fullSize === undefined ? undefined : (fullSize ?? (changed ? cursor.pageSize : undefined));
  const size = { pageSize: changed?.pageSize ?? cursor.pageSize, ...(full !== undefined ? { fullSize: full } : {}) };
  if (step.total === null) return { walk: { ...walk, cursor: { ...at, ...size } }, scenes: [], ...(step.late ? { late: true } : {}) };
  if (walk.tail.length > 0 && !walk.again && !scenes.some((s) => walk.tail.includes(s.id))) return { walk: { ...walk, cursor: fromTheTop(size), tail: [], walked: 0, again: true }, scenes: [], moved: true };
  return {
    walk: {
      ...walk,
      cursor: step.next && { ...at, offset: step.next.offset, ...size },
      tail: scenes.slice(-TAIL).map((s) => s.id),
      walked: step.next ? step.next.offset : step.total,
      total: step.total,
    },
    scenes,
  };
}
