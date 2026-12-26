// The real names a word may mean, for the model to choose from (`learn.ts`, `inline.ts`).
//
// The model is never asked to name anything itself: every answer must be one of these lists (the
// prompt says so; the schema Ether checks is kept loose, `model.ts`), and the plugin resolves each
// name to one of them (`resolveName`) and checks it against the library again before using it.
// The lists come from two places:
//
// - **The Tags, Studios and networks a Scene listed here has** (`scene-orders.ts`, put in order by
//   Background work), and the look values the Scene index has a Scene of. A word is matched to them loosely
//   (`similarity`: a whole word, a prefix, a plural, one or two letters off), so a misspelt
//   "blondie" or "redheaded" or "stepsis" offers the Tags it may be.
// - **StashDB's answer for the word** (`phrases`, the reader's own lookup, remembered for a day):
//   the Tag it is an alias of, the Performers whose name or alias holds it, the Studios whose name
//   holds it. Each is offered only if the library has a Scene with it.
//
// Looks (hair, eyes, ethnicity) are short lists and offered whole; a country, those a search has a word for and any like the word.

import type { Host } from "../host.ts";
import { COUNTRIES } from "../catalogue/countries.ts";
import { indexCounts } from "../stash/index-counts.ts";
import { namesListed } from "../stash/scene-orders.ts";
import type { LibraryReader } from "../stash/directory.ts";
import { fold, LOOK_WORDS, type Phrase } from "../stash/understand.ts";

/** Candidate names by kind. Every list is names a Scene here has. */
export interface Candidates {
  tags: string[];
  performers: string[];
  studios: string[];
  hair: string[];
  eyes: string[];
  ethnicity: string[];
  country: string[];
}

/** The look fields a model may name, and the Ether field each one filters. */
export const LOOK_FIELDS = ["hair", "eyes", "ethnicity", "country"] as const;
export type LookField = (typeof LOOK_FIELDS)[number];

/** The looks StashDB has, as an item words them. */
const LOOKS: Record<Exclude<LookField, "country">, string[]> = {
  hair: ["Blonde", "Brunette", "Black", "Red", "Auburn", "Grey", "Bald", "Various", "Other"],
  eyes: ["Blue", "Brown", "Grey", "Green", "Hazel", "Red"],
  ethnicity: ["Caucasian", "Black", "Asian", "Indian", "Latin", "Middle eastern", "Mixed", "Other"],
};

/** Close names per word and kind, at most; and per kind in all. */
export const PER_WORD = 6;
export const PER_KIND = 60;

/**
 * Edit distance between two short strings, giving up past `max` (returns max + 1). Two neighbouring
 * letters swapped count as one edit (optimal string alignment): "lesbain" is one from "lesbian",
 * as people mistype it, where plain Levenshtein counted two and kept Lesbian off the list
 * (2026-11-22).
 */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      row.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length]!;
}

/** How close a folded word or phrase is to a folded name: 0 (not at all) to 100 (the same). */
export function similarity(word: string, name: string): number {
  if (!word || !name) return 0;
  if (word === name) return 100;
  const tokens = name.split(" ");
  const allowed = (s: string) => (s.length >= 8 ? 2 : s.length >= 4 ? 1 : 0);
  if (word.includes(" ")) {
    // A phrase: the name holds it, or is it give or take a letter or two.
    if (name.includes(word)) return 70;
    return distance(word, name, allowed(word)) <= allowed(word) ? 60 : 0;
  }
  if (tokens.includes(word)) return 80;
  if (word.length >= 3 && name.startsWith(word)) return 70;
  let best = 0;
  for (const t of tokens) {
    if (word.length >= 3 && t.startsWith(word)) best = Math.max(best, 60);
    else if (t.length >= 4 && word.startsWith(t)) best = Math.max(best, 50); // "milfs", "redheaded"
    else if (distance(word, t, allowed(word)) <= allowed(word) && allowed(word) > 0) best = Math.max(best, 45);
  }
  return best;
}

/**
 * Whether folded words spell a name closely enough to mean it: the name itself (spaces aside), or
 * one letter off for words of four letters or more ("vixn" for Vixen). A word that only starts a
 * longer name ("petit" for Petited) or is two letters off is a loose match: an ordinary word that
 * happens to look like a name (`learn.ts`, `fitsWord`).
 */
export function spellsName(words: string, name: string): boolean {
  const w = fold(words);
  const n = fold(name);
  if (!w || !n) return false;
  if (w === n || w.replace(/ /g, "") === n.replace(/ /g, "")) return true;
  return w.length >= 4 && distance(w, n, 1) <= 1;
}

/** Whether any of `tags` is close to the folded words (as `closest` offers them). */
export const closeTag = (words: string, tags: readonly string[]): boolean => tags.some((t) => similarity(words, fold(t)) > 0);

/** The names of `pool` closest to `word`, best first, at most `limit`. */
export function closest(word: string, pool: readonly string[], limit = PER_WORD): string[] {
  const scored: [string, number][] = [];
  for (const name of pool) {
    const s = similarity(word, fold(name));
    if (s > 0) scored.push([name, s]);
  }
  return scored.sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).slice(0, limit).map(([n]) => n);
}

/** The words of `words` and each adjacent pair: what a word or two may name. */
export function phrasesFor(words: string[]): string[] {
  const out = new Set<string>();
  words.forEach((w, i) => {
    if (w) out.add(w);
    if (w && words[i + 1]) out.add(`${w} ${words[i + 1]}`);
  });
  return [...out];
}

const push = (list: string[], names: Iterable<string>) => {
  for (const n of names) if (n && !list.includes(n) && list.length < PER_KIND) list.push(n);
};

/**
 * Candidate names for folded words or phrases, each one a name the library has. Never throws: an
 * unreachable StashDB or no order of the names yet gives shorter lists. `extra` names (already understood by
 * the rules) are offered too.
 */
export async function candidatesFor(host: Host, reader: LibraryReader, phrases: string[], extra: Partial<Candidates> = {}): Promise<Candidates> {
  const out: Candidates = { tags: [], performers: [], studios: [], hair: [], eyes: [], ethnicity: [], country: [] };
  for (const kind of Object.keys(out) as (keyof Candidates)[]) push(out[kind], extra[kind] ?? []);
  const [tagPool, studioPool] = await Promise.all((["tag", "studio"] as const).map((kind) => namesListed(host, kind).catch(() => [] as string[])));
  for (const p of phrases) {
    push(out.tags, closest(p, tagPool!));
    push(out.studios, closest(p, studioPool!));
  }
  const nations = Object.values(LOOK_WORDS).flatMap((l) => (l.field === "country" ? [l.value] : []));
  for (const [field, values] of Object.entries({ ...LOOKS, country: [...nations, ...phrases.flatMap((p) => closest(p, Object.values(COUNTRIES)))] })) push(out[field as LookField], [...new Set(values)].sort());
  // StashDB: the Tag a word is an alias of, Performers and Studios named like it.
  const asked: Phrase[] = phrases.slice(0, 20).map((key) => ({ key, text: key }));
  const answers = await reader.lookup(asked).catch(() => new Map());
  const maybe = { tags: new Set<string>(), performers: new Set<string>(), studios: new Set<string>() };
  for (const a of answers.values()) {
    if (a.tag && !a.tag.deleted) maybe.tags.add(a.tag.name);
    for (const p of a.performers.slice(0, 4)) if (!p.deleted) maybe.performers.add(p.name);
    for (const s of a.studios.slice(0, 4)) if (!s.deleted) maybe.studios.add(s.name);
  }
  const held = async (field: string, names: Set<string>) => {
    const yes: string[] = [];
    for (const name of [...names].slice(0, 12)) if (await reader.has(field, name).catch(() => false)) yes.push(name);
    return yes;
  };
  push(out.tags, await held("tags", maybe.tags));
  push(out.performers, await held("performers", maybe.performers));
  const studios: string[] = [];
  for (const name of [...maybe.studios].slice(0, 12)) {
    if ((await reader.has("studio", name).catch(() => false)) || (await reader.has("network", name).catch(() => false))) studios.push(name);
  }
  push(out.studios, studios);
  // Looks a Scene here has.
  const looks = LOOK_FIELDS.flatMap((field) => out[field].map((value) => ({ field, values: [value] })));
  const counted = await indexCounts(host, async () => []).then(({ any }) => any(looks.map((look) => [look])), () => null);
  if (counted) for (const field of LOOK_FIELDS) out[field] = out[field].filter((value) => looks.some((l, i) => l.field === field && l.values[0] === value && counted[i]! > 0));
  return out;
}

/**
 * The one name of `pool` a model meant by `value`: the name exactly, else the only name equal to
 * it once case, accents and punctuation are folded away ("red" for "Red", "Anal sex" for "Anal
 * Sex"). Null when none or several fold the same: a near miss is read, a guess never.
 */
export function resolveName(value: unknown, pool: readonly string[]): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v) return null;
  if (pool.includes(v)) return v;
  const key = fold(v);
  if (!key) return null;
  const same = pool.filter((name) => fold(name) === key);
  return same.length === 1 ? same[0]! : null;
}

/** Whether a candidate list is empty everywhere. */
export const noCandidates = (c: Candidates) => Object.values(c).every((l) => l.length === 0);

/**
 * Candidate lists cut until they fit `maxBytes` of JSON (Ether allows 32 KiB of message text and
 * 32 KiB of schema, and the lists go in both): the longest list loses its last half first, which
 * are its least likely names.
 */
export function fitCandidates(c: Candidates, maxBytes = 12_000): Candidates {
  const out = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, [...v]])) as unknown as Candidates;
  while (JSON.stringify(out).length > maxBytes) {
    const longest = (Object.keys(out) as (keyof Candidates)[]).reduce((a, b) => (out[b].length > out[a].length ? b : a));
    if (out[longest].length <= 1) break;
    out[longest] = out[longest].slice(0, Math.ceil(out[longest].length / 2));
  }
  return out;
}
