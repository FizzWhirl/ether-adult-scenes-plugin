// Jobs stand back while somebody uses an app.
//
// Ether runs this plugin on four instances, and everything but a video's `resolve` shares three lanes,
// of which jobs may hold two, each for a whole step (`initPools`, `CallDetailed`,
// `internal/plugins/wasm/wasm.go` at v0.4.2). StashFlow sends eight requests at once when a Scene
// opens: with both lanes held they were answered one at a time, the player's last, after 12.6 s, and it gives
// up after 5 (on the production server, 2027-01-01). A step under way cannot be stopped, so a job asks
// here before it starts one, and waits with no lane held.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";

export const ASKED_KEY = "work/viewer-asked";
/** An app in use is noted this often at most, by each Ether instance. */
const NOTE_EVERY_MS = 5_000;
/** An app counts as in use for this long after a note. */
const IN_USE_MS = 10_000;
/** A job that stands back is called again after this long. */
export const STAND_BACK_MS = 3_000;

/** When this instance last noted it. */
const noted = instanceMemory(() => ({ at: -Infinity }));

/** Notes that a Viewer's app asks for something now. Its answer neither waits for the note nor fails with it. */
export function noteViewerAsking(host: Host, now = Date.now()): void {
  const memory = noted(host);
  if (Math.abs(now - memory.at) < NOTE_EVERY_MS) return;
  memory.at = now;
  void (async () => host.kv.put(ASKED_KEY, String(now)))().catch(() => undefined);
}

/** Whether an app is in use now. */
export async function viewerAsking(host: Host, now: number): Promise<boolean> {
  try {
    const at = await host.kv.get(ASKED_KEY);
    return at !== null && Math.abs(now - Number(at)) < IN_USE_MS;
  } catch {
    return false;
  }
}
