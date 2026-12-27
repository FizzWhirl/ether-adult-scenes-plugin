// The plugin's settings as the import reads them: the days of each Catalogue source whose Scenes are held in
// Ether ahead of any Viewer asking, and how long an untouched Scene is kept.
//
// - **The days to import** (`recentDays` for StashDB, `javstashRecentDays` for JAVStash, `theporndbRecentDays` for ThePornDB): 0 to 365, 30 as
//   installed (the schema's default, since Ether's drawer cannot leave a number empty; unset reads the same).
//   StashDB's and JAVStash's are the Scenes dated within them (`recentFrom`, a day further each day, `job.ts`); ThePornDB's are
//   walked a day at a time (`theporndb/widening.ts`). 0: none from that source.
// - **Lists do not go by them:** every Scene of a source is in the Scene index (ADR-0010). A Scene held is one
//   Vela shows, and Prepared ahead works on.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { reasonOf } from "../ether-error.ts";
import type { CatalogueSourceName, StashBoxName } from "./source.ts";

/** "StashDB's days to import", and JAVStash's. */
const RECENT_DAYS_SETTINGS: Readonly<Record<StashBoxName, string>> = { stashdb: "recentDays", javstash: "javstashRecentDays" };
/** "ThePornDB's days to import". */
const THEPORNDB_RECENT_DAYS_SETTING = "theporndbRecentDays";
/** The days while unset: the schema's default too. */
const DEFAULT_RECENT_DAYS = 30;
/** At most this many: a ThePornDB day is up to about 155 requests (ADR-0008: 3,860 Scenes on 2026-12-01). */
const MOST_RECENT_DAYS = 365;

/**
 * Where Test and the messages send the Owner, to press Start importing above all: Ether's guided
 * set-up, which can be opened again at any time (`InstalledPluginDrawer.tsx`; its row reads Plugin
 * setup, or Continue setup while a step is open). Not the Status page:
 * Ether keeps plugin pages out of its menu (`upstream/contract.md`, "Plugin setup"). The StashDB tab
 * names it too (`stashdbStartImport`, `settings.schema.json`).
 */
export const SETUP_PLACE = "in the plugin's setup, on its Overview tab";

const recentDaysOf = (set: unknown): number => {
  if (set === undefined || set === null || set === "") return DEFAULT_RECENT_DAYS;
  const days = Number(set);
  return Number.isFinite(days) && days >= 1 ? Math.min(Math.floor(days), MOST_RECENT_DAYS) : 0;
};

/** A stash-box's days to import in these settings: 0 for none; unset, 30. */
export const recentDaysIn = (settings: Record<string, unknown>, source: StashBoxName = "stashdb"): number => recentDaysOf(settings[RECENT_DAYS_SETTINGS[source]]);

/** ThePornDB's days to import in these settings: 0 for none; unset, 30. */
const thePornDBRecentDaysIn = (settings: Record<string, unknown>): number => recentDaysOf(settings[THEPORNDB_RECENT_DAYS_SETTING]);

/**
 * The plugin's settings. Throws when Ether cannot read them: taken as unset, a busy moment would
 * import what the Owner leaves out and drop what they keep. A step is tried again; what answers a
 * Viewer or draws a page says at its call what it goes by meanwhile.
 */
export async function readSettings(host: { settings?: { get(): Record<string, unknown> | Promise<Record<string, unknown>> } }): Promise<Record<string, unknown>> {
  try {
    return (lastRead(host as Host).settings = (await host.settings?.get()) ?? {});
  } catch (caught) {
    throw new Error(`Ether could not read the plugin's settings (${reasonOf(caught)}). Try again in a minute.`, { cause: caught });
  }
}

const lastRead = instanceMemory((): { settings: Record<string, unknown> | null } => ({ settings: null }));

/** The settings a Viewer's list goes by, which answers whatever else fails: while Ether cannot read them, those this instance read last; null when it never has. */
export const settingsForViewer = (host: Host): Promise<Record<string, unknown> | null> => readSettings(host).catch(() => lastRead(host).settings);

/** What the wizard and the Status page say of the import from these sources until it moves. */
export const importStarts = (names: readonly string[]): string => `The import from ${names.join(" and ")} starts within 15 minutes`;
/** The same with ThePornDB alone. */
export const NEW_SCENES_START = "The import from ThePornDB starts within 15 minutes";
/** With ThePornDB alone and its days to import at 0: Start importing's answer, and step 3's in the wizard and on Status. */
export const NO_THEPORNDB_DAYS = "ThePornDB's days to import is 0 in the ThePornDB tab: set it to import ThePornDB's newest Scenes";

/** Start importing's answer, and the wizard's while it goes on, with a stash-box's days to import at 0: it still syncs what is held, and Favourites' Scenes. */
export const noDaysOf = (name: string): string => `${name}'s days to import is 0, so its newest Scenes are not imported into Ether. Lists show them all the same`;

/** ThePornDB's days to import, as the Owner set them. */
export async function readThePornDBRecentDays(host: Host): Promise<number> {
  return thePornDBRecentDaysIn(await readSettings(host));
}

/** "Keep untouched Scenes for (days)": the Rolling window (`rolling-window/removal.ts`). */
const KEEP_UNTOUCHED_SETTING = "keepUntouchedDays";
/** At most this many days. */
const MOST_KEEP_DAYS = 365;

/** The Rolling window while unset, or 0 (an empty field, which Ether's drawer shows as 0). */
const DEFAULT_KEEP_DAYS = 30;

/** The Rolling window in days: the Owner's number, 1 to 365; unset or 0, 30. */
export function rollingWindowIn(settings: Record<string, unknown>): number {
  const set = settings[KEEP_UNTOUCHED_SETTING];
  const days = set === undefined || set === null || set === "" ? NaN : Number(set);
  return Number.isFinite(days) && days >= 1 ? Math.min(Math.floor(days), MOST_KEEP_DAYS) : DEFAULT_KEEP_DAYS;
}

/** A source's days to import in these settings: 0 for none; unset, 30. */
export const daysToImportIn = (settings: Record<string, unknown>, source: CatalogueSourceName): number => (source === "theporndb" ? thePornDBRecentDaysIn(settings) : recentDaysIn(settings, source));

/** How many days old an untouched Scene's date may be: the longer of the Rolling window and its source's days to import. */
export const keptByDateDays = (settings: Record<string, unknown>, source: CatalogueSourceName): number => Math.max(rollingWindowIn(settings), daysToImportIn(settings, source));

/** ThePornDB's `keptByDateDays`, as the Owner set it. */
export async function readThePornDBKeptByDateDays(host: Host): Promise<number> {
  return keptByDateDays(await readSettings(host), "theporndb");
}

/** The date of a stash-box's days to import: Scenes dated after it are within them (`SceneDays.from`). */
export const recentFrom = (days: number, nowMs: number): string => new Date(nowMs - days * 86_400_000).toISOString().slice(0, 10);
