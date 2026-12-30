// Set-up progress: the six steps from a fresh install to a playing Scene. This module owns their
// order, when each counts as done, what each tells the Owner to do, and the verdict sentence.
// Step 1 takes any Catalogue source, or several; steps 2 and 3 are the import of the newest Scenes into Ether: of
// StashDB's and JAVStash's days to import (of each whose key is saved and card on), or with a ThePornDB token alone of ThePornDB's (`theporndb/widening.ts`),
// beside which a Studio is imported when a Viewer favourites it (`favourites.ts`); a Studio imported does
// both steps too (`studioImported`, written by
// `wantHistory`). The
// Status page draws its checklist from it, the health route takes the key's state from it
// (`attention.ts`), and the Test button's verdict is `setupVerdict` (`test-button.ts`); none works a step out itself.
//
// **Remembered, not worked out.** A page has 2 s, no network and a small read budget, so each
// step's "done" is a fact written where the thing happens, all in one small record (`SETUP_KEY`):
//
// | Step | Done when | Written by |
// |---|---|---|
// | 1 Connect a Catalogue source | a key or token is saved, and no saved one was rejected at its source's last answer | the syncs, any ThePornDB or JAVStash request, Test |
// | 2 Choose what to import | each import has started; ThePornDB alone: Start importing is pressed, or a new Scene or a Studio imported | the button, the syncs; `wantHistory` |
// | 3 Import the newest Scenes | each import has finished; ThePornDB alone: the Recent days kept their first, or a Studio imported | the syncs; the window's walk, `wantHistory` |
// | 4 Set up sources in Ether | Ether lists an enabled indexer; where it did not answer, a search once had an answer from one (a search that had none is noted too) | asked while the step is open (`indexersListed`), as the wizard asks; every `indexer_search` |
// | 5 Connect an app | an app's request was served, or a Scene played in Vela | the Stash adapter's GraphQL route; the VR players' library (`vr/routes.ts`); Ether's watch events |
// | 6 Play a Scene | StashFlow reported a play; Ether reported one in its own apps, Vela's; or Ether was handed what Kodi or a VR player asked to play | the play and activity mutations; Ether's watch events (`rolling-window/ether-touches.ts`); `playAsked`, then `playHanded` from `resolve` |
//
// Each is written once and never cleared, except the keys', each following the last answer its
// source gave.
//
// **Once finished, set-up stays finished.** The write that leaves all six done also records
// `finished`: the three later events, and either a key StashDB's or JAVStash's last answer accepted with both
// its import events, or a token ThePornDB's last answer accepted with the first new Scene or a
// Studio imported (and no
// source's last answer a rejection). From then on the checklist
// is one line whatever happens to the key; a key removed or rejected is a Needs attention reason
// (`attention.ts`), as a failed sync is. The record knows the key only by StashDB's answers, so a
// key removed just before the last step is done does not hold `finished` back.
//
// **A step already recorded costs nothing.** StashFlow sends several requests a second, so an
// instance remembers which events it has read as recorded and then neither reads nor writes for
// them. It remembers only what a read showed, never its own write: two instances writing the
// record at once can lose one's event, and the next request there reads, sees it missing and
// writes it again.

import { KEY_PLACE, THEPORNDB_KEY_PLACE } from "../catalogue/integration.ts";
import { importStarts, NEW_SCENES_START, NO_THEPORNDB_DAYS, SETUP_PLACE } from "../catalogue/settings.ts";
import type { CatalogueSourceName, StashBoxName } from "../catalogue/source.ts";
import { JAVSTASH_KEY_REJECTED } from "../javstash/rejected-key.ts";
import { listedIndexers } from "../playback/indexers.ts";
import type { Host, KvService } from "../host.ts";
import { kvRecords } from "../kv-records.ts";

export const SETUP_KEY = "setup/progress";

/**
 * The event of any app (StashFlow, Kodi or another Stash client, or a VR player) first served. Stored records name
 * it `stashflowServed`, from when StashFlow was the only app, and keep that name.
 */
export const APP_SERVED = "stashflowServed";

/** The events written once, each with when it first happened (ms). */
type SetupEvent = "importStarted" | "importFinished" | "javStashImportStarted" | "javStashImportFinished" | "newScenesAsked" | "newScenesKept" | "studioImported" | "indexerSearched" | "indexerAnswered" | "indexerListed" | typeof APP_SERVED | "scenePlayed";

/** The events of each stash-box's import. */
export const IMPORT_EVENTS = {
  stashdb: { started: "importStarted", finished: "importFinished" },
  javstash: { started: "javStashImportStarted", finished: "javStashImportFinished" },
} as const satisfies Record<StashBoxName, { started: SetupEvent; finished: SetupEvent }>;

/** Where the record keeps each source's last answer about its key. */
export const ANSWERS = { stashdb: "key", theporndb: "thePornDB", javstash: "javstash" } as const satisfies Record<CatalogueSourceName, keyof SetupRecord>;

export interface SetupRecord {
  v: 1;
  /** StashDB's last answer about the saved key; absent until it has been asked. */
  key?: "accepted" | "rejected";
  /** ThePornDB's last answer about the saved token; absent until it has been asked. */
  thePornDB?: "accepted" | "rejected";
  /** JAVStash's last answer, whichever key it was asked with, for `finished` and a stopped sync (`stopped-sync.ts`) alone. How the saved key stands is `SetupFacts.javStashKeyRejected`. */
  javstash?: "accepted" | "rejected";
  /** The import of StashDB's days to import, and of JAVStash's. */
  importStarted?: number;
  importFinished?: number;
  javStashImportStarted?: number;
  javStashImportFinished?: number;
  /** ThePornDB alone: Start importing pressed for ThePornDB's Recent days (step 2), and their first Scene kept (step 3). */
  newScenesAsked?: number;
  newScenesKept?: number;
  /** The first ThePornDB Studio imported (a Favourite): steps 2 and 3 with ThePornDB alone too. */
  studioImported?: number;
  /** A search ran that no indexer answered: step 4 then says so, where before it is "not checked yet". */
  indexerSearched?: number;
  indexerAnswered?: number;
  /** The wizard's sources step passed: Ether listed an enabled indexer. */
  indexerListed?: number;
  /** `APP_SERVED`: any app, StashFlow or not. */
  stashflowServed?: number;
  scenePlayed?: number;
  /** The Scene Kodi or a VR player last asked to play, until a Play is recorded (`playAsked`). */
  kodiScene?: string;
  /** When all six steps were first done together. */
  finished?: number;
}

const LATER_EVENTS = [APP_SERVED, "scenePlayed"] as const;

/** Step 4 as the record alone has it: an indexer answered a search, or the wizard found one listed. */
const indexerNoted = (record: SetupRecord) => record.indexerAnswered !== undefined || record.indexerListed !== undefined;

/**
 * The record about to be written, with `finished` once it leaves all six steps done. It goes by the
 * record alone, which holds neither Ether's listing of indexers nor that a refused key was removed:
 * `noteFinished` is for those.
 */
function withFinished(record: SetupRecord, now: number): SetupRecord {
  if (record.finished !== undefined || LATER_EVENTS.some((e) => record[e] === undefined) || !indexerNoted(record)) return record;
  if (Object.values(ANSWERS).some((answer) => record[answer] === "rejected")) return record;
  const stashBox = (["stashdb", "javstash"] as const).some((s) => record[ANSWERS[s]] === "accepted" && record[IMPORT_EVENTS[s].started] !== undefined && record[IMPORT_EVENTS[s].finished] !== undefined);
  const thePornDB = record.thePornDB === "accepted" && (record.newScenesKept !== undefined || record.studioImported !== undefined);
  return stashBox || thePornDB ? { ...record, finished: now } : record;
}

const setupKept = kvRecords<SetupRecord>((v) => v.v === 1, () => ({ v: 1 }));
/** The record as a page shows it: one that cannot be read shows nothing done. The notes below read it strictly, so none is written over the others. */
export const readSetup = (kv: KvService): Promise<SetupRecord> => setupKept.read(kv, SETUP_KEY).catch(() => ({ v: 1 }));

/**
 * All six steps seen done together, by the Status page or Test, which ask Ether for its indexers and
 * read which keys are saved: recorded once, so a listing that fails later does not bring the checklist back.
 */
export async function noteFinished(host: Host, seen: SetupRecord, progress: SetupProgress, now: number): Promise<void> {
  if (!progress.finished || seen.finished !== undefined) return;
  try {
    await setupKept.change(host.kv, SETUP_KEY, (record) => (record.finished === undefined ? { ...record, finished: now } : null));
  } catch {
    // Recorded the next time either sees it.
  }
}

/**
 * What an instance has read as recorded, per Ether `secret` service: the same object for every
 * request an instance answers (the host object is made per request, `etherHost`) and for a job's
 * host (`asJobHost`), and one per test host.
 */
const recorded = new WeakMap<object, Set<SetupEvent>>();

function seenBy(host: Host): Set<SetupEvent> {
  const instance: object = host.secret ?? host.kinds ?? host;
  let seen = recorded.get(instance);
  if (!seen) recorded.set(instance, (seen = new Set()));
  return seen;
}

/** The event happened: recorded the first time, free from then on. Never fails its caller. */
export async function noteSetup(host: Host, event: SetupEvent, now = Date.now()): Promise<void> {
  try {
    const seen = seenBy(host);
    if (seen.has(event)) return;
    await setupKept.change(host.kv, SETUP_KEY, (record) => {
      if (record[event] === undefined) return withFinished({ ...record, [event]: now }, now);
      seen.add(event);
      return null;
    });
  } catch {
    // A note only: the step turns done the next time the event happens.
  }
}

/**
 * Kodi's add-on reports no play, and plays a link of Ether's own, which the plugin never sees
 * opened. It asks for a single Scene only to play it (`play()`, plugin.video.stash `plugin.py`; its
 * other use lists a Scene's markers, of which there are none here), and Ether then asks `resolve` for
 * that Scene's sources: the two together are its Play. A VR player reports none either, and what it asks
 * for is the file itself (`vr/routes.ts`). The first half: the Scene asked for.
 */
export async function playAsked(host: Host, id: string): Promise<void> {
  await untilPlayed(host, (record) => (record.kodiScene !== id ? { ...record, kodiScene: id } : null));
}

/** The second half: Ether was handed sources for this Scene. */
export async function playHanded(host: Host, id: string | undefined, now = Date.now()): Promise<void> {
  await untilPlayed(host, (record) => (id !== undefined && record.kodiScene === id ? withFinished({ ...record, scenePlayed: now }, now) : null));
}

/** The record as `to` leaves it (null: as it is), while no Play is recorded; free once one was read as recorded, as `noteSetup` is. */
async function untilPlayed(host: Host, to: (record: SetupRecord) => SetupRecord | null): Promise<void> {
  try {
    const seen = seenBy(host);
    if (seen.has("scenePlayed")) return;
    await setupKept.change(host.kv, SETUP_KEY, (record) => {
      if (record.scenePlayed === undefined) return to(record);
      seen.add("scenePlayed");
      return null;
    });
  } catch {
    // A note only.
  }
}

/**
 * A source answered about its saved key: accepted it, or rejected it (StashDB's by default). Written only when the answer differs from the last one, or finishes
 * set-up; read each time, since another instance may have heard otherwise. Called where the source
 * is already being asked over the network, never on a Viewer's request.
 */
export async function noteKeyAnswer(host: Host, accepted: boolean, now = Date.now(), source: CatalogueSourceName = "stashdb"): Promise<void> {
  try {
    const answer = accepted ? "accepted" : "rejected";
    const field = ANSWERS[source];
    await setupKept.change(host.kv, SETUP_KEY, (record) => {
      const next = withFinished({ ...record, [field]: answer }, now);
      return record[field] !== answer || next.finished !== record.finished ? next : null;
    });
  } catch {
    // A note only.
  }
}

/**
 * An `indexer_search` answer from Ether: step 4 is done once one indexer has answered. Ether lists
 * each enabled indexer's outcome in `indexers` (`status`: answered, pending, timed_out, skipped or
 * error; `IndexerSearchStatus`, `internal/core/kinditem.go`, read at 50d70b575), and none when no
 * indexer is set up. A candidate can only have come from an indexer, so one counts too. A search
 * nobody answered is noted as having run, at the same cost: once, then free.
 */
export async function noteIndexerAnswer(host: Host, answer: unknown): Promise<void> {
  const a = answer as { candidates?: unknown; indexers?: unknown } | null;
  const answered =
    (Array.isArray(a?.indexers) && a.indexers.some((i) => (i as { status?: unknown } | null)?.status === "answered")) || (Array.isArray(a?.candidates) && a.candidates.length > 0);
  await noteSetup(host, answered ? "indexerAnswered" : "indexerSearched");
}

// ---- The steps ----------------------------------------------------------------------------------

type KeyState = "missing" | "rejected" | "ok";

/** A saved key's state from its source's last answer: step 1's rule, which Needs attention and health read too. */
const keyState = (keySaved: boolean, rejected: boolean): KeyState => (!keySaved ? "missing" : rejected ? "rejected" : "ok");

/** Step 1's state over the sources: each saved key's, and whether any is saved at all. */
export interface SourceKeys {
  stashdb: KeyState;
  thePornDB: KeyState;
  javstash: KeyState;
}

export const sourceKeys = (facts: Pick<SetupFacts, "keySaved" | "thePornDBKeySaved" | "javStashKeySaved" | "javStashKeyRejected" | "record">): SourceKeys => ({
  stashdb: keyState(facts.keySaved, facts.record.key === "rejected"),
  thePornDB: keyState(facts.thePornDBKeySaved ?? false, facts.record.thePornDB === "rejected"),
  javstash: keyState(facts.javStashKeySaved ?? false, facts.javStashKeyRejected ?? false),
});

/** Step 1 is done: a key is saved, and no saved one was rejected. */
export const sourceConnected = (keys: SourceKeys) => Object.values(keys).includes("ok") && !Object.values(keys).includes("rejected");

/** What step 1 asks for while it is not done: the rejected key's fix, or which key to choose. */
function sourceInstruction(keys: SourceKeys): string {
  const fixes = [
    ...(keys.stashdb === "rejected" ? [`StashDB rejected the API key: check it on ${KEY_PLACE}.`] : []),
    ...(keys.thePornDB === "rejected" ? [`ThePornDB rejected the API token: check it on ${THEPORNDB_KEY_PLACE}.`] : []),
    ...(keys.javstash === "rejected" ? [`${JAVSTASH_KEY_REJECTED}.`] : []),
  ];
  if (fixes.length) return fixes.join(" ");
  return "Save a Catalogue source's key on its card on Ether's Integrations page. An invite key can be found in StashDB's guide or on JAVStash's Discord; ThePornDB needs a free account.";
}

export interface SetupFacts {
  /** A StashDB key is saved. */
  keySaved: boolean;
  /** A ThePornDB token is saved. */
  thePornDBKeySaved?: boolean;
  /** A JAVStash key is saved. */
  javStashKeySaved?: boolean;
  /** JAVStash rejects that key (`javStashKeyRejected`). */
  javStashKeyRejected?: boolean;
  /** The stash-boxes whose card is turned off. */
  off?: readonly StashBoxName[];
  record: SetupRecord;
  /** The import under way, as "1,234 of 6,000 Scenes"; null when none is running. */
  importing?: string | null;
  /** ThePornDB alone: ThePornDB's Recent days so far, as "3 of 30 days, 1,234 Scenes kept"; null while they are 0; absent when not read. */
  newScenes?: string | null;
  /** Every one of those days is imported. */
  newScenesDone?: boolean;
  /** The import was stopped and has not moved since (`stopped-sync.ts`). */
  stopped?: boolean;
  /** Whether Ether lists an enabled indexer (`indexersListed`); absent when it did not say, or was not asked. */
  indexers?: "listed" | "none";
}

/** A stash-box as the import has it. */
interface Importing {
  name: "StashDB" | "JAVStash";
  source: StashBoxName;
  started: boolean;
  finished: boolean;
}

/** The stash-boxes steps 2 and 3 import from: each whose key is saved, but for one turned off beside another. */
export function importsFrom({ keySaved, javStashKeySaved, off = [], record }: Pick<SetupFacts, "keySaved" | "javStashKeySaved" | "off" | "record">): Importing[] {
  const importing = (source: StashBoxName, name: Importing["name"]): Importing => ({ name, source, started: record[IMPORT_EVENTS[source].started] !== undefined, finished: record[IMPORT_EVENTS[source].finished] !== undefined });
  const saved = [...(keySaved ? [importing("stashdb", "StashDB")] : []), ...(javStashKeySaved ? [importing("javstash", "JAVStash")] : [])];
  const on = saved.filter(({ source }) => !off.includes(source));
  return on.length > 0 ? on : saved;
}

/** The names of those not imported yet, or of all. */
const namesLeft = (from: Importing[]): string[] => (from.some((b) => !b.finished) ? from.filter((b) => !b.finished) : from).map((b) => b.name);

/**
 * Whether Ether lists an enabled indexer, the wizard's own question (`sourcesTest`), so its step and
 * the checklist's agree while Ether answers; when it does not, the checklist goes by the record. A listing from Ether's memory, no network (`resolveIndexersList`,
 * `internal/plugins/adapters/kindresolver.go`, v0.4.2-beta.10); not asked once set-up is finished.
 */
export async function indexersListed(host: Host, record: SetupRecord): Promise<{ indexers?: "listed" | "none" }> {
  if (record.finished !== undefined) return {};
  const listed = await listedIndexers(host);
  return listed === null ? {} : { indexers: listed.length > 0 ? "listed" : "none" };
}

/** `stashdb` is step 1, Connect a Catalogue source: the name is the wizard step's (`guided-setup.ts`). */
type StepKey = "stashdb" | "import" | "start" | "sources" | "stashflow" | "play";

interface SetupStep {
  key: StepKey;
  /** 1 to 6. */
  number: number;
  title: string;
  done: boolean;
  /** What to do, as sentences. Shown for the first step not done only. */
  instruction: string;
  /** What a step that is neither done nor next reads. */
  waiting: string;
}

interface SetupProgress {
  steps: SetupStep[];
  /** The first step not done; null when set-up is finished. */
  next: SetupStep | null;
  /** All six were done together at some time (`SetupRecord.finished`), or are now. */
  finished: boolean;
  /**
   * The import can be started or carried on: a StashDB or JAVStash key its source has not rejected, whose import has not
   * finished yet; or, with a ThePornDB token alone that ThePornDB has not rejected, Start importing not pressed
   * and no new Scene kept yet (on an install that never started StashDB's import).
   */
  canImport: boolean;
}

const CARRIES_ON = "It takes minutes, and carries on while this page is closed.";
const PRESS = "Press Start importing: it imports the newest Scenes for the days to import, then each new day.";

/** The six steps as these facts leave them. */
export function setupProgress(facts: SetupFacts): SetupProgress {
  const { record } = facts;
  const keys = sourceKeys(facts);
  const boxes = importsFrom(facts);
  // With no key saved the record says what was imported before.
  const did = (event: "started" | "finished") => (boxes.length > 0 ? boxes.every((b) => b[event]) : record[IMPORT_EVENTS.stashdb[event]] !== undefined || record[IMPORT_EVENTS.javstash[event]] !== undefined);
  const thePornDBOnly = boxes.length === 0 && facts.thePornDBKeySaved === true;
  const step = (number: number, stepKey: StepKey, title: string, done: boolean, instruction: string, waiting = "Not done yet"): SetupStep => ({ key: stepKey, number, title, done, instruction, waiting });
  // Where Ether did not list its indexers, this step is open only while no search has been answered.
  const unanswered = facts.indexers === "none" ? "No indexer is set up in Ether yet" : record.indexerSearched !== undefined ? "No indexer answered the last search" : "Not checked yet";
  const imported = record.studioImported !== undefined;
  const asked = record.newScenesAsked !== undefined;
  const kept = record.newScenesKept !== undefined;
  const noDays = facts.newScenes === null;
  const steps = [
    step(1, "stashdb", "Connect a Catalogue source", sourceConnected(keys), sourceInstruction(keys)),
    step(
      2,
      "import",
      "Choose what to import",
      thePornDBOnly ? asked || kept || imported : did("started"),
      thePornDBOnly && noDays ? `${NO_THEPORNDB_DAYS}, then press Start importing.` : "Optional. Choose what to import in the plugin's settings. Then press Start importing.",
    ),
    thePornDBOnly
      ? step(
          3,
          "start",
          "Import the newest Scenes",
          kept || imported,
          noDays ? `${NO_THEPORNDB_DAYS}.` : facts.stopped ? `${NEW_SCENES_START}.` : asked ? `Importing new ThePornDB Scenes: ${facts.newScenes ?? "starting"} so far.` : PRESS,
          asked ? "Done when the first new Scene is kept" : "Not done yet",
        )
      : step(
          3,
          "start",
          "Import the newest Scenes",
          did("finished"),
          facts.importing ? `Importing: ${facts.importing} so far. ${CARRIES_ON}` : `${importStarts(boxes.length > 0 ? namesLeft(boxes) : ["StashDB"])}. Press Start importing if it has stopped.`,
        ),
    step(
      4,
      "sources",
      "Set up sources",
      facts.indexers === undefined ? indexerNoted(record) : facts.indexers === "listed",
      `${unanswered}. In Ether's Sources, add an indexer that covers adult releases, and a debrid or Usenet service.`,
      unanswered,
    ),
    step(
      5,
      "stashflow",
      "Connect an app",
      record[APP_SERVED] !== undefined,
      "Turn Stash on in Ether's Apps, create a sign-in in Connect apps, and add it in StashFlow or Kodi. For Vela, turn it on in the Scenes library's Settings. For a VR player, turn Adult VR on in Apps.",
    ),
    step(6, "play", "Play a Scene", record.scenePlayed !== undefined, "Open a Scene in your app and press Play. In Vela, this is done once you pause it or it ends."),
  ];
  const next = record.finished !== undefined ? null : (steps.find((s) => !s.done) ?? null);
  const newScenesToPress = thePornDBOnly && keys.thePornDB === "ok" && !asked && !kept && !did("started");
  return { steps, next, finished: next === null, canImport: boxes.some((b) => keys[b.source] === "ok" && !b.finished) || newScenesToPress };
}

/** What is true while nothing is counted and no sync has finished, and what to do next. */
interface NothingYet {
  fact: string;
  next: string;
}

/**
 * A finished set-up with no Scene held yet (set-up stays finished, so a reinstall that
 * kept its record, or an import never started, reaches it): the import under way; with ThePornDB
 * alone, how Studios come in; with a StashDB or JAVStash key, the button that starts it.
 */
export function nothingYet(facts: SetupFacts): NothingYet {
  const keys = sourceKeys(facts);
  const boxes = importsFrom(facts);
  const refused = boxes.length > 0 && boxes.every((b) => keys[b.source] === "rejected");
  // An import whose key was refused stands still: the key is what is wrong, and Needs attention says it.
  if (facts.importing && !refused) return { fact: `Importing the newest Scenes: ${facts.importing} so far, not synced yet.`, next: CARRIES_ON };
  if (facts.stopped && sourceConnected(keys)) return { fact: `${boxes.length > 0 ? importStarts(namesLeft(boxes)) : NEW_SCENES_START}.`, next: "" };
  if (boxes.length === 0 && facts.thePornDBKeySaved) {
    if (facts.record.newScenesKept !== undefined) {
      if (facts.newScenes === null) return { fact: "ThePornDB's days to import is 0, so no new Scenes are imported.", next: "" };
      return { fact: facts.newScenesDone ? "ThePornDB's days to import are all imported, not synced yet." : "New Scenes are being imported from ThePornDB, not synced yet.", next: "" };
    }
    return facts.record.studioImported !== undefined
      ? { fact: "Studios are being imported from ThePornDB, not synced yet.", next: "" }
      : { fact: "Nothing is imported from ThePornDB yet.", next: facts.newScenes === null ? `${NO_THEPORNDB_DAYS}.` : `Press Start importing ${SETUP_PLACE}.` };
  }
  if (boxes.length === 0) return { fact: "Nothing is imported yet.", next: sourceInstruction(keys) };
  const { newScenesKept, studioImported } = facts.record;
  return {
    fact: newScenesKept !== undefined || studioImported !== undefined ? `ThePornDB's Scenes are imported; ${namesLeft(boxes).map((name) => `${name}'s`).join(" and ")} are not yet.` : "Nothing is imported yet.",
    // Beside a refused key Needs attention says what to do.
    next: refused ? "" : `Press Start importing ${SETUP_PLACE}.`,
  };
}

/**
 * The checklist once all six are done, as one line: "Working: 4,321 of 12,345 Scenes Available,
 * synced 12 minutes ago." With `attention` (a reason in Needs attention) it gives the facts without the
 * verdict and points there, so the line never says "Working" while Test says what is wrong. With
 * nothing counted and no sync finished, `empty` says so instead (`nothingYet`).
 */
export function workingLine(available: string | null, synced: string | null, attention = false, empty?: NothingYet): string {
  if (available === null && synced === null && empty) return attention ? `${empty.fact} See Needs attention.` : `${empty.fact} ${empty.next}`.trim();
  const facts = `${available === null ? "Scenes are being counted" : `${available} Scenes Available`}, ${synced === null ? "not synced yet" : `synced ${synced}`}.`;
  return attention ? `${facts} See Needs attention.` : `Working: ${facts}`;
}

/**
 * The verdict, in a sentence or two: the one problem and its fix; else the next step; else
 * "Working" with the Available count and the last sync. `problem` is the first thing that needs
 * the Owner (`besideChecklist`, `attention.ts`), when there is one.
 */
export function setupVerdict(progress: SetupProgress, facts: { problem?: string | null; available: string | null; synced: string | null; empty?: NothingYet }): string {
  const { next } = progress;
  // No key, or a rejected one, is step 1's own instruction, which says which and where to fix it.
  if (next?.key === "stashdb") return next.instruction;
  if (facts.problem) return facts.problem;
  if (next) return `Next is ${next.title}, ${SETUP_PLACE}.`;
  return workingLine(facts.available, facts.synced, false, facts.empty);
}
