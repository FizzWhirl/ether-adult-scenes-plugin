// Set-up with either Catalogue source (#18): the Status page's checklist, the Test button, Needs
// attention, health and Ether's setup wizard, with a StashDB key, a ThePornDB token, or both.
// Driven through the routes a real Ether calls; only what the Owner sees is asserted.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it, mock } from "node:test";

import type { HostFetchRequest } from "../src/host.ts";
import { handle } from "../src/plugin.ts";
import { STATUS_PAGE, type StatusPage } from "../src/status/page.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid, isThePornDB } from "../src/testing/fake-theporndb.ts";
import { fakeSources, httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { runBackgroundWork, STASH_GRAPHQL, stashGraphQL, thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbSite } from "../src/theporndb/client.ts";
import { THEPORNDB_INDEX_KEY, type ThePornDBIndex } from "../src/theporndb/index-state.ts";
import { THEPORNDB_ENABLED_SETTING, THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";

const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));

const T0 = Date.parse("2026-12-18T10:00:00Z");
const DAY = 86_400_000;
const STASHDB_PLACE = "StashDB's card on Ether's Integrations page";
const TPDB_PLACE = "ThePornDB's card on Ether's Integrations page";

/** Past ThePornDB's pace (one request every 3 s), so the next check is asked at once. */
const later = () => mock.timers.setTime(Date.now() + 5_000);

type Row = { key: string; label: string; value: string; tone: string };
const page = async (h: MemoryHost) => (await handle({ method: "GET", path: STATUS_PAGE }, h)).body as unknown as StatusPage;
const rows = async (h: MemoryHost) => (await page(h)).data.setup as Row[];
const done = (setup: Row[]) => setup.map((r) => r.value === "Done");
const health = async (h: MemoryHost) => (await handle({ method: "GET", path: "/ether/health" }, h)).body as { status: string; reason: string };
const testButton = async (h: MemoryHost) => (await handle({ method: "POST", path: "/ether/test" }, h)).body as unknown as { ok: boolean; message: string };
const wizard = async (h: MemoryHost, path: string) => (await handle({ method: "POST", path, body: JSON.stringify({ step: "x", fields: {} }) }, h)).body as unknown as { ok: boolean; detail: string; fields?: Record<string, string> };
const sourceStep = manifest.ether.contributes.setup.steps[0] as { key: string; title: string; body: string; fields: string[]; fieldHelp: Record<string, string>; test: string; required: boolean };

/** An install with either key or both; StashDB and ThePornDB each accept the right one. */
function install(keys: { stashdb?: string; tpdb?: string }) {
  const tpdb = new FakeThePornDB(() => Date.now());
  const h = new MemoryHost();
  if (keys.stashdb) h.secrets.set("stashdbApiKey", keys.stashdb);
  if (keys.tpdb) h.secrets.set(THEPORNDB_KEY_SECRET, keys.tpdb);
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false }) };
  (h as unknown as { http: unknown }).http = httpOf((request: HostFetchRequest) => {
    if (isThePornDB(request.url)) return tpdb.fetch(request);
    if (request.headers?.ApiKey !== "key") return { status: 401, headers: {}, body: "" };
    return { status: 200, headers: {}, body: JSON.stringify({ data: { version: { version: "v0.10.3" }, me: { name: "x", roles: ["READ"] }, queryScenes: { count: 0, scenes: [] }, queryEdits: { count: 0, edits: [] } } }) };
  });
  return { h, tpdb };
}

describe("1. Connect a Catalogue source", () => {
  it("asks a fresh install for either key, saying which to choose", async () => {
    const h = new MemoryHost();
    const setup = await rows(h);
    assert.equal(setup[0]!.label, "1. Connect a Catalogue source");
    assert.equal(
      setup[0]!.value,
      "Save a Catalogue source's key on its card on Ether's Integrations page. An invite key can be found in StashDB's guide or on JAVStash's Discord; ThePornDB needs a free account.",
    );
    assert.deepEqual(await health(h), { status: "attention", reason: "Add the API key of StashDB, ThePornDB or JAVStash on its card on Ether's Integrations page." });
  });

  it("is done with a ThePornDB token alone", async () => {
    const { h } = install({ tpdb: FakeThePornDB.TOKEN });
    assert.equal(done(await rows(h))[0], true);
    assert.equal((await health(h)).status, "ok");
  });

  it("names ThePornDB when it rejects the token, on the checklist, Test, health and the wizard", withClock(T0, async () => {
    const { h } = install({ tpdb: "wrong" });
    const test = await testButton(h);
    assert.equal(test.ok, false);
    assert.equal(test.message, `ThePornDB rejected the API token: check it on ${TPDB_PLACE}.`);
    const setup = await rows(h);
    assert.equal(setup[0]!.value, test.message);
    assert.deepEqual(await health(h), { status: "attention", reason: `ThePornDB rejected the API token; check it on ${TPDB_PLACE}.` });
    later();
    const answer = await wizard(h, sourceStep.test);
    assert.equal(answer.ok, false);
    assert.deepEqual(answer.fields, { theporndbApiKey: "ThePornDB rejected this token." });
  }));

  it("with both keys, shows and counts both: one rejected is not done, and is named", withClock(T0, async () => {
    const { h } = install({ stashdb: "key", tpdb: "wrong" });
    const test = await testButton(h);
    assert.equal(test.ok, false);
    assert.equal(test.message, `ThePornDB rejected the API token: check it on ${TPDB_PLACE}.`);
    assert.equal(done(await rows(h))[0], false);
    later();
    const answer = await wizard(h, sourceStep.test);
    assert.equal(answer.ok, false);
    assert.equal(answer.detail, "StashDB accepted the key. ThePornDB rejected the API token.");
    assert.deepEqual(answer.fields, { theporndbApiKey: "ThePornDB rejected this token." });
  }));

  it("with both keys accepted, is done and the wizard names both", withClock(T0, async () => {
    const { h } = install({ stashdb: "key", tpdb: FakeThePornDB.TOKEN });
    const answer = await wizard(h, sourceStep.test);
    assert.deepEqual(answer, { ok: true, detail: "StashDB accepted the key. ThePornDB accepted the API token. Continue to the next step." });
    assert.equal(done(await rows(h))[0], true);
    later();
    const test = await testButton(h);
    assert.deepEqual(test, { ok: true, message: "Next is Choose what to import, in the plugin's setup, on its Overview tab. ThePornDB accepted the API token." });
  }));

  it("with StashDB rejected beside a good ThePornDB token, names StashDB", withClock(T0, async () => {
    const { h } = install({ stashdb: "bad", tpdb: FakeThePornDB.TOKEN });
    const test = await testButton(h);
    assert.equal(test.ok, false);
    assert.equal(test.message, `StashDB rejected the API key: check it on ${STASHDB_PLACE}. ThePornDB accepted the API token.`);
    later();
    const answer = await wizard(h, sourceStep.test);
    assert.deepEqual(answer.fields, { stashdbApiKey: "StashDB rejected this key." });
  }));

  it("the wizard's step collects each source's key, stays the one required step, and keeps its key", () => {
    // Ether stores a step's result by its key: renamed, every install's passed step would be pending again.
    assert.equal(sourceStep.key, "stashdb");
    assert.equal(sourceStep.title, "Connect a Catalogue source");
    assert.deepEqual(sourceStep.fields, ["stashdbApiKey", "theporndbApiKey", "javstashApiKey"]);
    assert.equal(sourceStep.required, true);
    // Where an invite is got: StashDB's own page, as it replaces its keys (#295), and JAVStash's Discord, as Stash's list of stash-boxes links to it.
    assert.ok(sourceStep.body.includes("An invite key for StashDB can be found in [its guide](https://guidelines.stashdb.org/docs/faq_getting-started/stashdb/accessing-stashdb/), and one for JAVStash on [its Discord](https://discord.gg/jq2anJbxDb)."));
    // Whoever is at a key's field has an account.
    for (const help of Object.values(sourceStep.fieldHelp)) assert.doesNotMatch(help, /invite/);
  });

  it("the wizard's step fails with no key saved, and says to save either", async () => {
    const answer = await wizard(new MemoryHost(), sourceStep.test);
    assert.deepEqual(answer, { ok: false, detail: "Save the API key of StashDB, ThePornDB or JAVStash, or of several, then press Check the keys." });
  });
});

describe("a ThePornDB-only install", () => {
  const network: TpdbSite = { uuid: tpdbUuid(10, 1), id: 10, parent_id: null, network_id: null, name: "Blue Network", url: null };
  const harbour: TpdbSite = { uuid: tpdbUuid(11, 1), id: 11, parent_id: 10, network_id: 10, name: "Harbour Studio", url: null, network, parent: network };

  it("says what really happens in Choose what to import, and offers the button", async () => {
    const { h } = install({ tpdb: FakeThePornDB.TOKEN });
    const setup = await rows(h);
    assert.deepEqual(done(setup), [true, false, false, false, false, false]);
    // Choose what to import is next, then the press.
    assert.match(setup[1]!.value, /^Optional\. Choose what to import in the plugin's settings\./);
    assert.match(setup[1]!.value, /Then press Start importing\.$/);
    assert.equal(setup[2]!.value, "Not done yet");
    assert.deepEqual(await testButton(h), { ok: true, message: "Next is Choose what to import, in the plugin's setup, on its Overview tab. ThePornDB accepted the API token." });
    assert.match(JSON.stringify((await page(h)).spec), /"action":"catalogue"/, "Start importing takes ThePornDB's Recent days");
  });

  it("the wizard's build step waits for the press, then passes with the walk's progress", async () => {
    const { h } = install({ tpdb: FakeThePornDB.TOKEN });
    assert.deepEqual(await wizard(h, "/ether/v1/setup/start"), { ok: false, detail: "Press Start importing." });
    const action = (await handle({ method: "POST", path: "/ether/action/start-import" }, h)).body as unknown as { ok: boolean; detail: string };
    assert.equal(action.ok, true);
    assert.match(action.detail, /^The first Scenes show within a minute/);
    const test = await wizard(h, "/ether/v1/setup/start");
    assert.equal(test.ok, true);
    assert.match(test.detail, /^New ThePornDB Scenes: \d of 30 days/);
  });

  it("reaches Play a Scene through the checklist, and is then Working", withClock(T0, async () => {
    const tpdb = new FakeThePornDB(() => Date.now());
    tpdb.sites = [network, harbour];
    tpdb.scenes = Array.from({ length: 5 }, (_, i) => ({ ...tpdbScene(i + 1, new Date(T0 - (i + 1) * DAY).toISOString().slice(0, 10), T0 - DAY), site: harbour }));
    const w = thePornDBInstall(tpdb);
    w.h.sources = fakeSources({ search: () => [] });

    let setup = await rows(w.h);
    assert.equal(setup[0]!.value, "Done");

    // A Viewer connects and favourites a Studio: it is imported, and steps 2 and 3 are done.
    await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "12" }, body: JSON.stringify({ operationName: "Version", query: "query Version { x }", variables: {} }) }, w.h);
    await stashGraphQL(w, "UpdateStudioFavorite", "mutation UpdateStudioFavorite($id: ID!, $favorite: Boolean!) { studioUpdate(input: { id: $id, favorite: $favorite }) { id favorite } }", { id: `tpdb-${network.uuid}`, favorite: true });
    await runBackgroundWork(w);
    setup = await rows(w.h);
    assert.deepEqual(done(setup), [true, true, true, true, true, false]);
    assert.equal(setup[5]!.value, "Open a Scene in your app and press Play. In Vela, this is done once you pause it or it ends.");

    const played = w.kept()[0]!.id;
    await stashGraphQL(w, "SceneAddPlay", "mutation SceneAddPlay($id: ID!) { sceneAddPlay(id: $id) { count } }", { id: played });
    const body = await page(w.h);
    assert.equal(body.data.setup.length, 6);
    assert.match(String(body.data.summary), /^Working: /);
    assert.doesNotMatch(String(body.data.summary), /not synced yet/);
  }));
});

describe("the Status page's Catalogue panel names each source's sync (#19)", () => {
  const catalogue = async (h: MemoryHost) => (await page(h)).data.catalogue as Row[];

  it("with ThePornDB alone, shows ThePornDB's sync and no StashDB sync or key it never had", async () => {
    const { h } = install({ tpdb: FakeThePornDB.TOKEN });
    await h.kv.put("theporndb/held", "1");
    const rows = await catalogue(h);
    assert.deepEqual(rows.map((r) => r.label), ["Scenes in Ether", "Scene index", "Last ThePornDB sync", "ThePornDB's days to import"]);
    assert.doesNotMatch(JSON.stringify(rows), /StashDB|first build/);
  });

  it("with both keys, says which sync each row is", async () => {
    const { h } = install({ stashdb: "key", tpdb: FakeThePornDB.TOKEN });
    await h.kv.put("theporndb/held", "1");
    await h.kv.put("setup/progress", JSON.stringify({ v: 1, importStarted: 1 }));
    const rows = await catalogue(h);
    assert.deepEqual(rows.map((r) => r.label), ["Scenes in Ether", "Last StashDB sync", "Next StashDB sync", "Scene index", "Last ThePornDB sync", "ThePornDB's days to import"]);
  });
});

describe("Start importing with StashDB's days to import at 0", () => {
  it("says that none is imported, not that the first Scenes show within a minute", async () => {
    const { h } = install({ stashdb: "key" });
    (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0 }) };
    const none = "StashDB's days to import is 0, so its newest Scenes are not imported into Ether. Lists show them all the same.";
    assert.deepEqual(await wizard(h, "/ether/v1/setup/start"), { ok: false, detail: "Press Start importing." });
    const pressed = await wizard(h, manifest.ether.contributes.setup.steps.find((s: { key: string }) => s.key === "start").action);
    assert.deepEqual({ ok: pressed.ok, detail: pressed.detail }, { ok: true, detail: none });
    assert.deepEqual(await wizard(h, "/ether/v1/setup/start"), { ok: true, detail: none });
    await h.kv.put("setup/progress", JSON.stringify({ v: 1, importStarted: 1, importFinished: 2 }));
    assert.deepEqual(await wizard(h, "/ether/v1/setup/start"), { ok: true, detail: none });
  });
});

describe("the Status page's Scene index row, of ThePornDB", () => {
  const index = async (h: MemoryHost) => (await rowsOf(h)).find((r) => r.key === "index")?.value;
  const rowsOf = async (h: MemoryHost) => (await page(h)).data.catalogue as Row[];
  const begun = async (h: MemoryHost) => h.kv.put(THEPORNDB_INDEX_KEY, JSON.stringify({ v: 1, read: 40, platforms: {}, changedFrom: 1 } satisfies ThePornDBIndex));

  it("says that a walk under way waits for its token, or its card, and not that lists grow", async () => {
    const { h } = install({ tpdb: FakeThePornDB.TOKEN });
    const set = (settings: Record<string, unknown>) => void ((h as unknown as { settings: unknown }).settings = { get: () => settings });
    await begun(h);
    assert.match((await index(h))!, /^ThePornDB: 0 studio Scenes so far, the newest first\. Lists and their counts grow as it fills$/);
    set({ [THEPORNDB_ENABLED_SETTING]: false });
    assert.equal(await index(h), "ThePornDB: 0 studio Scenes so far, the newest first. Waits: ThePornDB is turned off on ThePornDB's card on Ether's Integrations page");
    set({});
    h.secrets.delete(THEPORNDB_KEY_SECRET);
    await h.kv.put("setup/progress", JSON.stringify({ v: 1, thePornDB: "accepted" }));
    assert.equal(await index(h), "ThePornDB: 0 studio Scenes so far, the newest first. Waits for a ThePornDB API token on ThePornDB's card on Ether's Integrations page");
  });

  it("is not there for a token never saved", async () => {
    const { h } = install({ stashdb: "key" });
    assert.equal(await index(h), "StashDB: starts soon. Lists and their counts grow as it fills");
  });
});

describe("a StashDB-only install sees no change in its steps' meaning", () => {
  it("has a Start importing button, and Choose what to import waits for the press", async () => {
    const { h } = install({ stashdb: "key" });
    const setup = await rows(h);
    assert.deepEqual(done(setup), [true, false, false, false, false, false]);
    assert.match(setup[1]!.value, /^Optional\. Choose what to import in the plugin's settings\. Then press Start importing\.$/);
    assert.match(JSON.stringify((await page(h)).spec), /"action":"catalogue"/);
  });
});
