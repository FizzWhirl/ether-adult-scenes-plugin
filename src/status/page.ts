// The owner's page, "Status" (`/ether/view/status`, `contributes.pages`): what an Owner acts on.
// Until set-up is finished it leads with the checklist (`setup.ts`): six steps, each done or not,
// the first one not done saying what to do, with the Start importing button while there is an
// import to start; then Needs attention when something else needs them, Catalogue once a source
// has a key, and Background work once it has run. Once all six are done the checklist is one line for good (`workingLine`; a key
// later removed or rejected is a reason, not a step again) and the page is Needs attention
// (only when something needs them; `attention.ts`, the health route's reasons), Catalogue (Scenes
// in it and each source's, the syncs, Sync now, ThePornDB's Recent days, how far the Scene index is, and the
// removal task's figures, `rolling-window/status.ts`), Playing
// (Scenes Available, new Scenes and retries waiting, Prepared ahead today, the daily limit) and Background work (each task's last run and its Run
// now, `work/status.ts`). Every other number is on the Diagnostics page
// (`diagnostics.ts`). A ViewSpec document built from what was read (`statusSpec`), so a panel with
// nothing to say is not drawn: labels are `$t:` keys, everything that changes is data.
//
// **Cheap by design.** Ether gives a view 2 s (`DeadlineFor`) and refuses the model on it, and a
// string crossing the host boundary stays in the instance (#699). So rendering makes no network
// call and reads only small keys: at most 12 `kv.get`s and no `kv.list` (test/status.test.ts),
// `kv.usage`, the key's presence and the settings. Scenes Available is counted from the Scene index as each sync ends
// (`catalogue/held-counts.ts`), never a read of the Release buckets.
// Scenes in Ether is Ether's own count, asked as the page opens (`heldInEther`, two short reads
// whatever it holds): Scenes looked up between two hourly syncs count at once. The one each
// finished sync keeps stands in when Ether does not answer.
//
// **Only what Ether's console does not show.**
// Left out on purpose: the health word and calls (Ether's header and Activity tab), the stored item
// count (Settings, runtime limits), whether the StashDB key is saved (the Settings form) and
// running jobs with their progress (Background jobs; the import's is on step 3, where a
// newcomer is looking). Ether shows no schedule times, so those are here. The Start importing and Sync now
// buttons ask for StashDB's import or sync, which Background work runs (`catalogue/sync-now.ts`);
// Ether's library sync does not.

import { heldInEther, readHeldCounts, type HeldCounts } from "../catalogue/held-counts.ts";
import { removalRows } from "../rolling-window/status.ts";
import type { Host } from "../host.ts";
import { SYNC_DUE_MS } from "../catalogue/job.ts";
import { indexProgress, SLOW, waitsForOwner, type IndexProgress } from "../catalogue/index-filling.ts";
import { DISK_FULL, javStashWalking, stashDbWalking } from "../catalogue/index-keeping.ts";
import { emptyState, readState, type CatalogueState } from "../catalogue/state.ts";
import { isSaved } from "../secret.ts";
import { readApiKey } from "../stashdb/key.ts";
import { n } from "../numbers.ts";
import { SYNC_TASKS } from "../catalogue/work-task.ts";
import { JAVSTASH_KEY_PLACE, stashdbOn } from "../catalogue/integration.ts";
import { javStashIndexProgress } from "../javstash/index-state.ts";
import { javStashOn, readJavStashKey } from "../javstash/key.ts";
import { dueRetries, PREWARM_PER_DAY, preparesAhead, readPrewarmState, readQueue, utcDay, waiting } from "../playback/prewarm-queue.ts";
import { scanStateForPage } from "../local/scan.ts";
import { kvUsage, readJSON } from "../storage.ts";
import { JAVSTASH, STASHDB, type StashBox } from "../catalogue/stash-box.ts";
import { attentionFacts, attentionReasons, besideChecklist, readJavStash, readUnread, type JavStashRead } from "./attention.ts";
import { indexersListed, noteFinished, nothingYet, readSetup, setupProgress, workingLine, type SetupFacts, type SetupRecord, type SourceKeys } from "./setup.ts";
import { importStopped, newScenesStopped } from "./stopped-sync.ts";
import { button, linked, linkedTable, otherPages, PAGES_PANEL, relative, row, table, when, whenIso, type LinkedRow, type PageRow, type Row } from "./view.ts";
import { readWorkFacts, type WorkState } from "../work/job.ts";
import { thePornDBRestsUntil } from "../theporndb/client.ts";
import { readThePornDBSync, thePornDBSyncFailure, thePornDBSyncRow } from "../theporndb/sync.ts";
import { readThePornDBIndex, thePornDBIndexProgress } from "../theporndb/index-state.ts";
import type { CatalogueSourceName } from "../catalogue/source.ts";
import { readThePornDBKey, THEPORNDB_KEY_PLACE, thePornDBOn } from "../theporndb/key.ts";
import { windowProgress } from "../theporndb/widening.ts";
import { addonsToPutRight } from "../hints/providers.ts";
import { isWanted, RUN_TASK_ACTION, workRows, type WorkRow } from "../work/status.ts";

export const STATUS_PAGE = "/ether/view/status";
/** The catalogue button (`/ether/action/catalogue`, `catalogue/sync-now.ts`): the import, then a sync. */
export const SYNC_ACTION = "catalogue";

/** A two-column table of the set-up steps, bound to `data.setup`. */
const steps = () => ({
  kind: "table",
  variant: "app",
  rows: { $: "setup" },
  rowKey: { $: "key" },
  columns: [
    { header: "$t:statusStep", cell: { kind: "text", field: { $: "label" } } },
    { header: "$t:statusNow", cell: { kind: "text", field: { $: "value" }, tone: { $: "tone" } } },
  ],
});

/** How the Scenes held divide between the sources, once more than one has any (`held-counts.ts`). */
function bySourceRow(counts: HeldCounts | null, now: number): Row[] {
  // Counts of a build before one of them was counted would leave a source out.
  if (counts?.stashDb === undefined || counts.javStash === undefined) return [];
  const own = ([["StashDB", counts.stashDb], ["ThePornDB", counts.thePornDB], ["JAVStash", counts.javStash]] as const).flatMap(([name, of]) => (of ? [`${name} ${n(of)}`] : []));
  return own.length > 1 ? [row("by-source", "Scenes by source", `${own.join(", ")} (counted ${relative(counts.at, now)})`)] : [];
}

/** The Status page's ThePornDB rows: the Favourite Studios imported, and the cooldown while one runs. */
async function thePornDBRows(host: Host, counts: HeldCounts | null, now: number): Promise<Row[]> {
  const until = await thePornDBRestsUntil(host.kv).catch(() => 0);
  const rows: Row[] = [];
  if (counts && counts.thePornDBStudios > 0) rows.push(row("theporndb-studios", "ThePornDB Favourite Studios imported", n(counts.thePornDBStudios)));
  if (until > now) rows.push(row("theporndb-cooldown", "ThePornDB cooldown", `ThePornDB asked the plugin to wait: its requests resume ${relative(until, now)}`, "warning"));
  return rows;
}

/** Background work's tasks: what, its last run, what it does, and its Run now button, bound to `data.work`. */
const workTable = () => ({
  kind: "table",
  variant: "app",
  rows: { $: "work" },
  rowKey: { $: "key" },
  columns: [
    { header: "$t:statusWhat", cell: { kind: "text", field: { $: "label" } } },
    { header: "$t:statusNow", cell: { kind: "text", field: { $: "value" }, tone: { $: "tone" } } },
    { header: "$t:statusDoes", cell: { kind: "text", field: { $: "does" }, tone: "muted" } },
    { header: "$t:statusRunNowHeader", srOnlyHeader: true, cell: { kind: "widget", widget: "ether.actionButton", props: { label: "$t:statusRunNow", action: RUN_TASK_ACTION, params: { task: { $: "key" } }, variant: "outline" } } },
  ],
});

interface StatusShape {
  /** Set-up is finished: the checklist is one line, and Playing is drawn. */
  finished: boolean;
  /** A reason holds that the checklist does not say itself. */
  attention: boolean;
  /** The import can be started or carried on: the checklist carries its button. */
  canImport: boolean;
  /** The import has started: the Catalogue panel is drawn. */
  importStarted: boolean;
  /** An import has finished and none is left to: the Catalogue panel carries Sync now (else, once set-up is finished, Start importing while `canImport`). */
  importFinished: boolean;
  /** ThePornDB's Recent days are on: the Catalogue panel shows how far they are. */
  newScenes?: boolean;
  /** The Scene index is being filled, or waits to be: the Catalogue panel says how far it is. */
  index?: boolean;
  /** Background work has run: its panel is drawn before set-up is finished too. */
  workStarted: boolean;
  /** The Catalogue holds ThePornDB Scenes: the Catalogue panel says how their sync stands. */
  thePornDB?: boolean;
}

/**
 * The page's document for what there is to show. Until set-up is finished: the checklist, Needs
 * attention when a reason holds, Catalogue once a source has a key. After: the one-line summary,
 * Needs attention when a reason holds, Catalogue, Playing. A block that depends on state is added
 * here, not hidden by a `when`, so an absent one leaves no trace in what Ether draws.
 */
function statusSpec(show: StatusShape) {
  const checklist = { kind: "panel", title: "$t:statusSetupPanel", blocks: [steps(), ...(show.canImport ? [button("$t:statusImport", SYNC_ACTION)] : [])] };
  const attention = { kind: "panel", title: "$t:statusAttentionPanel", blocks: [linkedTable("attention")] };
  // Once set-up is finished the checklist and its button are gone: an import not yet finished is started here.
  const catalogueButton = show.importFinished ? [button("$t:statusSyncNow", SYNC_ACTION)] : show.finished && show.canImport ? [button("$t:statusImport", SYNC_ACTION)] : [];
  const catalogue = { kind: "panel", title: "$t:statusCataloguePanel", blocks: [table("catalogue"), ...catalogueButton] };
  const playing = { kind: "panel", title: "$t:statusPlayingPanel", blocks: [table("playing")] };
  const work = { kind: "panel", title: "$t:statusWorkPanel", blocks: [workTable()] };
  return {
    specVersion: 1,
    layout: "detail",
    header: [{ kind: "page-header", title: "$t:statusTitle", description: "$t:statusDescription" }],
    body: [
      ...(show.finished ? [{ kind: "text", content: { $: "summary" } }] : [checklist]),
      ...(show.attention ? [attention] : []),
      ...(show.finished || show.importStarted || show.thePornDB || show.newScenes || show.index ? [catalogue] : []),
      ...(show.finished ? [playing] : []),
      ...(show.finished || show.workStarted ? [work] : []),
      PAGES_PANEL,
    ],
  };
}

// ---- Sections -----------------------------------------------------------------------------------

/** A stash-box's sync as its rows read it. `unasked`: its import waits for the Owner. */
interface SyncRead {
  state: CatalogueState;
  saved: boolean;
  on: boolean;
  wanted: boolean;
  unasked: boolean;
}

/**
 * When a stash-box's last sync finished, and when the next is due: now while Background work has it
 * wanted (`work/state`), else `SYNC_DUE_MS` after the last finished. `named`: the rows say
 * which source, as another's sync is on the panel too.
 */
function syncRows({ source, name, keyPlace }: StashBox, { state, saved, on, wanted, unasked }: SyncRead, now: number, { named, keys }: { named: boolean; keys: SourceKeys }): Row[] {
  const key = (of: string) => (source === "stashdb" ? of : `${source}-${of}`);
  const finished = whenIso(state.lastFinished, now);
  const last = row(key("last"), named ? `Last ${name} sync` : "Last sync", finished ?? (state.scenesSince ? "Unknown" : "The first has not finished"), finished ? "default" : "muted");
  const finishedAt = state.lastFinished ? Date.parse(state.lastFinished) : NaN;
  let next: string;
  const refused = keys[source] === "rejected";
  if (!saved) next = Object.values(keys).every((k) => k === "missing") ? "Waits for a Catalogue source's key" : `Waits for a ${name} API key`;
  else if (refused) next = `Waits for an API key ${name} accepts`;
  else if (!on) next = `Off: ${name} is turned off on ${keyPlace}`;
  else if (unasked) next = "Waits for Start importing";
  else if (wanted || (Number.isFinite(finishedAt) && finishedAt + SYNC_DUE_MS <= now)) next = "Due now; it syncs every hour";
  else if (Number.isFinite(finishedAt)) next = `Due ${when(finishedAt + SYNC_DUE_MS, now)}; it syncs every hour`;
  else next = "Within the hour; it syncs every hour";
  if (state.run !== null && saved && !refused && on) next += `. The run in progress continues first${state.run.cursor?.fullSize !== undefined ? `. ${SLOW}` : ""}`;
  return [last, row(key("next"), named ? `Next ${name} sync` : "Next sync", next, saved && !refused && on && !unasked ? "default" : "warning")];
}

// ---- The page -----------------------------------------------------------------------------------

export interface StatusPage {
  spec: ReturnType<typeof statusSpec>;
  data: {
    /** One row per set-up step; drawn until set-up is finished. */
    setup: Row[];
    /** The checklist as one line, drawn once set-up is finished. */
    summary: string;
    /** One row per reason; empty when nothing needs the Owner, and then the panel is not drawn. */
    attention: LinkedRow[];
    catalogue: Row[];
    playing: Row[];
    /** One row per Background work task, with what it does and its Run now button. */
    work: WorkRow[];
    /** The plugin's other pages. */
    pages: PageRow[];
  };
}

/** A first import's progress for step 3, as "1,234 of 6,000 Scenes"; null when none is running, or its key's refusal stopped it. */
function importProgress(state: CatalogueState): string | null {
  const run = state.run;
  if (run?.kind !== "import" || importStopped(state)) return null;
  return `${n(run.counts.upserted)}${run.sceneTotal !== null ? ` of ${n(run.sceneTotal)}` : ""} Scenes`;
}

/** The first imports' progress, each named while there are two: "StashDB: 1,234 of 6,000 Scenes, JAVStash: 500 of 2,000 Scenes". */
export function importingNow(stashdb: CatalogueState | null, javstash: CatalogueState | null): string | null {
  const running = [
    { name: "StashDB", progress: stashdb && importProgress(stashdb) },
    { name: "JAVStash", progress: javstash && importProgress(javstash) },
  ].filter(({ progress }) => progress !== null);
  if (running.length === 0) return null;
  return running.map(({ name, progress }) => (running.length > 1 ? `${name}: ${progress}` : progress)).join(", ");
}

/** What set-up goes by, from what the page and Test have read. `thePornDBImport`: how far its days to import are (`windowProgress`). */
export function setupFactsOf(read: { keySaved: boolean; stashDbOn: boolean; state: CatalogueState | null; javStash: JavStashRead; thePornDBKeySaved: boolean; thePornDBImport: Pick<SetupFacts, "newScenes" | "newScenesDone">; record: SetupRecord; work: WorkState }): SetupFacts {
  const { keySaved, stashDbOn, javStash, thePornDBKeySaved, thePornDBImport, record, work } = read;
  const state = keySaved ? read.state : null;
  return {
    keySaved,
    thePornDBKeySaved,
    javStashKeySaved: javStash.saved,
    javStashKeyRejected: javStash.rejected,
    off: [...(stashDbOn ? [] : (["stashdb"] as const)), ...(javStash.on ? [] : (["javstash"] as const))],
    record,
    importing: importingNow(read.state, javStash.state),
    ...thePornDBImport,
    stopped: keySaved || javStash.saved ? importStopped(state) || importStopped(javStash.state) : newScenesStopped(work, record),
  };
}

/**
 * Scenes Available and the last sync as `workingLine` takes them, for the page's summary and
 * Test's verdict (`test-button.ts`): null while nothing is counted, and while no sync has finished.
 * `share` is the Scenes Available of the Scenes in Ether, "538 of 16,167", once Ether's own count is known (`inEther`).
 * The sync is StashDB's; with none, JAVStash's; with neither (a ThePornDB-only install), ThePornDB's (`thePornDBSynced`).
 * Only a source that is on (`on`: its key saved and its card on) counts; with none on, the last sync there was.
 */
export function availableAndSynced(states: { stashdb: CatalogueState | null; javstash: CatalogueState | null }, on: Record<CatalogueSourceName, boolean>, counts: HeldCounts | null, inEther: number | undefined, now: number, thePornDBSynced?: number): { available: string | null; share: string | null; synced: string | null } {
  const speaks = (source: CatalogueSourceName) => on[source] || !Object.values(on).includes(true);
  const stashdb = speaks("stashdb") ? states.stashdb : null;
  const javstash = speaks("javstash") ? states.javstash : null;
  const last = stashdb?.lastFinished ?? javstash?.lastFinished;
  const finishedAt = last ? Date.parse(last) : ((speaks("theporndb") ? thePornDBSynced : undefined) ?? NaN);
  const available = counts ? n(counts.available) : null;
  const held = inEther ?? counts?.scenes;
  const share = counts && held !== undefined && held >= counts.available ? `${available} of ${n(held)}` : available;
  // Counted while the first Scenes still come in, with no sync finished: the summary says they do (`nothingYet`).
  const early = !Number.isFinite(finishedAt) && [stashdb, javstash].every((state) => !state?.run && !state?.lastError);
  return { available, share: early ? null : share, synced: Number.isFinite(finishedAt) ? relative(finishedAt, now) : null };
}

/** How far each source's part of the Scene index is, in one line; null while none has a key or was walked. */
async function indexLine(host: Host, record: Promise<SetupRecord>, readsJavStash: Promise<JavStashRead>): Promise<{ text: string; stands: boolean } | null> {
  const [stashdb, thePornDB, javStash] = await Promise.all([
    Promise.all([isSaved(readApiKey(host)), stashdbOn(host)]).then(([saved, on]) => indexProgress(host, saved, on, async () => (await readsJavStash).saved && javStashWalking(host))),
    Promise.all([isSaved(readThePornDBKey(host)), thePornDBOn(host)]).then(([saved, on]) => thePornDBProgress(host, saved, on, record)),
    readsJavStash.then(({ saved, on, rejected }) => javStashIndexProgress(host, saved, waitsForOwner(saved, on, { source: "JAVStash", key: "JAVStash API key", place: JAVSTASH_KEY_PLACE }), rejected)),
  ]);
  const parts = [stashdb, thePornDB, javStash].filter((p) => p !== null);
  // It keeps every source's part from being saved: said once, after them.
  const says = parts.map((p) => p.text.replace(`. ${DISK_FULL}`, ""));
  if (parts.some((p) => p.text.includes(DISK_FULL))) says.push(DISK_FULL);
  return parts.length === 0 ? null : { text: `${says.join(". ")}${parts.some((p) => p.grows) ? ". Lists and their counts grow as it fills" : ""}`, stands: parts.some((p) => p.stands) };
}

/** ThePornDB's part, as `indexProgress` says StashDB's. */
async function thePornDBProgress(host: Host, saved: boolean, on: boolean, record: Promise<SetupRecord>): Promise<IndexProgress | null> {
  // No token has answered since the install: nothing was walked.
  if (!saved && (await record).thePornDB === undefined) return null;
  const waits = waitsForOwner(saved, on, { source: "ThePornDB", key: "ThePornDB API token", place: THEPORNDB_KEY_PLACE });
  if (waits === null) return thePornDBIndexProgress(host, () => stashDbWalking(host));
  const { changedFrom, walked } = await readThePornDBIndex(host);
  if (changedFrom === undefined) return saved ? { text: `ThePornDB: not started. ${waits}`, stands: true, grows: false } : null;
  const { text } = await thePornDBIndexProgress(host, async () => false);
  return { text: walked ? text : `${text}. ${waits}`, stands: !walked, grows: false };
}

/** The page: under a dozen small reads, no network. */
export async function statusPage(host: Host, now = Date.now()): Promise<StatusPage> {
  const kv = host.kv;
  const recorded = readSetup(kv);
  const readsJavStash = readJavStash(host);
  const [state, keySaved, thePornDBKeySaved, thePornDBSync, thePornDBFailure, on, thePornDBIsOn, queue, prewarm, aheadOn, usage, scan, counts, record, work, thePornDB, index, javStash, addons] = await Promise.all([
    readState(host).catch(() => null),
    isSaved(readApiKey(host)),
    isSaved(readThePornDBKey(host)),
    readThePornDBSync(host).catch(() => null),
    thePornDBSyncFailure(host).catch(() => null),
    stashdbOn(host).catch(() => true),
    thePornDBOn(host).catch(() => true),
    readQueue(kv),
    readPrewarmState(kv),
    preparesAhead(host).catch(() => true),
    kvUsage(kv),
    scanStateForPage(host),
    readHeldCounts(host),
    recorded,
    readWorkFacts(host),
    thePornDBSyncRow(host, now).catch(() => null),
    indexLine(host, recorded, readsJavStash).catch(() => null),
    readsJavStash,
    addonsToPutRight(host).catch(() => []),
  ]);
  // ThePornDB's figures, only while its token is saved: two reads (`held-counts.ts`).
  const [ofThePornDB, thePornDBImport] = thePornDBKeySaved
    ? await Promise.all([thePornDBRows(host, counts, now).catch(() => []), windowProgress(host, now).catch((): Partial<Awaited<ReturnType<typeof windowProgress>>> => ({}))])
    : [[], {}];
  const { newScenes } = thePornDBImport;
  const inEther = (await heldInEther(host).catch(() => undefined)) ?? counts?.scenes;
  const catalogueState = state ?? emptyState();
  const setupFacts = { ...setupFactsOf({ keySaved, stashDbOn: on, state: catalogueState, javStash, thePornDBKeySaved, thePornDBImport, record, work }), ...(await indexersListed(host, record)) };
  const progress = setupProgress(setupFacts);
  await noteFinished(host, record, progress, now);
  const setup = progress.steps.map((s) =>
    row(s.key, `${s.number}. ${s.title}`, s.done ? "Done" : s === progress.next ? s.instruction : s.waiting, s.done ? "positive" : s === progress.next ? "default" : "muted"),
  );

  const facts = attentionFacts({ addons, unread: await readUnread(host), keySaved, thePornDBKeySaved, record, state: catalogueState, javStash, thePornDBFailure, usage, scan, work, now, stashDbOn: on });
  const attention = besideChecklist(attentionReasons(facts), progress.finished).map((r) => linked(row(r.key, r.label, r.text, r.tone), r.place));

  // StashDB's sync, unless the install never had StashDB (no import, and another source's key: none to wait for); JAVStash's once it has its key.
  const showsStashDb = keySaved || record.importStarted !== undefined || catalogueState.lastFinished !== null || !(thePornDBKeySaved || javStash.saved);
  const named = { named: thePornDB !== null || (showsStashDb && javStash.saved), keys: facts.keys };
  const catalogue = [
    row("scenes", "Scenes in Ether", inEther ? n(inEther) : "None yet", inEther ? "default" : "muted"),
    ...bySourceRow(counts, now),
    ...(showsStashDb ? syncRows(STASHDB, { state: catalogueState, saved: keySaved, on, wanted: isWanted(work.tasks[SYNC_TASKS.stashdb.id]), unasked: facts.stashDbNotImported }, now, named) : []),
    ...(javStash.saved ? syncRows(JAVSTASH, { state: javStash.state ?? emptyState(), saved: true, on: javStash.on, wanted: isWanted(work.tasks[SYNC_TASKS.javstash.id]), unasked: facts.javStashNotImported }, now, named) : []),
    // ThePornDB's sync, once the Catalogue holds its Scenes: synced, or why not (`theporndb/sync.ts`).
    ...(thePornDB ? [thePornDB] : []),
    ...ofThePornDB,
    ...(newScenes ? [row("new-scenes", "ThePornDB's days to import", newScenes)] : []),
    // How far the Scene index is, and what is left of it.
    ...(index ? [row("index", "Scene index", index.text, index.stands ? "warning" : "default")] : []),
    ...(await removalRows(host, inEther, now)),
  ];

  // The Scene being prepared ahead now is on Ether's Background jobs card.
  const today = prewarm.today?.day === utcDay(now) ? prewarm.today.started : 0;
  // A retry is due as a new Scene is, and waits for the same daily limit.
  const again = aheadOn ? dueRetries(prewarm, now).length : 0;
  const limit = !aheadOn ? "Preparing new Scenes ahead is switched off" : today >= PREWARM_PER_DAY ? `${n(PREWARM_PER_DAY)} a day, reached; the rest wait for tomorrow` : `${n(PREWARM_PER_DAY)} a day`;
  const { available, share, synced } = availableAndSynced({ stashdb: catalogueState, javstash: javStash.state }, { stashdb: keySaved && on, theporndb: thePornDBKeySaved && thePornDBIsOn, javstash: javStash.saved && javStash.on }, counts, inEther, now, thePornDBSync?.lastFinished);
  const playing = [
    row("available", "Scenes Available", available ?? (inEther ? "Not counted yet" : "None yet"), available !== null ? "default" : "muted"),
    row("waiting", "Waiting to be prepared ahead", `${n(aheadOn ? waiting(queue, prewarm).length : 0)}${again > 0 ? ` new, ${n(again)} to try again` : ""}`),
    row("today", "Prepared ahead today", n(today)),
    // Reaching it is an everyday event, so it is never a warning.
    row("limit", "Daily limit", limit),
  ];

  const summary = workingLine(share, synced, attention.length > 0, nothingYet(setupFacts));
  const spec = statusSpec({
    finished: progress.finished,
    attention: attention.length > 0,
    canImport: progress.canImport,
    importStarted: record.importStarted !== undefined || record.javStashImportStarted !== undefined,
    // Start importing while a source's import is still to be asked for, or to finish.
    importFinished: !progress.canImport && (record.importFinished !== undefined || record.javStashImportFinished !== undefined),
    workStarted: Object.keys(work.tasks).length > 0,
    thePornDB: thePornDB !== null,
    newScenes: typeof newScenes === "string",
    index: index !== null,
  });
  return { spec, data: { setup, summary, attention, catalogue, playing, work: workRows(work, now, { stashdb: keySaved, theporndb: thePornDBKeySaved, javstash: javStash.saved }), pages: otherPages("status") } };
}
