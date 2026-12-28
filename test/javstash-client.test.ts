// JAVStash's client (`src/javstash/client.ts`) keeps JAVStash's rules for applications itself, as
// breaking one loses the Owner's access (docs/javstash/spec.md, "JAVStash's rules"). Asserted: what JAVStash is sent, and when.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import type { HostFetchRequest, HostFetchResponse } from "../src/host.ts";
import { createJavStash, JAVSTASH_GAP_MS, JAVSTASH_URL } from "../src/javstash/client.ts";
import { JAVSTASH_KEY_SECRET, JAVSTASH_TEST_ROUTE } from "../src/javstash/key.ts";
import { PLUGIN_VERSION } from "../src/plugin-id.ts";
import { handle } from "../src/plugin.ts";
import { SETUP_SOURCE_TEST } from "../src/status/guided-setup.ts";
import { StashDBError } from "../src/stashdb/client.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";

const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
const USER = "someone";

/** JAVStash as far as these tests ask it, and an install's storage, on one clock. */
function world() {
  const clock = { t: Date.UTC(2026, 11, 28, 10) };
  const kv = new MemoryHost().kv;
  const sent: { at: number; agent: string; query: string }[] = [];
  const answers: Partial<HostFetchResponse>[] = [];
  const site = { user: USER };
  const fetch = async (r: HostFetchRequest): Promise<HostFetchResponse> => {
    assert.equal(r.url, JAVSTASH_URL);
    sent.push({ at: clock.t, agent: r.headers?.["User-Agent"] ?? "", query: (JSON.parse(String(r.body)) as { query: string }).query });
    const data = { version: { version: "v0.10.3" }, me: { name: site.user, roles: ["READ"] }, queryScenes: { count: 0, scenes: [] } };
    return { status: 200, headers: {}, body: JSON.stringify({ data }), ...answers.shift() };
  };
  const instance = (apiKey = "key", waitedOn = false) => createJavStash({ http: httpOf(fetch), kv, apiKey, now: () => clock.t, ...(waitedOn ? { waitedOn } : {}) });
  return { clock, kv, sent, answers, site, instance };
}

async function refusal(call: Promise<unknown>): Promise<StashDBError | null> {
  try {
    await call;
    return null;
  } catch (caught) {
    if (caught instanceof StashDBError) return caught;
    throw caught;
  }
}

describe("a request to JAVStash", () => {
  it("names the plugin, its version and the key's user, who is asked for once", async () => {
    const { clock, sent, instance } = world();
    // Asking who it is takes the first turn; what was wanted takes the next.
    assert.equal((await refusal(instance().scenesByUpdated(1, 25)))?.failure, "paced");
    clock.t += JAVSTASH_GAP_MS;
    await instance().scenesByUpdated(1, 25);
    clock.t += JAVSTASH_GAP_MS;
    await instance().scenesByUpdated(2, 25);
    assert.deepEqual(sent.map((s) => s.agent), [`ether-adult-scenes/${PLUGIN_VERSION}`, ...Array(2).fill(`ether-adult-scenes/${PLUGIN_VERSION} (user: ${USER})`)]);
    assert.deepEqual(sent.map((s) => /\bme\b/.test(s.query)), [true, false, false]);
  });

  it("with another key names that key's user, never the last one's", async () => {
    const { clock, sent, site, instance } = world();
    await instance().check();
    clock.t += JAVSTASH_GAP_MS;
    site.user = "山田 (2)";
    await instance("another").check();
    clock.t += JAVSTASH_GAP_MS;
    await instance("another").scenesByUpdated(1, 25);
    assert.doesNotMatch(sent[1]!.agent, /user/);
    assert.equal(sent[2]!.agent, `ether-adult-scenes/${PLUGIN_VERSION} (user: ${encodeURIComponent("山田")} (2))`);
  });

  it("of Background work goes at most once each 2.4 s from the whole pool, and says how long to wait", async () => {
    const { clock, sent, instance } = world();
    await instance().check();
    for (let i = 0; i < 600; i++) {
      clock.t += 100;
      const refused = await refusal(instance().scenesByUpdated(1, 25));
      if (refused) assert.ok(refused.failure === "paced" && refused.retryInMs > 0 && refused.retryInMs <= JAVSTASH_GAP_MS, refused.message);
    }
    assert.equal(sent.length, 26, "a minute's 25, and the first");
  });

  it("somebody waits on goes at once, until the minute has 54; then says when there is room", async () => {
    const { clock, sent, instance } = world();
    await instance("key", true).check();
    clock.t += 1_000;
    for (let i = 0; i < 53; i++) await instance("key", true).scenesByUpdated(1, 25);
    assert.deepEqual([sent.length, clock.t - sent[0]!.at], [54, 1_000]);
    const refused = await refusal(instance("key", true).scenesByUpdated(1, 25));
    assert.deepEqual([refused?.failure, refused?.retryInMs], ["paced", 64_000]);
    clock.t += refused!.retryInMs;
    await instance("key", true).scenesByUpdated(1, 25);
    assert.equal((await refusal(instance("key", true).scenesByUpdated(1, 25)))?.failure, "paced", "room for one");
  });

  it("is one of at most 60 in any minute, however many instances ask at the same moment while Background work goes on", async () => {
    const { clock, sent, instance } = world();
    await instance().check();
    for (let i = 0; i < 1_200; i++) {
      clock.t += 250;
      // Now and then a screen of pictures and a few lists at once, each on an instance of its own.
      const looks = i % 90 === 0 ? 45 : i % 7 === 0 ? 3 : 0;
      await Promise.all([refusal(instance().scenesByUpdated(1, 25)), ...Array.from({ length: looks }, () => refusal(instance("key", true).scenesByUpdated(1, 25)))]);
    }
    const most = Math.max(...sent.map(({ at }) => sent.filter((s) => s.at >= at && s.at < at + 60_000).length));
    assert.ok(most > 40 && most <= 54, `${most} in a minute`);
  });

  it("of Background work stands back while others used half the minute", async () => {
    const { clock, sent, instance } = world();
    await instance("key", true).check();
    for (let i = 0; i < 30; i++) await instance("key", true).scenesByUpdated(1, 25);
    clock.t += 30_000;
    const refused = await refusal(instance().scenesByUpdated(1, 25));
    assert.deepEqual([refused?.failure, refused?.retryInMs, sent.length], ["paced", 35_000, 31]);
    await instance("key", true).scenesByUpdated(1, 25);
  });

  it("leaves nothing in storage for long", async () => {
    const { clock, kv, instance } = world();
    await instance("key", true).check();
    for (let round = 0; round < 40; round++) {
      for (let i = 0; i < 3; i++) await refusal(instance("key", true).scenesByUpdated(1, 25));
      clock.t += 65_000;
    }
    assert.ok((await kv.list("javstash/sent/")).length <= 10);
  });

  it("is not sent for a query that uses its search", async () => {
    const { clock, sent, instance } = world();
    await instance().check();
    clock.t += JAVSTASH_GAP_MS;
    for (const barred of [() => instance().searchScenes("a word", 5), () => instance().searchedScenes!("a word", 1, 5), () => instance().performersByName!(["A Name"])]) {
      assert.match((await refusal(barred()))?.message ?? "", /allows applications no search/);
    }
    assert.equal(sent.length, 1);
  });

  it("rests the whole pool as long as JAVStash says", async () => {
    const { clock, sent, answers, instance } = world();
    await instance().check();
    clock.t += JAVSTASH_GAP_MS;
    answers.push({ status: 429, headers: { "Retry-After": "120" } });
    const refused = await refusal(instance().scenesByUpdated(1, 25));
    assert.deepEqual([refused?.failure, refused?.retryInMs, refused?.message], ["unreachable", 120_000, "JAVStash refused too many requests; waiting before asking again"]);
    clock.t += 119_000;
    assert.equal((await refusal(instance("key", true).scenesByUpdated(1, 25)))?.retryInMs, 1_000);
    assert.equal(sent.length, 2);
    clock.t += 1_000;
    await instance().scenesByUpdated(1, 25);
  });

  it("sends no picture where another instance was refused as they were let go", async () => {
    const { clock, kv } = world();
    let sent = 0;
    const picture = "7a7a0000-0000-4000-8000-000000000001";
    const between = { ...kv, list: kv.list.bind(kv), get: kv.get.bind(kv), delete: kv.delete.bind(kv), put: async (key: string, value: string) => {
      await kv.put(key, value);
      if (key.endsWith(picture)) await kv.put(`javstash/rest/${clock.t + 60_000}_60000_other`, "1");
    } } as typeof kv;
    const http = httpOf(async (r: HostFetchRequest) => {
      if (r.method === "GET") sent++;
      return { status: 200, headers: {}, body: JSON.stringify({ data: { version: { version: "v0.10.3" }, me: { name: USER, roles: ["READ"] } } }) };
    });
    const got = await createJavStash({ http, kv: between, apiKey: "key", now: () => clock.t, waitedOn: true }).pictures([picture]);
    assert.equal(sent, 0);
    assert.equal((got[0] as StashDBError).retryInMs, 60_000);
  });
});

describe("the JAVStash key", () => {
  const install = (status: number, key: string | null = "key") => {
    const h = new MemoryHost();
    if (key) h.secrets.set(JAVSTASH_KEY_SECRET, key);
    h.secrets.set("stashdbApiKey", "key");
    (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false }) };
    const answer = { data: { version: { version: "v0.10.3" }, me: { name: USER, roles: ["READ"] } } };
    (h as unknown as { http: unknown }).http = httpOf((r: HostFetchRequest) => ({ status: r.url === JAVSTASH_URL ? status : 200, headers: {}, body: JSON.stringify(answer) }));
    return h;
  };
  const post = async (h: MemoryHost, path: string) => (await handle({ method: "POST", path }, h)).body as unknown as { ok: boolean; message?: string; detail?: string; fields?: Record<string, string> };

  it("is on a card of its own, tested at a setup route, sent to javstash.org alone", () => {
    const card = manifest.ether.contributes.integrations.find((i: { key: string }) => i.key === "javstash");
    assert.deepEqual([card.requiredFields, card.testRoute], [[JAVSTASH_KEY_SECRET], JAVSTASH_TEST_ROUTE]);
    assert.ok(manifest.ether.permissions.secrets.includes(JAVSTASH_KEY_SECRET));
    assert.ok(manifest.ether.permissions.network.some((host: string) => host === "javstash.org"));
  });

  it("is said to be accepted, rejected or not checked", async () => {
    assert.deepEqual(await post(install(200), JAVSTASH_TEST_ROUTE), { ok: true, message: "JAVStash accepted the key." });
    assert.deepEqual(await post(install(401), JAVSTASH_TEST_ROUTE), { ok: false, message: "JAVStash rejected the API key; correct it on JAVStash's card on Ether's Integrations page, or press Test connection there to ask again." });
    assert.deepEqual(await post(install(502), JAVSTASH_TEST_ROUTE), { ok: false, message: "JAVStash did not answer, so its key was not checked. Try again in a few minutes." });
    // The site's own guard refusing the request is not the key being wrong.
    assert.match((await post(install(403), JAVSTASH_TEST_ROUTE)).message!, /its key was not checked/);
    assert.deepEqual(await post(install(200, null), JAVSTASH_TEST_ROUTE), { ok: false, message: "No JAVStash API key is saved." });
  });

  it("is checked with the others in set-up and by Test, which name it", async () => {
    const good = await post(install(200), SETUP_SOURCE_TEST);
    assert.deepEqual(good, { ok: true, detail: "StashDB accepted the key. JAVStash accepted the key. Continue to the next step." });
    const bad = await post(install(401), SETUP_SOURCE_TEST);
    assert.deepEqual([bad.ok, bad.fields], [false, { javstashApiKey: "JAVStash rejected this key." }]);
    assert.match((await post(install(401), "/ether/test")).message!, /JAVStash rejected the API key/);
  });
});

it("the version the plugin names itself by is the manifest's", () => assert.equal(PLUGIN_VERSION, manifest.version));
