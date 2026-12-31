// The Owner's one name and password for VR players (`src/vr/lock.ts`, #278): what a player is shown with and without them, through
// the plugin's own requests; and the stand-in for DeoVR signing in, with Ether as `src/testing/deovr-door.ts` has it in between.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { VrPlayer } from "../compat/vr-player.ts";
import { sceneToItem } from "../src/catalogue/item.ts";
import { VR_ADAPTER_PREFIX as PREFIX, handle } from "../src/plugin.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import { DIAGNOSTICS_PAGE } from "../src/status/diagnostics.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { deovrDoor } from "../src/testing/deovr-door.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { MemoryHost, type FakeSourcesOptions } from "../src/testing/memory-host.ts";
import { indexItems } from "../src/testing/work.ts";

const HOME = "http://192.168.1.20:32720";
const NOW = Date.parse("2026-12-27T20:00:00Z");
const HOUR = 3_600_000;
const uuid = (n: number) => `0193a6c2-6a4f-7c11-9e0a-${String(n).padStart(12, "0")}`;
const NAME = "headset é";
const PASSWORD = "a & b+c=ü%";

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
afterEach(() => mock.timers.reset());
const now = () => Date.now();
const pass = (ms: number) => mock.timers.tick(ms);

/** Two VR Scenes, each with a Release that can start at once, behind this name and password. */
async function ether({ name = NAME, password = PASSWORD }: { name?: string; password?: string } = {}) {
  const items = [1, 2].map((n) => sceneToItem({ ...FakeStashDB.scene(n, NOW), id: uuid(n), title: `Vale House ${n}`, release_date: "2026-03-15", duration: 1800, tags: [{ id: "t1", name: "Virtual Reality" }], images: [] } as unknown as StashScene, true));
  const calls: Record<string, unknown>[] = [];
  const hash = "ab".repeat(20);
  const host = new MemoryHost({ sources: { calls, search: () => [], cached: [hash] } as FakeSourcesOptions });
  await host.kinds!.upsert("scene", items);
  await indexItems(host, items);
  (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: etherBrowse(items).browse };
  for (const n of [1, 2]) {
    const releases = ["MP4", "MKV"].map((type, i) => ({ title: `ValePictures.26.03.15.Vale.House.${n}.VR180.2880p.${type}`, infoHash: i ? "cd".repeat(20) : hash, size: 9e9, indexer: "made-up", score: 5, cached: true, resolution: 2880 }));
    await new ReleaseStore(host).update(uuid(n), () => ({ releases, checkedAt: now(), searchedAt: now() }));
  }
  [host.origin, host.mount] = [HOME, "/deovr"];
  set(host, name, password);
  return { host, calls };
}
function set(host: MemoryHost, name: string, password: string): void {
  (host as unknown as Record<string, unknown>).settings = { get: () => ({ vrName: name }) };
  if (password) host.secrets.set("vrPassword", password);
  else host.secrets.delete("vrPassword");
}

const FORM = "application/x-www-form-urlencoded";
const form = (login: string, password: string) => new URLSearchParams({ login, password }).toString();
/** A request as Ether hands it over: a link's path and query apart, a posted body as its bytes. */
function ask(host: MemoryHost, link = `${HOME}/deovr`, { method = "GET", body, type = FORM, origin = HOME }: { method?: string; body?: string; type?: string; origin?: string } = {}) {
  const { pathname, searchParams } = new URL(link);
  return handle({
    method, path: PREFIX + (pathname.slice("/deovr".length) || "/"), query: Object.fromEntries(searchParams),
    headers: { "X-Ether-Viewer": "7", "X-Ether-Origin": origin, "User-Agent": "HMD/0 [DEO13.17]", ...(body === undefined ? {} : { "Content-Type": type }) },
    ...(body === undefined ? {} : { bodyBase64: Buffer.from(body).toString("base64") }),
  }, host);
}
const signedIn = (host: MemoryHost, link?: string, body = form(NAME, PASSWORD)) => ask(host, link, { method: "POST", body });

interface Shown {
  authorized: string;
  scenes: { name: string; list: { video_url: string }[] }[];
  encodings?: { videoSources: { url: string }[] }[];
}
const shown = (reply: Awaited<ReturnType<typeof ask>>) => {
  assert.equal(reply.status, 200);
  return reply.body as unknown as Shown;
};
/** `authorized` and the lists' names, where there is no Scene in any. */
const notice = (reply: Awaited<ReturnType<typeof ask>>) => {
  const { authorized, scenes } = shown(reply);
  assert.deepEqual(scenes.flatMap((l) => l.list), []);
  return [authorized, ...scenes.map((l) => l.name)];
};
const SIGN_IN = ["0", "Sign in to see VR Scenes"];
const WRONG = ["-1", "Wrong name or password"];
const WAIT = ["-1", "Too many wrong passwords: try again in a minute"];

/** The links a player is given: the first Scene's, its files', and its picture's as they are made. */
async function links(host: MemoryHost) {
  const scene = shown(await signedIn(host)).scenes[0]!.list.find((s) => s.video_url.includes(uuid(1)))!.video_url;
  const files = shown(await signedIn(host, scene)).encodings!.map((e) => e.videoSources[0]!.url);
  return { scene, files };
}
const isFile = async (host: MemoryHost, link: string) => (await ask(host, link)).media !== undefined;

describe("VR players with a name and password set", () => {
  it("are asked for them, by GET and by HEAD, for the library and for a Scene", async () => {
    const { host } = await ether();
    for (const method of ["GET", "HEAD"]) {
      assert.deepEqual(notice(await ask(host, undefined, { method })), SIGN_IN);
      assert.deepEqual(notice(await ask(host, `${HOME}/deovr/scene/${uuid(1)}`, { method })), SIGN_IN);
    }
  });

  it("are told when they are wrong", async () => {
    const { host } = await ether();
    for (const body of [form(NAME, "wrong"), form("somebody", PASSWORD), form(PASSWORD, NAME)]) assert.deepEqual(notice(await signedIn(host, undefined, body)), WRONG);
    // Nothing typed is no sign-in.
    for (const body of ["", form("", ""), form(NAME, ""), "login=%E0%A4%A&password=x"]) assert.deepEqual(notice(await signedIn(host, undefined, body)), SIGN_IN, body);
  });

  it("are shown the library and a Scene with the right ones, however the fields are posted", async () => {
    const { host } = await ether();
    const multipart = ["login", "password"].map((k, i) => `--b\r\nContent-Type: text/plain; charset="utf-8"\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${[NAME, PASSWORD][i]}\r\n`).join("") + "--b--\r\n";
    for (const [body, type] of [[form(NAME, PASSWORD), FORM], [form(` ${NAME} `, PASSWORD), FORM], [multipart, "multipart/form-data; boundary=b"], [JSON.stringify({ username: NAME, password: PASSWORD }), "application/json"], [JSON.stringify({ login: NAME, password: PASSWORD }), "application/json"]] as const) {
      const library = shown(await ask(host, undefined, { method: "POST", body, type }));
      assert.equal(library.authorized, "1");
      assert.equal(library.scenes[0]!.list.length, 2, type);
    }
    assert.equal((await links(host)).files.length, 3);
  });

  it("are answered at once whatever is posted: a pattern that backtracks takes a body like these from hundredths of a second here to minutes in Ether", async () => {
    const { host } = await ether();
    const bodies = [`--${"name=login".repeat(300)}${"\r\n".repeat(1500)}x`, `--${"\r\n--;name=login".repeat(400)}`, "login=".repeat(1000), `${"&login".repeat(1000)}`, `{"login":${"[".repeat(6000)}`];
    const from = performance.now();
    for (let i = 0; i < 10; i++) for (const body of bodies) assert.deepEqual(notice(await signedIn(host, undefined, body)), SIGN_IN);
    assert.ok(performance.now() - from < 1_500, `${Math.round(performance.now() - from)} ms`);
  });

  it("are not signed in by JSON with many brackets", async () => {
    const { host } = await ether();
    const body = (deep: number) => `{"x":${"[".repeat(deep)}${"]".repeat(deep)},"login":${JSON.stringify(NAME)},"password":${JSON.stringify(PASSWORD)}}`;
    assert.equal(shown(await signedIn(host, undefined, body(3))).authorized, "1");
    assert.deepEqual(notice(await signedIn(host, undefined, body(1_000))), SIGN_IN);
  });

  it("open a Scene, its file and each version by the address they were given, and no other", async () => {
    const { host } = await ether();
    const { scene, files } = await links(host);
    assert.equal(shown(await ask(host, scene)).authorized, "1");
    for (const file of files) assert.ok(await isFile(host, file));
    const code = new URL(files[0]!).searchParams.get("code")!;
    const at = (path: string, c: string | null = code) => `${HOME}/deovr${path}${c === null ? "" : `?code=${encodeURIComponent(c)}`}`;
    assert.ok(await isFile(host, at(`/scene/${uuid(1)}/play`)));
    const [day, mac] = code.split(".");
    for (const other of [
      at(`/scene/${uuid(1)}/play`, null), at(`/scene/${uuid(2)}/play`), at(`/scene/${uuid(1)}/picture`), at(new URL(files[1]!).pathname.slice("/deovr".length)),
      ...["", "x", ".", `${day}.`, `${day}.${mac!.slice(1)}`, `${(parseInt(day!, 36) + 1).toString(36)}.${mac}`, `${day}.${mac}.${mac}`, `${mac!.at(-1) === "A" ? "B" : "A"}`].map((c) => at(`/scene/${uuid(1)}/play`, c)),
    ]) {
      const reply = await ask(host, other);
      assert.deepEqual([reply.status, reply.media], [401, undefined], other);
    }
    // A code is no sign-in: the library asks for one, and so does a Scene with a file's code.
    assert.deepEqual(notice(await ask(host, at("/"))), SIGN_IN);
    assert.deepEqual(notice(await ask(host, at(`/scene/${uuid(1)}`))), SIGN_IN);
  });

  it("go on with a film paused for a day, and not for ever", async () => {
    const { host } = await ether();
    const { files } = await links(host);
    pass(24 * HOUR);
    assert.ok(await isFile(host, files[0]!));
    pass(24 * HOUR);
    assert.ok(!(await isFile(host, files[0]!)));
  });

  it("are given the same address all day, as a player may know a Scene by it", async () => {
    const { host } = await ether();
    const first = await links(host);
    pass(2 * HOUR);
    assert.deepEqual(await links(host), first);
  });

  it("are locked out at once when the name or the password changes", async () => {
    const { host } = await ether();
    for (const [name, password] of [[NAME, "another"], ["another", PASSWORD]] as const) {
      set(host, NAME, PASSWORD);
      const { scene, files } = await links(host);
      set(host, name, password);
      assert.ok(!(await isFile(host, files[0]!)));
      assert.deepEqual(notice(await ask(host, scene)), SIGN_IN);
      assert.deepEqual(notice(await signedIn(host)), WRONG);
      assert.equal(shown(await signedIn(host, undefined, form(name, password))).authorized, "1");
    }
  });

  it("never have a code in what Ether shares between them: the Scene and its source", async () => {
    const { host } = await ether();
    const { files } = await links(host);
    const code = new URL(files[0]!).searchParams.get("code")!;
    const reply = await ask(host, files[0]!);
    assert.deepEqual(Object.keys(reply.media!).sort(), ["itemRef", "source"]);
    assert.ok(!JSON.stringify(reply).includes(code));
  });

  it("start no search and leave no trace of a Viewer to fetch lists for until they are let in", async () => {
    const { host, calls } = await ether();
    for (const path of ["", `/scene/${uuid(1)}`, `/scene/${uuid(1)}/play`, `/scene/${uuid(1)}/picture`, "/other"]) {
      for (const method of ["GET", "HEAD", "POST", "PUT"]) await ask(host, `${HOME}/deovr${path}`, { method, body: form(NAME, "wrong") });
    }
    assert.deepEqual([calls, host.requests], [[], []]);
    assert.ok(!host.kv.get("vr/viewers"));
  });

  it("are refused at a public address with the right ones too", async () => {
    const { host } = await ether();
    assert.equal((await ask(host, undefined, { method: "POST", body: form(NAME, PASSWORD), origin: "http://203.0.113.9:32720" })).status, 403);
  });
});

describe("set-up's last two steps with a VR player (#291)", () => {
  const step = async (host: MemoryHost, name: "connected" | "play") => ((await handle({ method: "POST", path: `/ether/v1/setup/${name}`, body: "{}" }, host)).body as { ok?: boolean }).ok;

  it("are done by the library it is let in to, and by a file once Ether is handed sources for it", async () => {
    const { host } = await ether();
    await ask(host);
    assert.equal(await step(host, "connected"), false, "asked to sign in, not let in");
    const { files } = await links(host);
    assert.equal(await step(host, "connected"), true);
    await ask(host, files[0], { method: "HEAD" });
    assert.equal(await step(host, "play"), false, "a look at the file is not a Play");
    /** Whether Ether, asking for the Scene's sources, is handed any. */
    const handed = async () => {
      const item = { id: uuid(1), level: "scene", title: "Vale House 1", fields: { stashId: uuid(1), duration: 1800 } };
      return !!((await handle({ method: "POST", path: "/ether/v1/kinds/scene/resolve", body: { item } }, host)).body as { sources?: unknown[] }).sources?.length;
    };
    assert.equal(await isFile(host, files[0]!), true);
    assert.equal(await step(host, "play"), false, "asked for, and nothing handed over yet");
    assert.equal(await handed(), true);
    assert.equal(await step(host, "play"), true);
  });
});

describe("guessing the password of VR players", () => {
  const guess = (host: MemoryHost, n: number) => signedIn(host, undefined, form(NAME, `guess ${n}`));

  it("is looked at ten times, then once every five seconds, and the right one is let in soon after it ends", async () => {
    const { host } = await ether();
    const { files } = await links(host);
    for (let n = 0; n < 10; n++) assert.deepEqual(notice(await guess(host, n)), WRONG);
    for (let n = 10; n < 30; n++) assert.deepEqual(notice(await guess(host, n)), WAIT);
    // The right one is told the same: else a guesser would know it by that.
    assert.deepEqual(notice(await signedIn(host)), WAIT);
    // What is open plays on.
    assert.ok(await isFile(host, files[0]!));
    pass(5_000);
    assert.equal(shown(await signedIn(host)).authorized, "1");
    assert.deepEqual(notice(await guess(host, 30)), WRONG);
    assert.deepEqual(notice(await guess(host, 31)), WAIT);
  });

  it("does not count one wrong password again, as a player with an old one posts it with every request", async () => {
    const { host } = await ether();
    for (let i = 0; i < 700; i++) assert.deepEqual(notice(await guess(host, 1)), WRONG);
    assert.equal(shown(await signedIn(host)).authorized, "1");
  });
});

describe("a name without a password, or a password without a name", () => {
  const save = (host: MemoryHost, body: object) => handle({ method: "POST", path: "/ether/configure", body }, host);
  const MISSING = { vrPassword: "Set a password too, or clear the name" };

  it("is refused in the settings, which say what is missing", async () => {
    const { host } = await ether({ name: "", password: "" });
    assert.deepEqual((await save(host, { vrName: NAME })).body, { errors: MISSING });
    assert.deepEqual((await save(host, { vrName: " ", vrPassword: PASSWORD })).body, { errors: { vrName: "Set a name too, or clear the password" } });
    for (const both of [{}, { vrName: "" }, { vrName: NAME, vrPassword: PASSWORD }]) assert.deepEqual((await save(host, both)).body, { errors: {} });
  });

  it("does not stop other settings being saved, where Ether took it while the plugin was off", async () => {
    const { host } = await ether({ password: "" });
    assert.deepEqual((await save(host, { vrName: NAME, jav: true })).body, { errors: {} });
  });

  it("opens nothing, and the player says so", async () => {
    for (const half of [{ password: "" }, { name: "" }]) {
      const { host } = await ether(half);
      for (const reply of [await ask(host), await signedIn(host), await ask(host, `${HOME}/deovr/scene/${uuid(1)}`)]) {
        assert.deepEqual(notice(reply), ["1", "Closed: the plugin's settings lack a name or a password for VR players"]);
      }
      assert.equal((await ask(host, `${HOME}/deovr/scene/${uuid(1)}/play`)).status, 401);
    }
  });
});

describe("neither a name nor a password", () => {
  it("leaves all as it is without a lock: no code in an address, and what a player posts is not looked at", async () => {
    const { host } = await ether({ name: "", password: "" });
    const { scene, files } = await links(host);
    assert.ok([scene, ...files].every((link) => !link.includes("?")));
    for (const file of files) assert.ok(await isFile(host, file));
    assert.equal(shown(await signedIn(host, undefined, form("any", "thing"))).authorized, "1");
    assert.equal(host.kv.get("vr/lock-key") ?? null, null);
  });
});

describe("a lock Ether cannot read", () => {
  const broken = (host: MemoryHost) => {
    (host as unknown as Record<string, unknown>).secret = { get: () => { throw new Error("database is locked"); } };
  };

  it("lets nobody in", async () => {
    const { host } = await ether();
    broken(host);
    assert.equal(notice(await signedIn(host))[0], "1");
    assert.equal((await ask(host, `${HOME}/deovr/scene/${uuid(1)}/play`)).status, 500);
  });

  it("goes by what this instance read last, so a film does not stop", async () => {
    const { host } = await ether();
    const { files } = await links(host);
    broken(host);
    assert.ok(await isFile(host, files[0]!));
    assert.deepEqual(notice(await ask(host)), SIGN_IN);
  });
});

describe("the stand-in for DeoVR and the lock", () => {
  const player = (host: MemoryHost, signIn: { login: string; password: string } | null) =>
    new VrPlayer(deovrDoor(host, { now, pass }), HOME, { signIn, now, wait: async (ms) => pass(ms) });

  it("signs in, asks for every Scene, plays one and goes on after hours", async () => {
    const { host } = await ether();
    const p = player(host, { login: NAME, password: PASSWORD });
    const tiles = await p.open();
    assert.ok(tiles.length > 0);
    await p.askForEach(tiles);
    for (const start of ["first", "last"] as const) assert.ok(await p.press(tiles[0]!, { start, pauseMs: 9 * HOUR }), p.report().join());
    assert.deepEqual(p.report(), []);
    assert.ok(p.story.some((s) => s.includes("asks for a name and password")));
  });

  it("is shown its form, and says when what was typed is wrong", async () => {
    const { host } = await ether();
    const nobody = player(host, null);
    assert.deepEqual(await nobody.open(), []);
    assert.deepEqual(nobody.report(), ["The library: it asks for a name and password"]);
    const wrong = player(host, { login: NAME, password: "wrong" });
    assert.deepEqual(await wrong.open(), []);
    assert.deepEqual(wrong.report(), ['The library: "Invalid login or password!"']);
  });

  it("leaves neither name, password nor code in the log, storage or Diagnostics", async () => {
    const { host } = await ether();
    const p = player(host, { login: NAME, password: PASSWORD });
    const tiles = await p.open();
    await p.press(tiles[0]!);
    await player(host, { login: NAME, password: "wrong-one" }).open();
    const { files } = await links(host);
    await ask(host, files[0]!.replace(/.$/, ""));
    (host as unknown as Record<string, unknown>).kinds = { ...host.kinds, browse: () => { throw new Error("out of order"); } };
    await signedIn(host);
    const page = JSON.stringify((await handle({ method: "GET", path: DIAGNOSTICS_PAGE }, host)).body);
    assert.match(page, /Wrong name or password/);
    const kept = [host.logs.join("\n"), page, ...(host.kv.list("") as string[]).map((k) => String(host.kv.get(k)))].join("\n");
    const code = new URL(files[0]!).searchParams.get("code")!;
    for (const secret of [NAME, PASSWORD, encodeURIComponent(PASSWORD), "wrong-one", code, code.split(".")[1]!]) assert.ok(!kept.includes(secret), secret);
  });
});
