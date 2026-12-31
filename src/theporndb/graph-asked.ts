// Some of ThePornDB's Scenes asked for by a task, whole, in one request (`scenes-by-id.ts`). ThePornDB may
// fail on one of them every time, and then on the request: it is asked again for half as many, down to one,
// and that one is left out (`left-out.ts`) while the others go on; `index-changes.ts` asks for it again a day later.

import { thePornDbId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import type { TaskStep } from "../work/task.ts";
import { PER_PAGE, ThePornDBError, type ThePornDB } from "./client.ts";
import { keptThePornDBItem } from "./keep.ts";
import { leaveOut, titleAndDay } from "./left-out.ts";
import { graphScenes, type ScenesById } from "./scenes-by-id.ts";

/** What ThePornDB answered; or to ask for so many at most; or the one asked for was left out; or the step to answer while it is tried again. */
export type GraphAsked = ScenesById | { most: number } | "out" | { step: TaskStep };

export async function askScenes(host: Host, tpdb: ThePornDB, uuids: string[], now: number): Promise<GraphAsked> {
  try {
    const got = await graphScenes(tpdb, uuids);
    if (uuids.length === 1 && got.failed.length > 0) throw new ThePornDBError("bad_response", "ThePornDB's GraphQL answered an error for this Scene");
    return got;
  } catch (caught) {
    if (!(caught instanceof ThePornDBError) || (caught.failure !== "unreachable" && caught.failure !== "bad_response")) throw caught;
    if (uuids.length > 1) return { most: Math.floor(uuids.length / 2) };
    const uuid = uuids[0]!;
    const item = await keptThePornDBItem(host, thePornDbId(uuid));
    // One held as it is held, for the Merge: ThePornDB may say otherwise now, and cannot be read (`merge.ts`, `mayBeTwin`).
    const again = { scene: uuid, ...(item ? { held: true, ...titleAndDay(item) } : {}) };
    const left = await leaveOut(host, "index", { id: `scene/${uuid}`, what: `the Scene ${item?.title ? `"${item.title}"` : uuid}`, again }, caught, now, () => answersAnotherScene(tpdb, uuid, now));
    if (left === null) throw caught;
    return left === "out" ? "out" : { step: left };
  }
}

/** Whether GraphQL answers for another Scene, one of `/scenes`' first page. */
async function answersAnotherScene(tpdb: ThePornDB, uuid: string, now: number): Promise<boolean> {
  const listed = (await tpdb.getNow<{ data?: { id: string }[] }>("/scenes", { page: 1, per_page: PER_PAGE }))?.data ?? [];
  const others = listed.map((s) => s.id).filter((id) => id.toLowerCase() !== uuid.toLowerCase());
  if (others.length === 0) return true;
  return (await graphScenes(tpdb, [others[Math.floor(now / 60_000) % others.length]!], { waiting: {} })).failed.length === 0;
}
