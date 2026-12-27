// The stand-in for DeoVR (vr-player.ts) against a real Ether: a throwaway one of its own, with made-up Scenes and videos and
// the plugin built from this checkout. It says what held and what did not, and ends with 1 where something did not.
//
//   node compat/vr-ether.ts [--scenes 40] [--videos 6] [--pause SECONDS] [--home-address ADDRESS] [--keep]
//
// - The first `--videos` Scenes each have a video in a folder of the plugin's; the rest are not Available.
// - StashDB and the indexers are made up inside the plugin (vr-entry.ts): no request leaves this machine.
// - The Ether is $ETHER_BIN, else ~/.ether-test/bin/ether, else `ether` on the PATH, on a free port and in a new folder. It is a child of this
//   program, which stops that child and nothing else, and deletes the folder unless told to `--keep` it.
// - Needs ffmpeg and zip.

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { build } from "esbuild";

import type { MadeScene } from "./vr-entry.ts";
import { overHttp, VrPlayer, type Tile } from "./vr-player.ts";

const { values: told } = parseArgs({
  options: { scenes: { type: "string", default: "40" }, videos: { type: "string", default: "6" }, pause: { type: "string", default: "20" }, "home-address": { type: "string" }, keep: { type: "boolean", default: false } },
});
const [SCENES, VIDEOS] = [Number(told.scenes), Number(told.videos)];
if (!(VIDEOS >= 1 && SCENES > VIDEOS)) throw new Error("--scenes must be more than --videos, and --videos 1 at least");

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PLUGIN = "community.fizzwhirl.adult-scenes";
const ADAPTER = `plugin:${PLUGIN}:deovr`;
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

/** A video like no other of its kind: the same pictures, and bytes at its end that a player passes over. */
function makeVideo(n: number): string {
  const { mark, size, type } = KINDS[n % KINDS.length]!;
  const pattern = join(DIR, `pattern-${size}.${type}`);
  if (!existsSync(pattern)) {
    const made = spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=30:duration=${SECONDS}`, "-f", "lavfi", "-i", `sine=duration=${SECONDS}`, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", ...(type === "mp4" ? ["-movflags", "+faststart"] : []), pattern], { stdio: ["ignore", "inherit", "inherit"] });
    if (made.status !== 0) throw new Error("ffmpeg made no video");
  }
  const file = join(DIR, `Vale_House_${n}${mark && `_${mark}`}.${type}`);
  cpSync(pattern, file);
  const own = Buffer.alloc(64, `made up ${n} `);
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

/** Asks until `done`, a second apart. */
async function until(what: string, done: () => Promise<boolean>, seconds = 180): Promise<void> {
  for (let i = 0; i < seconds; i++) {
    if (await done()) return;
    await sleep(1_000);
  }
  throw new Error(`gave up waiting for ${what}`);
}

async function run(): Promise<void> {
  mkdirSync(DATA, { recursive: true, mode: 0o700 });
  mkdirSync(MEDIA);
  // One video more than is there at first: it comes while a Scene that is not Available is pressed.
  const files = Array.from({ length: VIDEOS + 1 }, (_, n) => makeVideo(n));
  // A file changed lately counts as still being written, and the scan leaves it for later.
  const old = new Date(Date.now() - 86_400_000);
  const place = (n: number) => {
    utimesSync(files[n]!, old, old);
    renameSync(files[n]!, join(MEDIA, basename(files[n]!)));
  };
  const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const made = Array.from({ length: SCENES }, (_, n): MadeScene => ({
    id: uuid(n), title: `Vale House ${n}`, date: new Date(Date.now() - (1 + Math.floor(n / 4)) * 86_400_000).toISOString().slice(0, 10), tags: ["Virtual Reality", ...KINDS[n % KINDS.length]!.tags],
    ...(files[n] ? { video: { oshash: oshash(files[n]!), seconds: SECONDS } } : {}),
  }));
  for (let n = 0; n < VIDEOS; n++) place(n);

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
  const later = `${HERE}/deovr/scene/${uuid(VIDEOS)}`;
  const listed = async () => new Map((await new VrPlayer(reach, HERE).open()).map((t) => [t.link, t]));
  const status = async (url: string) => (await reach({ method: "GET", url, headers: {}, giveUpMs: 30_000 }))?.status;
  await until(`${VIDEOS} videos in the library`, async () => (await listed()).size >= Math.min(VIDEOS, 50));
  await until("a Scene that is not Available", async () => (await status(later)) === 200);

  // The library, and every Scene in it at once.
  const tiles = await deovr.open();
  check(`the library opens, by HEAD, GET and POST, with ${tiles.length} tiles`, tiles.length > 0);
  const before = await searches();
  await deovr.showPictures(tiles);
  await deovr.askForEach(tiles);
  const refused = deovr.report().filter((t) => t.startsWith("A Scene: "));
  check(`all ${tiles.length} Scenes at once and again are answered`, refused.length === 0, refused.join("; "));
  check("and that starts no search", (await searches()) === before);

  // Each kind of video, from its first version and its last.
  const kinds: Tile[] = tiles.slice(0, KINDS.length);
  for (const [i, tile] of kinds.entries()) {
    const pauseMs = i === 0 ? Number(told.pause) * 1000 : 0;
    for (const start of ["first", "last"] as const) check(`"${tile.title}" plays from its ${start} version`, await deovr.press(tile, { start, pauseMs }), pauseMs ? `and on after ${told.pause} s` : "");
  }

  // A Scene that is not Available: given up on, and pressed again once there is a file of it.
  let came = false;
  const impatient = new VrPlayer(reach, HERE, {
    giveUpMs: 5_000,
    wait: async () => {
      check("a press on a Scene that is not Available searches", (await searches()) > before);
      place(VIDEOS);
      await api("POST", `plugins/${PLUGIN}/actions/local-scan`, {});
      await until("the video that came meanwhile", async () => (await listed()).has(later));
      came = true;
    },
  });
  const played = await impatient.press({ list: "", title: "", picture: "", link: later }, { presses: 2 });
  check("it is given up on after 5 s, and plays when pressed again", played && came, impatient.story.join("; "));

  console.log(`\n${[...deovr.story].map((s) => `  ${s}`).join("\n")}\n`);
  for (const trouble of [...deovr.report(), ...impatient.report()]) check(trouble, false);

  // What an Owner sees of all that, on Diagnostics.
  const page = await api<{ data?: { vrLook?: { label: string; value: string }[]; vrAsked?: Record<"asked" | "method" | "range" | "answer" | "took", string>[] } }>("POST", `plugins/${PLUGIN}/views/diagnostics`, {});
  const { vrLook = [], vrAsked = [] } = page.data ?? {};
  const seen = (start: string) => vrAsked.some((r) => r.asked.startsWith(start));
  check("Diagnostics has the library, the Scenes and the files asked for", seen("Library") && seen(tiles.length > 1 ? "At least" : "A Scene") && seen("File"), `${vrAsked.length} rows`);
  for (const { label, value } of vrLook) console.log(`  ${label}: ${value}`);
  for (const r of vrAsked) console.log(`  ${[r.asked, r.method, r.range, r.answer, r.took].join(" | ")}`);

  await fromAnotherAddress();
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
