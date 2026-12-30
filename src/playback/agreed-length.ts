// The length of a Scene no Catalogue source gives one, from the copies found of it (Owner, 2026-12-30).
//
// More than a quarter of the ThePornDB Scenes on live had no length (1,817 of 6,567). They are searched for and Matched as
// any other, but nothing held a file to them: a trailer, or another Scene of the same Pack, played.
// The prepare job reads the running times of Usenet Releases and torrents (`scene-length.ts`), so when two
// different copies run as long as each other, wherever they are from, that is the Scene's length (`agreedLength`).
// It is kept on the Scene's record (`agreedSec`) and on the Scene itself, and used wherever the Scene's own would
// be (`lengthFor`): copies already read that do not fit are put aside, later checks hold theirs to it, and so does
// Ether at Play. A length a Catalogue source gives later goes first.
//
// It says nothing, and the Scene plays as before, when:
// - only one copy was read. One file posted twice (the same size to the byte) is one copy;
// - as many copies agree on another length: either may be the Scene;
// - the copies are shorter than `SHORTEST_AGREED_SEC`: a trailer posted in two sizes agrees with itself.

import type { KindItemInput } from "../host.ts";
import { releaseKey, sceneSeconds, type Candidate } from "./search.ts";
import type { SceneReleases } from "./store.ts";

/** Copies shorter than this agree on nothing: trailers are, and 1.5% of the Scenes with a length (179 of 11,684 on live, 2026-12-30). */
const SHORTEST_AGREED_SEC = 5 * 60;

/** Two copies' running times this near are one video's: Ether's own allowance at Play for a Scene this long (`lengthTolerance`), without its 30 s. */
const APART = 0.02;

/** The Scene's length: its own, else the one its copies agree on; undefined when neither is known. */
export const lengthFor = (item: KindItemInput | undefined, record: Pick<SceneReleases, "agreedSec"> | null | undefined): number | undefined => sceneSeconds(item) ?? record?.agreedSec;

/** The running time most of the copies read agree on, two different ones at least (above); undefined when they settle nothing. */
export function agreedLength(releases: readonly Candidate[]): number | undefined {
  // One copy a Release, and one a file size.
  const copies = new Map<number, { key: string; seconds: number }>();
  for (const c of releases) {
    const { seconds, sizeBytes } = c.probe ?? {};
    const key = releaseKey(c);
    if (seconds === undefined || sizeBytes === undefined || [...copies.values()].some((o) => o.key === key)) continue;
    if (!copies.has(sizeBytes)) copies.set(sizeBytes, { key, seconds });
  }
  const read = [...copies.values()].map((c) => c.seconds).sort((a, b) => a - b);
  // Each run of neighbours no further apart, first to last, than one video's copies are.
  const groups = read.map((from, i) => read.slice(i).filter((s) => s - from <= from * APART));
  const most = Math.max(0, ...groups.map((g) => g.length));
  if (most < 2) return undefined;
  const largest = groups.filter((g) => g.length === most);
  const middles = largest.map((g) => g[Math.floor(g.length / 2)]!);
  // Runs that overlap are the same copies seen from two ends; any further apart are two videos.
  if (middles.at(-1)! - middles[0]! > middles[0]! * APART) return undefined;
  const length = Math.round(middles[Math.floor(middles.length / 2)]!);
  return length < SHORTEST_AGREED_SEC ? undefined : length;
}
