// What needs the Owner: the one list behind the Status page's Needs attention panel and the health
// route (`/ether/health`), so the two cannot disagree. It holds only what the Owner can fix: no
// key for any Catalogue source, a key its source rejected (named), StashDB's or JAVStash's key
// saved beside another source's and its import not asked for, StashDB's key removed from an
// install whose Catalogue holds StashDB's Scenes while ThePornDB's token stays, a StashDB,
// JAVStash or ThePornDB sync that failed (with its key saved and not rejected, ThePornDB's card on), storage nearly full, a scan of their
// folders held back, a saved key or the settings Ether cannot read, a Background work task wanted for more than twice its period without a
// step, a Stremio addon's link with no addon behind it or nothing to read. A number the Owner cannot act on (a daily limit reached) is a row
// on a page, never a reason.
//
// The keys' reasons are set-up step 1 not being done (`sourceKeys`, `setup.ts`). While the
// checklist is on the Status page its first step says them, so the page and Test leave them out
// until set-up is finished (`besideChecklist`); health gives them always, so a fresh install is
// never reported well.
//
// The health route, the Status page and Test each read what they need in their own way; all three
// turn it into the facts here (`attentionFacts`), so a new fact is added in one place.
//
// Ether calls health often with a 5 s limit (`kit/check.go`), and gives a view 2 s, so the facts
// are small reads and no network: three secrets, whether JAVStash rejected its key, the set-up record, StashDB's and JAVStash's sync state (each with its key saved),
// ThePornDB's sync state and its card's switch (with its token saved), the scan's state, Background
// work's state, `kv.usage()` and, with an addon entered, how the addons answered (`addonsToPutRight`; health asks a new one first). A sync's trouble comes from its last error, which its next
// finished run clears; ThePornDB's only while its sync would run (`thePornDBSyncFailure`).

import { ADD_A_KEY, JAVSTASH_KEY_PLACE, KEY_PLACE, stashdbOn } from "../catalogue/integration.ts";
import { readState, type CatalogueState } from "../catalogue/state.ts";
import { importedStashDbScenes } from "../catalogue/state-key.ts";
import { reasonOf } from "../ether-error.ts";
import { isSaved } from "../secret.ts";
import { readApiKey } from "../stashdb/key.ts";
import { readSettings, SETUP_PLACE } from "../catalogue/settings.ts";
import { JAVSTASH_KEY_REJECTED } from "../javstash/rejected-key.ts";
import { n } from "../numbers.ts";
import { plainFailure } from "../plain-failure.ts";
import type { Host, KvUsage } from "../host.ts";
import { type HeldLoss, type ScanState, scanStateForPage } from "../local/scan.ts";
import { describeUsage, fullness, kvUsage, NEAR_FULL } from "../storage.ts";
import { readSetup, sourceKeys, type SetupRecord, type SourceKeys } from "./setup.ts";
import { addonsToPutRight } from "../hints/providers.ts";
import { relative, type Place } from "./view.ts";
import { javStashKeyRejected, javStashOn, readJavStashKey } from "../javstash/key.ts";
import { readThePornDBKey, THEPORNDB_KEY_PLACE } from "../theporndb/key.ts";
import { KEY_REMOVED_TEXT } from "../theporndb/key-removed.ts";
import { THEPORNDB_KEY_REJECTED } from "../theporndb/refusals.ts";
import { thePornDBSyncFailure } from "../theporndb/sync.ts";
import { readWorkFacts, type WorkState } from "../work/job.ts";
import { overdueTasks, type Overdue } from "../work/status.ts";

/** Why Ether cannot read a saved key or the plugin's settings, for each it cannot. */
interface Unread {
  stashdb?: string;
  thePornDB?: string;
  javstash?: string;
  settings?: string;
}

/**
 * Tried afresh, not noted by the tasks: one that cannot read what it needs is not wanted, so with
 * nothing else wanted no job runs that could write down why.
 */
export async function readUnread(host: Host): Promise<Unread> {
  const why = (read: Promise<unknown>) => read.then(() => undefined, (caught) => reasonOf((caught as Error).cause ?? caught));
  const [stashdb, thePornDB, javstash, settings] = await Promise.all([why(readApiKey(host)), why(readThePornDBKey(host)), why(readJavStashKey(host)), why(readSettings(host))]);
  return { ...(stashdb !== undefined ? { stashdb } : {}), ...(thePornDB !== undefined ? { thePornDB } : {}), ...(javstash !== undefined ? { javstash } : {}), ...(settings !== undefined ? { settings } : {}) };
}

/** What a stash-box's reasons go by of its sync's state. */
type SyncState = Pick<CatalogueState, "lastError" | "scenesSince" | "fullFinished" | "run">;

/** JAVStash as the Status page, health and Test read it: its key, its card and its sync's state. */
export interface JavStashRead<S = CatalogueState> {
  saved: boolean;
  /** JAVStash rejects it (`javStashKeyRejected`). */
  rejected: boolean;
  on: boolean;
  /** Null while no key is saved, or it cannot be read. */
  state: S | null;
}

export async function readJavStash(host: Host): Promise<JavStashRead> {
  if (!(await isSaved(readJavStashKey(host)))) return { saved: false, rejected: false, on: true, state: null };
  const [rejected, on, state] = await Promise.all([javStashKeyRejected(host).catch(() => false), javStashOn(host).catch(() => true), readState(host, "javstash").catch(() => null)]);
  return { saved: true, rejected, on, state };
}

interface AttentionFacts {
  unread: Unread;
  /** Each Catalogue source's key: missing, rejected or ok. */
  keys: SourceKeys;
  lastError: CatalogueState["lastError"];
  /** JAVStash's last sync error. */
  javStashLastError: CatalogueState["lastError"];
  /** Why ThePornDB's last sync stopped, and when (ms); null when it did not. */
  thePornDBLastError: { message: string; at: number } | null;
  usage: KvUsage | null;
  /** What is wrong with the Stremio addons' links (`addonsToPutRight`), as sentences. */
  addons: string[];
  held: HeldLoss | undefined;
  /** The time a page is drawn, for how long ago; absent for health, whose reason Ether stores again whenever it changes. */
  now?: number;
  /** Background work's tasks wanted more than twice their period without a step. */
  overdue: Overdue[];
  /** StashDB's key removed while the Catalogue holds StashDB's Scenes and a ThePornDB token is saved (`key-removed.ts`). */
  stashDbKeyRemoved: boolean;
  /**
   * StashDB's key saved and not rejected, its card on, and its import not asked for: none of its Scenes are held in Ether
   * (as `importAsked`, `catalogue/state.ts`, from the set-up record). Only with another source's key saved, or once ThePornDB's Scenes were kept: they make all look well; without, set-up itself says it (`nothingYet`).
   */
  stashDbNotImported: boolean;
  /** The same of JAVStash. */
  javStashNotImported: boolean;
}

/** What a route has read; the catalogue job's state may be left unread (null) when neither key is saved. */
interface AttentionRead {
  keySaved: boolean;
  thePornDBKeySaved: boolean;
  record: SetupRecord;
  state: SyncState | null;
  javStash: JavStashRead<SyncState>;
  /** ThePornDB's last sync failure while its sync would run (`thePornDBSyncFailure`); null otherwise. */
  thePornDBFailure: { lastError: string; failedAt: number } | null;
  usage: KvUsage | null;
  addons: string[];
  scan: Pick<ScanState, "held">;
  work: WorkState;
  now: number;
  unread: Unread;
  /** Whether StashDB's card is on (`stashdbOn`). */
  stashDbOn: boolean;
}

/** The facts in what was read. */
export const attentionFacts = (read: AttentionRead): AttentionFacts => {
  const { record, javStash } = read;
  const keys = sourceKeys({ ...read, javStashKeySaved: javStash.saved, javStashKeyRejected: javStash.rejected });
  const imported = [record.newScenesKept, record.studioImported, record.importFinished, record.javStashImportFinished].some((at) => at !== undefined);
  const unasked = (key: string, on: boolean, beside: boolean, started: number | undefined, state: SyncState | null) => key === "ok" && on && (beside || imported) && started === undefined && state !== null && state.fullFinished === undefined;
  return {
    unread: read.unread,
    keys,
    lastError: read.state?.lastError ?? null,
    javStashLastError: javStash.state?.lastError ?? null,
    thePornDBLastError: read.thePornDBFailure ? { message: read.thePornDBFailure.lastError, at: read.thePornDBFailure.failedAt } : null,
    usage: read.usage,
    addons: read.addons,
    held: read.scan.held,
    overdue: overdueTasks(read.work, read.now),
    now: read.now,
    stashDbKeyRemoved: !read.keySaved && read.thePornDBKeySaved && !!read.state && importedStashDbScenes(read.state),
    stashDbNotImported: unasked(keys.stashdb, read.stashDbOn, read.thePornDBKeySaved || javStash.saved, record.importStarted, read.state),
    javStashNotImported: unasked(keys.javstash, javStash.on, read.thePornDBKeySaved || read.keySaved, record.javStashImportStarted, javStash.state),
  };
};

interface AttentionReason {
  key: "key-unread" | "theporndb-key-unread" | "javstash-key-unread" | "settings-unread" | "key-missing" | "key-rejected" | "theporndb-key-rejected" | "javstash-key-rejected" | "stashdb-key-removed" | "stashdb-not-imported" | "javstash-not-imported" | "sync-failed" | "javstash-sync-failed" | "theporndb-sync-failed" | "stremio-addons" | "storage-full" | "scan-held" | `work-overdue-${string}`;
  /** What it is about, in a few words. */
  label: string;
  /** What is wrong and what to do, as sentences. */
  text: string;
  tone: "negative" | "warning";
  /** The page it is put right on, or read more of; null when that is the Status page itself. */
  place: Place | null;
}

/** A failed sync in plain words, with how long ago when `now` is given, and what happens next. */
function syncFailed(source: "StashDB" | "JAVStash" | "ThePornDB", error: { message: string; failure?: string; waitsLonger?: true }, at: number, now: number | undefined): string {
  const { words, noAnswer } = plainFailure(error);
  const ago = now !== undefined && Number.isFinite(at) ? relative(at, now) : null;
  // A failed task's pause (`FAILED_PAUSE_MS`, `work/job.ts`); ThePornDB's sync may wait for its hour.
  const again = source !== "ThePornDB" && !error.waitsLonger ? "within 15 minutes" : "within the hour";
  if (noAnswer) return `${words} ${ago ?? "at its last sync"}. Nothing to do: the sync is tried again ${again}, and your Scenes still browse and play.`;
  return `The last ${source} sync failed${ago ? ` ${ago}` : ""}: ${words}. It is tried again ${again}; Diagnostics has the whole error.`;
}

/** The reasons these facts give, in the order the Owner should read them: faults before warnings, since Test says the first alone. */
export function attentionReasons(facts: AttentionFacts): AttentionReason[] {
  const reasons: AttentionReason[] = [];
  const { lastError, usage, held } = facts;
  const { keys, unread } = facts;
  if (unread.stashdb !== undefined) reasons.push({ key: "key-unread", label: "StashDB API key", text: `Ether could not read the saved StashDB API key (${unread.stashdb}). Background work that needs it waits until it can. If this stays, save the key again on ${KEY_PLACE}.`, tone: "negative", place: "integrations" });
  if (unread.thePornDB !== undefined) reasons.push({ key: "theporndb-key-unread", label: "ThePornDB API token", text: `Ether could not read the saved ThePornDB API token (${unread.thePornDB}). Background work that needs it waits until it can. If this stays, save the token again on ${THEPORNDB_KEY_PLACE}.`, tone: "negative", place: "integrations" });
  if (unread.javstash !== undefined) reasons.push({ key: "javstash-key-unread", label: "JAVStash API key", text: `Ether could not read the saved JAVStash API key (${unread.javstash}). Background work that needs it waits until it can. If this stays, save the key again on ${JAVSTASH_KEY_PLACE}.`, tone: "negative", place: "integrations" });
  if (unread.settings !== undefined) reasons.push({ key: "settings-unread", label: "Settings", text: `Ether could not read the plugin's settings (${unread.settings}). Background work that needs them waits until it can.`, tone: "negative", place: null });
  if (Object.values(keys).every((k) => k === "missing")) {
    reasons.push({ key: "key-missing", label: "Catalogue source", text: `${ADD_A_KEY}.`, tone: "warning", place: "integrations" });
  }
  if (keys.stashdb === "rejected") reasons.push({ key: "key-rejected", label: "StashDB API key", text: `StashDB rejected the API key; check it on ${KEY_PLACE}.`, tone: "negative", place: "integrations" });
  if (keys.thePornDB === "rejected") reasons.push({ key: "theporndb-key-rejected", label: "ThePornDB API token", text: `ThePornDB rejected the API token; check it on ${THEPORNDB_KEY_PLACE}.`, tone: "negative", place: "integrations" });
  if (keys.javstash === "rejected") reasons.push({ key: "javstash-key-rejected", label: "JAVStash API key", text: `${JAVSTASH_KEY_REJECTED}.`, tone: "negative", place: "integrations" });
  if (facts.stashDbKeyRemoved) reasons.push({ key: "stashdb-key-removed", label: "StashDB API key", text: `${KEY_REMOVED_TEXT}. Add it again on ${KEY_PLACE}.`, tone: "warning", place: "integrations" });
  if (facts.stashDbNotImported) reasons.push({ key: "stashdb-not-imported", label: "StashDB", text: `StashDB's newest Scenes are not imported yet. Press Start importing ${SETUP_PLACE}.`, tone: "warning", place: "setup" });
  if (facts.javStashNotImported) reasons.push({ key: "javstash-not-imported", label: "JAVStash", text: `JAVStash's newest Scenes are not imported yet. Press Start importing ${SETUP_PLACE}.`, tone: "warning", place: "setup" });
  // A refused key accepted since, by Test or in set-up, is put right, though the sync has not run again.
  if (keys.stashdb === "ok" && lastError && lastError.failure !== "key_rejected") reasons.push({ key: "sync-failed", label: "StashDB sync failed", text: syncFailed("StashDB", lastError, Date.parse(lastError.at), facts.now), tone: "negative", place: "diagnostics" });
  const javError = facts.javStashLastError;
  if (keys.javstash === "ok" && javError && javError.failure !== "key_rejected") reasons.push({ key: "javstash-sync-failed", label: "JAVStash sync failed", text: syncFailed("JAVStash", javError, Date.parse(javError.at), facts.now), tone: "negative", place: "diagnostics" });
  // A rejected token says so in its own reason; a removed one is no failure (the Catalogue panel's ThePornDB row says it).
  const tpdbError = facts.thePornDBLastError;
  if (keys.thePornDB === "ok" && tpdbError && tpdbError.message !== THEPORNDB_KEY_REJECTED) {
    reasons.push({ key: "theporndb-sync-failed", label: "ThePornDB sync failed", text: syncFailed("ThePornDB", tpdbError, tpdbError.at, facts.now), tone: "negative", place: "diagnostics" });
  }
  if (facts.addons.length > 0) {
    reasons.push({ key: "stremio-addons", label: "Stremio addons", text: `${facts.addons.join(" ")} Change or remove it on this plugin's Settings tab, under Stremio addons.`, tone: "warning", place: null });
  }
  if (usage && fullness(usage) >= NEAR_FULL) {
    reasons.push({ key: "storage-full", label: "Storage", text: `This plugin's storage is ${Math.round(fullness(usage) * 100)}% full. Once it is full, its oldest Releases are dropped, and found again when played. ${describeUsage(usage)}`, tone: "warning", place: "diagnostics" });
  }
  if (held) {
    const files = held.files === 1 ? "1 file is" : `${n(held.files)} files are`;
    reasons.push({ key: "scan-held", label: "Local library scan", text: `A folder scan is held back: ${files} gone from your folders. If a disk is not connected, connect it; if you removed them, press Mark these files Missing on the Local library page.`, tone: "warning", place: "local" });
  }
  for (const task of facts.overdue) {
    reasons.push({ key: `work-overdue-${task.id}`, label: "Background work", text: `${task.name} has been due for ${task.waited}, more than twice its usual wait. Press its Run now under Background work.`, tone: "warning", place: null });
  }
  return [...reasons.filter((r) => r.tone === "negative"), ...reasons.filter((r) => r.tone !== "negative")];
}

/** The reasons the set-up checklist says itself: its first step the keys', its second the import. */
const OWN_CHECKLIST: readonly AttentionReason["key"][] = ["key-missing", "key-rejected", "theporndb-key-rejected", "javstash-key-rejected", "stashdb-not-imported", "javstash-not-imported"];
const ownChecklist = (reason: AttentionReason) => OWN_CHECKLIST.includes(reason.key);

/**
 * The reasons shown beside set-up progress, on the Status page and by Test: all of them once
 * set-up is finished; before, all but those the checklist's first two steps say (`ownChecklist`).
 */
export const besideChecklist = (reasons: AttentionReason[], finished: boolean) => (finished ? reasons : reasons.filter((r) => !ownChecklist(r)));

/** The facts, read for the health route. StashDB's sync's state is not read with neither its key nor ThePornDB's. */
export async function readAttentionFacts(host: Host, now = Date.now()): Promise<AttentionFacts> {
  const [keySaved, thePornDBKeySaved] = await Promise.all([isSaved(readApiKey(host)), isSaved(readThePornDBKey(host))]);
  const [state, thePornDBFailure, usage, scan, record, work, stashDbOn, unread, javStash, addons] = await Promise.all([
    keySaved || thePornDBKeySaved ? readState(host) : null,
    thePornDBKeySaved ? thePornDBSyncFailure(host).catch(() => null) : null,
    kvUsage(host.kv),
    scanStateForPage(host),
    readSetup(host.kv),
    readWorkFacts(host),
    stashdbOn(host).catch(() => true),
    readUnread(host),
    readJavStash(host),
    addonsToPutRight(host).catch(() => []),
  ]);
  return attentionFacts({ addons, unread, javStash, keySaved, thePornDBKeySaved, record, state, thePornDBFailure, usage, scan, work, now, stashDbOn });
}
