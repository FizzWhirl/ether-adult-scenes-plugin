// The JAV titles a Release's or a file's name may be of, by the product codes in it (`codesNamed`): for New releases and the folder scan.
//
// **They are only proposed:** the caller holds each to the Matching rule (`releaseMatchesScene`), where a name's code is judged.
//
// **The Scene index first, then JAVStash** for the codes it lacks: titles newer than its last sync, or all while it is being read. What the index
// names has to be fetched too, so both go in one request, with the codes of the names that come next (`ahead`): a folder of many files costs a
// request for each `ASKED_AT_ONCE`, one each turn of Background work's pace, which throws `paced` till the turn comes.
//
// **A code nobody has is not asked for again for a day.** The index is asked each time, as its sync may have brought the title in.
//
// **A lookup that fails** is noted (`at-rest.ts`; a rejected key by the client itself, `rejected-key.ts`), and whoever asks goes by that before the next.
//
// A date and number whose site the name says its own way (`10musume 021415_01`) is looked for in the index alone: JAVStash is asked for a
// whole code, which has the site's ending.

import type { CatalogueSource } from "../catalogue/source.ts";
import type { Host } from "../host.ts";
import { sceneIndex, type IndexView } from "../index/scene-index.ts";
import { ALSO_NAMED } from "../index/terms.ts";
import { instanceMemory } from "../instance-memory.ts";
import { kvRecords } from "../kv-records.ts";
import { codesNamed, surelyCoded, type NamedCode } from "../matching/jav-name.ts";
import { pairingCode } from "../matching/product-code.ts";
import { StashDBError, type StashScene } from "../stashdb/client.ts";
import { noteJavStashAnswered, noteJavStashFailed } from "./at-rest.ts";

/** Codes and ids in one request: each is a query of its own to JAVStash. */
const ASKED_AT_ONCE = 20;
/** Rows of the index read for one code: a title's, or those of the sites that number their days alike. */
const ROWS_A_CODE = 10;
/** How long the index is asked about the names that come next. */
const AHEAD_WITHIN_MS = 1_000;
/** How long the titles found are used without being fetched again. */
const FOUND_KEPT_MS = 10 * 60_000;

const UNKNOWN_KEY = "javstash/codes-unknown";
const UNKNOWN_KEPT_MS = 24 * 60 * 60_000;
const MOST_UNKNOWN = 2_000;
/** When each code was asked for that JAVStash has no title of (ms), oldest first. */
const unknown = kvRecords<{ v: 1; at: Record<string, number> }>((r) => r.v === 1 && typeof r.at === "object" && r.at !== null, () => ({ v: 1, at: {} }));

interface Found {
  /** By code, the titles that have it. */
  titles: Map<string, { at: number; scenes: StashScene[] }>;
  /** Codes that only other titles' rows have, in their words. */
  mentioned: Set<string>;
}
const found = instanceMemory((): Found => ({ titles: new Map(), mentioned: new Set() }));

/** Whether the title's code is the one a name has; of a date and number, whichever site's. */
function isCoded(scene: StashScene, { key }: NamedCode): boolean {
  const own = pairingCode(scene.code);
  if (own === null) return false;
  return own === key || (/^\d{6}_/.test(key) && own.replace(/^(\d{6})-/, "$1_").startsWith(`${key}-`));
}

/** The rows that have every word of the code whole: `SIRO-1230` is not `SIRO-123`'s. A title that mentions the code has them too. */
const inIndex = async (view: IndexView, code: NamedCode): Promise<string[]> =>
  (await view.page({ query: { facets: { [ALSO_NAMED]: code.words } }, sources: { javstash: [] }, everyRow: true, offset: 0, limit: ROWS_A_CODE })).ids;

/** Whether a file that cannot be looked up now is worth waiting with: the index has a title of its code, or its name is surely one. */
export async function maybeCoded(host: Host, name: string): Promise<boolean> {
  if (surelyCoded(name)) return true;
  const codes = codesNamed(name);
  if (codes.length === 0) return false;
  const view = await sceneIndex(host).at();
  for (const code of codes) if ((await inIndex(view, code)).length > 0) return true;
  return false;
}

/** One request, and how it went noted. Not a turn that has not come, as nothing was asked, nor a rejected key. */
async function asked(host: Host, ask: () => Promise<StashScene[]>): Promise<StashScene[]> {
  try {
    const scenes = await ask();
    await noteJavStashAnswered(host.kv).catch(() => undefined);
    return scenes;
  } catch (caught) {
    if (!(caught instanceof StashDBError && (caught.failure === "paced" || caught.failure === "key_rejected"))) await noteJavStashFailed(host, caught);
    throw caught;
  }
}

/** JAVStash's titles with a code `name` has. `ahead`: the names that are asked about next. Throws as JAVStash's client does. */
export async function titlesCoded(host: Host, javstash: CatalogueSource, name: string, ahead: string[] = []): Promise<StashScene[]> {
  const own = codesNamed(name);
  if (own.length === 0 || !javstash.scenesByCode) return [];
  const started = Date.now();
  const memory = found(host);
  for (const [key, { at }] of memory.titles) {
    if (Math.abs(started - at) <= FOUND_KEPT_MS) continue;
    memory.titles.delete(key);
    memory.mentioned.delete(key);
  }
  if (own.some((code) => !memory.titles.has(code.key))) await lookUp(host, javstash, [own, ...ahead.map(codesNamed)], memory, started);
  const titles = own.flatMap((code) => memory.titles.get(code.key)?.scenes ?? []);
  return titles.filter((s, i) => titles.findIndex((o) => o.id === s.id) === i);
}

/** Looks up the first name's codes, and as many of the others' as the request has room for; in two requests when the index has only titles that mention a code of the first. */
async function lookUp(host: Host, javstash: CatalogueSource, names: NamedCode[][], { titles, mentioned }: Found, started: number): Promise<void> {
  const known = (await unknown.read(host.kv, UNKNOWN_KEY)).at;
  const view = await sceneIndex(host).at().catch(() => null);
  const codes = new Set<string>();
  const ids = new Set<string>();
  const looked = new Map<string, { code: NamedCode; rows: string[]; spelled: string[] }>();
  names: for (const [i, named] of names.entries()) {
    for (const code of named) {
      if (titles.has(code.key) || looked.has(code.key)) continue;
      if (i > 0 && Date.now() - started > AHEAD_WITHIN_MS) break names;
      const rows = view && !mentioned.has(code.key) ? await inIndex(view, code).catch(() => []) : [];
      const spelled = rows.length > 0 || started - (known[code.key] ?? 0) < UNKNOWN_KEPT_MS ? [] : code.spelled;
      if (i > 0 && codes.size + ids.size + rows.length + spelled.length > ASKED_AT_ONCE) break names;
      for (const id of rows) ids.add(id);
      for (const s of spelled) codes.add(s);
      looked.set(code.key, { code, rows, spelled });
    }
  }
  const scenes = codes.size + ids.size > 0 ? await asked(host, () => javstash.scenesByCode!([...codes], [...ids])) : [];
  const none: string[] = [];
  for (const [key, { code, rows, spelled }] of looked) {
    const theirs = scenes.filter((s) => isCoded(s, code));
    // The rows were of titles that mention it: JAVStash is asked for the code itself.
    if (theirs.length === 0 && rows.length > 0 && code.spelled.length > 0) mentioned.add(key);
    else titles.set(key, { at: started, scenes: theirs });
    if (theirs.length === 0 && spelled.length > 0) none.push(key);
  }
  if (none.length > 0) {
    await unknown.change(host.kv, UNKNOWN_KEY, ({ at }) => {
      const still = Object.entries(at).filter(([key, ms]) => started - ms < UNKNOWN_KEPT_MS && !none.includes(key));
      return { v: 1, at: Object.fromEntries([...still, ...none.map((key) => [key, started] as const)].slice(-MOST_UNKNOWN)) };
    });
  }
  if (names[0]!.some((code) => !titles.has(code.key))) await lookUp(host, javstash, names, { titles, mentioned }, started);
}
