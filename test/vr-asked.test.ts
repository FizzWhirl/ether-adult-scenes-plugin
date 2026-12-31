// What a VR player asked for and what it was answered (`src/vr/asked.ts`), as an Owner reads it on Diagnostics: noted by the
// player's own requests, on one instance of the plugin and on several over one storage.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, describe, it, mock } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { VR_ADAPTER_PREFIX as PREFIX, handle } from "../src/plugin.ts";
import { DIAGNOSTICS_PAGE, type DiagnosticsPage } from "../src/status/diagnostics.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";
import { indexItems } from "../src/testing/work.ts";
import { counted, panelTitles, value } from "./status-helpers.ts";
import { checkSpecStrings, validatePluginSpec } from "./viewspec.ts";

const uuid = (n: number) => `0193a6c2-6a4f-7c11-9e0a-${String(n).padStart(12, "0")}`;
const DEOVR = "Mozilla/5.0 (Windows NT 6.2; Win64; x64) HMD/0 [DEO13.17]";
const PANEL = "$t:diagnosticsVrPanel";
const KEYS = "vr/asked/";
const DAY = 86_400_000;

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-27T19:00:00Z") });
});
const pass = (ms: number) => mock.timers.tick(ms);

async function ether(scenes = 3): Promise<MemoryHost> {
  const items = Array.from({ length: scenes }, (_, n) =>
    sceneToItem({ ...FakeStashDB.scene(n, T0), id: uuid(n), title: `Vale House ${n}`, release_date: "2026-03-15", tags: [{ id: "t", name: "Virtual Reality" }] } as unknown as StashScene, true));
  const host = new MemoryHost();
  await indexItems(host, items);
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: etherBrowse(items).browse };
  host.origin = "http://192.168.1.20:32720";
  host.mount = "/deovr";
  return host;
}

/** The same Ether as another of its instances sees it: the same storage, and nothing in memory. */
const another = (host: MemoryHost): MemoryHost => Object.assign(Object.create(host) as MemoryHost, { kinds: { ...host.kinds } });

const ask = (host: MemoryHost, path = "/", { method = "GET", range, agent = DEOVR, ...more }: { method?: string; range?: string; agent?: string; body?: unknown } = {}) =>
  handle({ method, path: PREFIX + path, headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": host.origin!, "User-Agent": agent, ...(range ? { Range: range } : {}) }, ...more }, host);
const file = (n: number) => `/scene/${uuid(n)}/play`;

async function page(host: MemoryHost): Promise<DiagnosticsPage> {
  return (await handle({ method: "GET", path: DIAGNOSTICS_PAGE }, host)).body as unknown as DiagnosticsPage;
}
const rows = async (host: MemoryHost) => (await page(host)).data.vrAsked;
const stored = (host: MemoryHost) => (host.kv.list(KEYS) as string[]).map((k) => host.kv.get(k) as string).join("\n");

/** Counts the writes of what was asked; `fail` fails them. */
function writes(host: MemoryHost, { fail = false } = {}) {
  const seen = { puts: 0 };
  const put = host.kv.put.bind(host.kv);
  (host.kv as { put: typeof put }).put = (key, v) => {
    if (!key.startsWith(KEYS)) return put(key, v);
    seen.puts++;
    if (fail) throw new Error("storage is busy");
    return put(key, v);
  };
  return seen;
}

describe("What a VR player asked for, on Diagnostics", () => {
  it("has a row for the library, a Scene and a Play, newest first, each with its answer", async () => {
    const host = await ether();
    await ask(host, "/", { method: "HEAD" });
    pass(1_000);
    await ask(host);
    pass(10_000);
    await ask(host, `/scene/${uuid(1)}`);
    pass(1_000);
    await ask(host, file(1), { range: "bytes=0-262143" });
    const all = await rows(host);
    assert.deepEqual(all.map((r) => [r.asked.replace(/ [0-9a-f]{4}$/, ""), r.method, r.range]), [["File", "GET", "bytes=0-262143"], ["A Scene", "GET", "None"], ["Library", "GET", "None"], ["Library", "HEAD", "None"]]);
    assert.equal(all[0]!.answer, "Handed to Ether, which sends the file or refuses it");
    assert.equal(all[1]!.answer, "200");
    assert.match(all[2]!.answer, /^200, \d lists? with \d Scenes$/);
    assert.ok(all.every((r) => r.player === DEOVR && /^\d+ ms$/.test(r.took)));
    assert.match(all[0]!.when, /^just now \(/);
  });

  it("says what was refused, and in which words the library was empty", async () => {
    const host = await ether(0);
    await ask(host);
    await ask(host, `/scene/${uuid(9)}`);
    await ask(host, "/scenes/all-of-them/please");
    await ask(host, "/", { method: "DELETE" });
    const said = (await rows(host)).map((r) => `${r.asked}: ${r.answer}`);
    assert.deepEqual(said.sort(), ["A Scene: 404, scene not found", "Library: 200, empty: VR Scenes are being fetched: look again in a few minutes", "Library: 405, Method not allowed", "Something else: 404, page not found"]);
  });

  it("holds no title, address, Scene id, Viewer or anything a player posted", async () => {
    const host = await ether();
    await ask(host, "/", { method: "POST", body: "login=someone&password=hunter2" });
    await ask(host, `/scene/${uuid(1)}`, { method: "POST", body: "login=someone&password=hunter2" });
    await ask(host, file(1), { range: "bytes=0-; hunter2" });
    await ask(host, "/hunter2?password=hunter2");
    const text = stored(host) + JSON.stringify((await page(host)).data.vrAsked);
    for (const secret of ["Vale House", "192.168.", uuid(1), "someone", "hunter2", "viewer", `"7"`]) assert.ok(!text.includes(secret), secret);
  });

  it("clips a player's long name and keeps the end, where DeoVR says who it is", async () => {
    const host = await ether();
    await ask(host, "/", { agent: `${"Mozilla ".repeat(60)}\n[DEO13.17]` });
    const [only] = await rows(host);
    assert.ok(only!.player.length <= 160 && only!.player.endsWith("[DEO13.17]") && !only!.player.includes("\n"), only!.player);
  });

  it("shows hundreds of Scenes asked at once as one row, for a few writes", async () => {
    const host = await ether(300);
    const seen = writes(host);
    await Promise.all(Array.from({ length: 300 }, (_, n) => ask(host, `/scene/${uuid(n)}`)));
    assert.ok(seen.puts <= 5, `${seen.puts} writes`);
    pass(16_000);
    await ask(host, `/scene/${uuid(1)}`);
    const all = await rows(host);
    assert.deepEqual(all.map((r) => r.asked), ["A Scene", "At least 300 Scenes"]);
  });

  it("adds up what several instances noted, and never claims more than was asked", async () => {
    const host = await ether(400);
    const instances = [host, another(host), another(host), another(host)];
    const seen = writes(host);
    await Promise.all(Array.from({ length: 400 }, (_, n) => ask(instances[n % 4]!, `/scene/${uuid(n)}`)));
    assert.ok(seen.puts <= 20, `${seen.puts} writes`);
    const scenes = async () => (await rows(host)).map((r) => Number(/^At least (\d+) Scenes$/.exec(r.asked)?.[1]));
    const [n, ...more] = await scenes();
    assert.deepEqual(more, []);
    assert.ok(n! >= 200 && n! <= 400, String(n));
    // Each has written its last count once it is asked for anything else.
    pass(16_000);
    for (const one of instances) await ask(one);
    assert.deepEqual((await scenes()).filter(Boolean), [400]);
  });

  it("counts a row once when a new instance took it over from one still at work", async () => {
    const host = await ether();
    const four = [host, another(host), another(host), another(host)];
    for (const one of four) await ask(one, `/scene/${uuid(1)}`);
    await ask(another(host), `/scene/${uuid(1)}`);
    assert.equal((host.kv.list(KEYS) as string[]).length, 1);
    pass(1_500);
    await ask(host, `/scene/${uuid(1)}`);
    assert.deepEqual((await rows(host)).map((r) => r.asked), ["At least 6 Scenes"]);
  });

  it("keeps one row for the many ranges of a Play, and a new one for a press later", async () => {
    const host = await ether();
    for (let at = 0; at < 40; at++, pass(1_000)) await ask(host, file(1), { range: `bytes=${at * 100}-${at * 100 + 99}` });
    pass(60_000);
    await ask(host, file(1), { range: "bytes=0-99" });
    const all = await rows(host);
    assert.equal(all.length, 2);
    assert.match(all[1]!.asked, /^File [0-9a-f]{4}, at least \d+ times$/);
    assert.equal(all[1]!.range, "bytes=0-99 to bytes=3900-3999");
  });

  it("keeps 50 at most, for a week", async () => {
    const host = await ether();
    for (let i = 0; i < 60; i++, pass(60_000)) await ask(host);
    assert.equal((await rows(host)).length, 50);
    pass(7 * DAY - 30 * 60_000);
    assert.equal((await rows(host)).length, 30);
    pass(DAY);
    assert.ok(!panelTitles((await page(host)).spec).includes(PANEL));
    await ask(host);
    assert.equal(JSON.parse(stored(host)).length, 1);
  });

  it("leaves no more than a few keys, however often Ether starts the plugin anew", async () => {
    const host = await ether();
    for (let i = 0; i < 12; i++, pass(60_000)) {
      await ask(host);
      restartInstanceForTest(host);
    }
    assert.ok((host.kv.list(KEYS) as string[]).length <= 5, (host.kv.list(KEYS) as string[]).join());
    assert.equal((await rows(host)).length, 12);
  });

  it("answers the player all the same when nothing can be written or read", async () => {
    const host = await ether();
    writes(host, { fail: true });
    const list = host.kv.list.bind(host.kv);
    (host.kv as { list: unknown }).list = (prefix: string) => {
      if (prefix === KEYS) throw new Error("storage is busy");
      return list(prefix);
    };
    assert.equal((await ask(host)).status, 200);
    assert.equal((await ask(host, `/scene/${uuid(1)}`)).status, 200);
    assert.ok((await ask(host, file(1))).media);
  });

  it("shows no section, and reads nothing for it, before a player has asked", async () => {
    const { h, reads } = counted();
    const { spec, data } = await page(h);
    assert.ok(!panelTitles(spec).includes(PANEL));
    assert.deepEqual([data.vrAsked, data.vrLook], [[], []]);
    assert.equal(reads.list, 1);
  });

  it("is a section Ether draws, with its words in the manifest", async () => {
    const host = await ether();
    await ask(host);
    const { spec } = await page(host);
    const { ether: { strings } } = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
    assert.ok(panelTitles(spec).includes(PANEL));
    assert.deepEqual(validatePluginSpec(JSON.parse(JSON.stringify(spec))), []);
    assert.deepEqual(checkSpecStrings(spec, strings.en), []);
  });
});

describe("What to look for, above the rows", () => {
  const look = async (host: MemoryHost) => (await page(host)).data.vrLook;

  it("says whether a library was asked for", async () => {
    const host = await ether();
    await ask(host, `/scene/${uuid(1)}`);
    assert.match(value(await look(host), "library"), /^Not asked for/);
    await ask(host);
    assert.match(value(await look(host), "library"), /^Asked for just now/);
  });

  it("says whether a second press reached the plugin", async () => {
    const host = await ether();
    await ask(host);
    assert.equal(value(await look(host), "again"), "No file asked for yet");
    await ask(host, file(1));
    await ask(host, file(2));
    assert.match(value(await look(host), "again"), /^Not seen/);
    pass(40_000);
    await ask(host, file(1));
    assert.match(value(await look(host), "again"), /^Seen: a file was asked for from its start again after 40 s/);
  });

  it("says when a player seems not to have waited for a file, and that a request ended early is not seen", async () => {
    const host = await ether();
    await ask(host, file(1));
    pass(40_000);
    await ask(host, file(1));
    assert.match(value(await look(host), "early"), /^None seen$/);
    pass(9_000);
    await ask(host, file(1));
    assert.match(value(await look(host), "early"), /^Perhaps: a file was asked for again after 9 s/);
  });
});
