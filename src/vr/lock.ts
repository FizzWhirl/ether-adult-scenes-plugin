// The Owner's lock on VR players: one name and password for all of them, off while neither is set (ADR-0011, docs/vr-players/spec.md, "The lock").
//
// A player posts them with the library and each Scene, and asks for files and pictures bare. So each address it is given carries a **code**: good for that path
// alone, until the end of the next day (UTC), and only while the name and password stay the same.
//
// - The code is an HMAC over the path and its last day, with a key made of a random one the plugin keeps, the name and the password: seeing a code
//   does not help to guess the password. Ether makes the HMACs and compares them in constant time (`callCrypto`, internal/plugins/host_crypto.go, v0.4.2-beta.10).
// - It stands in the query as `code`, never in the path: Ether's call log keeps paths and answers, and blanks what is named so (`sensitive`, internal/logredact/logredact.go).
// - The same all day, as a player may know a Scene by its address.
//
// **What cannot be read shuts it,** but for what this instance read before: a busy moment of Ether's does not stop a film.

import type { Host } from "../host.ts";
import { settingsForViewer } from "../catalogue/settings.ts";
import { instanceMemory } from "../instance-memory.ts";
import { readSecret } from "../secret.ts";
import { base64Encode, utf8Encode } from "../sources/bytes.ts";

const NAME_SETTING = "vrName";
const PASSWORD_SETTING = "vrPassword";

export interface SignIn {
  name: string;
  password: string;
}

/** Why a request is not let in: no sign-in, a wrong one, too many wrong ones, or half a lock in the settings. */
export type Refusal = "none" | "wrong" | "wait" | "half";

export interface Lock {
  /** Null: the request is let in. */
  refusal: Refusal | null;
  /** A path under the adapter's mount, with the code that opens it while there is a lock. */
  coded: (path: string) => string;
}

const asIs = (path: string) => path;
const DAY_MS = 86_400_000;

/** Whether a request is let in, by the code in its address or by the name and password it posted, read only when they count. Throws when that cannot be told. */
export async function vrLock(host: Host, asked: { path: string; code: string | undefined; signIn: () => SignIn | null }, now: number): Promise<Lock> {
  const set = await readLock(host);
  if (!set.name && !set.password) return { refusal: null, coded: asIs };
  if (!set.name || !set.password) return { refusal: "half", coded: asIs };
  const kept = await keptKey(host);
  const key = hmac(host, kept, pair(set));
  const today = Math.floor(now / DAY_MS);
  const said = (path: string, day: number) => base64Encode(utf8Encode(`${day} ${path}`));
  const coded = (path: string) => `${path}?code=${(today + 1).toString(36)}.${toUrl(hmac(host, key, said(path, today + 1)))}`;

  const [, day = "", mac = ""] = /^([0-9a-z]{1,8})\.([\w-]{43})$/.exec(asked.code ?? "") ?? [];
  if (mac && parseInt(day, 36) >= today && isHmac(host, key, said(asked.path, parseInt(day, 36)), fromUrl(mac))) return { refusal: null, coded };
  const signIn = asked.signIn();
  const refusal = signIn ? signInRefusal(host, kept, key, signIn, now) : "none";
  return { refusal, coded: refusal ? asIs : coded };
}

// ---- What the Owner set -------------------------------------------------------------------------

const lastRead = instanceMemory((): { set: SignIn | null } => ({ set: null }));

const nameIn = (settings: Record<string, unknown>): string => String(settings[NAME_SETTING] ?? "").trim();

async function readLock(host: Host): Promise<SignIn> {
  const last = lastRead(host);
  try {
    const [settings, password] = await Promise.all([settingsForViewer(host), readSecret(host, PASSWORD_SETTING)]);
    if (!settings) throw new Error("Ether could not read the plugin's settings");
    return (last.set = { name: nameIn(settings), password: password ?? "" });
  } catch (caught) {
    if (last.set) return last.set;
    throw caught;
  }
}

/**
 * What is wrong with settings about to be saved, by field: a name or a password alone. Ether then keeps the old ones and says so at the field
 * (`configure`, internal/plugins/install.go, v0.4.2-beta.10). It took such a half while the plugin was off: then every save has it, and
 * refusing would stop the Owner changing anything else, so it is let be and the lock stays shut.
 */
export async function lockSettingsErrors(host: Host, settings: Record<string, unknown>): Promise<Record<string, string>> {
  const [name, password] = [nameIn(settings), String(settings[PASSWORD_SETTING] ?? "").trim()];
  if (!name === !password) return {};
  const old = await readLock(host).catch(() => null);
  if (old && !old.name !== !old.password) return {};
  return name ? { [PASSWORD_SETTING]: "Set a password too, or clear the name" } : { [NAME_SETTING]: "Set a name too, or clear the password" };
}

// ---- Guesses ------------------------------------------------------------------------------------

/** Wrong passwords looked at in one go, and how long until one more is. */
const AT_ONCE = 10;
const EACH_MS = 5_000;
const MOST_KEPT = 500;

/**
 * The wrong sign-ins an instance has seen, as HMACs. Ether does not say where a request comes from, so all players share one allowance; what is open
 * plays on by its codes. With none left the right one is refused too, else that would tell a guesser. One wrong password said again and
 * again is one guess: a player that still has the old one posts it with every Scene.
 */
const guessesOf = instanceMemory(() => ({ against: "", wrong: new Set<string>(), left: AT_ONCE, at: 0 }));

function signInRefusal(host: Host, kept: string, key: string, signIn: SignIn, now: number): Refusal | null {
  const guesses = guessesOf(host);
  if (guesses.against !== key) Object.assign(guesses, { against: key, wrong: new Set(), left: AT_ONCE, at: now });
  const given = hmac(host, kept, pair(signIn));
  if (guesses.wrong.has(given)) return "wrong";
  guesses.left = Math.min(AT_ONCE, guesses.left + (now - guesses.at) / EACH_MS);
  guesses.at = now;
  if (guesses.left < 1) return "wait";
  if (isHmac(host, kept, pair(signIn), key)) return null;
  guesses.left--;
  if (guesses.wrong.size >= MOST_KEPT) guesses.wrong.clear();
  guesses.wrong.add(given);
  return "wrong";
}

// ---- Keys and codes: all in base64, as Ether's calls take them ----------------------------------

const KEY = "vr/lock-key";

/** The plugin's own random key. Two instances may each make one at the first request: the one stored last is read back and used. */
async function keptKey(host: Host): Promise<string> {
  const read = async () => {
    const key = await host.kv.get(KEY);
    return typeof key === "string" && key !== "" ? key : null;
  };
  const key = await read();
  if (key) return key;
  await host.kv.put(KEY, ask<string>(host, "random", 32));
  const made = await read();
  if (!made) throw new Error("the key for VR players could not be stored");
  return made;
}

function ask<T>(host: Host, operation: string, ...args: unknown[]): T {
  if (!host.crypto) throw new Error("this Ether has no crypto calls");
  return host.crypto.run(operation, ...args) as T;
}
const hmac = (host: Host, key: string, data: string): string => ask(host, "hmac256", key, data);
const isHmac = (host: Host, key: string, data: string, mac: string): boolean => ask(host, "verifyHmac256", key, data, mac);

const pair = ({ name, password }: SignIn): string => base64Encode(utf8Encode(JSON.stringify([name, password])));

/** 32 bytes are 43 digits and one `=`. */
const toUrl = (mac: string): string => mac.slice(0, 43).replace(/\+/g, "-").replace(/\//g, "_");
const fromUrl = (mac: string): string => `${mac.replace(/-/g, "+").replace(/_/g, "/")}=`;
