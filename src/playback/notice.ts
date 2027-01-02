// What a Viewer is told of a Scene that has nothing to play: a search found no Release that plays, or reached no indexer. Ether's own apps
// show the resolver's words (`resolve.ts`). StashFlow shows none, its player only stops: so it is given a video that says so, and the
// Scene's page says when a Play searches again.
//
// The video is no play of the Scene, so what StashFlow saves of it is not kept (`playsNothing`, `stash/graphql.ts`). It is longer than
// any Scene, as StashFlow goes on to the next one by itself at a video's end, and would have one after another searched for with nobody watching.

import type { Host } from "../host.ts";
import type { Response } from "../http.ts";
import { isLocalSceneId } from "../catalogue/scene-id.ts";
import { localFileSources } from "../local/sources.ts";
import { span } from "../numbers.ts";
import { blobRef, LIBRARY_KEY } from "../stash/images.ts";
import { NOTICE_CLIPS } from "./notice-clips.generated.ts";
import { quietFor } from "./resolve.ts";
import { ReleaseStore, type SceneReleases } from "./store.ts";

interface Notice {
  why: keyof typeof NOTICE_CLIPS;
  /** When it was searched for, and from when on a Play searches again (ms). */
  searchedAt: number;
  until: number;
}
/** Parts of a file that begin after this are not of a clip. */
const MOST_BYTES = Math.max(...Object.values(NOTICE_CLIPS).map((clip) => clip.length));

/** What is stored of a Scene that was searched for and has nothing to play: no Release and no Local file. Null for any other. */
async function searchedInVain(host: Host, id: string): Promise<(SceneReleases & { searchedAt: number }) | null> {
  if (isLocalSceneId(id)) return null;
  const record = await new ReleaseStore(host).get(id);
  if (record?.searchedAt === undefined || record.checkedAt <= 0 || record.releases.length > 0) return null;
  return (await localFileSources(host, id)).length > 0 ? null : { ...record, searchedAt: record.searchedAt };
}

/** Whether what a player shows of the Scene can only be the video: also once a Play would search again, as it goes on for longer than that. */
export const playsNothing = async (host: Host, id: string): Promise<boolean> => (await searchedInVain(host, id)) !== null;

/** Why this Scene had nothing to play when it was last searched for, `until` a Play searches again, which may be past; null when it has something, or was never searched for. */
export async function lastFoundNothing(host: Host, id: string, now = Date.now()): Promise<Notice | null> {
  const record = await searchedInVain(host, id);
  if (!record) return null;
  const left = quietFor(record, now);
  // A failed search says nothing of the Scene once it can be made again.
  if (record.failed && left <= 0) return null;
  return { why: record.failed ? "failed" : "none", searchedAt: record.searchedAt, until: now + left };
}

/** What the Scene's page says first. */
export function noticeText({ why, searchedAt, until }: Notice, now: number): string {
  const again = until > now ? ` again in ${span(Math.ceil((until - now) / 60_000) * 60_000)}.` : " again.";
  return why === "failed" ? `Your indexers could not be searched. Play tries${again}` : `Nothing that plays was found in the last search, ${span(now - searchedAt)} ago. Play searches${again}`;
}

/** The video for a player that asks for the file, or a part of it; null when there is something to play. Never throws: Ether then answers. */
export async function noticeReply(host: Host, id: string, range: string, now = Date.now()): Promise<Response | null> {
  const from = Number(/^bytes=(\d+)-/.exec(range)?.[1] ?? 0);
  if (from > MOST_BYTES || !host.cache) return null;
  try {
    const notice = await lastFoundNothing(host, id, now);
    // One that may be searched for again is.
    if (!notice || notice.until <= now) return null;
    const ref = blobRef(await host.cache.put(LIBRARY_KEY, `notice-${notice.why}.mp4`, { bodyBase64: NOTICE_CLIPS[notice.why] }));
    return ref ? { status: 200, headers: { "Content-Type": "video/mp4", "Cache-Control": "no-store" }, body: "", blob: { libraryKey: LIBRARY_KEY, ref } } : null;
  } catch {
    return null;
  }
}
