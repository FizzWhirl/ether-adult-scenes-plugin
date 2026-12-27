// A stand-in for DeoVR: a program that behaves as the player does by all we know (docs/research/vr-players.md), as nobody
// can try the real one now. It opens an address, reads the library strictly, asks for Scenes and pictures and plays one, then
// says what went wrong as a person in the headset would. It runs in `npm test` against the plugin's own request handler
// (test/vr-player.test.ts) and against a throwaway Ether (vr-ether.ts).
//
//   node compat/vr-player.ts <address> [--start first|last] [--give-up SECONDS] [--pause SECONDS] [--sign-in]
//
// Each thing it does names the fact it copies ("Fact") or says that it is a guess ("Guess"). So it proves that the plugin
// keeps to docs/vr-players/spec.md, not that DeoVR behaves so.

import { request as httpRequest, Agent } from "node:http";
import { request as httpsRequest } from "node:https";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// ---- How it reaches a server --------------------------------------------------------------------

export interface PlayerRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  giveUpMs: number;
}
export interface PlayerReply {
  status: number;
  /** By their names in lower case. */
  headers: Record<string, string>;
  body: Uint8Array;
}
/** The answer, or null when there was none in `giveUpMs` and the player hung up. Throws when nothing answers there at all. */
export type Reach = (request: PlayerRequest) => Promise<PlayerReply | null>;

/** Over the network. No redirect is followed: DeoVR is not documented to, and HereSphere was seen not to (StashVR #2). */
export function overHttp({ connectTo }: { connectTo?: string } = {}): Reach {
  // Fact: every Scene of a library was asked for within the same second (StashVR #32), so nothing here waits for a free connection.
  const agent = new Agent({ keepAlive: true });
  return ({ method, url, headers, body, giveUpMs }) =>
    new Promise((resolve, reject) => {
      const secure = url.startsWith("https:");
      const { hostname, port, pathname, search, host } = new URL(url);
      const sent = { ...headers, Host: headers.Host ?? host, ...(body === undefined ? {} : { "Content-Length": String(Buffer.byteLength(body)) }) };
      const where = { hostname: connectTo ?? hostname.replace(/^\[|\]$/g, ""), port: port || (secure ? 443 : 80), path: pathname + search };
      const asked = (secure ? httpsRequest : httpRequest)({ ...where, method, headers: sent, ...(secure ? {} : { agent }) }, (answer) => {
        const chunks: Buffer[] = [];
        answer.on("data", (chunk: Buffer) => chunks.push(chunk));
        answer.on("error", reject);
        answer.on("end", () => {
          clearTimeout(timer);
          resolve({ status: answer.statusCode ?? 0, headers: Object.fromEntries(Object.entries(answer.headers).map(([k, v]) => [k, String(v)])), body: Buffer.concat(chunks) });
        });
      });
      const timer = setTimeout(() => {
        resolve(null);
        asked.destroy();
      }, giveUpMs);
      asked.on("error", (caught) => {
        clearTimeout(timer);
        reject(caught);
      });
      asked.end(body);
    });
}

// ---- What it takes, field by field --------------------------------------------------------------

/** What is wrong with a value, or null. */
type Check = (value: unknown) => string | null;
type Shape = Check | [Shape] | { [field: string]: Shape };

const kindOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "a list" : typeof v === "object" ? "an object" : `${typeof v} ${JSON.stringify(v)}`);
const is = (wanted: string, fits: (v: unknown) => boolean): Check => (v) => (fits(v) ? null : `${kindOf(v)}, not ${wanted}`);
const isWeb = (v: unknown): boolean => typeof v === "string" && /^https?:\/\/[^/]/i.test(v) && URL.canParse(v);

const words = is("text", (v) => typeof v === "string");
const named = is("a name", (v) => typeof v === "string" && v.trim() !== "");
const yesNo = is("true or false", (v) => typeof v === "boolean");
const whole = is("a whole number from 0", (v) => Number.isInteger(v) && (v as number) >= 0);
const link = is("a whole http or https address", isWeb);
/** Fact: a `file:///` picture emptied XBVR's whole library (XBVR #1379). Guess: "" is no picture, as neither server is known to have sent it. */
const picture = is("an http or https picture", (v) => v === "" || isWeb(v));
/** Left out where a Scene has none. Guess: that it must be https, as a picture must. */
const preview = is("an https address", (v) => isWeb(v) && (v as string).startsWith("https:"));
/** Fact: StashVR sends "1", XBVR the text or the number. */
const authorized = is(`"1", "0" or "-1"`, (v) => ["1", "0", "-1"].includes(String(v)) && typeof v !== "boolean");
/** Fact: StashVR sends digits as text, XBVR a number. Guess: that it must fit in 31 bits. */
const sceneNumber = is("digits under 2^31", (v) => (typeof v === "string" ? /^\d+$/.test(v) : Number.isInteger(v)) && Number(v) >= 0 && Number(v) < 2 ** 31);
/** Fact: the words both servers send, "" when the Projection is not known (StashVR). */
const SCREENS = ["", "flat", "dome", "sphere", "fisheye", "mkx200", "mkx220", "rf52", "vrca220", "fisheye190"];
const STEREO = ["", "sbs", "tb", "cuv", "off"];
const oneOf = (all: string[]): Check => is(`one of ${all.filter(Boolean).join(", ")}`, (v) => typeof v === "string" && all.includes(v));

/** Fact: the fields both servers send, one of a wrong kind failing all of it: a `null` list, a bad date and an undocumented field each did (XBVR #425, #1071; StashVR's fork `12be8ae`). */
const LIBRARY: Shape = { authorized, scenes: [{ name: named, list: [{ title: named, videoLength: whole, thumbnailUrl: picture, video_url: link }] }] };
const SCENE: Shape = {
  authorized, fullAccess: yesNo, id: sceneNumber, title: named, videoLength: whole, is3d: yesNo, screenType: oneOf(SCREENS), stereoMode: oneOf(STEREO), skipIntro: whole,
  thumbnailUrl: picture, encodings: [{ name: named, videoSources: [{ resolution: whole, url: link }] }],
  "videoPreview?": preview, "timeStamps?": [{ ts: whole, name: words }],
};

/** The first thing in `value` the player cannot take, with where it is. */
function wrongIn(value: unknown, shape: Shape, at = ""): string | null {
  if (typeof shape === "function") {
    const wrong = shape(value);
    return wrong && `${at || "the answer"} is ${wrong}`;
  }
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return `${at} is ${kindOf(value)}, not a list`;
    for (const [i, one] of value.entries()) {
      const wrong = wrongIn(one, shape[0], `${at}[${i}]`);
      if (wrong) return wrong;
    }
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return `${at || "the answer"} is ${kindOf(value)}, not an object`;
  const dot = at ? `${at}.` : "";
  for (const field of Object.keys(value)) if (!(field in shape) && !(`${field}?` in shape)) return `${dot}${field} is a field it does not know`;
  for (const [name, inner] of Object.entries(shape)) {
    const field = name.replace(/\?$/, "");
    if (!(field in value)) {
      if (field === name) return `${dot}${field} is missing`;
      continue;
    }
    const wrong = wrongIn((value as Record<string, unknown>)[field], inner, dot + field);
    if (wrong) return wrong;
  }
  return null;
}

interface LibraryRead {
  authorized: string | number;
  scenes: { name: string; list: { title: string; videoLength: number; thumbnailUrl: string; video_url: string }[] }[];
}
interface SceneRead {
  title: string;
  is3d: boolean;
  screenType: string;
  stereoMode: string;
  encodings: { name: string; videoSources: { resolution: number; url: string }[] }[];
}

// ---- The player ---------------------------------------------------------------------------------

/** Fact: this is how DeoVR 13.17 named itself for JSON, and for pictures (XBVR #1705); the front of each is made up. */
const FOR_JSON = "Mozilla/5.0 (Windows NT 6.2; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/40.0.2214.111 Safari/537.36 HMD/0 [DEO13.17]";
const FOR_PICTURES = "UnityPlayer/2019.4.40f1 (UnityWebRequest/1.0, libcurl/7.80.0-DEV)";
/** Fact: StashVR's log shows every Scene asked for twice, 16 s apart, with nothing played (StashVR #32). */
const ASKED_AGAIN_MS = 16_000;
/** Guess: how much of a file it reads at a time. */
const PIECE = 256 * 1024;

export interface Tile {
  list: string;
  title: string;
  picture: string;
  link: string;
}
/** Something a person in the headset would notice. */
interface Trouble {
  words: string;
  times: number;
}
interface PressHow {
  /** Which version it starts. Neither server's code shows which DeoVR takes: StashVR's author put the file itself last for it (`8aa12bd`). */
  start?: "first" | "last";
  /** How often a person presses before giving the Scene up, and what they wait in between. */
  presses?: number;
  betweenMs?: number;
  /** How long it stands still before it is moved on again. */
  pauseMs?: number;
}

export class VrPlayer {
  /** What went wrong, in the words of someone in the headset, and how often. */
  readonly troubles: Trouble[] = [];
  /** What it did, for who reads along. */
  readonly story: string[] = [];
  private readonly reach: Reach;
  private readonly library: string;
  private readonly giveUpMs: number;
  private readonly signIn: { login: string; password: string } | null;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly now: () => number;
  /** Fact: the Projection each title was first opened with; a later answer does not change it (DeoVR's staff, 2022; XBVR #726, #1343). */
  private readonly opened = new Map<string, string>();

  constructor(reach: Reach, address: string, { giveUpMs = 30_000, signIn = null, wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)), now = () => performance.now() }: { giveUpMs?: number; signIn?: { login: string; password: string } | null; wait?: (ms: number) => Promise<void>; now?: () => number } = {}) {
    this.reach = reach;
    // Fact: given a server's address, DeoVR asks it for exactly `/deovr` (its documentation).
    this.library = `${address.replace(/\/+$/, "").replace(/\/deovr$/, "")}/deovr`;
    // Guess, whatever is told: nothing says how long DeoVR waits.
    this.giveUpMs = giveUpMs;
    this.signIn = signIn;
    this.wait = wait;
    this.now = now;
  }

  private trouble(said: string): null {
    const same = this.troubles.find((t) => t.words === said);
    if (same) same.times++;
    else this.troubles.push({ words: said, times: 1 });
    return null;
  }

  /** One request, with the name and password once it was asked for them. Null: there was no answer, which is said. */
  private async ask(url: string, what: string, how: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<PlayerReply | null> {
    try {
      const reply = await this.reach({ method: "GET", url, giveUpMs: this.giveUpMs, ...how, headers: { "User-Agent": FOR_JSON, ...how.headers } });
      return reply ?? this.trouble(`${what}: no answer in ${this.giveUpMs / 1000} s`);
    } catch (caught) {
      return this.trouble(`${what}: nothing answers there (${(caught as Error).message})`);
    }
  }

  /** Fact: when it has a name and password it posts them as form fields, with each later request too. */
  private posted = (): { method?: string; headers?: Record<string, string>; body?: string } =>
    this.signIn ? { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...this.signIn }).toString() } : {};

  /** An answer read as JSON of a shape, whole or not at all. */
  private read<T>(reply: PlayerReply, shape: Shape, what: string): T | null {
    // Fact: a 401 is shown as a page error (XBVR #1933).
    if (reply.status !== 200) return this.trouble(`${what}: an error page, ${reply.status}`);
    let value: unknown;
    try {
      value = JSON.parse(new TextDecoder().decode(reply.body));
    } catch {
      return this.trouble(`${what}: not JSON, so it is shown as a web page`);
    }
    const wrong = wrongIn(value, shape);
    return wrong ? this.trouble(`${what}: ${wrong}`) : (value as T);
  }

  /** Opens the address and shows the library; the tiles, none when all of it failed. */
  async open(): Promise<Tile[]> {
    const from = this.now();
    // Guess: that it asks with HEAD first. XBVR answers HEAD, GET and POST there, and does not say who needed which.
    const head = await this.ask(this.library, "The library", { method: "HEAD" });
    if (!head) return [];
    if (head.status !== 200) this.trouble(`The library: an error page, ${head.status}`);
    const ways = [{}, ...(this.signIn ? [this.posted()] : [])];
    let shown: LibraryRead | null = null;
    for (const how of ways) {
      const reply = await this.ask(this.library, "The library", how);
      shown = reply && this.read<LibraryRead>(reply, LIBRARY, "The library is empty");
      if (!shown) return [];
      // Fact: "0" has it show its sign-in form (its documentation; XBVR #1933).
      if (String(shown.authorized) === "0") this.story.push("The library asks for a name and password");
    }
    if (String(shown!.authorized) !== "1") {
      // Fact: these are its words for "-1".
      this.trouble(String(shown!.authorized) === "-1" ? 'The library: "Invalid login or password!"' : "The library: it asks for a name and password");
      return [];
    }
    const tiles = shown!.scenes.flatMap(({ name, list }) => list.map((s) => ({ list: name, title: s.title, picture: s.thumbnailUrl, link: s.video_url })));
    this.story.push(`The library after ${Math.round(this.now() - from)} ms: ${shown!.scenes.map((l) => `${l.name} (${l.list.length})`).join(", ") || "no list"}`);
    return tiles;
  }

  /**
   * Fact: asks for every Scene of the library in the second it opens, and again 16 s later (StashVR #32, where the library had seven).
   * Guess: that it does so for hundreds, and for a Scene once a tile.
   */
  async askForEach(tiles: Tile[]): Promise<void> {
    for (const round of [1, 2]) {
      if (round === 2) await this.wait(ASKED_AGAIN_MS);
      const from = this.now();
      const read = await Promise.all(tiles.map(async (t) => {
        const reply = await this.ask(t.link, "A Scene", this.posted());
        return reply && this.read<SceneRead>(reply, SCENE, "A Scene");
      }));
      this.story.push(`Every Scene at once, time ${round}: ${read.filter(Boolean).length} of ${tiles.length} in ${Math.round(this.now() - from)} ms`);
    }
  }

  /**
   * The tiles' pictures. Fact: one over http is blank since 13.17 unless it is from `localhost`, and one over https shows (XBVR #1705, StashVR #53).
   * One of another server is not asked for: it is a source's own, and this program sends no source a request.
   */
  async showPictures(tiles: Tile[]): Promise<{ shown: number; blank: number; elsewhere: number; none: number }> {
    const count = { shown: 0, blank: 0, elsewhere: 0, none: 0 };
    for (const t of tiles) {
      if (t.picture === "") count.none++;
      else if (t.picture.startsWith("http:") && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(t.picture).hostname)) {
        count.blank++;
        this.trouble("A tile is blank: its picture is over http from another machine");
      } else if (new URL(t.picture).origin !== new URL(this.library).origin) count.elsewhere++;
      else {
        const reply = await this.ask(t.picture, "A picture", { headers: { "User-Agent": FOR_PICTURES } });
        if (reply?.status === 200 && (reply.headers["content-type"]?.startsWith("image/") || looksLikePicture(reply.body))) count.shown++;
        else {
          count.blank++;
          if (reply) this.trouble(`A tile is blank: its picture answered ${reply.status} ${reply.headers["content-type"] ?? ""}`.trim());
        }
      }
    }
    this.story.push(`Pictures: ${count.shown} shown, ${count.blank} blank, ${count.elsewhere} from a source over https and not asked for, ${count.none} tiles with their title alone`);
    return count;
  }

  /** Presses a tile, again when it does not start, and moves about in it. Whether it played. */
  async press(tile: Tile, { start = "first", presses = 1, betweenMs = 5_000, pauseMs = 0 }: PressHow = {}): Promise<boolean> {
    for (let n = 1; n <= presses; n++) {
      if (n > 1) await this.wait(betweenMs);
      const asked = await this.ask(tile.link, `"${tile.title}"`, this.posted());
      const scene = asked && this.read<SceneRead>(asked, SCENE, `"${tile.title}" does not open`);
      if (!scene) return false;
      this.wrap(scene);
      const version = scene.encodings.at(start === "first" ? 0 : -1);
      // Guess: of the sizes of one version, the first.
      const url = version?.videoSources[0]?.url;
      if (!url) {
        this.trouble(`"${scene.title}" has nothing to play`);
        return false;
      }
      const why = await this.play(url, pauseMs);
      this.story.push(`"${scene.title}", ${version!.name}, press ${n}: ${why ?? "played, and moved about in"}`);
      if (why === null) return true;
      if (n === presses) this.trouble(`"${scene.title}" does not play: ${why}`);
    }
    return false;
  }

  /** The Projection it shows a title in. */
  private wrap({ title, is3d, screenType, stereoMode }: SceneRead): void {
    const stated = screenType || stereoMode || is3d ? `${screenType || "no screen"} ${stereoMode || "no layout"}${is3d ? "" : ", not 3D"}` : "none stated";
    const first = this.opened.get(title);
    if (first === undefined) this.opened.set(title, stated);
    else if (first !== stated) this.trouble(`"${title}" is shown as it was first opened (${first}), though the answer now says ${stated}`);
  }

  /** Why a file does not play, or null. Guess, all of it: the order and size of what is read. That it reads in pieces is known, as both servers must answer ranges. */
  private async play(url: string, pauseMs: number): Promise<string | null> {
    let size: number | undefined;
    const piece = async (from: number): Promise<Uint8Array | string> => {
      const to = Math.min(from + PIECE, size ?? Infinity) - 1;
      let reply: PlayerReply | null;
      try {
        reply = await this.reach({ method: "GET", url, giveUpMs: this.giveUpMs, headers: { "User-Agent": FOR_JSON, Range: `bytes=${from}-${to}` } });
      } catch (caught) {
        return `the connection broke (${(caught as Error).message})`;
      }
      if (!reply) return `given up after ${this.giveUpMs / 1000} s`;
      // Fact: "Error playing video file. Unsupported format", and the app goes on (StashVR #11). What a 503 shows is not known.
      if (reply.status === 200) return "the server sends the whole file where a piece was asked for, so it cannot be moved about in";
      if (reply.status !== 206) return `"Error playing video file", ${reply.status}`;
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(reply.headers["content-range"] ?? "");
      if (!range || Number(range[1]) !== from || Number(range[2]) - from + 1 !== reply.body.length) return `other bytes than asked for: ${reply.headers["content-range"]}`;
      if (size !== undefined && size !== Number(range[3])) return `another file: ${range[3]} bytes long, and it was ${size}`;
      size = Number(range[3]);
      return reply.body;
    };
    const head = await piece(0);
    if (typeof head === "string") return head;
    if (!looksLikeVideo(head)) return `"Unsupported format": it is no video`;
    const end = size!;
    // On from the head, the end of the file (where an MP4 may keep its index), then two jumps.
    for (const at of [head.length, end - PIECE, Math.floor(end / 2), Math.floor(end / 4)]) {
      if (at <= 0 || at >= end) continue;
      const read = await piece(at);
      if (typeof read === "string") return `${read}, at byte ${at}`;
    }
    if (pauseMs > 0) {
      await this.wait(pauseMs);
      const read = await piece(Math.floor((end * 3) / 4));
      if (typeof read === "string") return `${read}, moved on after a pause of ${Math.round(pauseMs / 1000)} s`;
      const again = await piece(0);
      if (typeof again === "string") return `${again}, gone back to the start after a pause`;
      if (!Buffer.from(again).equals(Buffer.from(head))) return "other bytes at the start after a pause: another file";
    }
    return null;
  }

  /** What a person would say of it. */
  report = (): string[] => this.troubles.map((t) => t.words + (t.times > 1 ? ` (${t.times} times)` : ""));
}

/** MP4 and its kin, MKV and WebM, AVI. Fact: MKV is listed for the headsets and not for Windows, and StashVR sends it all the same. */
function looksLikeVideo(head: Uint8Array): boolean {
  const text = String.fromCharCode(...head.subarray(0, 12));
  return text.slice(4, 8) === "ftyp" || text.startsWith("\x1a\x45\xdf\xa3") || (text.startsWith("RIFF") && text.endsWith("AVI "));
}

/** JPEG and PNG. Ether sends what a plugin made itself as `application/octet-stream` (`internal/plugins/frontendadapter/blob.go`). Guess: that the player goes by the bytes. */
const looksLikePicture = (body: Uint8Array): boolean => /^(?:\xff\xd8\xff|\x89PNG)/.test(String.fromCharCode(...body.subarray(0, 4)));

// ---- By hand ------------------------------------------------------------------------------------

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { start: { type: "string", default: "first" }, "give-up": { type: "string", default: "30" }, pause: { type: "string", default: "0" }, "sign-in": { type: "boolean", default: false } } });
  const [address] = positionals;
  if (!address || !["first", "last"].includes(values.start)) {
    console.error("usage: node compat/vr-player.ts <address> [--start first|last] [--give-up SECONDS] [--pause SECONDS] [--sign-in]");
    process.exit(2);
  }
  const player = new VrPlayer(overHttp(), address, { giveUpMs: Number(values["give-up"]) * 1000, signIn: values["sign-in"] ? { login: "stand-in", password: "made-up" } : null });
  const tiles = await player.open();
  await player.showPictures(tiles);
  await player.askForEach(tiles);
  if (tiles[0]) await player.press(tiles[0], { start: values.start as "first" | "last", presses: 2, pauseMs: Number(values.pause) * 1000 });
  for (const line of player.story) console.log(line);
  const troubles = player.report();
  console.log(troubles.length ? `\nWhat went wrong:\n${troubles.map((t) => `- ${t}`).join("\n")}` : "\nNothing went wrong.");
  process.exit(troubles.length ? 1 : 0);
}
