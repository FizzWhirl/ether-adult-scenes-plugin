// Jobs stand back while somebody uses an app.
//
// Ether runs this plugin on four instances, and everything but a video's `resolve` shares three lanes,
// of which jobs may hold two, each for a whole step (`initPools`, `CallDetailed`,
// `internal/plugins/wasm/wasm.go` at v0.4.2). StashFlow sends eight requests at once when a Scene
// opens: with both lanes held they were answered one at a time, the player's last, after 12.6 s, and it gives
// up after 5 (on the production server, 2027-01-01). A step under way cannot be stopped, so a job asks
// here before it starts one, and waits with no lane held. Two notes say who is there:
//
// - **An app asks for something** (`noteViewerAsking`): Background work makes a step only now and then (`work/job.ts`), and a prepare job
//   whose Play has been handed something waits (`standBack`, `prepare.ts`);
// - **A Play is waited for** (`notePlayWaitedFor`): Background work stops, and so does the prepare job of any other Scene.
//   `hasty` is a player that gives up within seconds: for it alone the first Release is opened ahead (`open-ahead.ts`).

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { readJSON } from "../storage.ts";

export const ASKED_KEY = "work/viewer-asked";
/** An app in use is noted this often at most, by each Ether instance. */
const NOTE_EVERY_MS = 5_000;
/** An app counts as in use for this long after a note. */
const IN_USE_MS = 30_000;
/** A job that stands back is called again after this long. */
export const ASK_AGAIN_MS = 3_000;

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

const OPENED_KEY = "work/page-opened";
/** What a Scene's page asks for along with its video is late this long after it was opened, and the page is through after the second. */
const PAGE_LATE_MS = 1_500;
const PAGE_OPENS_MS = 8_000;

/** Notes that an app opens a Scene's page now, or a page with no video (`null`), whose lists need not hurry. Never throws. */
export async function notePageOpened(host: Host, now: number | null = Date.now()): Promise<void> {
  await (async () => (now === null ? host.kv.delete(OPENED_KEY) : host.kv.put(OPENED_KEY, String(now))))().catch(() => undefined);
}

/**
 * Whether a Scene's page is being opened and has taken a while: its player, which asked last and gives up after 5 s, is then likely
 * still behind what else the page asked for, so that is to be answered fast.
 */
export async function pageIsLate(host: Host, now = Date.now()): Promise<boolean> {
  const since = now - Number((await (async () => host.kv.get(OPENED_KEY))().catch(() => null)) ?? Number.NaN);
  return since >= PAGE_LATE_MS && since < PAGE_OPENS_MS;
}

const WAITED_FOR_KEY = "work/waited-for";
/** A Play counts as waited for this long after a note: Ether asks again each second while the app waits (`PlayableSource` `pending`). */
const WAITED_FOR_MS = 10_000;
/** A Scene whose Play waits is noted this often at most, by each Ether instance. */
const NOTE_PLAY_EVERY_MS = 3_000;

/** When this instance last noted each Scene. */
const playNoted = instanceMemory(() => new Map<string, number>());

/** A Play waited for: when it was last asked about, and whether its app's player must have the video within seconds of asking (`search-wait.ts`). */
interface WaitedFor {
  at: number;
  hasty?: boolean;
}

const readWaitedFor = async (host: Host, now: number): Promise<Record<string, WaitedFor>> => {
  const kept = await readJSON<Record<string, WaitedFor>>(host.kv, WAITED_FOR_KEY, (v) => typeof v === "object" && v !== null && !Array.isArray(v)).catch(() => null);
  return Object.fromEntries(Object.entries(kept ?? {}).filter(([, w]) => typeof w?.at === "number" && Math.abs(now - w.at) < WAITED_FOR_MS));
};

/** Notes that somebody waits for a Play of this Scene, whichever app it is. Never throws. */
export async function notePlayWaitedFor(host: Host, sceneId: string, now: number, hasty = false): Promise<void> {
  const noted = playNoted(host);
  if (Math.abs(now - (noted.get(sceneId) ?? -Infinity)) < NOTE_PLAY_EVERY_MS) return;
  for (const [id, at] of noted) if (Math.abs(now - at) >= WAITED_FOR_MS) noted.delete(id);
  noted.set(sceneId, now);
  await Promise.resolve(host.kv.put(WAITED_FOR_KEY, JSON.stringify({ ...(await readWaitedFor(host, now)), [sceneId]: { at: now, ...(hasty ? { hasty } : {}) } }))).catch(() => undefined);
}

/** The Scenes somebody waits for a Play of now. */
export const playsWaitedFor = async (host: Host, now: number): Promise<Set<string>> => new Set(Object.keys(await readWaitedFor(host, now)));

/** Whether a player that must have its video within seconds waits for this Scene now. */
export const hastilyWaitedFor = async (host: Host, sceneId: string, now: number): Promise<boolean> => (await readWaitedFor(host, now))[sceneId]?.hasty === true;
