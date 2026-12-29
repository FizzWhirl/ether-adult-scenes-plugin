// The Hint providers' lists, walked by the recent-release feed (`playback/feed.ts`) every time it reads
// the indexers (2026-11-24). Each poll reads, from every provider not set aside, those of `LISTS` its
// manifest has (`providers.ts`):
//
// - `stashdb_cat`: the StashDB Scenes it holds torrents for (`stash:<id>`), newest first, plus one
//   deeper page each poll (`skips`, starting again from the top after the last page), so over time every
//   Scene it knows is looked at.
// - `xxx_recent`, `xxx_fhd_recent`: ids (`jstrm:<base64 JSON>`) that carry the release name (`t`) and
//   info hash (`h`) themselves.
// - `tpdb_catalog`, newest first: each new entry's `/stream` gives its torrents with full release names
//   (`TheLifeErotic.26.11.22.Hitomi.Hairy.2.XXX.720p.HEVC.x265.PRT`). The entry's id is its ThePornDB
//   Scene's number (`porndb:11876860`), handed on with each release (`tpdbNumber`), so a ThePornDB
//   Catalogue reads that Scene first.
// - `recent`: a `pornrips:` id is the release name as a slug
//   (`evilangel-26-11-23-lacey-jayne-xxx-1080p-hevc-x265-prt`) and its `/stream` the info hash. Entries
//   of its other sites carry no release name and are skipped.
//
// Release names go into the feed's queue and are matched to StashDB Scenes as the indexers' are.
// StashDB ids go into their own queue and are asked about one by one, as Play does. Every request has
// `CATALOGUE_TIMEOUT_MS`; a provider whose requests all fail is set aside and the others carry on.

import type { Host, HostFetchRequest } from "../host.ts";
import { fetchAll, type Fetched } from "../http-many.ts";
import type { Candidate } from "../playback/search.ts";
import { failureOf, hostOf, LISTS, noteOutcome, parseAddonJson, readyProviders, type HintProvider, type ListName } from "./providers.ts";

const CATALOGUE_TIMEOUT_MS = 5000;
/** At most this many new entries' streams are read per provider per poll. */
const STREAMS_PER_POLL = 24;
/** The page size of `stashdb_cat` on the addon tried. */
export const DEEPER_BY = 20;

/** A Hint provider's release, with its ThePornDB Scene's number when the provider names one. `hinted`: its list is of any date. */
export type HintCandidate = Candidate & { tpdbNumber?: number; hinted?: true };
/** Where each provider's walk of `stashdb_cat` is, by host. */
export type Skips = Record<string, number>;

interface HintPoll {
  /** Release names with info hashes, for the feed's queue. */
  candidates: HintCandidate[];
  /** StashDB Scene ids a provider holds torrents for. */
  stashIds: string[];
  /** Keys read for the first time this poll, to remember as seen. */
  seen: string[];
  /** The next deeper `stashdb_cat` pages. */
  skips: Skips;
  /** Providers that failed this poll, with why. */
  errors: string[];
}

interface Meta {
  id?: unknown;
}

interface Stream {
  infoHash?: unknown;
  title?: unknown;
  description?: unknown;
  behaviorHints?: { filename?: unknown; videoSize?: unknown } | null;
}

const HASH = /^[0-9a-f]{40}$/i;

function metasOf(f: Fetched | undefined): Meta[] | null {
  if (!f?.response || f.response.status !== 200) return null;
  try {
    const parsed = parseAddonJson(f.response.body) as { metas?: unknown };
    return Array.isArray(parsed.metas) ? (parsed.metas as Meta[]) : [];
  } catch {
    return null;
  }
}

function streamsOf(f: Fetched | undefined): Stream[] | null {
  if (!f?.response || f.response.status !== 200) return null;
  try {
    const parsed = parseAddonJson(f.response.body) as { streams?: unknown };
    return Array.isArray(parsed.streams) ? (parsed.streams as Stream[]) : [];
  } catch {
    return null;
  }
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Base64 or base64url text as UTF-8 (QuickJS may lack `atob` and `TextDecoder`). */
export function fromBase64(s: string): string {
  let bytes = "";
  let acc = 0;
  let bits = 0;
  for (const c of s) {
    const v = c === "+" || c === "-" ? 62 : c === "/" || c === "_" ? 63 : B64.indexOf(c);
    if (v < 0) continue;
    acc = ((acc << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes += "%" + ((acc >> bits) & 0xff).toString(16).padStart(2, "0");
    }
  }
  try {
    return decodeURIComponent(bytes);
  } catch {
    return bytes.replace(/%([0-9a-f]{2})/g, (_w, h: string) => String.fromCharCode(Number.parseInt(h, 16)));
  }
}

/** A `jstrm:` id's release, when it names one. */
export function jstrmRelease(id: string, indexer: string): Candidate | null {
  if (!id.startsWith("jstrm:")) return null;
  try {
    const o = JSON.parse(fromBase64(id.slice("jstrm:".length))) as { h?: unknown; t?: unknown };
    if (typeof o.h !== "string" || !HASH.test(o.h) || typeof o.t !== "string" || !o.t.trim()) return null;
    return { infoHash: o.h.toLowerCase(), title: o.t.trim(), indexer };
  } catch {
    return null;
  }
}

/** A PornRips slug as a release name: `evilangel-26-11-23-lacey-jayne-xxx-1080p` → `evilangel 26 11 23 lacey jayne xxx 1080p`. */
export const slugName = (slug: string) => slug.replace(/[-_.]+/g, " ").trim();

/** The line of a stream's text that is its release name (the one with a `YY.MM.DD` date). */
export function releaseLine(stream: Stream): string | null {
  const texts = [stream.title, stream.description, stream.behaviorHints?.filename].filter((t): t is string => typeof t === "string");
  const lines = texts.flatMap((t) => t.split(/\r?\n/)).map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => /(?:^|[ ._-])\d{2}[ ._-]\d{2}[ ._-]\d{2}(?:[ ._-]|$)/.test(l)) ?? null;
}

const get = (url: string): HostFetchRequest => ({ url, headers: { Accept: "application/json" }, timeoutMs: CATALOGUE_TIMEOUT_MS });

/**
 * One poll of every ready provider's lists. `seen` holds keys already read (never re-read); nothing
 * here throws, and a provider that fails costs only its own requests.
 */
export async function pollHintCatalogues(host: Host, now: number, seen: ReadonlySet<string>, skips: Skips = {}): Promise<HintPoll> {
  const out: HintPoll = { candidates: [], stashIds: [], seen: [], skips: { ...skips }, errors: [] };
  const ready = (await readyProviders(host, now, { refresh: true })).filter((p) => p.lists.length > 0);
  const readBefore = new Set(seen);
  /** Whether the entry is new; it is remembered as read from now on. */
  const isNew = (key: string) => {
    if (readBefore.has(key)) return false;
    readBefore.add(key);
    out.seen.push(key);
    return true;
  };

  // Round 1: the lists' pages.
  const pages = ready.flatMap((provider) =>
    provider.lists.flatMap(({ name, type }) => {
      const url = `${provider.base}/catalog/${encodeURIComponent(type)}/${name}`;
      const skip = name === "stashdb_cat" ? (skips[hostOf(provider.base)] ?? 0) : 0;
      return [
        { provider, name, deeper: false, request: get(`${url}.json`) },
        ...(skip > 0 ? [{ provider, name, deeper: true, request: get(`${url}/skip=${skip}.json`) }] : []),
      ];
    }),
  );
  const answers = await fetchAll(host.http, pages.map((p) => p.request));

  const worked = new Set<HintProvider>();
  const why = new Map<HintProvider, string>();
  const toStream: { provider: HintProvider; name: ListName; id: string }[] = [];
  for (const [i, { provider, name, deeper }] of pages.entries()) {
    const at = hostOf(provider.base);
    const metas = metasOf(answers[i]);
    if (metas === null) {
      why.set(provider, failureOf(provider.base, answers[i]) ?? "its answer could not be read");
      continue;
    }
    worked.add(provider);
    // The first page starts the deeper walk one page down; an empty page ends it.
    if (name === "stashdb_cat") out.skips[at] = deeper ? (metas.length === 0 ? 0 : skips[at]! + DEEPER_BY) : skips[at] || DEEPER_BY;
    for (const { id } of metas) {
      if (typeof id !== "string" || !id.startsWith(LISTS[name])) continue;
      if (name === "stashdb_cat") {
        if (isNew(`${at}:${id}`)) out.stashIds.push(id.slice(LISTS[name].length));
      } else if (LISTS[name] === "jstrm:") {
        const release = jstrmRelease(id, provider.label);
        if (release && isNew(`${at}:${release.infoHash}`)) out.candidates.push({ ...release, hinted: true });
      } else if (!readBefore.has(`${at}:${id}`) && toStream.filter((t) => t.provider === provider).length < STREAMS_PER_POLL) {
        toStream.push({ provider, name, id });
      }
    }
  }

  // Round 2: the new entries' torrents.
  const streams = await fetchAll(
    host.http,
    toStream.map(({ provider, id }) => get(`${provider.base}/stream/${encodeURIComponent(provider.streams)}/${encodeURIComponent(id)}.json`)),
  );
  for (const [i, { provider, name, id }] of toStream.entries()) {
    const list = streamsOf(streams[i]);
    if (list === null) continue;
    // Read: not asked again, whatever it held.
    if (!isNew(`${hostOf(provider.base)}:${id}`)) continue;
    const rest = id.slice(LISTS[name].length);
    const slug = name === "recent" ? slugName(rest) : null;
    // Digits only: `Number` would read `0x1F` as 31.
    const tpdbNumber = name === "tpdb_catalog" && /^[0-9]{1,15}$/.test(rest) ? Number(rest) : 0;
    for (const s of list) {
      if (typeof s.infoHash !== "string" || !HASH.test(s.infoHash)) continue;
      const title = slug ?? releaseLine(s);
      if (!title) continue;
      const size = Number(s.behaviorHints?.videoSize);
      out.candidates.push({
        ...(tpdbNumber > 0 ? { tpdbNumber } : {}),
        hinted: true,
        infoHash: s.infoHash.toLowerCase(),
        title,
        indexer: provider.label,
        ...(Number.isFinite(size) && size > 0 ? { size } : {}),
      });
      // The slug is the name of one torrent.
      if (slug !== null) break;
    }
  }

  for (const provider of ready) {
    const error = worked.has(provider) ? undefined : (why.get(provider) ?? "no answer");
    await noteOutcome(host, provider.base, error === undefined, now, error);
    if (error !== undefined) out.errors.push(`${provider.label}: ${error}`);
  }
  return out;
}
