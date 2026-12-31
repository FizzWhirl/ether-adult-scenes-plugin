// A Scene search read for names (`understand.ts`): StashDB says what its phrases may name, and the Scene index
// whether a Scene here has the name. The search box, a saved filter's check and the learning job all read by it.

import { fnv1a } from "../fnv.ts";
import { indexCounts, type IndexCounts } from "./index-counts.ts";
import { rowsWithVr } from "./rows-listed.ts";
import type { Host } from "../host.ts";
import type { StashDB } from "../stashdb/client.ts";
import { stashdbOf } from "./known-names.ts";
import { cachedHas, cachedLookup, trimAnswer, understand, type HasMemory, type HasScene, type PhraseMemory, type CountScenes, type Phrase, type PhraseAnswer, type PhraseLookup, type SharedPhrases, type Understood } from "./understand.ts";
import { noteLearnedUse, readLearned } from "../words/learned.ts";
import { instanceMemory } from "../instance-memory.ts";

/**
 * StashDB's answer to a search's phrases must come quickly or not at all: past this the search is
 * plain text (a cold lookup measured 0.4–1.1 s on 2026-11-21, one request for all phrases).
 */
const PHRASE_TIMEOUT_MS = 3000;

/**
 * Reads a Scene search for names (`understand.ts`): phrases from StashDB, remembered for a day
 * per instance, and whether the Scene index has a Scene for a name, remembered for ten minutes.
 *
 * Whether it has one comes from the Scene index.
 */
export function searchReader(host: Host, given?: StashDB, { lookup, has, size }: NameReader = nameReader(host, given)): (q: string) => Promise<Understood | null> {
  return async (q) => {
    const learned = await learnedWords(host);
    const used: string[] = [];
    const meant = await understand(q, lookup, has, { size, ...(learned && learned.size > 0 ? { learned, onLearned: (p: string) => used.push(p) } : {}) });
    // A learned word a search used starts its 30 days again (`noteLearnedUse`; at most a write a day).
    if (used.length > 0) await noteLearnedUse(host.kv, used).catch(() => undefined);
    return meant;
  };
}

/** Forgets which names the Scene index had no Scene for: Scenes were just kept. */
export function forgetLacks(host: Host): void {
  const memory = searchMemory(host);
  memory.kept++;
  for (const [key, known] of memory.has) if (!known.value) memory.has.delete(key);
}

/**
 * How long an instance keeps the learned words before reading them again: they change only when a job
 * finishes, are up to 30 KB, and every string read from KV stays in the instance (#699). A word learned
 * shows within this.
 */
const READER_STATE_MS = 30_000;
const readerHeld = instanceMemory(() => ({ value: undefined as { at: number; learned: Awaited<ReturnType<typeof readLearned>> | undefined } | undefined }));

/** What the learning job learned (`src/words/`), per instance: one kv read, no model. */
async function learnedWords(host: Host) {
  const held = readerHeld(host).value;
  if (held && Date.now() - held.at < READER_STATE_MS) return held.learned;
  const learned = await readLearned(host.kv).catch(() => undefined);
  readerHeld(host).value = { at: Date.now(), learned };
  return learned;
}

/**
 * Makes this instance read the learned words again on its next search: a search's own question
 * (`words/inline.ts`) just stored some, and the search is read once more with them.
 */
export function rereadLearned(host: Host) {
  readerHeld(host).value = undefined;
}

/** How the Scene index is asked about names: StashDB's answers per phrase, and whether a Scene here has a value. */
export interface NameReader {
  lookup: PhraseLookup;
  has: HasScene;
  /** Scenes with a value; null for a Performer, whose number says nothing of a word. */
  size: CountScenes;
}

/** This instance's phrase answers and index checks, a day each (`cachedLookup`, `cachedHas`). */
const searchMemory = instanceMemory(() => ({ phrases: new Map() as PhraseMemory, has: new Map() as HasMemory, /** Times Scenes were kept (`forgetLacks`). */ kept: 0 }));

/** StashDB's answer for phrases, in one request. With the client given, it is started before anything is awaited (`batchingFetch`). */
export const phrasesAsked = (host: Host, given?: StashDB): PhraseLookup => {
  const from = (db: StashDB, phrases: Phrase[]) => {
    if (!db.phrases) throw new Error("This StashDB client cannot look up phrases.");
    return db.phrases(phrases, PHRASE_TIMEOUT_MS);
  };
  return async (phrases) => (given ? from(given, phrases) : from(await stashdbOf(host), phrases));
};

/** The phrase lookup and index check `searchReader` uses; the learning job uses them too. `ask`: how phrases not remembered are asked. */
export function nameReader(host: Host, given?: StashDB, ask: PhraseLookup = phrasesAsked(host, given)): NameReader {
  const lookup = cachedLookup(ask, Date.now, sharedPhrases(host), searchMemory(host).phrases);
  // Asked for once a search, and again once it had Scenes kept.
  let index: { of: number; counts: Promise<IndexCounts> } | undefined;
  const scenesOf = async (field: string, value: string): Promise<number> => {
    const of = searchMemory(host).kept;
    if (index?.of !== of) index = { of, counts: indexCounts(host, async () => [], undefined, rowsWithVr) };
    return (await (await index.counts).any([[{ field, values: [value] }]]))[0]!;
  };
  const has = cachedHas(async (field, value) => (await scenesOf(field, value)) > 0, Date.now, searchMemory(host).has);
  const size: CountScenes = async (field, value) => (field === "performers" ? null : scenesOf(field, value));
  return { lookup, has, size };
}

// ---------------------------------------------------------------------------------------------
// StashDB's answers to a search's phrases, shared between instances
//
// Each instance remembers StashDB's answers for a day, but Ether hands a client's requests to its
// four instances in turn, so a search's next three requests (its next pages, the same search again)
// would each pay the StashDB request (0.4–1.1 s) on an instance that has not seen it. So the answers a
// search's phrases got are kept in KV for `SHARED_PHRASE_TTL_MS`, one entry per search, in one of
// `PHRASE_BUCKETS` keys by its phrases, at most `PHRASES_PER_BUCKET` searches a key: a cold
// instance reads one small key instead. Answers are cut to what any caller reads (`trimAnswer`).

const PHRASE_PREFIX = "stash/phrases/";
const PHRASE_BUCKETS = 32;
const PHRASES_PER_BUCKET = 6;
const SHARED_PHRASE_TTL_MS = 3600_000;

interface PhraseBucket {
  v: 1;
  /** By the search's phrase keys joined: when it was asked, and each phrase's answer (absent: none). */
  e: Record<string, { at: number; a: Record<string, PhraseAnswer> }>;
}

const phrasesId = (phrases: Phrase[]) => phrases.map((p) => p.key).join("|");

const bucketOf = (id: string): string => PHRASE_PREFIX + (fnv1a(id) % PHRASE_BUCKETS);

async function readBucket(host: Host, key: string): Promise<PhraseBucket> {
  try {
    const raw = await host.kv.get(key);
    const b = raw ? (JSON.parse(raw) as PhraseBucket) : null;
    if (b && b.v === 1 && b.e && typeof b.e === "object") return b;
  } catch {
    // Unreadable: as if empty.
  }
  return { v: 1, e: {} };
}

/** The KV store of searches' phrase answers, for `cachedLookup`. */
function sharedPhrases(host: Host, clock: () => number = Date.now): SharedPhrases {
  return {
    async read(phrases) {
      const id = phrasesId(phrases);
      const entry = (await readBucket(host, bucketOf(id))).e[id];
      if (!entry || clock() - entry.at >= SHARED_PHRASE_TTL_MS) return null;
      return new Map(phrases.map((p) => [p.key, entry.a[p.key] ?? null]));
    },
    async write(phrases, answers) {
      if (!phrases.every((p) => answers.has(p.key))) return;
      const id = phrasesId(phrases);
      const key = bucketOf(id);
      const now = clock();
      const bucket = await readBucket(host, key);
      const a: Record<string, PhraseAnswer> = {};
      for (const p of phrases) {
        const answer = answers.get(p.key);
        if (answer) a[p.key] = trimAnswer(p.key, answer);
      }
      const kept = Object.entries(bucket.e)
        .filter(([k, e]) => k !== id && e && now - e.at < SHARED_PHRASE_TTL_MS)
        .sort((x, y) => y[1].at - x[1].at)
        .slice(0, PHRASES_PER_BUCKET - 1);
      await host.kv.put(key, JSON.stringify({ v: 1, e: Object.fromEntries([...kept, [id, { at: now, a }]]) } satisfies PhraseBucket));
    },
  };
}
