// Finding the length of a Scene no Catalogue source gives one, in its prepare job, and writing it on the Scene.
// Which copies agree, and when they say nothing, is `agreed-length.ts`.
//
// - **Usenet Releases** have their running time read with their check (`checkForScene`).
// - **Torrents** are probed (`readTorrents`) once those checks settled nothing: only one that plays now (Ether starts
//   none a debrid service does not hold), `MOST_READ` a job, and none when no second copy is there to agree with.
//   The Play that waits was handed its Releases before, and has `PLAY_OPENS_MS` to open one first: a debrid service
//   answers so many requests at a time.
// - **Written on the Scene** (`keepLength`) as the job ends: its item, and its row of the Scene index, which the
//   length sort and filter go by. A later sync writes it too (`catalogue/agreed-lengths.ts`).

import { noteAgreedLength } from "../catalogue/agreed-lengths.ts";
import { SCENE_TYPE_FIELD } from "../catalogue/item.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { writeLength } from "../catalogue/write-scenes.ts";
import type { Host, KindItemInput } from "../host.ts";
import { indexAgain } from "../lookups/by-id.ts";
import { agreedLength } from "./agreed-length.ts";
import { maySlowStep, tookSlowStep, type CallClock } from "./call-clock.ts";
import { fitsScene, lengthKey, probeOf, withProbe } from "./length-check.ts";
import type { CheckState } from "./prepare.ts";
import { PutAside } from "./put-aside.ts";
import { playsNow } from "./readiness.ts";
import { debridTorrent, sameFile, sceneSeconds, type Candidate } from "./search.ts";
import type { SceneReleases } from "./store.ts";
import { applyVerdict, WRONG_LENGTH, type VerdictContext, type VerdictRecord } from "./verdict.ts";

/** Torrents read in one job, at most: each may be 10 s, and is opened at the debrid service. */
const MOST_READ = 3;
/** From the torrents' being there to read to the first read, in a Play's job. */
const PLAY_OPENS_MS = 30_000;
/** What the job's end waits for the Scene's source. */
const FETCH_MS = 10_000;

/** Writes a change to the Scene's stored record; answers what it puts aside now. */
export type WriteRecord = (change: (record: SceneReleases) => Promise<SceneReleases>) => Promise<PutAside>;

/** `record` with this length, and the copies read that do not fit it put aside (`applyVerdict`). */
async function heldTo<R extends VerdictRecord>(host: Host, record: R, agreedSec: number, context: VerdictContext): Promise<{ record: R & { agreedSec: number }; wrongLength: number }> {
  let out = record;
  const misfits = record.releases.filter((c) => c.probe?.seconds !== undefined && !fitsScene(c.probe.seconds, agreedSec));
  for (const c of misfits) out = (await applyVerdict(host, out, c, WRONG_LENGTH, context)).record;
  return { record: { ...out, agreedSec }, wrongLength: misfits.length };
}

/** Once the copies read agree on a length, holds them and all still to come to it, in the stored record and the job's list. Whether they do. */
export async function settleLength(host: Host, state: CheckState, write: WriteRecord, context: VerdictContext): Promise<boolean> {
  const agreed = agreedLength(state.releases);
  if (agreed === undefined) return false;
  const putAside = await write((record) => heldTo(host, record, agreed, context).then((held) => held.record));
  const { record, wrongLength } = await heldTo(host, { releases: state.releases, putAside }, agreed, context);
  const gone = (record.putAside ?? PutAside.none).at(context.now);
  state.releases = record.releases.filter((c) => !gone.has(c));
  state.leftOut.wrongLength += wrongLength;
  state.agreedSec = agreed;
  return true;
}

/** Reads torrents' running times until the copies agree on a length. Answers in how long (ms) to call again for the rest, or null when it is done. `playing`: a Play waits for the job. */
export async function readTorrents(host: Host, state: CheckState, budget: CallClock, write: WriteRecord, context: VerdictContext, playing: boolean): Promise<number | null> {
  if (!host.media?.probe) return null;
  for (;;) {
    const tried = state.torrentsRead ?? [];
    const mayRead = (c: Candidate) => tried.length < MOST_READ && playsNow(c) && debridTorrent(c) && !tried.includes(lengthKey(c));
    const next = state.releases.find(mayRead);
    const others = state.releases.filter((c) => c !== next && (c.probe?.seconds !== undefined || mayRead(c)));
    if (!next || others.length === 0) return null;
    if (playing) state.readFrom ??= context.now + PLAY_OPENS_MS;
    if (state.readFrom !== undefined && context.now < state.readFrom) return state.readFrom - context.now;
    if (!maySlowStep(budget)) return 0;
    tookSlowStep(budget);
    const read = await probeOf(host, next);
    state.torrentsRead = [...tried, lengthKey(next)];
    if (!read) continue;
    const withTime = <C extends Candidate>(c: C): C => (sameFile(c, next) ? withProbe(c, { ...read.facts, seconds: read.seconds! }) : c);
    await write(async (record) => ({ ...record, releases: record.releases.map(withTime) }));
    state.releases = state.releases.map(withTime);
    if (await settleLength(host, state, write, context)) return null;
  }
}

/**
 * Writes this length on a Scene its source gives none. Its row in the Scene index is made of the source's answer, so the
 * Scene is read there once more; when that fails, the row has the length once its source is next read. Never throws: the Scene
 * plays all the same.
 */
export async function keepLength(host: Host, item: KindItemInput, seconds: number): Promise<void> {
  if (sceneSeconds(item) !== undefined) return;
  try {
    await noteAgreedLength(host.kv, item.id, seconds);
    // A Local Scene's row is its item, and GraphQL does not say which of ThePornDB's are movies or JAV titles.
    if ((await writeLength(host, item.id, seconds)) && sourceOfId(item.id) !== "local" && !item.fields?.[SCENE_TYPE_FIELD]) await indexAgain(host, item.id, Date.now() + FETCH_MS);
  } catch (caught) {
    host.log?.(`The length found for the Scene ${item.id} was not kept: ${caught instanceof Error ? caught.message : String(caught)}`);
  }
}
