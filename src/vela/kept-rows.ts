// The Scenes each row of Home had last, by Viewer, for when they cannot be listed in time: an instance of the plugin that has read nothing of the index yet may take
// several asks, and Ether asks any of them. So a row that is there does not go away again, and is there at once for who comes back.
//
// Vela needs that too: a Scene Ether sent to anyone before is not sent with a row that comes later (`floor`, internal/screens/stream.go, v0.4.2), and the row is not drawn.

import type { KvService } from "../host.ts";
import { readJSON } from "../storage.ts";

/** A row not seen for longer is listed anew, or is on its way. */
const KEPT_MS = 24 * 3_600_000;
/** What is kept is written again for its time alone after this. */
const TIMED_MS = KEPT_MS / 4;

interface KeptRow {
  name: string;
  ids: string[];
  at: number;
}
const keyOf = (viewer: string, of: string) => `vela/rows/${viewer}/${of}`;
const isKept = (v: KeptRow) => typeof v.name === "string" && Array.isArray(v.ids) && v.ids.every((id) => typeof id === "string") && Number.isFinite(v.at);

export async function lastRow(kv: KvService, viewer: string, of: string, now: number): Promise<KeptRow | null> {
  const kept = await readJSON(kv, keyOf(viewer, of), isKept);
  return kept && now - kept.at < KEPT_MS ? kept : null;
}

/** Best effort: the row is answered all the same. Writes only what changed. */
export async function keepRow(kv: KvService, viewer: string, of: string, name: string, ids: string[], now: number): Promise<void> {
  const key = keyOf(viewer, of);
  const had = await readJSON(kv, key, isKept);
  if (ids.length === 0 ? !had : had && now - had.at < TIMED_MS && had.name === name && had.ids.join() === ids.join()) return;
  try {
    await (ids.length === 0 ? kv.delete(key) : kv.put(key, JSON.stringify({ name, ids, at: now })));
  } catch {
    // Storage is busy or full: the next answer tries again.
  }
}
