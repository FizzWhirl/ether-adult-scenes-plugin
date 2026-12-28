// A Scene's files as a VR player is offered them, and which of them its Play opens (`vr-play.ts`): for the resolver and for what the
// player shows beforehand, so that the two agree.

import type { Host, KindItemInput } from "../host.ts";
import { LOCAL_FILE_FIELD } from "../local/file-marks.ts";
import { type LocalSource, sourcesOfFiles } from "../local/sources.ts";
import { type LocalFileRecord, LocalFileStore } from "../local/store.ts";
import { ownerAwayCap } from "./away.ts";
import { sourceIdOf } from "./choice.ts";
import { type FileFacts, localFacts, pcFirst, releaseFacts } from "./pc-order.ts";
import { inTiers, triedAtPlay, waitsForDownload } from "./readiness.ts";
import type { Candidate } from "./search.ts";
import { nothingFoundFor, notPutAside, ReleaseStore, type SceneReleases } from "./store.ts";
import { type VrPlay, vrPlays } from "./vr-play.ts";

/** A Release or a Local file. */
export interface VrFile {
  /** Its source id: `r-<token>` or `l-<digits>`. */
  id: string;
  facts: FileFacts;
  release?: Candidate;
  local?: LocalSource;
}

const ofRelease = (release: Candidate): VrFile => ({ id: sourceIdOf(release), facts: releaseFacts(release), release });

/** A Scene's files in the order a VR player's Play tries them: Local files, then Play's tiers, and in each what a PC decodes first. */
export function vrOrder(local: LocalSource[], record: SceneReleases | null | undefined, now: number, cap: number): VrFile[] {
  // The tiers and the cap keep the order they are given in.
  // A torrent to try gives way to a Local file as to any Release known to play (`inTiers`).
  const offered = record ? notPutAside(record, now).filter((c) => local.length === 0 || !triedAtPlay(c)) : [];
  const releases = inTiers(pcFirst(offered, releaseFacts), cap);
  return [...pcFirst(local, localFacts).map((l) => ({ id: l.id, facts: localFacts(l), local: l })), ...releases.map(({ release }) => ofRelease(release))];
}

/** The file its Play has, among those stored or as it was noted; undefined when that is a Local file no longer there. */
export const fileOfPlay = (play: VrPlay, files: VrFile[]): VrFile | undefined => files.find((f) => f.id === play.file) ?? (play.release ? ofRelease(play.release) : undefined);

/** `fileOfPlay` for a Play that starts again: not a Release put aside since, nor a torrent waiting to be downloaded, which gives way to whatever was found since. */
export function fileToStart(play: VrPlay | undefined, files: VrFile[], record: SceneReleases | null | undefined, now: number): VrFile | undefined {
  const file = play && !(play.release && record?.putAside?.has(play.release, now)) ? fileOfPlay(play, files) : undefined;
  return file && waitsForAService(file) ? undefined : file;
}

export const waitsForAService = (file: VrFile): boolean => file.release !== undefined && waitsForDownload(file.release);

/** What is stored of a Scene, for a VR player. */
export interface VrStored {
  /** First the one its Play opens. */
  files: VrFile[];
  /** A press would be told that nothing was found, without a search. */
  nothingFound: boolean;
  /** Whether all of it was read. */
  read: boolean;
}

/**
 * What is stored of each Scene. `away`: the player asked from away from home. What cannot be read, or is not by `until`, is left out:
 * with every storage key full, 500 Scenes' records take some 2.5 s (a test Ether, 2026-12-27).
 */
export async function vrStoredOf(host: Host, items: KindItemInput[], { away, until = Infinity, now = Date.now() }: { away: boolean; until?: number; now?: number }): Promise<Map<string, VrStored>> {
  const plays = await vrPlays(host, now).catch((): Record<string, VrPlay> => ({}));
  const cap = away ? await ownerAwayCap(host) : 0;
  const withFile = new Set(items.flatMap((i) => (i.fields?.[LOCAL_FILE_FIELD] === "yes" ? [i.id] : [])));
  const locals = await new LocalFileStore(host.kv).forScenes([...withFile], until).catch(() => new Map<string, LocalFileRecord[]>());
  const records = await new ReleaseStore(host).getMany(items.map(({ id }) => id), until);
  const out = new Map<string, VrStored>();
  for (const { id } of items) {
    const record = records.get(id);
    const files = vrOrder(sourcesOfFiles(locals.get(id) ?? []), record, now, cap);
    const first = fileToStart(plays[id], files, record, now);
    out.set(id, { files: first ? [first, ...files.filter((f) => f.id !== first.id)] : files, nothingFound: files.length === 0 && !!record && nothingFoundFor(record, now) > 0, read: records.has(id) && (locals.has(id) || !withFile.has(id)) });
  }
  return out;
}
