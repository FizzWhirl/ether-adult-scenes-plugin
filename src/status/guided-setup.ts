// Ether's setup wizard (Plugin setup, Ether v0.4, ether#1358): the steps the manifest declares in
// `contributes.setup.steps`, and the routes they call. The wizard walks the same six steps as the
// Status page's checklist (`setup.ts`), plus the optional folder grant, Vela and VR player, and reads the same record.
// Two pass sooner than the checklist calls them done, because the wizard is open only while the
// Owner works through it: the import once it is running (the checklist waits for it to finish), and
// sources once Ether lists an indexer (the checklist waits for one to answer a search).
//
// | Step | The wizard does | Passes when |
// |---|---|---|
// | stashdb | Connect a Catalogue source: the key of StashDB, ThePornDB or JAVStash, then **Check the keys** (`SETUP_SOURCE_TEST`) | a key is saved and each saved one is accepted |
// | import | the StashDB, ThePornDB, JAVStash and What to import tabs' fields; optional | the Owner continues |
// | start | **Start importing** (`START_IMPORT_ACTION`), then checks every 4 s | the import is running or done; ThePornDB alone: the button was pressed, or a new Scene kept |
// | sources | a link to Ether's Sources, and the Stremio addons' links, whose sites the Owner approves | Ether lists an enabled indexer, and no addon entered waits for approval or has a link to put right |
// | folders | Ether's folder picker; optional | the Owner continues |
// | stashflow | a link to Ether's Apps, where the Owner turns the adapter on, and an app sign-in for a Viewer; then checks every 4 s | an app's request (StashFlow, Kodi or a VR player) was served |
// | vela | links to Ether's Libraries, where the Owner turns Vela on for the Scenes library, and to the switch of the plugin's page in Vela, as Ether lets no plugin turn either on; optional | the Owner continues |
// | vr | a link to Ether's Apps, how to reach the library, and the optional name and password; optional | the Owner continues |
// | play | checks every 4 s | a Scene has played, as the checklist has it |
//
// A test has 20 s and answers `{ok, detail}` (`TestSetupStep`, `internal/plugins/setup.go`); a step
// that `waitFor`s is checked every 4 s while the drawer is open, so each test reads two small
// records at most and never the network, except the keys' and the sources' own tests, which are not waited for. Ether records each answer;
// only a change is written again.
//
// `stashdb` is the one required step: Ether keeps the plugin's Scenes hidden and their sync stopped
// until it passes or the Owner skips it (`SetupBlockers`), and without a key there is no Catalogue.
// It keeps the key it had when it took StashDB's key alone: Ether stores a step's result by its key
// (`plugins_setup`, `internal/plugins/setup.go`), so a new one would hide every installed
// plugin's Scenes again until the step passed. Its test asks each saved key's source and names, in
// `fields`, the one that refused (Ether shows it beside that field, `SetupWizard.tsx`).
//
// With a ThePornDB token alone the import is ThePornDB's Recent days (`theporndb/widening.ts`):
// the action runs that walk now and says what comes after it, the test passes once it was pressed
// (or a Scene kept) and gives its progress.
//
// **Said once**: Ether shows the step's body, then the action's `detail`, then the test's when it
// differs from the action's (`SetupWizard.tsx`, v0.4.1). So no detail repeats the body.

import type { Host } from "../host.ts";
import { n } from "../numbers.ts";
import { syncNowAction, THEPORNDB_OFF, thePornDBOnlyInstall } from "../catalogue/sync-now.ts";
import { checkAddons } from "../hints/providers.ts";
import { plainCaught } from "../plain-failure.ts";
import { listedIndexers } from "../playback/indexers.ts";
import { importingNow } from "./page.ts";
import { readJavStash } from "./attention.ts";
import { APP_SERVED, importsFrom, noteKeyAnswer, noteSetup, readSetup, sourceKeys, type SetupFacts, type SourceKeys } from "./setup.ts";
import { carryOnOnceAccepted, newScenesStopped } from "./stopped-sync.ts";
import { readWorkFacts } from "../work/job.ts";
import { readState, type CatalogueState } from "../catalogue/state.ts";
import { readApiKey, stashdbFor } from "../stashdb/key.ts";
import { StashDBError } from "../stashdb/client.ts";
import { checkJavStashKey, readJavStashKey } from "../javstash/key.ts";
import { checkThePornDBKey, readThePornDBKey, thePornDBOn } from "../theporndb/key.ts";
import { ADD_A_KEY, stashdbOn } from "../catalogue/integration.ts";
import { windowProgress } from "../theporndb/widening.ts";
import { importStarts, NEW_SCENES_START, NO_THEPORNDB_DAYS, noDaysOf, readSettings, recentDaysIn } from "../catalogue/settings.ts";

export const SETUP_SOURCE_TEST = "/ether/v1/setup/catalogue";
export const START_IMPORT_ACTION = "start-import";
export const START_IMPORT_TEST = "/ether/v1/setup/start";
export const SETUP_SOURCES_TEST = "/ether/v1/setup/sources";
export const SETUP_CONNECTED_TEST = "/ether/v1/setup/connected";
export const SETUP_PLAY_TEST = "/ether/v1/setup/play";

/**
 * A step test's answer as Ether reads it (`SetupTestResult`), and a setup action's
 * (`RunSetupAction`): `detail` is shown in the step; an action's `ok: false` shows it as an error.
 */
interface SetupReply {
  ok: boolean;
  detail: string;
  /** A settings field's key to what is wrong with it, shown beside the field. */
  fields?: Record<string, string>;
}

/** An action's answer may also name a job for Ether to start, as Run now's does (`runTaskAnswer`). */
interface SetupActionReply extends SetupReply {
  job?: string;
}

/**
 * Connect a Catalogue source: each saved key asked of its source (and noted for the checklist),
 * passing when at least one is saved and every saved one is accepted.
 */
export async function sourceTest(host: Host): Promise<SetupReply> {
  const [stashdbKey, thePornDBKey, javStashKey] = await Promise.all([readApiKey(host), readThePornDBKey(host), readJavStashKey(host)]);
  if (!stashdbKey && !thePornDBKey && !javStashKey) return { ok: false, detail: "Save the API key of StashDB, ThePornDB or JAVStash, or of several, then press Check the keys." };
  const said: string[] = [];
  const fields: Record<string, string> = {};
  let ok = true;
  if (stashdbKey) {
    try {
      await stashdbFor(host, stashdbKey).check();
      await noteKeyAnswer(host, true);
      said.push("StashDB accepted the key.");
    } catch (caught) {
      ok = false;
      if (caught instanceof StashDBError && caught.failure === "key_rejected") {
        await noteKeyAnswer(host, false);
        said.push("StashDB rejected the key.");
        fields.stashdbApiKey = "StashDB rejected this key.";
      } else said.push(`${plainCaught(host, "Check the keys", caught).words}, so its key was not checked. Check the keys again in a few minutes.`);
    }
  }
  const tpdb = thePornDBKey ? await checkThePornDBKey(host) : null;
  if (tpdb?.answer === "accepted") said.push("ThePornDB accepted the API token.");
  else if (tpdb?.answer === "rejected") {
    ok = false;
    said.push("ThePornDB rejected the API token.");
    fields.theporndbApiKey = "ThePornDB rejected this token.";
  } else if (tpdb?.busy) {
    // No fault, and a failed required step would hide the libraries: the next request notes ThePornDB's answer.
    said.push("The ThePornDB API token is saved.");
  } else if (tpdb) {
    ok = false;
    said.push(tpdb.why);
  }
  const javstash = await checkJavStashKey(host);
  if (javstash) {
    said.push(javstash.text);
    ok &&= javstash.answer === "accepted";
    if (javstash.answer === "rejected") fields.javstashApiKey = "JAVStash rejected this key.";
  }
  const detail = ok ? `${said.join(" ")} Continue to the next step.` : said.join(" ");
  return Object.keys(fields).length ? { ok, detail, fields } : { ok, detail };
}

const FIRST_SCENES = "The first Scenes show within a minute, and new ones are added each hour. Carry on with the next steps.";

/** The stash-boxes the import is from (`importsFrom`), as far as the record and the saved keys say. */
async function importing(host: Host): Promise<{ record: SetupFacts["record"]; keys: SourceKeys; boxes: ReturnType<typeof importsFrom>; states: { stashdb: CatalogueState | null; javstash: CatalogueState | null } }> {
  const [record, stashdbKey, on, state, javStash] = await Promise.all([readSetup(host.kv), readApiKey(host), stashdbOn(host).catch(() => true), readState(host).catch(() => null), readJavStash(host)]);
  const off = [...(on ? [] : (["stashdb"] as const)), ...(javStash.on ? [] : (["javstash"] as const))];
  const facts = { keySaved: stashdbKey !== null, javStashKeySaved: javStash.saved, javStashKeyRejected: javStash.rejected, off, record };
  return { record, keys: sourceKeys(facts), boxes: importsFrom(facts), states: { stashdb: state, javstash: javStash.state } };
}

/** Every stash-box the import is from has its days to import at 0: what is said of it; null when one imports. Not told: as if it did. */
async function noDays(host: Host, boxes: ReturnType<typeof importsFrom>): Promise<string | null> {
  const settings = await readSettings(host).catch(() => null);
  if (!settings || boxes.length === 0 || boxes.some(({ source }) => recentDaysIn(settings, source) > 0)) return null;
  return `${boxes.map(({ name }) => noDaysOf(name)).join(". ")}.`;
}

/** Why the import stands still: the last answer of each source it is from refused the saved key; null when one's did not. With another source's key, its Scenes still come in. */
async function importRefused(host: Host): Promise<string | null> {
  if (await thePornDBOnlyInstall(host)) {
    if ((await readSetup(host.kv)).thePornDB !== "rejected") return null;
    return notImported("ThePornDB rejected the API token");
  }
  const { keys, boxes } = await importing(host);
  if (boxes.length === 0 || boxes.some(({ source }) => keys[source] !== "rejected")) return null;
  return notImported(boxes.map(({ name }) => `${name} rejected the API key`).join(" and "), boxes.length > 1 ? "their" : "its");
}

const notImported = (why: string, whose = "its"): string => `${why}, so ${whose} Scenes are not being imported. Correct it in the first step, then press Start importing.`;

/** **Start importing**, as the Status page's button, in the words the wizard shows. */
export async function startImportAction(host: Host, now = Date.now()): Promise<SetupActionReply> {
  // A refused key may have been corrected since: its source is asked again.
  if ((await importRefused(host)) !== null) {
    await carryOnOnceAccepted(host, () => sourceTest(host), now);
    const refused = await importRefused(host);
    if (refused !== null) return { ok: false, detail: refused };
  }
  const { boxes } = await importing(host);
  if (boxes.length === 0 && !(await thePornDBOnlyInstall(host))) return { ok: false, detail: `${ADD_A_KEY} first.` };
  const answer = await syncNowAction(host, now);
  if ("job" in answer && answer.job) return { ok: true, detail: (await noDays(host, boxes)) ?? FIRST_SCENES, job: answer.job };
  return { ok: answer.toast.kind !== "error", detail: answer.toast.text.replace(/\.?$/, ".") };
}

/**
 * The import step passes once the import is running, with how far it has got; until then it
 * waits, checking every 4 s.
 */
export async function startImportTest(host: Host): Promise<SetupReply> {
  const refused = await importRefused(host);
  if (refused !== null) return { ok: false, detail: refused };
  if (await thePornDBOnlyInstall(host)) {
    const [{ newScenes }, record, work] = await Promise.all([windowProgress(host, Date.now()), readSetup(host.kv), readWorkFacts(host)]);
    const imported = record.newScenesKept !== undefined || record.studioImported !== undefined;
    if (!imported && !(await thePornDBOn(host))) return { ok: false, detail: THEPORNDB_OFF };
    if (newScenes === null) return { ok: imported, detail: `${NO_THEPORNDB_DAYS}.` };
    if (!imported && newScenesStopped(work, record)) return { ok: false, detail: `${NEW_SCENES_START}.` };
    if (record.newScenesAsked === undefined && !imported) return { ok: false, detail: "Press Start importing." };
    return { ok: true, detail: `New ThePornDB Scenes: ${newScenes}.` };
  }
  const { boxes: all, states, keys } = await importing(host);
  // One whose key was refused stands still beside another: the first step says so.
  const boxes = all.filter(({ source }) => keys[source] !== "rejected");
  if (boxes.length === 0 || boxes.some((b) => !b.started)) return { ok: false, detail: "Press Start importing." };
  const none = await noDays(host, boxes);
  if (none !== null) return { ok: true, detail: none };
  if (boxes.every((b) => b.finished)) return { ok: true, detail: "The newest Scenes are imported. New ones are added every hour." };
  const progress = importingNow(states.stashdb, states.javstash);
  return progress ? { ok: true, detail: `Importing: ${progress} so far.` } : { ok: false, detail: `${importStarts(boxes.filter((b) => !b.finished).map((b) => b.name))}.` };
}

/** What one half of the sources step found: a line for each thing set up, and one for each left to do or know. */
interface Found {
  ok: boolean;
  set: string[];
  left: string[];
}

/**
 * The sources step passes once Ether lists an enabled indexer and no addon entered needs the Owner: one that is down does not.
 * A line for each thing, those left to do first and a blank line under them: the wizard keeps line breaks (`SetupWizard.tsx`, v0.4.2).
 */
export async function sourcesTest(host: Host, now = Date.now()): Promise<SetupReply> {
  const found = [await indexersFound(host), await addonsFound(host, now)];
  // What the step waits for comes before advice it passes without.
  const waitingFirst = [...found].sort((a, b) => Number(a.ok) - Number(b.ok));
  const parts = [waitingFirst.flatMap((f) => f.left), found.flatMap((f) => f.set)];
  return { ok: found.every((f) => f.ok), detail: parts.filter((lines) => lines.length > 0).map((lines) => lines.join("\n")).join("\n\n") };
}

async function indexersFound(host: Host): Promise<Found> {
  const indexers = await listedIndexers(host);
  // Null when Ether's listing failed.
  if (indexers === null) return { ok: false, set: [], left: ["Ether did not list its indexers. Check again in a moment."] };
  if (indexers.length === 0) return { ok: false, set: [], left: ["No indexer is set up in Ether yet. Add one in Sources, then come back here."] };
  await noteSetup(host, "indexerListed");
  const { indexerSearched, indexerAnswered } = await readSetup(host.kv);
  const names = indexers.map((i) => i.indexer ?? i.indexerId ?? "unnamed");
  const shown = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${n(names.length - 3)} more` : names.join(", ");
  const debrid = await debridOn(host);
  // Ether tells a plugin whether debrid is on, not whether a Usenet provider is set up.
  const usenet = indexers.some((i) => i.kind === "newznab");
  return {
    ok: true,
    set: [`Indexers: ${shown}`, ...(debrid ? ["Debrid service: on"] : [])],
    left: [
      ...(debrid ? [] : [usenet ? "Usenet releases play through your Usenet provider. Add a debrid service in Sources to play torrents too." : "Add a debrid service in Sources: torrents play through it."]),
      ...(indexerSearched !== undefined && indexerAnswered === undefined ? ["No indexer has answered a search yet."] : []),
    ],
  };
}

/** Whether the owner's debrid service is on (`sources.resolve({kind: "debrid"})`, Ether v0.3.19). */
async function debridOn(host: Host): Promise<boolean> {
  try {
    const answer = (await host.sources?.resolve({ kind: "debrid" })) as { enabled?: boolean } | undefined;
    return answer?.enabled === true;
  } catch {
    return false;
  }
}

/** What the sources step says of the addons entered there; nothing when none is. A newer Ether approves a site as its link is saved; v0.4.2 waits for the Owner's press. */
async function addonsFound(host: Host, now: number): Promise<Found> {
  const checked = await checkAddons(host, now);
  if (!checked) return { ok: true, set: [], left: [] };
  const { ready, waiting, problems, unanswered } = checked;
  const typed = waiting.filter((host) => /^(?:\[|\d+(?:\.\d+){3}(?::|$))/.test(host));
  const listed = waiting.filter((host) => !typed.includes(host));
  return {
    ok: waiting.length === 0 && problems.length === 0,
    set: ready.length > 0 ? [`Addons ready: ${ready.join(", ")}`] : [],
    left: [
      ...(listed.length > 0 ? [`Press Approve on this plugin's Settings tab for: ${listed.join(", ")}`] : []),
      ...(typed.length > 0 ? [`Type on the Settings tab, under Approved addresses: ${typed.join(", ")}`] : []),
      ...problems,
      ...unanswered,
    ],
  };
}

/**
 * The connect step passes once StashFlow, Kodi or a VR player has reached the plugin, or a Scene has played in
 * Vela. Ether checks it only once a Stash sign-in is made in the step (`SetupWizard.tsx`, v0.4.2), so an Owner with Vela or a
 * VR player alone skips it. StashFlow's or Kodi's request is also the only proof the Stash app is on in Ether's Apps: Ether starts a plugin's adapter turned off and
 * tells the plugin nothing of the switch, and while it is off the step's sign-in fails with "app
 * unavailable" (ether#1358, reported there on v0.4.0).
 */
export async function connectedTest(host: Host): Promise<SetupReply> {
  const record = await readSetup(host.kv);
  return record[APP_SERVED] !== undefined
    ? { ok: true, detail: "An app has connected." }
    : { ok: false, detail: "Waiting for StashFlow, Kodi, Vela or a VR player. In StashFlow, add a server with the sign-in's Server address and Access token (Bearer Token). If the sign-in says app unavailable, Stash is still off in Apps. In Vela, play a Scene." };
}

/** The last step passes once a Scene has played. */
export async function playTest(host: Host): Promise<SetupReply> {
  const record = await readSetup(host.kv);
  return record.scenePlayed !== undefined ? { ok: true, detail: "A Scene has played. You are set up." } : { ok: false, detail: "Waiting for a Scene to play." };
}
