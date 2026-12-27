// A search that is one Scene's link, id or hash, as someone pastes it, rather than words:
//
// - its page on StashDB, JAVStash or ThePornDB (ThePornDB's names a Scene, a JAV title or a movie by its number, UUID or a name of its own);
// - its id: StashDB's, ThePornDB's or JAVStash's UUID, or the plugin's own;
// - an OSHASH or a PHASH of a file of it: 16 hex digits either way, so both are asked for, of StashDB and ThePornDB.
//
// It is that Scene the search asks for, so its words are read by nothing and no model is asked. The
// Scene index answers for one it knows, by id; for another its source is asked, once a list and hash at most, and
// what it gives is kept as any Scene looked up is (What to import holds, StashDB's Scene stands for ThePornDB's).

import { keepStashDbScenes } from "../catalogue/keep-stashdb.ts";
import { readFilters } from "../catalogue/filters.ts";
import { isJavStashId, isSceneId, isStashDbId, isThePornDbId, javStashId, thePornDbId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { OWNER_AHEAD_MS } from "../javstash/client.ts";
import { javStashFor } from "../javstash/key.ts";
import type { FingerprintQuery, StashDB, StashScene } from "../stashdb/client.ts";
import { stashdbFor } from "../stashdb/key.ts";
import type { ThePornDB, TpdbScene } from "../theporndb/client.ts";
import { listsKept, type ThePornDBList } from "../theporndb/jav-movies.ts";
import { keepThePornDBScenes } from "../theporndb/keep.ts";
import { thePornDBFor } from "../theporndb/key.ts";
import { mergedInto } from "../theporndb/merged.ts";
import { viewerThePornDB } from "../theporndb/on-demand.ts";
import { sceneFromThePornDB } from "../theporndb/source.ts";
import { boundedBy, KEEP_MS, viewerAnswerBy } from "./answer-time.ts";

/** What was pasted: ids the Scene may have here, what StashDB is asked by, and ThePornDB; for JAVStash, its id here. */
export interface Pasted {
  ids: string[];
  stashdb?: { id: string } | { hash: string };
  theporndb?: { id: string; list?: ThePornDBList } | { hash: string };
  javstash?: { id: string };
}

const STASHDB_PAGE = /^(?:https?:\/\/)?(?:www\.)?stashdb\.org\/scenes\/([^/?#\s]+)(?:[/?#]\S*)?$/i;
const JAVSTASH_PAGE = /^(?:https?:\/\/)?(?:www\.)?javstash\.org\/scenes\/([^/?#\s]+)(?:[/?#]\S*)?$/i;
const THEPORNDB_PAGE = /^(?:https?:\/\/)?(?:www\.|api\.)?theporndb\.net\/(scenes|jav|movies)\/([^/?#\s]+)(?:[/?#]\S*)?$/i;
const HASH = /^[0-9a-f]{16}$/i;

/** The one Scene a search asks for by its link, id or hash; null for words. */
export function pastedIn(q: string): Pasted | null {
  const text = q.trim();
  const ours = STASHDB_PAGE.exec(text)?.[1]?.toLowerCase();
  if (ours !== undefined) return isStashDbId(ours) ? { ids: [ours], stashdb: { id: ours } } : { ids: [] };
  const javs = JAVSTASH_PAGE.exec(text)?.[1];
  if (javs !== undefined) return isStashDbId(javs) ? ofJavStash(javStashId(javs)) : { ids: [] };
  const [, list, page] = THEPORNDB_PAGE.exec(text) ?? [];
  if (page !== undefined) return { ids: isStashDbId(page) ? [thePornDbId(page.toLowerCase())] : [], theporndb: { id: page.toLowerCase(), list: list!.toLowerCase() as ThePornDBList } };
  const id = text.toLowerCase();
  if (HASH.test(id)) return { ids: [], stashdb: { hash: id }, theporndb: { hash: id } };
  if (!isSceneId(id)) return null;
  if (isThePornDbId(id)) return { ids: [id], theporndb: { id: thePornDBUuidOf(id) } };
  if (isJavStashId(id)) return ofJavStash(id);
  return isStashDbId(id) ? { ids: [id, thePornDbId(id), javStashId(id)], stashdb: { id }, theporndb: { id }, javstash: { id: javStashId(id) } } : { ids: [id] };
}
const ofJavStash = (id: string): Pasted => ({ ids: [id], javstash: { id } });

/** Those of its ids the Scene index knows, one Merged as the StashDB Scene it is now. */
export async function knownIds(host: Host, { ids }: Pasted): Promise<string[]> {
  if (ids.length === 0) return [];
  const into = await mergedInto(host.kv, ids);
  const now = [...new Set(ids.map((id) => into.get(id) ?? id))];
  const known = await (await sceneIndex(host).at()).known(now);
  return now.filter((id) => known.has(id));
}

/** Asks StashDB for the Scene, then ThePornDB, then JAVStash, and keeps what the first that has it gives; its ids here. `unheard`: none has it, but one did not answer. Never throws. */
export async function lookUpPasted(host: Host, pasted: Pasted, answerBy = viewerAnswerBy(undefined, Date.now()), given?: StashDB): Promise<{ ids: string[]; unheard: boolean }> {
  const until = answerBy - KEEP_MS;
  const within = boundedBy(host, until);
  let unheard = false;
  for (const look of [() => fromStashDB(within, pasted, given), () => fromThePornDB(within, pasted, until), () => fromJavStash(within, pasted)]) {
    try {
      const ids = await look();
      if (ids.length > 0) return { ids, unheard: false };
    } catch {
      // It does not answer, paces us, or Ether writes nothing: another may still have it.
      unheard = true;
    }
  }
  return { ids: [], unheard };
}

async function fromStashDB(host: Host, { stashdb: asked }: Pasted, given?: StashDB): Promise<string[]> {
  if (!asked) return [];
  const key = given ? null : await keyWhileAsked(host, "stashdb");
  const db = given ?? (key ? stashdbFor(host, key) : null);
  if (!db) return [];
  const found = "id" in asked ? [await db.scene(asked.id)] : (await db.scenesByFingerprints([bothHashes(asked.hash)])).flat();
  return keepStashDbScenes(host, found.filter((s) => s !== null), await readFilters(host), Date.now());
}

async function fromJavStash(host: Host, { javstash: asked }: Pasted): Promise<string[]> {
  const key = asked ? await keyWhileAsked(host, "javstash") : null;
  if (!asked || !key) return [];
  const scene = await javStashFor(host, key, OWNER_AHEAD_MS).scene(asked.id);
  return scene ? keepStashDbScenes(host, [scene], await readFilters(host), Date.now()) : [];
}

async function fromThePornDB(host: Host, { theporndb: asked }: Pasted, until: number): Promise<string[]> {
  const key = asked ? await keyWhileAsked(host, "theporndb") : null;
  if (!asked || !key) return [];
  const scenes = await askThePornDB(viewerThePornDB(thePornDBFor(host, key), until), asked, await listsKept(host));
  const kept = await keepThePornDBScenes(host, scenes, Date.now(), { inPlace: true, partly: true });
  if (kept.unchecked.size > 0) throw kept.failure ?? new Error("StashDB did not say whether it holds the Scene");
  return [...kept.written.map((i) => i.id), ...kept.inPlace];
}

/** ThePornDB answers an id only on the list the Scene is on, and a hash of one kind at a time. */
async function askThePornDB(tpdb: ThePornDB, asked: NonNullable<Pasted["theporndb"]>, kept: ThePornDBList[]): Promise<StashScene[]> {
  const paths = "id" in asked
    ? kept.filter((list) => !asked.list || asked.list === list).map((list) => ({ path: `/${list}/${encodeURIComponent(asked.id)}`, query: {} }))
    : bothHashes(asked.hash).map(({ hash, algorithm }) => ({ path: `/scenes/hash/${hash}`, query: { type: algorithm } }));
  for (const { path, query } of paths) {
    const data = (await tpdb.get<{ data?: TpdbScene[] | TpdbScene }>(path, query))?.data;
    const found = (Array.isArray(data) ? data : [data]).filter((s): s is TpdbScene => !!s?.id);
    if (found.length > 0) return found.map(sceneFromThePornDB);
  }
  return [];
}

const bothHashes = (hash: string): FingerprintQuery[] => (["OSHASH", "PHASH"] as const).map((algorithm) => ({ hash, algorithm }));
