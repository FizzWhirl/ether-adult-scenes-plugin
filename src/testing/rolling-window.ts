// What the Rolling window's removal goes by, asked of one Scene.

import type { Host } from "../host.ts";
import { lookupRecords } from "../rolling-window/seen.ts";
import { touchedCheck, type HeldScene } from "../rolling-window/touched.ts";

/** The day this Scene was last looked up or opened, or null. Throws when storage fails. */
export const lookedUpOn = (host: Pick<Host, "kv">, id: string): Promise<number | null> => lookupRecords(host.kv)(id);

/** Whether one held Scene is Touched. */
export async function isTouched(host: Host, scene: HeldScene): Promise<boolean> {
  return (await touchedCheck(host))(scene);
}
