// The Hint providers: Stremio addons whose torrents carry release names a Scene can be Matched to by
// rule (f). The plugin names none: the Owner adds each by its address (`page.ts`), and approves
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

import { errorMessage } from "../ether-error.ts";
import type { Host } from "../host.ts";
import { fetchAll, type Fetched } from "../http-many.ts";
import { isKeyed } from "../kv-records.ts";
import { readJSON } from "../storage.ts";
import { providerBases } from "./entered.ts";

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
/** On a Play too, before the Scene is asked about. */
const MANIFEST_TIMEOUT_MS = 1500;
const TEST_TIMEOUT_MS = 4000;
type Known = Record<string, HintProvider & { at: number }>;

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

/** How an addon stands. `useless`: it is one, with nothing the plugin can read. */
export type ProviderState = { base: string } & ({ is: "ready" | "useless"; provider: HintProvider } | { is: "waiting" | "none" | "down" });
const hasUse = ({ byScene, packs, lists }: HintProvider): boolean => byScene || packs !== undefined || lists.length > 0;
const stateOf = (provider: HintProvider): ProviderState => ({ base: provider.base, is: hasUse(provider) ? "ready" : "useless", provider });

/** Reads these addons' manifests, in one round, and notes how each went. */
async function askManifests(host: Host, bases: string[], now: number, timeoutMs = MANIFEST_TIMEOUT_MS): Promise<ProviderState[]> {
  const answers = await fetchAll(host.http, bases.map((base) => ({ url: `${base}/manifest.json`, headers: { Accept: "application/json" }, timeoutMs })));
  const states: ProviderState[] = [];
  for (const [i, base] of bases.entries()) {
    const error = failureOf(base, answers[i]);
    const provider = error === null ? readManifest(base, answers[i]!.response!.body) : null;
    await noteOutcome(host, base, provider !== null, now, error ?? "it is no Stremio addon");
    if (provider) states.push(stateOf(provider));
    else states.push({ base, is: error === null || error === "HTTP 404" ? "none" : awaitsApproval(error) ? "waiting" : "down" });
  }
  return states;
}
function readManifest(base: string, body: string): HintProvider | null {
  try {
    return providerOf(base, parseAddonJson(body));
  } catch {
    return null;
  }
}

/** Asks an addon not added yet for its manifest. */
export const askAddon = async (host: Host, base: string, now: number): Promise<ProviderState> => (await askManifests(host, [base], now, TEST_TIMEOUT_MS))[0]!;

/** How each of these addons stands: one not known, or set aside no longer, is asked now. */
export async function providerStates(host: Host, bases: string[], now: number, timeoutMs: number): Promise<ProviderState[]> {
  const [health, known] = [await readHealth(host), await readMap<Known[string]>(host, KNOWN_KEY)];
  const aside = (base: string) => now < (health[base]?.until ?? 0);
  const unread = bases.filter((base) => !aside(base) && !known[base]);
  const asked = unread.length > 0 ? await askManifests(host, unread, now, timeoutMs) : [];
  if (asked.length > 0) await keepKnown(host, known, asked, bases, now);
  return bases.map((base) => asked.find((one) => one.base === base) ?? (aside(base) || !known[base] ? { base, is: "down" } : stateOf(known[base])));
}

/**
 * Asks the addons not known yet when Ether opens the plugin: it lists a site for approval only once a
 * request to it was refused, and forgets that when it restarts. One refused is not sent. Never throws.
 */
export async function askForApproval(host: Host, now: number): Promise<void> {
  await readyProviders(host, now).catch(() => []);
}

async function keepKnown(host: Host, known: Known, asked: ProviderState[], entered: string[], now: number): Promise<Known> {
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
export async function readyProviders(host: Host, now: number, { refresh = false } = {}): Promise<HintProvider[]> {
  const entered = await providerBases(host);
  if (entered.length === 0) return [];
  const [health, read] = [await readHealth(host), await readMap<Known[string]>(host, KNOWN_KEY)];
  const ready = entered.filter((base) => now >= (health[base]?.until ?? 0));
  const unread = ready.filter((base) => !read[base] || (refresh && now - read[base].at >= KNOWN_FOR_MS));
  if (unread.length === 0) return ready.map((base) => read[base]!);
  const asked = await askManifests(host, unread, now);
  const known = await keepKnown(host, read, asked, entered, now);
  return ready.flatMap((base) => known[base] ?? []);
}

/** What Test says of the addons: null when each answered and has something to read, or none is added. */
export async function providersNote(host: Host, now: number): Promise<string | null> {
  const entered = await providerBases(host);
  if (entered.length === 0) return null;
  const states = await askManifests(host, entered, now, TEST_TIMEOUT_MS);
  await keepKnown(host, await readMap<Known[string]>(host, KNOWN_KEY), states, entered, now);
  const hosts = (is: ProviderState["is"]) => states.filter((one) => one.is === is).map(({ base }) => hostOf(base));
  const [waiting, down] = [hosts("waiting"), hosts("down").length];
  const said = [
    ...(waiting.length > 0 ? [`Stremio addons wait for your approval on this plugin's Overview or Settings tab: ${waiting.join(", ")}.`] : []),
    ...hosts("none").map((one) => `No Stremio addon was found at the address on ${one}.`),
    ...(down > 0 ? [`${down} of ${entered.length} Stremio ${entered.length === 1 ? "addon" : "addons"} did not answer.`] : []),
    ...states.flatMap((one) => (one.is === "useless" ? [`${one.provider.label} has nothing this plugin can read.`] : [])),
  ];
  return said.length > 0 ? said.join(" ") : null;
}
