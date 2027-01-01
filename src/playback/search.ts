// Finding Releases for a Scene (plan §5.1): search the owner's indexers through Ether, keep only
// what matches the Scene by rule (f), and rank what is left (§5.3).

import { debridCannotSay } from "./cannot-say.ts";
import { skippedIndexers } from "./indexers.ts";
import type { Host, KindItemInput } from "../host.ts";
import { ownNamed, peopleIn } from "../javstash/names.ts";
import { releaseVerdict, type SceneFacts, type WhyCounts } from "../matching/rule-f.ts";
import { packSearch } from "./pack-search-cache.ts";
import { NOTHING_ASIDE, type Aside } from "./put-aside.ts";
import { startsAtOnce, triedAtPlay } from "./readiness.ts";
import { noteIndexerAnswer } from "../status/setup.ts";
import { SCENE_TYPE_FIELD } from "../catalogue/item.ts";
import { isJav } from "../matching/facts.ts";
import { withoutWebEnding } from "../matching/fold-name.ts";
import { hasJavCode, javSearches } from "../matching/jav-name.ts";
import { movieTitle } from "../matching/movie.ts";
import { titleCode } from "../matching/product-code.ts";

/** One search result, as Ether's `sources.resolve` returns it (`core.SourceCandidate`). */
export interface Candidate {
  infoHash?: string;
  magnet?: string;
  /**
   * Ether's reference to a Usenet release's NZB (v0.3.22): fetched from its indexer once, kept in
   * Ether's NZB store, and handed back as `release.nzbRef` or to `usenet_check`.
   */
  nzbRef?: string;
  /**
   * Ether's reference to a torrent its indexer gives no info hash or magnet for (v0.3.22): a
   * site's torrent link Ether keeps as a descriptor (`r1:` and a sha256, `PluginReleaseReferences`,
   * `internal/newznab/plugin_nzb.go` at 9e06f652a; XXXClub's results, live 2026-12-01). Ether
   * fetches the torrent through its indexer when the reference is handed back, to `release_files`
   * (then asks debrid: `cached` and `files` come back) or as a release source's `release.torrentRef`
   * (`releaseFromHint`, `ReleaseForSource`). `debrid_check` takes info hashes only, so whether a
   * debrid service holds it is known only through `release_files` (`checkDescriptors`).
   */
  torrentRef?: string;
  /**
   * The info hash of a Pack's torrent known by `torrentRef`, as Ether answered it when a Play added the
   * Pack to be read (`addToRead`, `pack-leads.ts`): `debrid_check` can then be asked about it. The
   * plugin's own: the Pack is still kept, and opened, by its `torrentRef`.
   */
  refHash?: string;
  fileIndex?: number;
  /**
   * The file inside a pack that is the Scene, as `release_files` listed it (#644): handed to
   * Ether as `release.file` with `fileIndex`, so a list in another order fails instead of playing
   * another Scene (`src/playback/pack-leads.ts`).
   */
  file?: string;
  /** That file's size; `size` stays the whole release's. */
  fileSize?: number;
  /**
   * `file` is inside an archive set that starts at `fileIndex` (`ReleaseFile.insideArchive`): handed to
   * Ether as `release.fileHint` with `fileIndex`, not as `release.file`.
   */
  insideArchive?: boolean;
  /** A torrent no debrid service says it holds, while the owner's "Cached torrents only" refuses a download (`markCached`): only tried, at Play (`triedAtPlay`). */
  downloadRefused?: boolean;
  title?: string;
  size?: number;
  seeders?: number;
  cached?: boolean;
  /**
   * The debrid services holding the torrent, in Ether's acquisition order (v0.3.18, ether#704;
   * `debrid_check`, `indexer_search`, `release_files`, `debrid_acquire`).
   */
  cachedBy?: { id?: string; name?: string }[];
  indexer?: string;
  indexerId?: string;
  /** The owner's quality-profile score (#581); absent when Ether could not score the name. */
  score?: number;
  resolution?: number;
  source?: string;
  codec?: string;
  /**
   * The file as Ether's `media.probe` read it, when its running time was checked
   * (`length-check.ts`, 2026-11-27): shown in the Scene's file details where the name says less.
   */
  probe?: {
    width?: number;
    height?: number;
    sizeBytes?: number;
    container?: string;
    /** Its running time, read while the Scene had no length to hold it to (`agreed-length.ts`). */
    seconds?: number;
  };
  /**
   * An NZB's state (`readiness.ts`): *good* when Ether found its articles (`usenetOk`, only ever
   * true: a bad NZB is put aside, not kept), at `usenetCheckedAt` (ms); *couldn't be checked* from
   * `usenetMissedAt` (ms), a finished check pass having kept it without reaching it; else never
   * checked. The plugin's own: never handed to Ether (`withoutState`).
   */
  usenetOk?: boolean;
  usenetCheckedAt?: number;
  usenetMissedAt?: number;
}

/**
 * The Scene's own searches, at most (plan §5.1): code, Studio and date, the main performer and
 * the date, each performer with the cleaned title and the title as StashDB has it, the title alone
 * and with the Studio, each featured performer with the Studio.
 */
export const MAX_SEARCHES = 12;
/**
 * Searches made together, a wave at a time (`Promise.all`). Replayed over 430 Scenes'
 * recorded answers (docs/research/release-matching.md, "Search order, replayed"): waves of 6 found
 * a release that plays within Ether's 25 s Play window for 49.1% of Scenes against 44.7% one at a
 * time, and lose nothing when Ether runs them one after another; all at once is fastest only when
 * searches do not slow each other, and much the slowest when they queue.
 */
export const SEARCH_WAVE = 6;
/**
 * The first wave is the two most precise searches alone (Studio and date, the lead performer and
 * the date; a code first when the Scene has one), so a Play whose release they find starts after
 * one short wave (2026-11-26: a wave of six took 42 s live, each search waiting on an indexer
 * behind a browser challenge). The rest follow `SEARCH_WAVE` at a time.
 */
export const FIRST_WAVE = 2;
/** The best matches kept per Scene. */
export const MAX_RELEASES = 5;
/** At most this many torrents nobody is known to hold go after Releases that play now, or may. */
export const MAX_DOWNLOADABLE = 2;

/** A Studio name as release names write it: `Brazzers Exxtra` → `BrazzersExxtra`. */
export const studioWord = (name: string) => name.replace(/[^A-Za-z0-9]/g, "");

/** The performers' names searched: their StashDB names (`credited`), not the aliases rule (f) also matches. */
function searchedNames(facts: SceneFacts): string[] {
  return facts.credited && facts.credited.length > 0 ? facts.credited : facts.performers;
}

/**
 * The featured performers (the genders the owner's lists show, usually the women), main one first;
 * every performer when none is featured (genders unknown). StashDB names only.
 */
export function leadPerformers(facts: SceneFacts): string[] {
  const names = searchedNames(facts);
  const featured = (facts.featured ?? []).filter((n) => names.includes(n));
  return featured.length > 0 ? featured : names;
}

/** The other performers, usually the men: searched last of all. */
export function lastPerformers(facts: SceneFacts): string[] {
  const lead = new Set(leadPerformers(facts));
  return searchedNames(facts).filter((n) => !lead.has(n));
}

/** Searches that are the same to an indexer: lowercase words, `'s`, `&` and dots aside. */
export const searchKey = (query: string) =>
  query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 || /\d/.test(w))
    .join(" ");

/** A movie's searches: its title, which every release of it carries (`matching/movie.ts`), and the title with the Studio, for a title many names hold. */
function movieQueries(facts: SceneFacts): string[] {
  const title = movieTitle(facts);
  if (title === "") return [];
  return facts.studio ? [title, `${title} ${withoutWebEnding(facts.studio)}`] : [title];
}

/**
 * The Scene's own searches, in order (replayed over 430 Scenes, docs/research/release-matching.md):
 *
 * 1. its scene code (`FSDSS-003`), when rule (f) would trust it;
 * 2. Studio and date the way scene releases are named (`BrazzersExxtra 26 11 17`): the first search
 *    finds most Scenes that are found at all;
 * 3. the main performer and the date (`Demmy Blaze 22 09 03`), then the name the Scene credits
 *    them under when that is not their StashDB name now: finds releases named after the
 *    network or another site of it (`PornMegaLoad.22.09.03.Demmy.Blaze…` for Scoreland), or a
 *    Studio written otherwise (`Passion-HD`, `ManyVids` for `Manyvids: Sweetie Fox`);
 * 4. each performer with the title, cleaned as releases write it (`cleanTitle`) and as StashDB has
 *    it: the featured performers first, then the rest (putting the men last, or in StashDB's order,
 *    made no difference);
 * 5. the cleaned title alone, and with the Studio (`RealityJunkies Couples Seeking Teens 9`);
 * 6. each featured performer with the Studio (`Nila Mason XLGirls`).
 *
 * Performers are searched by their StashDB names (`credited`): their aliases, the network's name
 * with the date or title, and the Studio's name spelled otherwise were measured and found nothing
 * the main performer's date search did not, or too little to pay for their places
 * (docs/research/release-matching.md, "Search ideas from the naming study").
 *
 * At most `MAX_SEARCHES`, made `SEARCH_WAVE` at a time.
 *
 * A JAV title is searched by its product code alone (`jav-name.ts`), where that is read: its Releases carry the code, and the other
 * searches would be in Japanese, or for its Studio in Latin letters that no Release has (`S1No1Style 12 07 19`).
 */
export function searchQueries(facts: SceneFacts): string[] {
  if (facts.movie) return movieQueries(facts);
  const byCode = javSearches(facts);
  // Never more searches than any other Scene of the same facts takes.
  if (byCode.length > 0) return byCode.slice(0, Math.max(1, sceneQueries(facts).length));
  return sceneQueries(facts);
}

function sceneQueries(facts: SceneFacts): string[] {
  const out: string[] = [];
  // A code StashDB keeps as the title instead (`MIDA-139`, `MIDE-709: …`), as rule (f) reads it.
  const code = facts.code?.trim() || titleCode(facts.title);
  if (code && /[a-z]/i.test(code) && /\d/.test(code) && code.replace(/[^a-z0-9]/gi, "").length >= 5) out.push(code);
  const m = facts.date ? /^(\d{4})-(\d{2})-(\d{2})/.exec(facts.date) : null;
  const studio = facts.studio ? studioWord(facts.studio) : "";
  if (studio && m) out.push(`${studio} ${m[1]!.slice(2)} ${m[2]} ${m[3]}`);
  const main = leadPerformers(facts)[0];
  if (main && m) out.push(`${main} ${m[1]!.slice(2)} ${m[2]} ${m[3]}`);
  // The name the Scene credits the main performer under, when it is not their StashDB name now
  // (a name changed since): releases of the time carry it.
  const mainAs = facts.creditedAs?.find(([name]) => name === main)?.[1];
  if (mainAs && m) out.push(`${mainAs} ${m[1]!.slice(2)} ${m[2]} ${m[3]}`);
  const clean = cleanTitle(facts);
  const titles = [clean, facts.title.trim()].filter((t) => t !== "");
  for (const name of [...leadPerformers(facts), ...lastPerformers(facts)]) for (const t of titles) out.push(`${name} ${t}`);
  // The title alone says something only with two words or more (`Scene` alone finds everything).
  if (clean.split(" ").filter((w) => /[A-Za-z0-9]{3,}/.test(w)).length >= 2) {
    out.push(clean);
    if (studio) out.push(`${studio} ${clean}`);
  }
  if (studio) for (const name of leadPerformers(facts)) out.push(`${name} ${studio}`);
  const seen = new Set<string>();
  return out.filter((q) => {
    const key = searchKey(q);
    if (key === "" || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The title as release names write it, for a search: the performers' names it contains taken out
 * (with a `'s` after them: a search for `Riley Reid Riley Reid - Angel Face #2` finds nothing),
 * `#` and leading zeros dropped (`#09` → `9`), dashes, colons and brackets made spaces. Empty when
 * nothing but names was left. `withoutScene` also drops a trailing `Scene N` / `Part N`
 * (`Couples Seeking Teens #09 Scene 3` → `Couples Seeking Teens 9`): release names of DVD scenes
 * carry the film's title and volume, rarely the scene.
 */
export function cleanTitle(facts: SceneFacts, withoutScene = false): string {
  let title = facts.title;
  const names = [...facts.performers].sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (name.trim().length < 3) continue;
    title = title.replace(new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(name.trim())}(?:['’]s)?(?![A-Za-z0-9])`, "gi"), "$1 ");
  }
  title = title
    .replace(/#\s*/g, " ")
    .replace(/\b0+(\d)/g, "$1")
    .replace(/[^A-Za-z0-9'&. ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (withoutScene) title = title.replace(/\s*\b(?:scene|part|sc)\.?\s*\d{1,2}\s*$/i, "").trim();
  return /[A-Za-z0-9]{2,}/.test(title.replace(/\b(?:and|&)\b/gi, "")) ? title : "";
}

/** The candidates of a `sources.resolve` answer (`{candidates, …}`); none when it has none. */
export function candidatesOf(answer: unknown): Candidate[] {
  const list = (answer as { candidates?: unknown } | null)?.candidates;
  return Array.isArray(list) ? (list as Candidate[]) : [];
}

/** Why a search no indexer answered fails (`noIndexerAnswered`): its message, and New releases' error. */
export const NO_INDEXER_ANSWERED = "no indexer answered (each was busy, failing or paused)";

/**
 * An `indexer_search` answer no indexer answered: nothing found, and every indexer Ether asked
 * refused (`host_busy`, an error), timed out or was paused after repeated failures (`skipped` with
 * `reason: "paused_backoff"`). Ether answers that with no error (`resolveIndexerSearch`,
 * `internal/plugins/adapters/kindresolver.go` at v0.3.33: "for a plugin that is simply 'no
 * releases'"), and from v0.3.33 the pacer turns a background request (New releases' poll)
 * away after 8 s while a Play keeps the indexer busy (`maxBackgroundPaceWait`,
 * `internal/newznab/pacer.go`). Such an answer is a failed search, not "nothing found" (#7).
 * Not unanswered: an indexer still answering (`pending`: a Play's search stops waiting at 3 s,
 * `FIRST_RESULTS`, and the indexer's releases reach Ether's cache for the next wave), and an answer
 * that lists no indexer to ask (none set up; only ones `skipped` with no reason, which the Owner
 * left out or which Ether keeps for foreground searches).
 */
export function noIndexerAnswered(answer: unknown): boolean {
  if (candidatesOf(answer).length > 0) return false;
  const listed = (answer as { indexers?: unknown } | null)?.indexers;
  if (!Array.isArray(listed)) return false;
  const asked = (listed as Array<{ status?: unknown; reason?: unknown } | null>).filter((i) => i?.status !== "skipped" || i.reason === "paused_backoff");
  return asked.length > 0 && !asked.some((i) => i?.status === "answered" || i?.status === "pending");
}

/** A Release's identity: its info hash, else its NZB or magnet link, else Ether's torrent descriptor. */
export const releaseKey = (c: Candidate) =>
  c.infoHash ? `h:${c.infoHash.toLowerCase()}` : c.nzbRef ? `n:${c.nzbRef}` : c.magnet ? `m:${c.magnet}` : c.torrentRef ? `t:${c.torrentRef}` : "";

/** A torrent known by Ether's descriptor alone: no info hash or magnet to ask debrid about. */
export const descriptorOnly = (c: Candidate) => !c.infoHash && !c.magnet && !!c.torrentRef;

/** A torrent whose debrid cache can be asked: by its info hash, or through Ether's descriptor. */
export const debridTorrent = (c: Candidate) => !!c.infoHash || descriptorOnly(c);


/**
 * The query parameters indexers carry their API key in (`apikey=` on Newznab, `r=` on
 * NZBGeek-style `getnzb` links), and the user id that goes with some (`i=`).
 */
const KEY_PARAM = /([?&])(?:apikey|api_key|api|key|token|r|i)=[^&#]*/gi;

/** An NZB link without its API key. Never stored as such: only hashed (`keptKey`). */
export function withoutIndexerKey(url: string): string {
  return url
    .replace(KEY_PARAM, "$1")
    .replace(/([?&])[?&]+/g, "$1")
    .replace(/[?&]+(?=#|$)/, "");
}

/** A 53-bit hash of a text as 14 hex digits (cyrb53). */
export function hashText(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/**
 * A Release's identity as it is **stored** apart from the Release itself (what a Scene put aside,
XX
 * API key in its query, which Ether redacts from its own logs but plugin storage would keep in
 * clear; so an NZB is kept as a hash of its link without the key (`n#…`). Torrents and magnets
 * are kept as they are, and a key already kept this way is returned unchanged.
 */
export function keptKey(key: string): string {
  return key.startsWith("n:") ? `n#${hashText(withoutIndexerKey(key.slice(2)))}` : key;
}

/** `keptKey` of a Release. */
export const keptKeyOf = (c: Candidate) => keptKey(releaseKey(c));

/** The same Release down to its file: one Release, or one Pack's same file. */
export const sameFile = (a: Candidate, b: Candidate) => keptKeyOf(a) === keptKeyOf(b) && (a.file || "") === (b.file || "");

/**
 * A torrent's seeders as Ether compares them (`log10Rounded` and `activeTorrent`,
 * `internal/resolver/ranking.go:472`, `:165` at v0.4.2): the rounded log10 of their number, so 40 and
 * 124 are alike and 12 is a group lower. None, or not given, is lower than any.
 */
export const seederGroup = (c: Candidate) => ((c.seeders ?? 0) > 0 ? Math.round(Math.log10(c.seeders!)) : -1);

/** The Scene's own file in steps of 200 MB, as Ether compares sizes (`ranking.go:424`); 0 when only its Pack's size is known. */
const sizeStep = (c: Candidate) => Math.round(((c.file ? c.fileSize : c.size) ?? 0) / (200 * 1024 * 1024));

/**
 * Best first: the owner's quality-profile score; then, for ties and unscored names, debrid-cached
 * torrent → Usenet → other torrent, then seeders (plan §5.3).
 *
 * Torrents to try (`triedAtPlay`) go by their group of seeders first, in the places they have among the
 * others: one that nobody seeds is the least likely to be cached, and a Play gets through few (issue
 * 348). Within a group the order is the same as any Release's, and then the larger file first.
 */
export function rank(candidates: Candidate[]): Candidate[] {
  const tier = (c: Candidate) => (debridTorrent(c) && c.cached ? 0 : c.nzbRef ? 1 : 2);
  const ranked = [...candidates].sort(
    (a, b) =>
      (b.score ?? -Infinity) - (a.score ?? -Infinity) ||
      tier(a) - tier(b) ||
      (b.seeders ?? 0) - (a.seeders ?? 0),
  );
  const toTry = ranked.filter(triedAtPlay).sort(
    (a, b) =>
      seederGroup(b) - seederGroup(a) ||
      (b.score ?? -Infinity) - (a.score ?? -Infinity) ||
      (b.seeders ?? 0) - (a.seeders ?? 0) ||
      sizeStep(b) - sizeStep(a),
  );
  return ranked.map((c) => (triedAtPlay(c) ? toTry.shift()! : c));
}

/**
 * The Scene's own searches part-way (a wave per step of the prepare job): the
 * searches not made yet, the pack searches that ride in the last wave's spare places, and the
 * matching releases found so far. Kept in the prepare job's run between calls.
 */
export interface SearchState {
  queries: string[];
  extra: string[];
  found: Candidate[];
  searches: number;
  /** Results the searches returned that did not Match the Scene (for `MissNote`). */
  raw?: number;
  /** Those results counted by why the Match rule refused them (for `MissNote`). */
  why?: WhyCounts;
  /**
   * A few of those that look close (a performer's or the Studio's name in them), each as
   * `"<why>: <name>"`, for `MissNote`.
   */
  near?: string[];
  /**
   * Searches made from Background work: Ether answers them from results it already saved and asks no
   * indexer (since v0.4.1; `UnattendedIndexerSearch`, `internal/core/indexer_purpose.go` at
   * v0.4.2-beta.10), so finding nothing says nothing about the indexers.
   */
  savedOnly?: boolean;
  /** The wave being made, when its answers are waited for in several calls (`gatherWave`). */
  wave?: WaveSoFar;
  /** Each wave's time: the searches, then Ether's debrid check, in seconds (the job's progress). */
  timings?: string[];
}

/** A wave part-way: an indexer that answered is not asked again. */
interface WaveSoFar {
  /** The searches some indexer has not answered, with those indexers; none named before the first ask. */
  left: Array<{ query: string; indexers?: string[] }>;
  /** What Matched the Scene so far. */
  found: Candidate[];
  /** Whether any indexer answered (`noIndexerAnswered`). */
  answered: boolean;
  startedAt: number;
  matchedAt?: number;
  /** Nothing more is waited for: the debrid check is next. */
  over?: true;
}

/** How many near names a search keeps, and how long each (its reason not counted). */
const NEAR_MAX = 6;
const NEAR_CHARS = 100;

/** Words that make a result look close to the Scene: performers' names and the Studio's. */
function closeWords(facts: SceneFacts): string[] {
  const words = new Set<string>();
  for (const name of facts.performers) for (const w of name.toLowerCase().split(/[^a-z0-9]+/)) if (w.length >= 4) words.add(w);
  if (facts.studio) {
    const s = studioWord(facts.studio).toLowerCase();
    if (s.length >= 4) words.add(s);
  }
  return [...words];
}

/** Whether a result's name holds one of `words`, ignoring case and separators. */
const looksClose = (title: string, words: string[]) => {
  const t = title.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return words.some((w) => t.includes(w));
};

/** The searches to make for a Scene: `first` (a hint's exact names), then its own, at most `MAX_SEARCHES`. */
export function startSearch(facts: SceneFacts, first: string[] = [], alongside: string[] = [], savedOnly = false): SearchState {
  const queries = [...new Set([...first, ...searchQueries(facts)])].slice(0, MAX_SEARCHES);
  // The pack searches ride in the last wave as many as before the short first wave (what a wave
  // of six left over), never in the short first wave itself.
  const spare = queries.length <= FIRST_WAVE ? 0 : (SEARCH_WAVE - (queries.length % SEARCH_WAVE)) % SEARCH_WAVE;
  return { queries, extra: alongside.slice(0, spare), found: [], searches: 0, ...(savedOnly ? { savedOnly } : {}) };
}

/**
 * The search is over: no searches left, or something found starts at once (tier 1, play-tiers
 * decision 27): an NZB never checked or a torrent nobody holds does not end it.
 */
export const searchDone = (state: SearchState) => state.queries.length === 0 || state.found.some(startsAtOnce);

/**
 * A search a Play waits for answers once the fastest indexers have (Ether v0.3.19, #733), plus
 * `settleMs` for the rest, and gives up waiting after `timeoutMs` (3 s; 2026-11-26: XXXClub's
 * browser challenge cost every search about 7 s, and six of them held a Play 42 s); the slower indexers go on
 * filling Ether's search cache, so the next wave or Play finds their releases at once. In a job
 * Ether otherwise waits for every indexer, up to its 30 s ceiling (one paced at 3 s a search held
 * every wave to it, 2026-11-23).
 */
export const FIRST_RESULTS = { firstResults: true, settleMs: 1000, timeoutMs: 3000 } as const;
/**
 * A movie's searches are one wave (`movieQueries`), and a JAV title's (`javSearches`): no later wave finds what a slower indexer
 * brought after it, so this one waits for them (the slowest took about 7 s, 2026-11-26).
 */
const ONE_WAVE_RESULTS = { timeoutMs: 8000 } as const;
const isOneWave = (facts: SceneFacts) => facts.movie !== undefined || hasJavCode(facts);

/** How long one turn of `gatherWave` waits for a search: Ether answers a plugin's calls one at a time, so each has its turn. */
const TURN_MS = 500;

/** Count an answer of the wave's own searches, and keep what Matches the Scene by rule (f). */
async function keepMatching(host: Host, facts: SceneFacts, state: SearchState, wave: WaveSoFar, answer: unknown, aside: Aside): Promise<void> {
  const known = new Set([...state.found, ...wave.found].map(releaseKey));
  const close = closeWords(facts);
  const near = new Set(state.near ?? []);
  for (const c of candidatesOf(answer)) {
    const key = releaseKey(c);
    if (!key || !c.title || known.has(key) || aside.has(c)) continue;
    const verdict = releaseVerdict(facts, c.title);
    if (verdict.match) {
      known.add(key);
      wave.found.push(c);
    } else {
      state.raw = (state.raw ?? 0) + 1;
      state.why = { ...state.why, [verdict.why]: (state.why?.[verdict.why] ?? 0) + 1 };
      if (near.size < NEAR_MAX && looksClose(c.title, close)) near.add(`${verdict.why}: ${c.title.slice(0, NEAR_CHARS)}`);
    }
  }
  if (near.size > 0) state.near = [...near];
  if (!noIndexerAnswered(answer)) wave.answered = true;
  // Set-up step 4: an indexer answered one of the Scene's own searches (`status/setup.ts`; a pack
  // search notes its own, `packSearch`).
  if (!state.savedOnly) await noteIndexerAnswer(host, answer);
}

/** The searches `searchWave` makes next. */
const nextWave = (state: SearchState) => state.queries.slice(0, state.searches === 0 ? FIRST_WAVE : SEARCH_WAVE);
const newWave = (queries: string[]): WaveSoFar => ({ left: queries.map((query) => ({ query })), found: [], answered: false, startedAt: Date.now() });

/**
 * Wait for the next wave's answers until `until` (by `clock`), for an app that cannot wait for a
 * whole wave (`search-wait.ts`). Ether goes on with a search nobody waits for, and the same search
 * joins it (`searchClientCoalesced`, `internal/newznab/search_options.go` at v0.4.2): each later turn
 * asks only the indexers still at it. The wave is over when all have answered; or `settleMs` after
 * something Matched, or for a Scene with one wave, when its time is up. `searchWave` then ends it.
 */
export async function gatherWave(host: Host, facts: SceneFacts, state: SearchState, aside: Aside, until: number, clock: () => number): Promise<void> {
  const wave = (state.wave ??= newWave(nextWave(state)));
  const skip = await skippedIndexers(host);
  const isOver = () =>
    wave.left.length === 0 ||
    (isOneWave(facts) ? clock() - wave.startedAt >= ONE_WAVE_RESULTS.timeoutMs : wave.matchedAt !== undefined && clock() - wave.matchedAt >= FIRST_RESULTS.settleMs);
  // Turns are counted too: one answered `pending` at once would be asked over and over.
  for (let turns = wave.left.length + (until - clock()) / TURN_MS; turns > 0 && !isOver() && until - clock() >= TURN_MS; turns--) {
    const { query, indexers } = wave.left.shift()!;
    const answer = await host.sources!.resolve({ kind: "indexer_search", query, category: "adult", timeoutMs: TURN_MS, ...(indexers ? { onlyIndexers: indexers } : skip.length > 0 ? { skipIndexers: skip } : {}) });
    await keepMatching(host, facts, state, wave, answer, aside);
    if (wave.found.length > 0) wave.matchedAt ??= clock();
    const pending = ((answer as { indexers?: Array<{ status?: string; indexerId?: string; indexer?: string }> }).indexers ?? []).filter((i) => i.status === "pending");
    // Last in turn, so that the others have theirs.
    if (pending.length > 0) wave.left.push({ query, indexers: pending.flatMap((i) => i.indexerId ?? i.indexer ?? []) });
  }
  if (isOver()) wave.over = true;
}

/**
 * Whether a wave that is over needs `checkDescriptors`, too slow for an app that waits: it found torrents
 * known by descriptor alone, and no NZB to play instead.
 */
export const endsSlowly = (state: SearchState) => state.wave?.over === true && state.wave.found.some(descriptorOnly) && !state.wave.found.some((c) => c.nzbRef);

/**
 * Make the next wave of searches (`SEARCH_WAVE` at once), keep what Matches the Scene by rule (f),
 * and ask Ether which matching torrents a debrid service holds. The last wave also makes the
 * `extra` searches and returns their answers by query. Errors from Ether's sources propagate.
 * `brief` (`prepareCall`): without what takes long, the `extra` searches and `checkDescriptors`.
 */
export async function searchWave(host: Host, facts: SceneFacts, state: SearchState, aside: Aside = NOTHING_ASIDE, brief = false): Promise<Map<string, unknown>> {
  const sources = host.sources;
  if (!sources) throw new Error("sources service missing: the manifest must declare permissions.sources");
  const answers = new Map<string, unknown>();
  const queries = nextWave(state);
  const wave = state.wave ?? newWave(queries);
  // Of one waited for in several calls (`gatherWave`), what is left; none when it is over.
  const own = wave.over ? [] : wave.left;
  const extra = !brief && queries.length === state.queries.length ? state.extra : [];
  state.searches += queries.length + extra.length;
  // The extra searches are pack searches, kept a day for the next Scene of that performer or Studio.
  const skip = await skippedIndexers(host);
  const replies = await Promise.all([
    ...own.map(({ query, indexers }) =>
      sources.resolve({ kind: "indexer_search", query, category: "adult", ...(isOneWave(facts) ? ONE_WAVE_RESULTS : FIRST_RESULTS), ...(indexers ? { onlyIndexers: indexers } : skip.length > 0 ? { skipIndexers: skip } : {}) }),
    ),
    ...extra.map((query) => packSearch(host, query, Date.now(), { savedOnly: state.savedOnly })),
  ]);
  const searched = Date.now();
  for (const answer of replies.slice(0, own.length)) await keepMatching(host, facts, state, wave, answer, aside);
  // No indexer answered any of the wave's own searches, and nothing is found yet: a failed search,
  // as when Ether throws (#7). The search is made again from the start; the last wave's pack
  // searches are dropped here, but `packSearch` kept those an indexer answered.
  if (queries.length > 0 && state.found.length === 0 && !wave.answered) throw new Error(NO_INDEXER_ANSWERED);
  extra.forEach((query, i) => answers.set(query, replies[own.length + i]));
  state.queries = state.queries.slice(queries.length);
  delete state.wave;
  const fresh = wave.found;
  if (fresh.some((c) => c.infoHash)) await markCached(host, fresh);
  // Torrents known by Ether's descriptor alone: their cache only through `release_files`.
  const described = brief ? 0 : await checkDescriptors(host, fresh, MAX_DESCRIPTOR_CHECKS, !state.savedOnly);
  const secs = (ms: number) => (ms / 1000).toFixed(1);
  state.timings = [...(state.timings ?? []), `${secs(searched - wave.startedAt)} s${fresh.some((c) => c.infoHash) || described > 0 ? ` + ${secs(Date.now() - searched)} s debrid` : ""}`];
  state.found = [...state.found, ...fresh];
  return answers;
}

/** Which services hold each cached hash, from a `debrid_check` answer (`cachedBy`, ether#704). */
function holdersOf(answer: Candidate[]): Map<string, { id?: string; name?: string }[]> {
  const out = new Map<string, { id?: string; name?: string }[]>();
  for (const c of answer) if (c.infoHash && c.cached && Array.isArray(c.cachedBy) && c.cachedBy.length > 0) out.set(c.infoHash.toLowerCase(), c.cachedBy);
  return out;
}

/**
 * The owner's "Cached torrents only", which a `debrid_check` answer carries at its top level (Ether's
 * `docs/plugin-kinds.md`, "The result also includes the owner's `cachedOnly` policy"): a torrent no
 * debrid service holds then fails at open ("not cached by any debrid provider"), never queued. The
 * answer does not say whether a service could tell (`triedAtPlay`, `readiness.ts`).
 */
const cachedOnlyOf = (answer: unknown) => (answer as { cachedOnly?: unknown } | null)?.cachedOnly === true;

/** The info hash `debrid_check` can be asked about, if any. */
const askableHash = (c: Candidate) => c.infoHash ?? c.refHash;

/** Mark the torrents a debrid service has cached. False when no debrid service could be asked. */
export async function markCached(host: Host, candidates: Candidate[]): Promise<boolean> {
  const hashes = candidates.flatMap((c) => askableHash(c) ?? []);
  if (hashes.length === 0 || !host.sources) return false;
  try {
    const answer = await host.sources.resolve({ kind: "debrid_check", infoHashes: hashes });
    const cached = candidatesOf(answer);
    const isCached = new Set(cached.filter((c) => c.cached && c.infoHash).map((c) => c.infoHash!.toLowerCase()));
    const holders = holdersOf(cached);
    const cachedOnly = cachedOnlyOf(answer);
    for (const c of candidates) {
      const hash = askableHash(c)?.toLowerCase();
      if (hash && cachedOnly && !isCached.has(hash)) c.downloadRefused = true;
      else delete c.downloadRefused;
      if (!hash || !isCached.has(hash)) continue;
      c.cached = true;
      const by = holders.get(hash);
      if (by) c.cachedBy = by;
    }
    return true;
  } catch {
    // No debrid service, or it failed: rank without it.
    return false;
  }
}

/** Torrents known by descriptor alone checked per search wave, at most: each is a torrent fetch through its indexer. */
const MAX_DESCRIPTOR_CHECKS = 2;

/**
 * Ask Ether whether a debrid service holds torrents known by descriptor alone (`descriptorOnly`):
 * `debrid_check` takes info hashes only, so each goes to `release_files` with its candidate, which
 * fetches the torrent through its indexer and asks debrid (`cached`, `cachedBy`; the
 * `release_files` torrent branch, `internal/plugins/adapters/kindresolver.go` at 9e06f652a).
 * Ether leaves `cached` out when it is false (`omitempty`, `internal/core/kinditem.go`), and when
 * no debrid service is set up: an answer without it is not cached. A call that fails (the indexer
 * did not send the torrent) leaves `cached` as it was. At most `limit`, in order; answers how many
 * were asked.
 *
 * Where a debrid service cannot say what it has cached, the question adds the torrent to the account
 * (`cannot-say.ts`): none is asked then, but for a Scene's own torrents at a Play (`mayAdd`).
 */
export async function checkDescriptors(host: Host, candidates: Candidate[], limit = MAX_DESCRIPTOR_CHECKS, mayAdd = false): Promise<number> {
  const sources = host.sources;
  const asked = candidates.filter(descriptorOnly).slice(0, limit);
  if (!sources || asked.length === 0 || (!mayAdd && (await debridCannotSay(host)))) return 0;
  await Promise.all(
    asked.map(async (c) => {
      // Without what was last said of it: Ether answers the candidate it was sent, `cached` included
      // when no debrid service is asked (`release_files`, kindresolver.go at 9e06f652a).
      const { file: _f, fileSize: _s, fileIndex: _i, insideArchive: _a, probe: _p, cached: _c, cachedBy: _b, refHash: _h, ...candidate } = c;
      try {
        const listed = candidatesOf(await sources.resolve({ kind: "release_files", candidate }))[0];
        if (!listed) return;
        c.cached = listed.cached === true;
        if (c.cached && Array.isArray(listed.cachedBy) && listed.cachedBy.length > 0) c.cachedBy = listed.cachedBy;
        else delete c.cachedBy;
      } catch {
        // The indexer did not send the torrent: `cached` is left as it was.
      }
    }),
  );
  return asked.length;
}

/**
 * Ask the debrid service again which of these torrents it holds, and set `cached` both ways: a
 * torrent nobody streams for a while is dropped from a debrid cache, so "ready" weeks ago may not be
 * now. False (and nothing changed) when no debrid service could be asked.
 */
export async function refreshCached(host: Host, candidates: Candidate[]): Promise<boolean> {
  const hashes = candidates.flatMap((c) => (c.infoHash ? [c.infoHash] : []));
  if (hashes.length === 0 || !host.sources) return false;
  try {
    const raw = await host.sources.resolve({ kind: "debrid_check", infoHashes: hashes });
    const answer = candidatesOf(raw);
    const isCached = new Set(answer.filter((c) => c.cached && c.infoHash).map((c) => c.infoHash!.toLowerCase()));
    const holders = holdersOf(answer);
    const cachedOnly = cachedOnlyOf(raw);
    for (const c of candidates) {
      if (!c.infoHash) continue;
      c.cached = isCached.has(c.infoHash.toLowerCase());
      if (cachedOnly && !c.cached) c.downloadRefused = true;
      else delete c.downloadRefused;
      const by = c.cached ? holders.get(c.infoHash.toLowerCase()) : undefined;
      if (by) c.cachedBy = by;
      else delete c.cachedBy;
    }
    return true;
  } catch {
    return false;
  }
}

/** The StashDB ids of the Scene's performers, from its item (`sceneToItem` wrote them). */
export function performerIdsOf(item: KindItemInput): string[] {
  const ids = (item.fields as { performerIds?: unknown } | undefined)?.performerIds;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
}

/** The Scene's running time in seconds from its item (StashDB's), when known. */
export function sceneSeconds(item: KindItemInput | undefined): number | undefined {
  const d = (item?.fields ?? {}).duration;
  return typeof d === "number" && d > 0 ? d : undefined;
}

/** Rule (f)'s input from the item Ether hands the resolver (`sceneToItem` wrote it). */
export function factsFromItem(given: KindItemInput): SceneFacts {
  const item = ownNamed(given);
  const fields = (item.fields ?? {}) as { studio?: unknown; performers?: unknown; featured?: unknown; [SCENE_TYPE_FIELD]?: unknown };
  const hints = (item.hints ?? {}) as { date?: unknown; code?: unknown; studioAliases?: unknown; performerNames?: unknown; creditedAs?: unknown };
  // `performers` is a people field: names, or `{name, thumb}` objects.
  const peopleNames = (v: unknown) =>
    Array.isArray(v) ? v.flatMap((p) => (typeof p === "string" ? [p] : typeof p?.name === "string" ? [p.name as string] : [])) : [];
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const performerNames = strings(hints.performerNames);
  const credited = peopleNames(fields.performers);
  const latin = peopleIn(item).flatMap((p): [string, string][] => (p.latin === undefined ? [] : [[p.name, p.latin]]));
  return {
    title: item.title,
    studio: typeof fields.studio === "string" ? fields.studio : null,
    date: typeof hints.date === "string" ? hints.date : null,
    performers: performerNames.length > 0 ? performerNames : peopleNames(fields.performers),
    studioAliases: strings(hints.studioAliases),
    code: typeof hints.code === "string" ? hints.code : null,
    featured: peopleNames(fields.featured),
    ...(credited.length > 0 ? { credited } : {}),
    ...(latin.length > 0 ? { latin: Object.fromEntries(latin) } : {}),
    ...(isJav(item.id, fields[SCENE_TYPE_FIELD]) ? { jav: true as const } : {}),
    ...(fields[SCENE_TYPE_FIELD] === "Movie" ? { movie: { timed: sceneSeconds(item) !== undefined } } : {}),
    ...(Array.isArray(hints.creditedAs) ? { creditedAs: hints.creditedAs.filter((p): p is [string, string] => Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "string") } : {}),
  };
}
