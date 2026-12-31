// DeoVR's shapes and nothing else (https://deovr.com/app/doc). Only the fields it documents are sent, each with a value of its kind and
// never null: a field it did not expect, a bad date and a bad picture address have each broken the whole library for the servers before
// this one (docs/research/vr-players.md).

import { fnv1a } from "../fnv.ts";
import { fromBase64 } from "../hints/catalogues.ts";
import type { Refusal, SignIn } from "./lock.ts";
import type { Projection } from "./projection.ts";
import type { VrScene, VrTile } from "./scene.ts";

/** Let in, whether or not there is a lock. "0" has DeoVR show its sign-in form, "-1" say that it was wrong. */
const AUTHORIZED = "1";

export const deovrLibrary = (lists: { name: string; scenes: VrTile[] }[], authorized = AUTHORIZED) => ({
  authorized,
  scenes: lists.map(({ name, scenes }) => ({
    name,
    list: scenes.map((s) => ({ title: s.title, videoLength: s.seconds, thumbnailUrl: s.picture, video_url: s.link })),
  })),
});

/** A library that says one thing: DeoVR shows a list's name whether or not it has Scenes. */
export const deovrNotice = (words: string, authorized?: string) => deovrLibrary([{ name: words, scenes: [] }], authorized);

/** Half a lock is no reason to ask for a sign-in, as none is right. */
const REFUSED: Record<Refusal, [words: string, authorized: string]> = {
  none: ["Sign in to see VR Scenes", "0"],
  wrong: ["Wrong name or password", "-1"],
  wait: ["Too many wrong passwords: try again in a minute", "-1"],
  half: ["Closed: the plugin's settings lack a name or a password for VR players", AUTHORIZED],
};

/** A request not let in, for the library and for a Scene alike: XBVR answers both so. */
export const deovrRefused = (refusal: Refusal) => deovrNotice(...REFUSED[refusal]);

/** Longer than any sign-in, in base64. */
const MOST_POSTED = 8_192;
const MOST_BRACKETS = 100;

/**
 * The name and password in a posted body; null without both. DeoVR's documentation says form fields, `login` and `password`, and not which of the two kinds of
 * form. HereSphere's own way is JSON with `username`; what it sends to `/deovr` is not known.
 *
 * Anyone at home can post here, and Ether's QuickJS is some 600 times slower than Node at a pattern that backtracks: only what reads a body once.
 * JSON with many brackets is not read: a sign-in has one, and a password may have some.
 */
export function deovrSignIn(bodyBase64: string | undefined): SignIn | null {
  if (!bodyBase64 || bodyBase64.length > MOST_POSTED) return null;
  try {
    const body = fromBase64(bodyBase64);
    if (body.startsWith("{") && body.split(/[[{]/).length > MOST_BRACKETS) return null;
    const json = body.startsWith("{") ? (JSON.parse(body) as Record<string, unknown>) : null;
    const parts = body.startsWith("--") ? multipartFields(body) : null;
    const field = (key: string): unknown => {
      if (json) return key === "login" ? (json.login ?? json.username) : json[key];
      if (parts) return parts.get(key);
      const value = new RegExp(`(?:^|&)${key}=([^&]*)`).exec(body)?.[1];
      return value && decodeURIComponent(value.replace(/\+/g, " "));
    };
    const [name, password] = [String(field("login") ?? "").trim(), String(field("password") ?? "").trim()];
    return name && password ? { name, password } : null;
  } catch {
    return null;
  }
}

/** A multipart body's fields: each part is its headers, an empty line and the value. */
function multipartFields(body: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const part of body.split("\r\n--")) {
    const end = part.indexOf("\r\n\r\n");
    const named = part.slice(0, Math.max(end, 0)).split(/[;\r\n]/).find((p) => p.trimStart().startsWith("name="));
    if (named) fields.set(named.trim().slice("name=".length).replaceAll('"', ""), part.slice(end + 4));
  }
  return fields;
}

export const deovrScene = (s: VrScene) => ({
  authorized: AUTHORIZED,
  fullAccess: true,
  id: numberOf(s.id),
  title: s.title,
  videoLength: s.seconds,
  ...projectionFields(s.projection),
  skipIntro: 0,
  thumbnailUrl: s.picture,
  // Shown as the cursor is on the Scene's tile. The library's short form has no field for it: DeoVR asks for each Scene shown.
  ...(s.trailer ? { videoPreview: s.trailer } : {}),
  encodings: startEitherWay(s.versions).map((v) => ({ name: v.name, videoSources: [{ resolution: v.height, url: v.link }] })),
});

/** Unknown is sent as StashVR sends it: DeoVR then keeps its own button for the Projection, which it hides when it is told one. */
const projectionFields = (p: Projection | null) =>
  p === null
    ? { is3d: false, screenType: "", stereoMode: "" }
    : { is3d: p.layout !== "mono", screenType: "lens" in p ? p.lens.toLowerCase() : p.angle === 180 ? "dome" : "sphere", stereoMode: p.layout === "mono" ? "off" : p.layout.toLowerCase() };

/** The first version first and again last: which of several DeoVR starts with is not known, and either way it is the one Play would open. */
const startEitherWay = <T>(versions: T[]): T[] => (versions.length > 1 ? [...versions, versions[0]!] : versions);

/** A Scene's number, from 1 to 2^31 - 1 and always the same: the servers known to work send digits. */
const numberOf = (id: string): number => fnv1a(id) >>> 1 || 1;
