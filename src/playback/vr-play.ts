// A Play from a VR player (docs/vr-players/spec.md, "Which Release on a PC"): which file, and that it stays the same file.
//
// **Its source has a name of its own.** Ether resolves a Scene for every app at once: what one opened, the next is given for 15
// minutes, and `resolve` is not told who asks. So the player's route names a source (`FrontendMedia.source`) that no other app
// does, and Ether keeps what it opened under that name apart from the Scene's own (`openExactPartSource`,
// internal/plugins/adapters/kindresolver.go, v0.4.2-beta.10). `resolve` answers it with one file, and no other app's Play is
// touched. The price: Ether opens a named source alone, so it does not go on to the next Release in the same request.
//
//   vr             a Play from its start: the Scene's best for a PC, or the file its Play already has
//   vr-r-<token>   further into that file, a Release; vr-l-<digits>, a Local file
//
// **One file for the whole Play.** Ether opens the file anew for each range, and asks `resolve` again when 15 minutes have passed.
// Its ETag names the Release, but a player that sends no `If-Range` would be given another file's bytes. So the file is noted
// when it is first handed over and handed over again until 6 hours have passed without a Play, whatever is found meanwhile. The
// Release is noted whole: the prepare job's last answer may leave out the one it handed over first.
//
// **A file that did not open.** Ether asks for `vr` again within its 15 minutes only when the file it was given failed to open.
// Then the next is handed over, and that one is noted. An Ether restarted in those minutes has forgotten its answer and asks too,
// so a Play begun again just after gets the next file as well; one that goes on names its file, and keeps it.

import type { Host } from "../host.ts";
import { isFromStart } from "../request-headers.ts";
import { readJSON } from "../storage.ts";
import { waitsForDownload } from "./readiness.ts";
import type { Candidate } from "./search.ts";

/** The source of a Play from its start. */
const VR_PLAY = "vr";
/** The source of the rest of a file, by the file's own source id. */
const restOf = (file: string) => `${VR_PLAY}-${file}`;
/** The file whose rest a source names; null for a Play from its start. */
export const fileOfRest = (source: string): string | null => (source === VR_PLAY ? null : source.slice(VR_PLAY.length + 1));

/** Whether a source id is a version's: a Release's (`choice.ts`) or a Local file's (`local/sources.ts`). */
export const isVersionId = (id: string): boolean => /^[rl]-[0-9a-f]{6}$/.test(id);
export const isVrSource = (source: unknown): source is string => typeof source === "string" && (source === VR_PLAY || (source.startsWith(`${VR_PLAY}-`) && isVersionId(source.slice(VR_PLAY.length + 1))));

/** A Play's file, as noted. */
export interface VrPlay {
  /** The file's source id. */
  file: string;
  /** The Release it is; absent for a Local file. */
  release?: Candidate;
  /** When it was handed over for a Play from the start (ms). */
  startedAt: number;
  /** When Ether last asked for it, to the hour. */
  at: number;
  /** Files that did not open in this Play. */
  failed?: string[];
}

const KEY = "vr/plays";
const KEPT_MS = 6 * 60 * 60_000;
/** Ether asks four times an hour for a file that plays; this is how often that is written down. */
const AGAIN_MS = 60 * 60_000;
/** Some 500 bytes each; more Scenes than a household plays in 6 hours. */
const MOST = 50;
/** Two requests of one press can both reach `resolve`: this soon, no open has failed and been tried again. */
const ONE_PRESS_MS = 1000;

/** The Play each Scene has had from a VR player in the last 6 hours. */
export const vrPlays = async (host: Host, now: number): Promise<Record<string, VrPlay>> =>
  Object.fromEntries(Object.entries((await readJSON<Record<string, VrPlay>>(host.kv, KEY, (v) => typeof v === "object" && !Array.isArray(v))) ?? {}).filter(([, p]) => now - p.at < KEPT_MS));

export const vrPlayOf = async (host: Host, sceneId: string, now: number): Promise<VrPlay | undefined> => (await vrPlays(host, now))[sceneId];

/** Note the Play's file; null forgets it. Two noted in the same moment can lose one: that Play's file is then chosen again when Ether next asks. */
export async function noteVrPlay(host: Host, sceneId: string, play: VrPlay | null, now: number): Promise<void> {
  const { [sceneId]: _was, ...others } = await vrPlays(host, now);
  const all = Object.entries({ ...others, ...(play ? { [sceneId]: play } : {}) }).sort(([, a], [, b]) => b.at - a.at);
  await Promise.resolve(host.kv.put(KEY, JSON.stringify(Object.fromEntries(all.slice(0, MOST))))).catch(() => undefined);
}

/** Ether asked for the rest of the Play's file: it is kept for longer. */
export async function stillPlaying(host: Host, sceneId: string, play: VrPlay, now: number): Promise<void> {
  if (now - play.at >= AGAIN_MS) await noteVrPlay(host, sceneId, { ...play, at: now }, now);
}

/** Whether Ether asking again for a Play from the start means that the file did not open. A torrent Ether may download may only be on its way. */
export const didNotOpen = (play: VrPlay, now: number, etherKeepsMs: number): boolean =>
  now - play.startedAt >= ONE_PRESS_MS && now - play.startedAt < etherKeepsMs && !(play.release && waitsForDownload(play.release));

/** The source a VR player's request for a Scene's file names, by the `Range` it asks for. Reads one key and writes nothing. */
export async function vrSource(host: Host, sceneId: string, range: string | undefined, now = Date.now()): Promise<string> {
  if (isFromStart(range)) return VR_PLAY;
  const play = await vrPlayOf(host, sceneId, now);
  return play ? restOf(play.file) : VR_PLAY;
}
