// The stand-in for DeoVR (vr-player.ts) against a real Ether: a throwaway one of its own, with made-up Scenes and videos and
// the plugin built from this checkout. It says what held and what did not, and ends with 1 where something did not.
//
//   node compat/vr-ether.ts [--scenes 40] [--videos 6] [--filters 25] [--pause SECONDS] [--home-address ADDRESS] [--keep]
//
// - The first `--videos` Scenes each have a video in a folder of the plugin's, every other one two; the rest are not Available. One video more is
//   nobody's: a Local Scene, which its name alone says is a VR Scene.
// - At the end the Owner sets a name and password for VR players, changes and clears them.
// - The Viewer has watched a bit of one Scene and saved `--filters` filters, as StashFlow does it.
// - StashDB and the indexers are made up inside the plugin (vr-entry.ts): no request leaves this machine.
// - The Ether is $ETHER_BIN, else ~/.ether-test/bin/ether, else `ether` on the PATH, on a free port and in a new folder. It is a child of this
//   program, which stops that child and nothing else, and deletes the folder unless told to `--keep` it.
// - Needs ffmpeg and zip.

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { build } from "esbuild";

import type { MadeScene } from "./vr-entry.ts";
import { overHttp, VrPlayer, type Tile } from "./vr-player.ts";

const { values: told } = parseArgs({
  options: { scenes: { type: "string", default: "40" }, videos: { type: "string", default: "6" }, filters: { type: "string", default: "25" }, pause: { type: "string", default: "20" }, "home-address": { type: "string" }, keep: { type: "boolean", default: false } },
});
const [SCENES, VIDEOS, FILTERS] = [Number(told.scenes), Number(told.videos), Number(told.filters)];
// In a full library a list has ten Scenes, and the first ones have to have the videos, a Local Scene and one that is not Available.
if (!(VIDEOS >= 3 && VIDEOS <= 8 && SCENES > VIDEOS + 1)) throw new Error("--videos must be 3 to 8, and --scenes two more at least");

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PLUGIN = "community.fizzwhirl.adult-scenes";
const ADAPTER = `plugin:${PLUGIN}:vr`;
const STASH = `plugin:${PLUGIN}:stash`;
const DIR = mkdtempSync(join(tmpdir(), "vr-ether-"));
const DATA = join(DIR, "data");
const MEDIA = join(DIR, "media");
const PORT = await new Promise<number>((done) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address() as { port: number };
    probe.close(() => done(port));
  });
});
const HERE = `http://127.0.0.1:${PORT}`;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

let failed = 0;
function check(what: string, held: boolean, seen: unknown = ""): void {
  if (!held) failed++;
  console.log(`${held ? "ok    " : "FAILED"} ${what}${seen === "" ? "" : `: ${seen}`}`);
}

// ---- The Ether ----------------------------------------------------------------------------------

const local = join(homedir(), ".ether-test", "bin", "ether");
const BIN = process.env.ETHER_BIN ?? (existsSync(local) ? local : "ether");
let ether: ChildProcess | null = null;

function writeConfig(bindAddress: string): void {
  const at = join(DATA, "config.json");
  const had = existsSync(at) ? JSON.parse(readFileSync(at, "utf8")) : { catalog: { tmdbDisabled: true } };
  writeFileSync(at, JSON.stringify({ ...had, server: { ...had.server, bindAddress, port: PORT, friendlyName: "VR stand-in", logLevel: "info" } }), { mode: 0o600 });
}

async function start(connectTo = "127.0.0.1"): Promise<void> {
  const log = openSync(join(DIR, "ether.log"), "a");
  const child = (ether = spawn(BIN, ["-data-dir", DATA], { cwd: DATA, stdio: ["ignore", log, log] }));
  child.on("error", (caught) => console.error(String(caught)));
  const reach = overHttp({ connectTo });
  for (let i = 0; i < 90; i++) {
    if (child.exitCode !== null) break;
    const said = await reach({ method: "GET", url: `${HERE}/ether/api/health`, headers: {}, giveUpMs: 2_000 }).catch(() => null);
    if (said && new TextDecoder().decode(said.body).includes('"ok":true')) return;
    await sleep(1_000);
  }
  throw new Error(`the throwaway Ether did not come up: ${join(DIR, "ether.log")}`);
}

async function stop(): Promise<void> {
  const child = ether;
  ether = null;
  if (!child || child.exitCode !== null) return;
  const gone = new Promise((done) => child.once("exit", done));
  child.kill("SIGTERM");
  await Promise.race([gone, sleep(30_000).then(() => child.kill("SIGKILL"))]);
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void stop().finally(() => process.exit(130)));

let token = "";
async function api<T = Record<string, unknown>>(method: string, path: string, body?: unknown, type = "application/json"): Promise<T> {
  const headers: Record<string, string> = { "X-Ether-Request": "1", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body instanceof FormData ? {} : { "Content-Type": type }) };
  const sent = body === undefined ? null : body instanceof FormData || body instanceof Uint8Array ? body : JSON.stringify(body);
  const reply = await fetch(`${HERE}/ether/api/${path}`, { method, headers, body: sent as FormData | string | null });
  const text = await reply.text();
  if (!reply.ok) throw new Error(`${method} ${path}: ${reply.status} ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : {}) as T;
}
const secret = () => randomBytes(18).toString("base64url");

// ---- Made-up Scenes and videos ------------------------------------------------------------------

/** Names, shapes and types a VR Release comes in; the last says nothing of its Projection. */
const KINDS = [
  { mark: "VR180_SBS", tags: ["180°"], size: "1920x960", type: "mp4" },
  { mark: "360_TB", tags: ["360°"], size: "1440x1440", type: "mp4" },
  { mark: "MKX200", tags: ["200°", "Fisheye"], size: "1920x960", type: "mp4" },
  { mark: "VR180_LR", tags: ["180°"], size: "1920x960", type: "mkv" },
  { mark: "", tags: [], size: "1920x960", type: "mp4" },
];
const SECONDS = 20;

/** A video like no other of its kind: the same pictures, and bytes at its end that a player passes over. `other`: of the same Scene, in the other type. */
function makeVideo(n: number, name = `Vale_House_${n}`, other = false): string {
  const { mark, size, type: usual } = KINDS[n % KINDS.length]!;
  const type = other ? (usual === "mp4" ? "mkv" : "mp4") : usual;
  const pattern = join(DIR, `pattern-${size}.${type}`);
  if (!existsSync(pattern)) {
    const made = spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=30:duration=${SECONDS}`, "-f", "lavfi", "-i", `sine=duration=${SECONDS}`, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", ...(type === "mp4" ? ["-movflags", "+faststart"] : []), pattern], { stdio: ["ignore", "inherit", "inherit"] });
    if (made.status !== 0) throw new Error("ffmpeg made no video");
  }
  const file = join(DIR, `${name}${mark && `_${mark}`}.${type}`);
  cpSync(pattern, file);
  const own = Buffer.alloc(64, `made up ${name} `);
  // An MP4's `free` box, or Matroska's Void element.
  appendFileSync(file, type === "mp4" ? Buffer.concat([Buffer.from([0, 0, 0, 72]), Buffer.from("free"), own]) : Buffer.concat([Buffer.from([0xec, 0xc0]), own]));
  return file;
}

/** The OSHASH of a file: its size and the 64-bit words of its first and last 64 KiB, added up. */
function oshash(file: string): string {
  const bytes = readFileSync(file);
  let sum = BigInt(bytes.length);
  for (const from of [0, bytes.length - 65_536]) for (let at = from; at < from + 65_536; at += 8) sum = BigInt.asUintN(64, sum + bytes.readBigUInt64LE(at));
  return sum.toString(16).padStart(16, "0");
}

// ---- The plugin ---------------------------------------------------------------------------------

async function install(made: MadeScene[]): Promise<void> {
  const stage = join(DIR, "package");
  mkdirSync(join(stage, "dist"), { recursive: true });
  await build({ entryPoints: [join(ROOT, "compat/vr-entry.ts")], outfile: join(stage, "dist/plugin.js"), bundle: true, format: "iife", platform: "neutral", target: ["es2022"], logLevel: "error", define: { MADE: JSON.stringify(made) } });
  const file = join(stage, "plugin.etherpkg");
  for (const [command, args, cwd] of [["node", ["scripts/package.mjs", "pack", file], ROOT], ["zip", ["-X", "-q", file, "dist/plugin.js"], stage]] as const) {
    if (spawnSync(command, args, { cwd, stdio: ["ignore", "ignore", "inherit"] }).status !== 0) throw new Error(`${command} ${args[0]} failed`);
  }
  const bytes = readFileSync(file);
  const { reviewFingerprint = "" } = await api<{ reviewFingerprint?: string }>("POST", "plugins/install/preview", bytes, "application/octet-stream");
  const form = new FormData();
  form.set("package", new Blob([bytes], { type: "application/zip" }), "plugin.etherpkg");
  form.set("options", JSON.stringify({ grants: { folders: [MEDIA] }, acceptAddedPermissions: true, reviewFingerprint }));
  await api("POST", "plugins/install", form);
}

/** What Ether answers a request for the library sent with these headers. */
async function libraryStatus(headers: Record<string, string> = {}, connectTo?: string): Promise<number> {
  const reply = await overHttp(connectTo ? { connectTo } : {})({ method: "GET", url: `${HERE}/deovr`, headers, giveUpMs: 30_000 });
  return reply?.status ?? 0;
}

const searches = async () => (await api<{ lines: unknown[] }>("GET", `plugins/${PLUGIN}/logs`)).lines.filter((l) => JSON.stringify(l).includes("made-up search")).length;

/** Asks until `done`, a second apart; what it says while it is not is told when that never comes. */
async function until(what: string, done: () => Promise<boolean | string>, seconds = 180): Promise<void> {
  let said: boolean | string = false;
  for (let i = 0; i < seconds; i++) {
    said = await done();
    if (said === true) return;
    await sleep(1_000);
  }
  throw new Error(`gave up waiting for ${what}${said ? `: ${said}` : ""}`);
}

async function run(): Promise<void> {
  mkdirSync(DATA, { recursive: true, mode: 0o700 });
  mkdirSync(MEDIA);
  // Two more than are there at first: each comes while a Scene that is not Available is pressed.
  const files = Array.from({ length: VIDEOS + 2 }, (_, n) => (n < VIDEOS && n % 2 === 0 ? [makeVideo(n), makeVideo(n, `Vale_House_${n}_b`, true)] : [makeVideo(n)]));
  const nobodys = makeVideo(1, "Harbour");
  // A file changed lately counts as still being written, and the scan leaves it for later.
  const old = new Date(Date.now() - 86_400_000);
  const place = (all: string[]) => {
    for (const file of all) {
      utimesSync(file, old, old);
      renameSync(file, join(MEDIA, basename(file)));
    }
  };
  const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const made = Array.from({ length: SCENES }, (_, n): MadeScene => ({
    id: uuid(n), title: `Vale House ${n}`, date: new Date(Date.now() - (1 + Math.floor(n / 4)) * 86_400_000).toISOString().slice(0, 10), tags: ["Virtual Reality", ...KINDS[n % KINDS.length]!.tags],
    ...(files[n] ? { videos: { oshash: files[n]!.map(oshash), seconds: SECONDS } } : {}),
  }));
  place([...files.slice(0, VIDEOS).flat(), nobodys]);

  writeConfig("127.0.0.1");
  await start();
  console.log(`An Ether of its own, ${spawnSync(BIN, ["version"], { encoding: "utf8" }).stdout.trim()}, at ${HERE} in ${DIR}`);
  const login = { username: "vrowner", password: secret() };
  token = (await api<{ token: string }>("POST", "setup/local", login)).token;
  if (told.keep) writeFileSync(join(DIR, "owner.json"), JSON.stringify(login), { mode: 0o600 });
  await install(made);
  await until("the plugin", async () => (await api<{ enabled?: boolean }>("GET", `plugins/${PLUGIN}`)).enabled === true);
  // Until the wizard's required step is done or passed over, Ether lists a plugin's Scenes and answers 404 for their files.
  const { ether: { contributes, setup } } = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  for (const { key, required } of (setup ?? contributes.setup).steps) if (required) await api("POST", `plugins-setup/${PLUGIN}/${key}/skip`, {});

  // Who is let in.
  check("switched off, it refuses", (await libraryStatus()) === 404);
  await api("PUT", `frontends/${ADAPTER}/enabled`, { enabled: true });
  check("with no Viewer picked, it refuses", (await libraryStatus()) === 401);
  const { id: viewerId } = await api<{ id: number }>("POST", "users/local", { username: "vrviewer", name: "Headset", password: secret() });
  await api("PUT", `frontends/${ADAPTER}/settings`, { viewerId });
  check("with a Viewer picked, it answers", (await libraryStatus()) === 200);
  check("sent on from a public address by a proxy that says so, it refuses", (await libraryStatus({ "X-Forwarded-For": "203.0.113.9" })) === 401);
  check("asked for at a public address, it refuses", (await libraryStatus({ Host: `203.0.113.9:${PORT}` })) === 403);

  // The Scenes and videos.
  await api("POST", `plugins/${PLUGIN}/actions/catalogue`, {});
  await api("POST", `plugins/${PLUGIN}/actions/local-scan`, {});
  const reach = overHttp();
  const deovr = new VrPlayer(reach, HERE, { signIn: { login: "stand-in", password: "made-up" } });
  const linkOf = (n: number) => `${HERE}/deovr/scene/${uuid(n)}`;
  const read = async (url: string) => {
    const reply = await reach({ method: "GET", url, headers: {}, giveUpMs: 30_000 });
    return reply?.status === 200 ? (JSON.parse(new TextDecoder().decode(reply.body)) as { title: string; encodings: { name: string }[] }) : null;
  };
  const NOT_YET = " (not Available yet)";
  const READY = "Ready to play";
  const inList = (all: Tile[], name: string) => all.filter((t) => t.list === name);
  await until(`${VIDEOS + 1} videos in the library`, async () => {
    const all = await new VrPlayer(reach, HERE).open();
    return inList(all, READY).length === VIDEOS + 1 || all.map((t) => `${t.list}: ${t.title}`).slice(0, 30).join("; ");
  });
  await until("the Scenes that are not Available", async () => (await read(linkOf(VIDEOS + 1))) !== null);
  await until("both files of a Scene", async () => (await read(linkOf(0)))?.encodings.length === 3);

  // What the Viewer does in StashFlow, in its words.
  await api("PUT", `frontends/${STASH}/enabled`, { enabled: true });
  const app = await api<{ token: string }>("POST", `viewers/${viewerId}/apps/${STASH}`, {});
  const stash = async (operationName: string, query: string, variables: unknown) => {
    const reply = await fetch(`${HERE}/stash/graphql`, { method: "POST", headers: { Authorization: `Bearer ${app.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ operationName, query, variables }) });
    const said = (await reply.json()) as { errors?: unknown };
    if (!reply.ok || said.errors) throw new Error(`${operationName}: ${reply.status} ${JSON.stringify(said.errors)}`);
  };
  await stash("SceneSaveActivity", "mutation SceneSaveActivity($id: ID!, $resume_time: Float, $playDuration: Float) { sceneSaveActivity(id: $id, resume_time: $resume_time, playDuration: $playDuration) }", { id: uuid(1), resume_time: 5, playDuration: 5 });
  for (let i = 1; i <= FILTERS; i++) {
    const object_filter = { duration: { modifier: "BETWEEN", value: { value: 1, value2: i % 2 ? 1799 : 1800 } } };
    await stash("SaveSceneSavedFilter", "mutation SaveSceneSavedFilter($input: SaveFilterInput!) { saveFilter(input: $input) { id } }", { input: { mode: "SCENES", name: `Filter ${i}`, find_filter: { page: 1, sort: "title", direction: "ASC" }, object_filter, ui_options: {} } });
  }

  // The library, and every Scene in it at once.
  const from = Date.now();
  const tiles = await deovr.open();
  const took = Date.now() - from;
  const lists = [...new Set(tiles.map((t) => t.list))];
  check(`the library opens, by HEAD, GET and POST, with ${tiles.length} tiles, 250 at most, in ${lists.length} lists`, tiles.length > 0 && tiles.length <= 250 && lists.length <= 25);
  check("each time within 5 s", took < 15_000, `${took} ms for all three`);
  check("it has the Viewer's own lists", ["Continue watching", ...Array.from({ length: Math.min(FILTERS, 15) }, (_, i) => `Filter ${i + 1}`)].every((name) => lists.includes(name)), lists.join(", "));
  const [plain, topBottom, lens, harbour] = ["Vale House 0", "Vale House 1 [360 TB]", "Vale House 2 [MKX200]", "Harbour 360 TB"].map((title) => tiles.filter((t) => t.title === title).map((t) => t.list));
  check("its titles have their marks", [plain, topBottom, lens].every((all) => all!.length > 0) && tiles.some((t) => t.title.endsWith(NOT_YET)));
  check("a Local Scene that its name alone says is a VR Scene is in more lists than one", harbour!.includes(READY) && harbour!.length > 1, harbour!.join(", "));
  const versions = (await read(linkOf(0)))!.encodings.map((e) => e.name);
  check("a Scene of two files has both in its menu, the MP4 first and again last", versions.length === 3 && versions[0]!.startsWith("MP4") && versions[1]!.startsWith("MKV") && versions[2] === versions[0], versions.join(", "));
  const before = await searches();
  await deovr.showPictures(tiles);
  await deovr.askForEach(tiles);
  const refused = deovr.report().filter((t) => t.startsWith("A Scene: "));
  check(`all ${tiles.length} Scenes at once and again are answered`, refused.length === 0, refused.join("; "));
  check("and that starts no search", (await searches()) === before);
  // Somebody closes the player and opens it again: Ether's allowance for the Viewer has to last for both.
  await sleep(Math.max(0, from + 30_000 - Date.now()));
  const [again, after] = [new VrPlayer(reach, HERE), Math.round((Date.now() - from) / 1000)];
  await again.askForEach(await again.open());
  check(`opened again ${after} s after the first time, all is answered once more`, after < 60 && again.report().length === 0, again.report().join("; "));

  // Each kind of video, from its first version and its last.
  const kinds = inList(tiles, READY).slice(0, KINDS.length + 1);
  for (const [i, tile] of kinds.entries()) {
    const pauseMs = i === 0 ? Number(told.pause) * 1000 : 0;
    for (const start of ["first", "last"] as const) check(`"${tile.title}" plays from its ${start} version`, await deovr.press(tile, { start, pauseMs }), pauseMs ? `and on after ${told.pause} s` : "");
  }

  // Two Scenes that are not Available: one press is given up on, the other Ether ends with a 503, as the search takes longer. Pressed again once there is a file.
  const impatient = new VrPlayer(reach, HERE, { giveUpMs: 5_000 });
  const patient = new VrPlayer(reach, HERE);
  for (const [i, [player, ends]] of ([[impatient, "given up after 5 s"], [patient, '"Error playing video file", 503']] as const).entries()) {
    const n = VIDEOS + i;
    const tile = { list: "", title: "", picture: "", link: linkOf(n) };
    const title = (await read(tile.link))!.title;
    const [had, pressed] = [await searches(), Date.now()];
    await player.press(tile);
    const waited = Date.now() - pressed;
    check(`a press on "${title}" searches, and is ${ends}`, title.endsWith(NOT_YET) && (await searches()) > had && player.story[0]!.endsWith(ends), `after ${waited} ms`);
    place(files[n]!);
    await api("POST", `plugins/${PLUGIN}/actions/local-scan`, {});
    await until("the video that came meanwhile", async () => !(await read(tile.link))!.title.endsWith(NOT_YET));
    const now = await searches();
    const again = new VrPlayer(reach, HERE);
    check("pressed again it plays, with no other search", (await again.press(tile)) && (await searches()) === now, [...again.story, ...again.report()].join("; "));
  }

  console.log(`\n${[...deovr.story].map((s) => `  ${s}`).join("\n")}\n`);
  for (const trouble of deovr.report()) check(trouble, false);

  // What an Owner sees of all that, on Diagnostics.
  const page = await api<{ data?: { vrLook?: { label: string; value: string }[]; vrAsked?: Record<"asked" | "method" | "range" | "answer" | "took", string>[] } }>("POST", `plugins/${PLUGIN}/views/diagnostics`, {});
  const { vrLook = [], vrAsked = [] } = page.data ?? {};
  const seen = (start: string) => vrAsked.some((r) => r.asked.startsWith(start));
  check("Diagnostics has the library, the Scenes and the files asked for", seen("Library") && seen(tiles.length > 1 ? "At least" : "A Scene") && seen("File"), `${vrAsked.length} rows`);
  for (const { label, value } of vrLook) console.log(`  ${label}: ${value}`);
  for (const r of vrAsked) console.log(`  ${[r.asked, r.method, r.range, r.answer, r.took].join(" | ")}`);

  await behindTheLock(kinds);
  await fromAnotherAddress();
}

/** The Owner's name and password for VR players: set, changed and cleared in the settings, with the player signing in as DeoVR does. `kinds` play without them. */
async function behindTheLock(kinds: Tile[]): Promise<void> {
  const at = `plugins/${PLUGIN}/settings`;
  const save = async (vrName: string, vrPassword: string) => {
    const { settings } = await api<{ settings: Record<string, unknown> }>("GET", at);
    const reply = await fetch(`${HERE}/ether/api/${at}`, { method: "PUT", headers: { "X-Ether-Request": "1", Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ settings: { ...settings, vrName, vrPassword } }) });
    return { ok: reply.ok, text: await reply.text() };
  };
  const [login, password, other] = [`headset-${secret()}`, secret(), secret()];
  const alone = await save(login, "");
  check("a name alone is not saved, and the settings say what is missing", !alone.ok && alone.text.includes("Set a password too"), alone.ok ? alone.text : "");
  check("and nothing is locked by it", (await new VrPlayer(overHttp(), HERE).open()).length > 0);
  const both = await save(login, password);
  if (!both.ok) throw new Error(`the name and password were not saved: ${both.text.slice(0, 300)}`);

  const links: string[] = [];
  const noting = overHttp();
  const reach: typeof noting = (request) => {
    links.push(request.url);
    return noting(request);
  };
  const said = async (signIn: { login: string; password: string } | null) => {
    const p = new VrPlayer(reach, HERE, { signIn });
    return `${(await p.open()).length} tiles; ${p.report().join("; ")}`;
  };
  check("with both set, a player that has no sign-in is asked for one", (await said(null)) === "0 tiles; The library: it asks for a name and password");
  check("a wrong password is said to be wrong", (await said({ login, password: other })) === '0 tiles; The library: "Invalid login or password!"');
  const bare = await noting({ method: "GET", url: `${kinds[0]!.link}/play`, headers: {}, giveUpMs: 30_000 });
  check("a file is refused without a code", bare?.status === 401, bare?.status);

  // Ether's 600 requests for a Viewer are used up by now; it gives 10 back a second.
  await sleep(60_000);
  const p = new VrPlayer(reach, HERE, { signIn: { login, password } });
  const from = Date.now();
  const tiles = await p.open();
  check(`signed in, it has its ${tiles.length} tiles, in three requests of 5 s at most`, tiles.length > 0 && Date.now() - from < 15_000, `${Date.now() - from} ms`);
  await p.askForEach(tiles);
  const [tile, second] = tiles.filter((t) => t.list === kinds[0]!.list);
  for (const [t, start, pauseMs] of [[tile!, "first", Number(told.pause) * 1000], [second!, "last", 0]] as const) check(`"${t.title}" plays from its ${start} version`, await p.press(t, { start, pauseMs }));
  check("with nothing wrong", p.report().length === 0, p.report().join("; "));
  const file = links.filter((l) => l.includes("/play")).at(-1)!;
  const opens = async () => (await noting({ method: "GET", url: file, headers: { Range: "bytes=0-99" }, giveUpMs: 30_000 }))?.status;
  check("its file opens by its address alone", (await opens()) === 206);
  if (!(await save(login, other)).ok) throw new Error("the other password was not saved");
  check("and no more once the password is changed", (await opens()) === 401);

  // What Ether has written down of all that: its own log, the plugin's, the calls to it, and every file it keeps.
  await sleep(5_000);
  const written = JSON.stringify([await api("GET", `plugins/${PLUGIN}/logs`), await api("GET", `plugins/${PLUGIN}/calls`)]) + readFileSync(join(DIR, "ether.log"), "utf8");
  const codes = [...new Set(links.flatMap((l) => new URL(l).searchParams.get("code") ?? []))];
  const files = readdirSync(DATA, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name)));
  check("neither name, password nor code is in a log", ![login, password, other, ...codes].some((s) => written.includes(s)));
  check(`neither password nor any of ${codes.length} codes is in a file of Ether's`, codes.length > 0 && ![password, other, ...codes.map((c) => c.split(".")[1]!)].some((s) => files.some((bytes) => bytes.includes(s))));

  if (!(await save("", "")).ok) throw new Error("the name and password were not cleared");
  check("with both cleared, it opens as before", (await said(null)).startsWith(`${tiles.length} tiles; `));
}

/**
 * A proxy Ether was not told of: a request that names who it is for, from an address at home that is not this machine's 127.0.0.1, which Ether trusts always
 * (`isTrustedAddr`, internal/frontend/kit/clientnet/clientnet.go, v0.4.2-beta.10). macOS has such an address nobody else can reach, the
 * link-local one of its loopback interface. Elsewhere `--home-address` names one of this machine's own; Ether then listens there for a few seconds.
 */
async function fromAnotherAddress(): Promise<void> {
  const own = Object.entries(networkInterfaces()).flatMap(([name, all]) => (all ?? []).flatMap((a) => (a.internal && a.address.startsWith("fe80:") ? [`${a.address}%${name}`] : [])));
  const address = told["home-address"] ?? own[0];
  if (!address) return console.log("not tried: a proxy Ether was not told of, which needs --home-address, an address of this machine on the home network");
  await stop();
  writeConfig(address);
  await start(address);
  const Host = `ether.home.arpa:${PORT}`;
  check("from another address at home, it answers", (await libraryStatus({ Host }, address)) === 200);
  check("through a proxy Ether was not told of, it refuses", (await libraryStatus({ Host, "X-Forwarded-For": "192.168.1.30" }, address)) === 401);
}

try {
  await run();
} catch (caught) {
  failed++;
  console.error(caught);
} finally {
  await stop();
  if (told.keep) console.log(`Kept: ${DIR}`);
  else rmSync(DIR, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} did not hold` : "\nAll held.");
process.exit(failed ? 1 : 0);
