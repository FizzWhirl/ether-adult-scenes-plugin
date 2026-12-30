// The Hint providers: Stremio addons whose torrents carry release names a Scene can be Matched to by
// rule (f). The plugin names none: the Owner enters their addresses (`addonAddresses`), and approves
// each host in Ether, as `operator` in the manifest's network permissions has them do.
//
// **What an addon is asked goes by its manifest,** read once a day (`HintProvider`). Three have been
// tried, each different (docs/research/tpb-addon.md, porn-tube-addon.md, adult-stremio-addon.md), so any
// other is read as far as it has the same ids and lists:
//
// | Its manifest has | It is asked |
// |---|---|
// | ids that begin `stash:` | on a Play, for a Scene's torrents by its StashDB id (`scene-hints.ts`) |
// | ids that begin `mp-` | for its curated Packs (`playback/pack-leads.ts`) |
// | a list of `LISTS` | for that list, in the background (`catalogues.ts`) |
//
// **Nothing waits on a provider that is down or slow.** Every request has a short timeout, and a
// failure sets the provider aside for a while (`HEALTH_KEY`), longer each time it fails in a row,
// so neither Play nor a job spends time on it until then. One success clears it. One whose host the
// Owner has not approved yet is not set aside: Ether refuses at once, and it is asked as soon as it is.

import { readSettings } from "../catalogue/settings.ts";
import { errorMessage } from "../ether-error.ts";
import type { Host } from "../host.ts";
import { fetchAll, type Fetched } from "../http-many.ts";
import { isKeyed } from "../kv-records.ts";
import { readJSON } from "../storage.ts";

/** The addons the Owner entered: rows of an `address` each. */
export const ADDRESSES_SETTING = "addonAddresses";
/** Each is asked on a Play that has nothing stored. */
export const MOST_ADDONS = 5;

/** The lists read for new Releases, by the name an addon gives them, each with the ids of its entries that are read (`catalogues.ts`). */
export const LISTS = {
  stashdb_cat: "stash:",
  xxx_recent: "jstrm:",
  xxx_fhd_recent: "jstrm:",
  tpdb_catalog: "porndb:",
  recent: "pornrips:",
} as const;
export type ListName = keyof typeof LISTS;

/** What an addon's manifest says of it. */
export interface HintProvider {
  /** Its address, without `/manifest.json`: what its requests begin with, and what it is known by. */
  base: string;
  /** Its own name, shown with its torrents. */
  label: string;
  /** The type its streams are asked under. */
  streams: string;
  /** Whether it answers for a Scene by its StashDB id. */
  byScene: boolean;
  /** The type its curated Packs are listed under, when it has any. */
  packs?: string;
  /** Those of its lists that are read, with the type each is asked under. */
  lists: { name: ListName; type: string }[];
}

const KNOWN_KEY = "hints/addons";
const KNOWN_FOR_MS = 24 * 60 * 60_000;
/** On a Play, before the Scene is asked about. */
const MANIFEST_TIMEOUT_MS = 1500;
/** Where no Play waits: one of those tried took 1.3 s (2026-12-30). */
const UNHURRIED_TIMEOUT_MS = 4000;
/** Where Ether waits: it gives a save and the health check 5 s in all (`DeadlineFor`, `plugins/wasm/background.go`, v0.4.2). */
export const ETHER_WAITS_TIMEOUT_MS = 3000;
type Known = Record<string, HintProvider & { at: number }>;
const manifestRequest = (base: string) => ({ url: `${base}/manifest.json`, headers: { Accept: "application/json" }, timeoutMs: MANIFEST_TIMEOUT_MS });

const HEALTH_KEY = "hints/health";
/** How long a provider is set aside after 1, 2, 3 or more failures in a row. */
export const BACKOFF_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000];

interface ProviderHealth {
  failures: number;
  /** Not asked before this time (ms). */
  until?: number;
  error?: string;
  /** When it last answered (ms). */
  okAt?: number;
}

/** By address. */
type HealthMap = Record<string, ProviderHealth>;

/**
 * An address as entered, as its requests begin: `stremio://` as the addons' own pages link it, and with no path a site's own
 * manifest. Null when it is none, or its path ends in neither `/manifest.json` nor `/configure`: some addons answer any
 * path as if it were settings, so one cut short or mistyped would pass for right.
 */
export function baseOf(entered: string): string | null {
  const m = /^(?:(https?|stremio):\/\/)?([a-z0-9][a-z0-9._-]*|\[[0-9a-f:]+\])(:\d{1,5})?(\/[^\s?#]*)?(?:[?#]\S*)?$/i.exec(entered.trim());
  // Without `https://`, a word alone is no address.
  if (!m || (!m[1] && !m[2]!.includes("."))) return null;
  const entire = (m[4] ?? "").replace(/\/+$/, "");
  const path = entire.replace(/\/(?:manifest\.json|configure)$/i, "").replace(/\/+$/, "");
  if (path !== "" && path === entire) return null;
  return `${m[1]?.toLowerCase() === "http" ? "http" : "https"}://${m[2]!.toLowerCase()}${m[3] ?? ""}${path}`;
}

/** The address in each row, in order: "" for one left empty. */
const rowsIn = (settings: Record<string, unknown>): string[] =>
  listOf(settings[ADDRESSES_SETTING]).map((row) => (isObject(row) && typeof row.address === "string" ? row.address.trim() : ""));
const basesIn = (settings: Record<string, unknown>): string[] => [...new Set(rowsIn(settings).flatMap((one) => baseOf(one) ?? []))].slice(0, MOST_ADDONS);

/** The addresses of the Hint providers entered, once each; none when the settings cannot be read: a hint is only a help. */
export async function providerBases(host: Host): Promise<string[]> {
  return basesIn(await readSettings(host).catch(() => ({})));
}

const NOT_A_LINK = "This is not a link to a manifest, such as https://example.com/manifest.json";
/**
 * Why the addresses cannot be saved, each by its own input (`/ether/configure`; `errorForPath`, `SchemaForm.tsx`). Never quotes one: it may
 * hold the Owner's debrid API key. What is stored already is let be, as in `lockSettingsErrors`: Ether hands it over as
 * an instance starts too, and gives up an instance that answers with an error (`configureIsolated`, `plugins/wasm/wasm.go`, v0.4.2).
 */
export async function addressErrors(host: Host, settings: Record<string, unknown>): Promise<Record<string, string>> {
  const rows = rowsIn(settings);
  const stored = await readSettings(host).then(rowsIn, () => rows);
  const wrong = rows.flatMap((one, i) => (one !== "" && baseOf(one) === null && !stored.includes(one) ? [[`${ADDRESSES_SETTING}.${i}.address`, NOT_A_LINK]] : []));
  if (wrong.length > 0) return Object.fromEntries(wrong) as Record<string, string>;
  const count = (all: string[]) => all.filter((one) => one !== "").length;
  return count(rows) > Math.max(MOST_ADDONS, count(stored)) ? { [ADDRESSES_SETTING]: `Enter at most ${MOST_ADDONS} addons` } : {};
}

/**
 * Why the links being saved cannot be, each by its own input: a new one is asked for its manifest first.
 * One that only did not answer is saved, and so is one whose site waits for approval, which Ether
 * gives after the save: `addonsToPutRight` says later when it was wrong. Asking is also what has Ether offer
 * a site for approval: it reads none from a `rows` setting, and lists one only when a request to it was refused.
 * The settings stored are still the old ones, and links among them are let be (`addressErrors`). Never throws.
 */
export async function linkErrors(host: Host, settings: Record<string, unknown>, now: number): Promise<Record<string, string>> {
  const entered = basesIn(settings);
  if (entered.length === 0) return {};
  const stored = await readSettings(host).then(basesIn, () => entered);
  const [health, known] = [await readHealth(host), await readMap<Known[string]>(host, KNOWN_KEY)];
  const unknown = entered.filter((base) => !known[base] && (!stored.includes(base) || now >= (health[base]?.until ?? 0)));
  const asked = await readManifests(host, unknown, ETHER_WAITS_TIMEOUT_MS).catch((): Asked[] => []);
  const rows = rowsIn(settings).map(baseOf);
  return Object.fromEntries(
    asked.flatMap((one) => {
      if (stored.includes(one.base)) return [];
      const wrong = "provider" in one ? (readable(one.provider) ? null : "This addon has nothing this plugin can read") : isNoAddon(one.error) ? "No Stremio addon was found at this link" : null;
      return wrong === null ? [] : [[`${ADDRESSES_SETTING}.${rows.indexOf(one.base)}.address`, wrong]];
    }),
  ) as Record<string, string>;
}

const readMap = async <T>(host: Host, key: string): Promise<Record<string, T>> => (await readJSON<Record<string, T>>(host.kv, key, isKeyed).catch(() => null)) ?? {};
const readHealth = (host: Host): Promise<HealthMap> => readMap<ProviderHealth>(host, HEALTH_KEY);

/** Whether Ether refused the request, as the Owner has not approved the host yet (`BlockedOperatorHostError`), or not one of the home network (`BlockedLocalHostError`). */
const awaitsApproval = (error: string | undefined): boolean => /needs owner approval|the owner can allow it/.test(error ?? "");

/** Record how a request to the provider went. Never throws. */
export async function noteOutcome(host: Host, base: string, ok: boolean, now: number, error?: string): Promise<void> {
  if (!ok && awaitsApproval(error)) return;
  try {
    const health = await readHealth(host);
    const before = health[base];
    if (ok) {
      if (before && before.failures === 0 && before.okAt !== undefined && now - before.okAt < 60 * 60_000) return;
      health[base] = { failures: 0, okAt: now };
    } else {
      const failures = (before?.failures ?? 0) + 1;
      const wait = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1]!;
      health[base] = { failures, until: now + wait, error: error?.slice(0, 200), okAt: before?.okAt };
    }
    const entered = new Set(await providerBases(host));
    await host.kv.put(HEALTH_KEY, JSON.stringify(Object.fromEntries(Object.entries(health).filter(([one]) => entered.has(one)))));
  } catch {
    // Health is a convenience: a failed write only means the provider is asked again sooner.
  }
}

/** An addon's JSON answer. Some addons send raw control characters inside strings, which JSON refuses. */
export function parseAddonJson(body: string): unknown {
  return JSON.parse(body.replace(/[\u0000-\u001f]/g, " "));
}

const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const textsOf = (v: unknown): string[] => listOf(v).filter((one): one is string => typeof one === "string");
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** What the manifest says of the addon; null when it is no addon's. */
export function providerOf(base: string, manifest: unknown): HintProvider | null {
  if (!isObject(manifest) || typeof manifest.id !== "string") return null;
  const resources = listOf(manifest.resources).filter(isObject);
  const types = textsOf(manifest.types);
  const stream = resources.find((one) => one.name === "stream");
  const ids = [...textsOf(manifest.idPrefixes), ...textsOf(stream?.idPrefixes)];
  const catalogs = listOf(manifest.catalogs).filter(isObject);
  return {
    base,
    label: typeof manifest.name === "string" && manifest.name.trim() !== "" ? manifest.name.trim().slice(0, 60) : hostOf(base),
    streams: textsOf(stream?.types)[0] ?? types[0] ?? "movie",
    byScene: ids.some((id) => id === "stash:" || id === "stash"),
    ...(ids.includes("mp-") ? { packs: types[0] ?? "movie" } : {}),
    lists: (Object.keys(LISTS) as ListName[]).flatMap((name) => {
      const type = catalogs.find((one) => one.id === name)?.type;
      return typeof type === "string" ? [{ name, type }] : [];
    }),
  };
}

export const hostOf = (base: string): string => base.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

/** What an addon's answer failed with; null when it has a body to read. Without its address, whose path may hold the Owner's own details. */
export function failureOf(base: string, f: Fetched | undefined): string | null {
  if (f?.error) return errorMessage(f.error).replace(/https?:\/\/[^\s"]+/g, hostOf(base));
  if (!f?.response) return "no answer";
  return f.response.status === 200 ? null : `HTTP ${f.response.status}`;
}

const NO_ADDON = "it is no Stremio addon";
/** Whether the site answered that there is no addon at the link. */
const isNoAddon = (error: string): boolean => error === NO_ADDON || error === "HTTP 404";
const readable = (p: HintProvider): boolean => p.byScene || p.packs !== undefined || p.lists.length > 0;
const nothingToRead = (p: HintProvider): string => `${p.label} has nothing this plugin can read.`;
/** Of a link that gave no manifest. */
const noManifest = (base: string, error: string): string =>
  isNoAddon(error) ? `No Stremio manifest was found at the link on ${hostOf(base)}.` : `The Stremio addon on ${hostOf(base)} has not answered: check its link.`;
type Asked = { base: string; provider: HintProvider } | { base: string; error: string };
/** Reads these addons' manifests, in one round. */
async function readManifests(host: Host, bases: string[], timeoutMs: number): Promise<Asked[]> {
  if (bases.length === 0) return [];
  const answers = await fetchAll(host.http, bases.map((base) => ({ ...manifestRequest(base), timeoutMs })));
  return bases.map((base, i): Asked => {
    const error = failureOf(base, answers[i]);
    if (error !== null) return { base, error };
    try {
      const provider = providerOf(base, parseAddonJson(answers[i]!.response!.body));
      if (provider) return { base, provider };
    } catch {
      // Not JSON.
    }
    return { base, error: NO_ADDON };
  });
}
/** Reads them, and notes how each went. */
async function askManifests(host: Host, bases: string[], now: number, timeoutMs: number): Promise<Asked[]> {
  const asked = await readManifests(host, bases, timeoutMs);
  for (const one of asked) await noteOutcome(host, one.base, "provider" in one, now, "error" in one ? one.error : undefined);
  return asked;
}
async function keepKnown(host: Host, known: Known, asked: Asked[], entered: string[], now: number): Promise<Known> {
  const kept: Known = Object.fromEntries(Object.entries(known).filter(([base]) => entered.includes(base)));
  for (const one of asked) if ("provider" in one) kept[one.base] = { ...one.provider, at: now };
  // Without room it is read again next time.
  await Promise.resolve(host.kv.put(KNOWN_KEY, JSON.stringify(kept))).catch(() => undefined);
  return kept;
}

/**
 * The Owner's addons that are not set aside, in the order entered. One not known yet has its manifest
 * read here; `refresh`: one read over a day ago too, which a Play does not wait for.
 */
export async function readyProviders(host: Host, now: number, { refresh, timeoutMs = refresh ? UNHURRIED_TIMEOUT_MS : MANIFEST_TIMEOUT_MS }: { refresh?: boolean; timeoutMs?: number } = {}): Promise<HintProvider[]> {
  const entered = await providerBases(host);
  if (entered.length === 0) return [];
  const [health, read] = [await readHealth(host), await readMap<Known[string]>(host, KNOWN_KEY)];
  const ready = entered.filter((base) => now >= (health[base]?.until ?? 0));
  const unread = ready.filter((base) => !read[base] || (refresh && now - read[base].at >= KNOWN_FOR_MS));
  if (unread.length === 0) return ready.map((base) => read[base]!);
  const asked = await askManifests(host, unread, now, timeoutMs);
  const known = await keepKnown(host, read, asked, entered, now);
  return ready.flatMap((base) => known[base] ?? []);
}

/**
 * A sentence for each link entered that proved wrong since it was saved: no addon answered there, or one
 * with nothing to read. Asks nothing: `readyProviders` does. One read before that is down now is not named, nor
 * one that failed to answer once, which may pass.
 */
export async function addonsToPutRight(host: Host): Promise<string[]> {
  const settings = await readSettings(host).catch(() => ({}));
  const entered = basesIn(settings);
  const unusable = rowsIn(settings).some((one) => one !== "" && baseOf(one) === null) ? ["One of the links is not a link to a manifest."] : [];
  if (entered.length === 0) return unusable;
  const [health, known] = [await readHealth(host), await readMap<Known[string]>(host, KNOWN_KEY)];
  const wrong = entered.flatMap((base) => {
    const provider = known[base];
    if (provider) return readable(provider) ? [] : [nothingToRead(provider)];
    const { error, failures } = health[base] ?? { failures: 0 };
    return error === undefined || (failures < 2 && !isNoAddon(error)) ? [] : [noManifest(base, error)];
  });
  return [...unusable, ...wrong];
}

/** How the addons entered answered. */
interface AddonsChecked {
  /** Those with something to read, by name. */
  ready: string[];
  /** The hosts the Owner has not approved. */
  waiting: string[];
  /** A sentence for each thing the Owner has to put right in a link. */
  problems: string[];
  /** A sentence for each read before that did not answer now, which may pass by itself. */
  unanswered: string[];
}

/** Asks every addon entered, set aside or not. Null when none is entered. */
export async function checkAddons(host: Host, now: number): Promise<AddonsChecked | null> {
  const entered = await providerBases(host);
  if (entered.length === 0) return null;
  const asked = await askManifests(host, entered, now, UNHURRIED_TIMEOUT_MS);
  const known = await readMap<Known[string]>(host, KNOWN_KEY);
  await keepKnown(host, known, asked, entered, now);
  const failed = asked.flatMap((one) => ("error" in one ? [one] : []));
  const waiting = failed.filter(({ error }) => awaitsApproval(error)).map(({ base }) => hostOf(base));
  const refused = failed.filter(({ error }) => !awaitsApproval(error));
  const wrong = refused.filter(({ base, error }) => isNoAddon(error) || !known[base]);
  const down = refused.filter((one) => !wrong.includes(one));
  const answered = asked.flatMap((one) => ("provider" in one ? [one.provider] : []));
  return {
    ready: answered.filter(readable).map((p) => p.label),
    waiting,
    problems: [
      ...wrong.map(({ base, error }) => noManifest(base, error)),
      ...answered.filter((p) => !readable(p)).map(nothingToRead),
    ],
    unanswered: down.map(({ base }) => `${known[base]!.label} did not answer.`),
  };
}

/** What Test says of the addons, and whether their links are right: null when each answered and has something to read, or none is entered. */
export async function providersNote(host: Host, now: number): Promise<{ ok: boolean; text: string } | null> {
  const checked = await checkAddons(host, now);
  if (!checked) return null;
  const { waiting, problems, unanswered } = checked;
  const said = [...(waiting.length > 0 ? [`Stremio addons wait for your approval on this plugin's Overview or Settings tab: ${waiting.join(", ")}.`] : []), ...problems, ...unanswered];
  return said.length > 0 ? { ok: problems.length === 0, text: said.join(" ") } : null;
}
