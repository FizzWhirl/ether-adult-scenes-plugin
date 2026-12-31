// As which Viewers a VR player asked for its library lately: Background work goes on for their lists alone, and for none when no player ever asked.

import type { Host } from "../host.ts";
import { isKeyed } from "../kv-records.ts";
import { readJSON } from "../storage.ts";

const VIEWERS_KEY = "vr/viewers";
const DAY = 24 * 3_600_000;
/** Whoever comes back after a longer while has their lists filled again within minutes. */
const LATELY_MS = 7 * DAY;

/** When a player last asked as each, to a day. */
const lastAsked = async (host: Host): Promise<Record<string, number>> => (await readJSON<Record<string, number>>(host.kv, VIEWERS_KEY, isKeyed)) ?? {};

export const viewersLately = async (host: Host, now: number): Promise<string[]> => Object.entries(await lastAsked(host).catch(() => ({}))).flatMap(([viewer, at]) => (now - at < LATELY_MS ? [viewer] : []));

/** Notes the Viewer, once a day at most. Best effort: the library is answered all the same. */
export async function noteViewer(host: Host, viewer: string | null, now: number): Promise<void> {
  if (!viewer) return;
  try {
    const asked = await lastAsked(host);
    if (now - (asked[viewer] ?? 0) < DAY) return;
    const lately = Object.entries(asked).filter(([, at]) => now - at < LATELY_MS);
    await host.kv.put(VIEWERS_KEY, JSON.stringify({ ...Object.fromEntries(lately), [viewer]: now }));
  } catch {
    // Storage is busy or full: the next one tries again.
  }
}
