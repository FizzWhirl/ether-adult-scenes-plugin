// The Test button in Ether's drawer (`/ether/test`): the set-up checklist's verdict in a sentence
// or two, agreeing with the Status page. Driven through the route Ether calls; only `{ok, message}`
// and the Status page's own words are asserted.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HELD_COUNTS_KEY } from "../src/catalogue/held-counts.ts";
import { ENABLED_SETTING } from "../src/catalogue/integration.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { handle } from "../src/plugin.ts";
import { STATUS_PAGE, type StatusPage } from "../src/status/page.ts";
import { httpOf, MemoryHost, notApproved } from "../src/testing/memory-host.ts";
import { ADDONS, addressesOf, manifestAt } from "../src/testing/stremio-addons.ts";
import { MIN, put } from "./status-helpers.ts";

interface World {
  /** StashDB accepts the key (default), rejects it, or does not answer. */
  stashdb?: "accepts" | "rejects" | "down";
  /** The Tag and Studio names StashDB knows. */
  known?: string[];
  /** Hint providers (by a part of their address) that do not answer. */
  hintsDown?: string[];
  /** Those whose host the Owner has not approved in Ether. */
  unapproved?: string[];
  /** No addon is at the addresses entered. */
  mistyped?: boolean;
  settings?: Record<string, unknown>;
}

/** An install with a key saved, StashDB and the Hint providers answering over the host's HTTP. */
function install({ stashdb = "accepts", known = [], hintsDown = [], unapproved = [], mistyped = false, settings = {} }: World = {}): MemoryHost {
  const h = new MemoryHost();
  h.secrets.set("stashdbApiKey", "key");
  (h as unknown as { settings: unknown }).settings = { get: () => ({ ...settings }) };
  (h as unknown as { http: unknown }).http = httpOf((request: HostFetchRequest) => {
    if (request.url.endsWith("/manifest.json")) {
      if (hintsDown.some((part) => request.url.includes(part))) throw new Error("did not answer in time");
      if (unapproved.some((part) => request.url.includes(part))) throw notApproved(request.url);
      if (mistyped) return { status: 200, headers: {}, body: "<html>" };
      return { status: 200, headers: {}, body: manifestAt(request.url) ?? '{"id":"an.addon","name":"Plain Addon"}' };
    }
    if (stashdb === "down") throw new Error("timeout");
    if (stashdb === "rejects") return { status: 401, headers: {}, body: "" };
    const { query, variables } = JSON.parse(request.body ?? "{}") as { query: string; variables: Record<string, string> };
    if (query.startsWith("query Named")) {
      const data = Object.fromEntries(Object.entries(variables).map(([k, name]) => [k, known.includes(name) ? { id: name, name } : null]));
      return { status: 200, headers: {}, body: JSON.stringify({ data }) };
    }
    return { status: 200, headers: {}, body: JSON.stringify({ data: { version: { version: "v0.10.3" }, me: { name: "x", roles: ["READ"] } } }) };
  });
  return h;
}

/** Set-up finished: all six steps recorded, 4,321 Scenes Available, synced 12 minutes ago. */
function setUp(world: World = {}): MemoryHost {
  const h = install(world);
  put(h, "setup/progress", { v: 1, key: "accepted", importStarted: 1, importFinished: 2, indexerAnswered: 3, stashflowServed: 4, scenePlayed: 5, finished: 5 });
  put(h, "catalogue/state", { version: 1, scenesSince: "2026-11-22T10:00:00Z", editsSince: "2026-11-22T10:00:00Z", lastFinished: new Date(Date.now() - 12 * MIN).toISOString(), lastError: null, run: null });
  put(h, HELD_COUNTS_KEY, { v: 1, at: Date.now(), scenes: 12_345, available: 4321, thePornDB: 0, thePornDBStudios: 0 });
  return h;
}

const WORKING = "Working: 4,321 Scenes Available, synced 12 minutes ago.";

const test = async (h: MemoryHost) => (await handle({ method: "POST", path: "/ether/test" }, h)).body as unknown as { ok: boolean; message: string };
const page = async (h: MemoryHost) => (await handle({ method: "GET", path: STATUS_PAGE }, h)).body as unknown as StatusPage;

describe("the Test button", () => {
  it("with no key, is not ok and says step 1's instruction", async () => {
    const h = new MemoryHost();
    const answer = await test(h);
    assert.deepEqual(answer, {
      ok: false,
      message: "Save a Catalogue source's key on its card on Ether's Integrations page. An invite key can be found in StashDB's guide or on JAVStash's Discord; ThePornDB needs a free account.",
    });
    assert.equal(answer.message, (await page(h)).data.setup[0]!.value, "as the Status page's first step says");
  });

  it("with a key StashDB rejects, is not ok and says the problem and its fix, nothing else", async () => {
    const h = install({ stashdb: "rejects", settings: { excludeTags: ["Virtul Realty"] }, hintsDown: ["/"] });
    const answer = await test(h);
    assert.deepEqual(answer, { ok: false, message: "StashDB rejected the API key: check it on StashDB's card on Ether's Integrations page." });
    assert.equal(answer.message, (await page(h)).data.setup[0]!.value, "as the Status page's first step says");
  });

  it("set up, with a key StashDB now rejects or none, is not ok and says the Status page's Needs attention row, nothing else", async () => {
    const rejected = setUp({ stashdb: "rejects", settings: { excludeTags: ["Virtul Realty"] }, hintsDown: ["/"] });
    const answer = await test(rejected);
    assert.deepEqual(answer, { ok: false, message: "StashDB rejected the API key; check it on StashDB's card on Ether's Integrations page." });
    assert.equal(answer.message, (await page(rejected)).data.attention[0]!.value);

    const removed = setUp();
    removed.secrets.delete("stashdbApiKey");
    const none = await test(removed);
    assert.deepEqual(none, { ok: false, message: "Add the API key of StashDB, ThePornDB or JAVStash on its card on Ether's Integrations page." });
    assert.equal(none.message, (await page(removed)).data.attention[0]!.value);
  });

  it("when StashDB does not answer, is not ok, says so, and leaves the key's step as it was", async () => {
    const h = setUp({ stashdb: "down" });
    assert.deepEqual(await test(h), { ok: false, message: "StashDB did not answer, so the key was not checked. Press Test again in a few minutes." });
    assert.equal((await page(h)).data.summary, WORKING, "set-up is still finished");
  });

  it("mid set-up with a working key, is ok and names the step the Status page says is next", async () => {
    const h = install();
    assert.deepEqual(await test(h), { ok: true, message: "Next is Choose what to import, in the plugin's setup, on its Overview tab." });
    const next = async () => (await page(h)).data.setup.find((r) => r.value !== "Done")!.label;
    assert.equal(await next(), "2. Choose what to import");

    put(h, "setup/progress", { v: 1, key: "accepted", importStarted: 1, importFinished: 2, indexerAnswered: 3 });
    assert.deepEqual(await test(h), { ok: true, message: "Next is Connect an app, in the plugin's setup, on its Overview tab." });
    assert.equal(await next(), "5. Connect an app");
  });

  it("set up, is ok and says Working with the Available count and the last sync, as the Status page does", async () => {
    const h = setUp();
    // What the old message listed, all being well: none of it is said now.
    put(h, "prewarm/queue", { version: 1, ids: ["a", "b", "c"] });
    put(h, "prewarm/state", { version: 1, done: [], prewarmed: 0, nothing: 0, skipped: 0, retries: [{ id: "x", firstAt: 1, retried: 0, dueAt: Date.now() + MIN }] });
    const answer = await test(h);
    assert.deepEqual(answer, { ok: true, message: WORKING });
    assert.equal(answer.message, (await page(h)).data.summary);
    assert.doesNotMatch(answer.message, /wait|searched again|learned|Storage|Hint|key works/i);
  });

  it("says when a source that is on last synced, not one whose card is off, as the Status page does", async () => {
    const settings: Record<string, unknown> = { [ENABLED_SETTING]: false };
    const h = setUp({ settings });
    const state = JSON.parse((await h.kv.get("catalogue/state"))!) as Record<string, unknown>;
    put(h, "catalogue/state", { ...state, lastFinished: new Date(Date.now() - 21 * 24 * 60 * MIN).toISOString() });
    const summary = async () => (await page(h)).data.summary;
    assert.equal(await summary(), "Working: 4,321 Scenes Available, synced 21 days ago.", "no other source has a key");
    h.secrets.set("theporndbApiKey", "t");
    put(h, "theporndb/sync", { v: 1, lastFinished: Date.now() - 10 * MIN });
    assert.equal(await summary(), "Working: 4,321 Scenes Available, synced 10 minutes ago.");
    assert.ok((await test(h)).message.startsWith(await summary()));
  });

  it("set up with nothing imported, says so and how to import, as the Status page does", async () => {
    const h = install();
    put(h, "setup/progress", { v: 1, key: "accepted", indexerAnswered: 3, stashflowServed: 4, scenePlayed: 5, finished: 5 });
    const answer = await test(h);
    assert.match(answer.message, /^Nothing is imported yet\. Press Start importing in the plugin's setup, on its Overview tab/);
    assert.equal(answer.message, (await page(h)).data.summary);
  });

  it("says which Stremio addons do not answer: ok for one read before, not for one whose link never worked", async () => {
    const three = addressesOf(...ADDONS);
    assert.deepEqual(await test(setUp({ settings: three })), { ok: true, message: WORKING });
    assert.deepEqual(await test(setUp({ hintsDown: ["numbers"], settings: three })), { ok: false, message: `${WORKING} The Stremio addon on numbers.example has not answered: check its link.` });
    const read = setUp({ settings: three });
    await test(read);
    (read as unknown as { http: unknown }).http = (setUp({ hintsDown: ["numbers"], settings: three }) as unknown as { http: unknown }).http;
    assert.deepEqual(await test(read), { ok: true, message: `${WORKING} Numbers Addon did not answer.` });
    assert.equal((await test(setUp({ hintsDown: ["/"] }))).message, WORKING, "none entered: none is asked");
  });

  it("names the sites of Stremio addons the Owner has still to approve, and an addon it can read nothing of", async () => {
    const waiting = await test(setUp({ unapproved: ["scenes", "names"], settings: addressesOf(...ADDONS) }));
    assert.deepEqual(waiting, { ok: true, message: `${WORKING} Stremio addons wait for your approval on this plugin's Overview or Settings tab: scenes.example, names.example.` });
    const plain = await test(setUp({ settings: { addonAddresses: [{ address: "https://plain.example/a-secret/manifest.json" }] } }));
    assert.equal(plain.message, `${WORKING} Plain Addon has nothing this plugin can read.`);
    const mistyped = await test(setUp({ mistyped: true, settings: addressesOf(ADDONS[0]!) }));
    assert.equal(mistyped.message, `${WORKING} No Stremio manifest was found at the link on scenes.example.`);
  });

  it("mentions storage only when it is nearly full, in the Status page's words", async () => {
    const h = setUp();
    h.kvQuotaBytes = 100_000;
    assert.doesNotMatch((await test(h)).message, /storage/i);
    await h.kv.put("x", "x".repeat(92_000));
    const answer = await test(h);
    assert.equal(answer.ok, true, "a warning, not a failure");
    assert.match(answer.message, /^This plugin's storage is 9\d% full\. Once it is full, its oldest Releases are dropped, and found again when played\. Storage: /);
    const status = await page(h);
    assert.equal(answer.message, status.data.attention[0]!.value);
    assert.equal(status.data.summary, "4,321 Scenes Available, synced 12 minutes ago. See Needs attention.");
  });

  it("is not ok when the last sync failed, and says why as the Status page does", async () => {
    const h = setUp();
    put(h, "catalogue/state", { version: 1, scenesSince: null, editsSince: null, run: null, lastFinished: null, lastError: { failure: "unreachable", message: "StashDB: timeout", at: "2026-11-20T10:00:00Z" } });
    const answer = await test(h);
    assert.equal(answer.ok, false);
    assert.match(answer.message, /^StashDB did not answer \d+ days ago\. Nothing to do: the sync is tried again within 15 minutes, and your Scenes still browse and play\.$/);
    const status = await page(h);
    assert.equal(answer.message, status.data.attention[0]!.value);
    // The page's one line gives the same facts without a verdict, so the two never give two answers.
    assert.equal(status.data.summary, "4,321 Scenes Available, not synced yet. See Needs attention.");
    assert.doesNotMatch(`${status.data.summary} ${answer.message}`, /Working/);
  });

  it("appends storage when nearly full to another problem's verdict", async () => {
    const h = setUp();
    h.kvQuotaBytes = 100_000;
    await h.kv.put("x", "x".repeat(92_000));
    put(h, "catalogue/state", { version: 1, scenesSince: null, editsSince: null, run: null, lastFinished: null, lastError: { failure: "unreachable", message: "StashDB: timeout", at: "2026-11-20T10:00:00Z" } });
    const answer = await test(h);
    assert.equal(answer.ok, false);
    assert.match(answer.message, /^StashDB did not answer .+ This plugin's storage is 9\d% full\. .+ keys\.$/);
    const rows = (await page(h)).data.attention.map((r) => r.value);
    assert.equal(answer.message, rows.join(" "), "the Status page's two rows");
    // A scan held back is the page's row and health's reason, not Test's: only storage is appended.
    put(h, "local/scan", { v: 2, held: { at: Date.now(), files: 12, reasons: ["12 of 20 files are gone"], sample: ["a.mp4"] } });
    assert.doesNotMatch((await test(h)).message, /scan/i);
  });

  it("names a left-out Tag or Studio StashDB does not know, and is not ok", async () => {
    const world = { known: ["Virtual Reality", "Vixen"] };
    const fine = await test(setUp({ ...world, settings: { excludeTags: ["Virtual Reality"], excludeStudios: ["Vixen"] } }));
    assert.deepEqual(fine, { ok: true, message: WORKING });
    const tag = await test(setUp({ ...world, settings: { excludeTags: ["Virtual Reality", "Virtul Realty"] } }));
    assert.deepEqual(tag, { ok: false, message: `${WORKING} What to import: Tags StashDB does not know: Virtul Realty. Check the spelling.` });
    const studio = await test(install({ ...world, settings: { excludeStudios: ["Vixn"] } }));
    assert.deepEqual(studio, { ok: false, message: "Next is Choose what to import, in the plugin's setup, on its Overview tab. What to import: Studios StashDB does not know: Vixn. Check the spelling." });
  });

  it("names no button or page that has moved", async () => {
    for (const h of [new MemoryHost(), install(), setUp(), setUp({ stashdb: "rejects" })]) {
      assert.doesNotMatch((await test(h)).message, /Build or sync now|see the Status page/);
    }
  });
});
