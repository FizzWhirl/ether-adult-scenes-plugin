// Where the catalogue job keeps its state (`job.ts`), and whether it ever imported StashDB's
// Scenes: a module of its own, so ThePornDB's tasks can tell a StashDB key removed from one never
// saved (`theporndb/key-removed.ts`) without the catalogue job's imports.

import type { KvService } from "../host.ts";
import { kvRecords } from "../kv-records.ts";
import type { StashBoxName } from "./source.ts";

export const STATE_KEY = "catalogue/state";
/** Each stash-box's sync has its own. */
export const STATE_KEYS: Readonly<Record<StashBoxName, string>> = { stashdb: STATE_KEY, javstash: "javstash/state" };

const imports = kvRecords<Imports | null>((v) => v?.version === 1, () => null);

/** Of the job's state (`state.ts`), what says that StashDB's Scenes were imported. */
interface Imports {
  version?: number;
  fullFinished?: string;
  run?: { kind?: string } | null;
}

/** Whether the first import finished or is under way. A sync before Start importing keeps the Scene index alone in step, so it says nothing of what Ether holds. */
export const importedStashDbScenes = (state: Imports): boolean => state.fullFinished !== undefined || state.run?.kind === "import";

/** Whether the catalogue job imported StashDB's Scenes (`importedStashDbScenes`). Throws when storage fails: a removed key would pass for one never saved. */
export async function catalogueHoldsStashDbScenes(kv: Pick<KvService, "get">): Promise<boolean> {
  const state = await imports.read(kv, STATE_KEY);
  return !!state && importedStashDbScenes(state);
}
