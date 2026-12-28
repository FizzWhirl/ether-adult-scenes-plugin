// The Scene a new Release is of, found without a search (`feed.ts`, step 3).
//
// **On a Catalogue source** (`sceneOfQueued`): the Performer the name starts with (two or three words, by name or
// alias), then that Performer's Scenes on the name's date, kept when the Release Matches by rule (f). Ether's own
// library search (`kinds.browse`) is refused in a job. A Porn Tube entry names its ThePornDB Scene
// (`porndb:<number>`), which is read by that number first and held to the same rule; a JAV title is found by its
// product code, on JAVStash (`javTitleNamed`), then on ThePornDB's JAV list.
//
// **In the Scene index** (`askIndex`; ADR-0010, docs/scene-index/spec.md "New Releases"): which Scenes a Release may
// be of, for up to `INDEX_RELEASES` Releases at once, so that all of them cost a request or two, not two or three
// each. **The index only proposes.** Its rows say a Scene's day and whom it credits, not its title, its Studio's
// other names or the Performers' aliases, so nothing is Matched on them. The Scenes proposed are the ones a
// source would answer for the Release: those of exactly the name's day that credit a Performer of the name it
// starts with. (A StashDB search by name finds no alias either.) Each is fetched by id, the Scenes of all the
// Releases asked about together, and the Matching rule decides on it as it does on a source's answer
// (`releaseMatchesScene`, then `scenesItNames` among the day's).
//
// **Where the index could mislead, the source itself is asked** (undefined): the index is up to a sync
// behind StashDB, so another Scene of that Studio, day and Performer may be missing from it. A name with a word
// the Scene's title lacks (`noOthers`), or that fits two Scenes, is therefore the source's to answer; so
// is one whose Scenes were not all fetched.

import { goneAtSource } from "../catalogue/adults-only.ts";
import { releasedAt } from "../catalogue/item.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { sourceAsked, indexHasAllOf } from "../catalogue/source-asked.ts";
import type { CatalogueSourceName, CatalogueSource } from "../catalogue/source.ts";
import type { CatalogueSources } from "../catalogue/sources.ts";
import type { HintCandidate } from "../hints/catalogues.ts";
import { PROVIDERS } from "../hints/providers.ts";
import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { personKept } from "../index/terms.ts";
import { instanceMemory } from "../instance-memory.ts";
import { fetchById } from "../lookups/by-id.ts";
import { titlesCoded } from "../javstash/by-code.ts";
import { sceneFacts } from "../matching/facts.ts";
import { codesNamed } from "../matching/jav-name.ts";
import { sameProductCode } from "../matching/product-code.ts";
import { noOthers, releaseMatchesScene, scenesItNames } from "../matching/rule-f.ts";
import { SCENES_BY_ID, type StashDB, type StashScene, SCENES_ON_A_DATE } from "../stashdb/client.ts";
import { releaseKey } from "./search.ts";
import { PER_PAGE } from "../theporndb/client.ts";
import { releaseProductCodes, codeSearches } from "../theporndb/jav-movies.ts";

/** Releases asked of the index at once: about as many Scenes as one request fetches by id. */
const INDEX_RELEASES = SCENES_BY_ID;
/** Scenes fetched for one such ask, at most: three requests, sent side by side. More: the Releases are asked in halves. */
const MOST_SCENES = 3 * SCENES_BY_ID;
/** How long those requests may take together. */
const FETCH_WITHIN_MS = 20_000;

/** A Release named as a Scene's: its title, the day in it, and whom it may start with (`leadNames`). */
interface NamedRelease {
  title: string;
  /** `YYYY-MM-DD`. */
  date: string;
  names: string[];
}

/**
 * For each Release, in order, the source's Scene it Matches; null when the source has none; undefined
 * when the source is to be asked itself.
 */
export async function scenesInIndex(host: Host, source: CatalogueSourceName, releases: NamedRelease[], stashdb?: StashDB): Promise<(StashScene | null | undefined)[]> {
  if (releases.length === 0) return [];
  const unknown = releases.map(() => undefined);
  const ids = await proposed(host, source, releases).catch((caught) => {
    host.log?.(`The Scene index was not read for new Releases: ${caught instanceof Error ? caught.message : String(caught)}`);
    return null;
  });
  if (ids === null) return unknown;
  if (ids === "too many") {
    if (releases.length === 1) return unknown;
    const half = Math.ceil(releases.length / 2);
    return [...(await scenesInIndex(host, source, releases.slice(0, half), stashdb)), ...(await scenesInIndex(host, source, releases.slice(half), stashdb))];
  }
  const fetched = ids.length > 0 ? await fetchById(host, ids, Date.now() + FETCH_WITHIN_MS, { given: stashdb }) : new Map<string, StashScene | null>();
  // Whose Scene is missing cannot be told.
  if (ids.some((id) => !fetched.has(id))) return unknown;
  const scenes = ids.flatMap((id) => fetched.get(id) ?? []);
  return releases.map((release) => {
    const matching = scenes.filter((s) => isProposedFor(s, release) && releaseMatchesScene(sceneFacts(s), release.title));
    if (matching.length === 0) return null;
    const [scene, ...others] = scenesItNames(matching, sceneFacts, release.title);
    return scene && others.length === 0 && noOthers(sceneFacts(scene), release.title) ? scene : undefined;
  });
}

/** The source's Scenes in the index of any of these Releases' days with any of their Performers. */
async function proposed(host: Host, source: CatalogueSourceName, releases: NamedRelease[]): Promise<string[] | "too many"> {
  const all = (of: (r: NamedRelease) => string[]) => [...new Set(releases.flatMap(of))];
  const view = await sceneIndex(host).at();
  const { ids, count } = await view.page({
    query: {
      facets: { released: all((r) => [String(releasedAt(r.date))]), performers: all((r) => r.names) },
      // A JAV title or a movie is found by its code or not at all (`javTitleOfRelease`).
      empty: { sceneType: true },
      sort: "released:desc",
    },
    // Not those only held: of ThePornDB's, a creator site's, which an answer by id does not say it is.
    sources: { [source]: [] },
    // A StashDB one that lists show as JAVStash's is still the one a Release of its day and Performer is of.
    ...(source === "stashdb" ? { everyRow: true } : {}),
    offset: 0,
    limit: MOST_SCENES,
  });
  return count > MOST_SCENES ? "too many" : ids.filter((id) => sourceOfId(id) === source);
}

/** Whether the Scene is of the Release's day with its Performer: the others were proposed for another Release. */
function isProposedFor(scene: StashScene, { date, names }: NamedRelease): boolean {
  // The index also has a year or a month alone as a day, and the day a Scene was made.
  if (scene.release_date !== date) return false;
  const wanted = new Set(names.map(personKept));
  return scene.performers.some(({ performer }) => wanted.has(personKept(performer.name)));
}

/** A release waiting to be Matched, with how far that is, which is no part of the Release stored of it. */
export interface QueuedRelease extends HintCandidate {
  progress?: Progress;
}

/** What was found out of a release, so that a lookup thrown back by ThePornDB's pace goes on from the next request, never from the first again. */
interface Progress {
  /** The Scene of its ThePornDB number, once read (`sceneOfQueued`). */
  numbered?: StashScene | null;
  /** How many of its product code's searches were answered (`javTitleOfRelease`). */
  codeSearchesDone?: number;
  /** ThePornDB's Scenes of its date that it Matches, by the Performer asked about (`daysMatches`). */
  days?: Record<string, StashScene[]>;
  /** With both keys: StashDB was asked and has no Scene for it, so ThePornDB is asked next. */
  notOnStashDB?: true;
  /** JAVStash was asked and has no title for it, or never answered. */
  notOnJavStash?: true;
  /** Since when it waits for JAVStash to answer again (ms). */
  waitsSince?: number;
  /** Its bad answers from ThePornDB, and when the first came (ms). */
  badAnswers?: { count: number; first: number };
  /** Put back, or to be looked for once more: when (ms). */
  retryAt?: number;
  /** The Scene index was asked about it and named no Scene surely its own: the sources are asked. */
  indexAsked?: true;
  /** Looked for once more: in StashDB's Scenes alone. */
  again?: true;
}
/** To be written to. */
export const progressOf = (q: QueuedRelease): Progress => (q.progress ??= {});

/** A scene release's name: Studio, date, and the words after it up to the first tag. */
interface SceneName {
  studio: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** The words after the date, before `XXX`, a resolution or a format. */
  words: string[];
}

const TAG = /^(?:xxx|\d{3,4}p|4k|uhd|hd|sd|mp4|mkv|web(?:-?dl|rip)?|hevc|x26[45]|h26[45]|repack|proper|internal|split|scenes?|vr\d*|.*-[a-z0-9]+)$/i;

/** A release-name word that starts the tech tail (`XXX`, `1080p`, `MP4-WRB`): the words before it are the name. */
export const isTagWord = (word: string) => TAG.test(word);

export function sceneName(title: string, now: number, maxAgeDays = MAX_AGE_DAYS): SceneName | null {
  const m = /^([A-Za-z][A-Za-z0-9]*)[ ._-]+(\d{2})[ ._-](\d{2})[ ._-](\d{2})[ ._-]+(.+)$/.exec(title.trim());
  if (!m) return null;
  const [, studio, yy, mm, dd, rest] = m;
  const date = `20${yy}-${mm}-${dd}`;
  const at = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(at) || at > now + 2 * 86_400_000 || now - at > maxAgeDays * 86_400_000) return null;
  const words: string[] = [];
  for (const w of rest!.split(/[ ._]+/)) {
    if (!w || TAG.test(w)) break;
    words.push(w);
  }
  return words.length >= 2 ? { studio: studio!, date, words } : null;
}

/** The performer the words start with: two or three words, as a `performers` facet takes names. */
export const leadNames = (words: string[]) => [words.slice(0, 2).join(" "), ...(words.length >= 3 ? [words.slice(0, 3).join(" ")] : [])];

/** A release's Scene as the index led to it, and the source it is of. */
export type InIndex = { scene: StashScene; source: CatalogueSource };

const HINT_PROVIDERS = new Set(Object.values(PROVIDERS).map((p) => p.label));
/** A name dated longer ago is an old Release posted again; a Hint provider's catalogue is of any date. */
const MAX_AGE_DAYS = 60;
const maxAgeOf = (q: QueuedRelease): number => (HINT_PROVIDERS.has(q.indexer ?? "") ? Infinity : MAX_AGE_DAYS);

/** How long the Scenes one ask found are used without fetching them again. */
const FOUND_KEPT_MS = 10 * 60 * 1000;
/** What the last ask found, by release: storing them can take several steps (each Usenet check takes seconds), often of one instance. */
const lastFound = instanceMemory(() => ({ at: 0, scenes: new Map<string, { scene: StashScene; source: CatalogueSource["name"] }>() }));

/** Once none waits: the next run's Releases are others. */
export const forgetFound = (host: Host): void => void (lastFound(host).scenes = new Map());

/**
 * Asks the Scene index about the next `INDEX_RELEASES` releases it was not asked about: those it leads to a
 * Scene for. The others are marked: `indexAsked`, and `notOnStashDB` where StashDB has no Scene for them,
 * so the sources are asked only what the index cannot tell. ThePornDB's Scenes are read there once its walk has
 * finished: before that, another Scene of the day may be missing, the one the release is of. After it too
 * ThePornDB is asked about a release the index has none for, as it holds no creator site's. `thePornDBRests`: nothing
 * new is fetched of it now (`FeedState.bad`).
 */
export async function askIndex(host: Host, queue: QueuedRelease[], sources: CatalogueSources, now: number, thePornDBRests: boolean, stashdb?: StashDB): Promise<Map<QueuedRelease, InIndex>> {
  const found = new Map<QueuedRelease, InIndex>();
  const last = lastFound(host);
  if (Math.abs(now - last.at) < FOUND_KEPT_MS) {
    for (const q of queue) {
      const before = q.progress?.indexAsked ? undefined : last.scenes.get(releaseKey(q));
      const source = before && sources[before.source];
      if (source) found.set(q, { scene: before.scene, source });
    }
    if (found.size > 0) return found;
  }
  const waiting = queue.filter((q) => !q.progress?.indexAsked).slice(0, INDEX_RELEASES);
  if (waiting.length === 0) return found;
  const named = (some: QueuedRelease[]) =>
    some.flatMap((q): { q: QueuedRelease; release: NamedRelease }[] => {
      const name = sceneName(q.title ?? "", now, maxAgeOf(q));
      return name ? [{ q, release: { title: q.title!, date: name.date, names: leadNames(name.words) } }] : [];
    });
  const ask = async (source: CatalogueSource, asked: ReturnType<typeof named>) => {
    const scenes = await scenesInIndex(host, source.name, asked.map((a) => a.release), stashdb);
    asked.forEach(({ q }, i) => {
      if (scenes[i]) found.set(q, { scene: scenes[i], source });
      else if (scenes[i] === null && source.name === "stashdb") progressOf(q).notOnStashDB = true;
    });
  };
  if (sources.stashdb) {
    const asked = waiting.filter((q) => !q.progress?.notOnStashDB);
    const theirs = named(asked);
    await ask(sources.stashdb, theirs);
    // Not named as a Scene's Release is.
    for (const q of asked) if (!theirs.some((r) => r.q === q)) progressOf(q).notOnStashDB = true;
  }
  if (sources.theporndb && !thePornDBRests && (await sourceAsked(host, "theporndb")) && (await indexHasAllOf(host, "theporndb"))) {
    // A Porn Tube entry names its Scene by number, which the index does not have.
    await ask(sources.theporndb, named(waiting.filter((q) => !found.has(q) && !q.progress?.again && q.tpdbNumber === undefined && (q.progress?.notOnStashDB || !sources.stashdb))));
  }
  for (const q of waiting) if (!found.has(q)) progressOf(q).indexAsked = true;
  last.at = now;
  last.scenes = new Map([...found].flatMap(([q, { scene, source }]) => { const key = releaseKey(q); return key ? [[key, { scene, source: source.name }] as const] : []; }));
  return found;
}

/**
 * The Scene a release name Matches, found on a Catalogue source without a search (steps 2 and 3 above): the
 * Scenes of the name's date with the performer it starts with, kept when the name Matches by rule
 * (f), the first it is not another Scene's of (`scenesItNames`). Null when the name is not a scene
 * release's (`sceneName`, within `maxAgeDays`) or Matches none.
 */
export async function sceneOfRelease(source: Pick<CatalogueSource, "performersNamed" | "scenesOn"> & { name?: CatalogueSource["name"] }, title: string, now: number, maxAgeDays: number, ids: Map<string, string[]>, days: Record<string, StashScene[]>): Promise<StashScene | null> {
  const name = sceneName(title, now, maxAgeDays);
  if (!name || !source.scenesOn) return null;
  const performerIds = await performersNamed(source, leadNames(name.words), ids);
  if (performerIds.length === 0) return null;
  return scenesItNames(await daysMatches(source, title, name.date, performerIds, days), sceneFacts, title)[0] ?? null;
}

/**
 * The Scenes of `date` with any of these Performers that a release's name Matches. StashDB answers
 * them all at once; ThePornDB a Performer a request, so each Performer's are kept in `days` as they
 * come: a name two Performers share (seen on live, 2026-12-23) needs two turns of ThePornDB's pace,
 * and a call has one.
 */
async function daysMatches(source: Pick<CatalogueSource, "scenesOn"> & { name?: CatalogueSource["name"] }, title: string, date: string, performerIds: string[], days: Record<string, StashScene[]>): Promise<StashScene[]> {
  const matching = async (ids: string[]) => (await source.scenesOn!(date, ids, SCENES_ON_A_DATE)).filter((sc) => !goneAtSource(sc) && releaseMatchesScene(sceneFacts(sc), title));
  if (source.name !== "theporndb") return matching(performerIds);
  const found = new Map<string, StashScene>();
  for (const id of new Set(performerIds)) for (const sc of (days[id] ??= await matching([id]))) found.set(sc.id, sc);
  return [...found.values()];
}

/**
 * The JAV title a release name starting with a product code is of (`SAVR-242 …`), found on
 * ThePornDB's JAV list (`theporndb/jav-movies.ts`) by the code as the release writes it, then as
 * ThePornDB pads it (`SAVR-00242`), a request each. ThePornDB's search is fuzzy (`SAVR-1242` answered 29 rows, mostly the label's other titles, 2026-12-19), so a row is taken only when its
 * code is the release's code (`sameProductCode`): never on its Performers, title or Studio alone,
 * as rule (f)'s other steps would. A name with `AI` apart after its number is looked up by the plain code first, then by the AI title's. Null when the name starts with no code or none has it. A search
 * that found it is not counted as done: when the find cannot be kept yet (StashDB unreachable), it
 * is found again.
 */
async function javTitleOfRelease(jav: CatalogueSource, queued: QueuedRelease): Promise<StashScene | null> {
  const title = queued.title ?? "";
  const progress = progressOf(queued);
  const searches = releaseProductCodes(title).flatMap((code) => codeSearches(code).map((query) => ({ query, code })));
  for (let i = progress.codeSearchesDone ?? 0; i < searches.length; i++) {
    const { query, code } = searches[i]!;
    const found = (await jav.search(query, PER_PAGE)).filter((sc) => !goneAtSource(sc) && sameProductCode(sc.code, code));
    const best = scenesItNames(found, sceneFacts, title)[0] ?? found[0];
    if (best) return best;
    progress.codeSearchesDone = i + 1;
  }
  return null;
}

/** Whether JAVStash is asked about a release's name: it has a product code, and is not named as a studio Scene's is, by Studio and date. */
export const namedByCode = (title: string, now: number): boolean => codesNamed(title).length > 0 && !sceneName(title, now, Infinity);

/** The one JAVStash title a release's product code names (`javstash/by-code.ts`), or null. `queue`: those behind it, looked up with it. */
export async function javTitleNamed(host: Host, javstash: CatalogueSource, title: string, queue: QueuedRelease[], now: number): Promise<StashScene | null> {
  const ahead = queue.flatMap((q) => (q.title && !q.progress?.notOnJavStash && namedByCode(q.title, now) ? [q.title] : []));
  const named = (await titlesCoded(host, javstash, title, ahead)).filter((s) => releaseMatchesScene(sceneFacts(s), title));
  return named.length === 1 ? named[0]! : null;
}

/**
 * The Scene a queued release Matches. A Porn Tube entry's ThePornDB number is read first
 * (`numbered`, kept on the queued release so a call thrown back by ThePornDB's pace does not read
 * it again): the numbered Scene and that day's Scenes of its Performers are tried together, as
 * `sceneOfRelease` tries the day's Scenes, so a sister Scene the release names wins over the
 * numbered one (`scenesItNames`). When none fits, the number is dropped and the release's name is
 * looked up as any other's, then by its product code on ThePornDB's JAV list (`jav`), while that is asked.
 */
export async function sceneOfQueued(source: CatalogueSource, queued: QueuedRelease, now: number, ids: Map<string, string[]>, jav: CatalogueSource | null): Promise<StashScene | null> {
  const maxAgeDays = maxAgeOf(queued);
  const title = queued.title ?? "";
  const progress = progressOf(queued);
  if (queued.tpdbNumber !== undefined && source.sceneByNumber && source.scenesOn) {
    const name = sceneName(title, now, maxAgeDays);
    if (name) {
      if (progress.numbered === undefined) progress.numbered = await source.sceneByNumber(queued.tpdbNumber);
      const numbered = progress.numbered;
      if (numbered && !goneAtSource(numbered)) {
        const day = await daysMatches(source, title, name.date, numbered.performers.map((p) => p.performer.id), (progress.days ??= {}));
        const tried = [...[numbered].filter((sc) => releaseMatchesScene(sceneFacts(sc), title)), ...day.filter((d) => d.id !== numbered.id)];
        const found = scenesItNames(tried, sceneFacts, title)[0];
        if (found) return found;
      }
    }
    delete queued.tpdbNumber;
    delete progress.numbered;
  }
  const scene = await sceneOfRelease(source, title, now, maxAgeDays, ids, (progress.days ??= {}));
  return scene ?? (jav && source.name === "theporndb" ? javTitleOfRelease(jav, queued) : null);
}

/**
 * The ids of a source's Performers named exactly so (name or alias, any case), remembered in
 * `cache`: StashDB's by the name, another source's by its name and the name (`theporndb:…`).
 */
export async function performersNamed(source: Pick<CatalogueSource, "performersNamed"> & { name?: CatalogueSource["name"] }, names: string[], cache: Map<string, string[]>): Promise<string[]> {
  const out: string[] = [];
  for (const name of names) {
    const key = source.name && source.name !== "stashdb" ? `${source.name}:${name.toLowerCase()}` : name.toLowerCase();
    let found = cache.get(key);
    if (!found) {
      found = await source.performersNamed(name);
      cache.set(key, found);
    }
    out.push(...found);
  }
  return [...new Set(out)];
}
