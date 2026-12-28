// Which of a JAVStash Performer's aliases is their name in Latin letters (docs/javstash/spec.md, "The language"). JAVStash has the Japanese name as
// the name and the Latin one among the aliases, in no order that tells, beside former names, other spellings and the name turned round.
//
// It goes by how names are built, never by whose they are:
//
// - **The kana in the name say how it is read,** so an alias with that reading is of this name, and not of a former one.
// - **The web addresses JAVStash lists for them have a name in Latin letters,** most with the surname first (`/actress/surname-given/`). The one most of them have is
//   taken. They come after the kana, as some are of a former name still: a page of one maker, an account opened long ago. An account's own name (`mio_s`) is in every
//   address of its account, so an alias written as a name goes before one that is not, and one with a word less than the name has no addresses counted.
// - **An alias that reads as another of the Japanese aliases** is that name's.
// - **A surname stands first in Japanese.** Of a name in both orders the one with the given name first is taken, where the kana tell which that is.
//   Where they do not, the shorter word is taken for the given name.
// - **The name most aliases are spellings of** goes before a former one, and of two spellings (`Yuuri`, `Yuri`) the shorter.
//
// A name all in kanji says nothing of its reading: where the addresses do not either, with former names beside it, the alias taken may be one of those.

import { fnv1a } from "../fnv.ts";

const JAPANESE = /[\u3005-\u3007\u3041-\u3096\u30a1-\u30fa\u30fc\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f]/u;
const KANJI = /[\u3005\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
const KANA = /[\u3041-\u3096\u30fc]+/gu;
const LATIN = /\p{Script=Latin}/u;
const OTHER_LETTER = /(?!\p{Script=Latin})\p{L}/u;

/** Written in Latin letters alone. */
export const isLatin = (name: string): boolean => LATIN.test(name) && !OTHER_LETTER.test(name);

/** Hiragana, a row of the table a line, and how each is written in `folded` letters. */
const MORAE: Record<string, string> = Object.fromEntries(
  [
    ["あいうえお", ""], ["かきくけこ", "k"], ["がぎぐげご", "g"], ["さしすせそ", "s"], ["ざじずぜぞ", "z"], ["たちつてと", "t"], ["だぢづでど", "d"], ["なにぬねの", "n"],
    ["はひふへほ", "h"], ["ばびぶべぼ", "b"], ["ぱぴぷぺぽ", "p"], ["まみむめも", "m"], ["らりるれろ", "r"], ["ぁぃぅぇぉ", ""],
  ].flatMap(([row, consonant]) => [...row!].map((kana, i) => [kana, consonant + "aiueo"[i]!])),
);
Object.assign(MORAE, { ぢ: "zi", づ: "zu", や: "ya", ゆ: "yu", よ: "yo", ゃ: "ya", ゅ: "yu", ょ: "yo", わ: "wa", ゎ: "wa", を: "o", ん: "n", ゔ: "bu", っ: "", ー: "" });

/** The ways one sound is written, made one: `shi` and `si`, `zu` and `du`, `l` and `r`, a long vowel and a short one. Of small letters, and what stands between them. */
const levelled = (letters: string): string =>
  letters
    .replace(/l/g, "r")
    .replace(/v/g, "b")
    .replace(/sh(?=[auo])/g, "sy")
    .replace(/ch(?=[auo])/g, "ty")
    .replace(/j(?=[auo])/g, "zy")
    .replace(/j/g, "z")
    .replace(/c(?!h)/g, "k")
    .replace(/yy/g, "y")
    .replace(/sh/g, "s")
    .replace(/ch/g, "t")
    .replace(/ts/g, "t")
    .replace(/dz|d(?=u)/g, "z")
    .replace(/f/g, "h")
    .replace(/m(?=[bp])/g, "n")
    .replace(/h(?![aiueoy])/g, "")
    .replace(/ou/g, "o")
    .replace(/(.)\1+/g, "$1");

const small = (text: string): string => text.normalize("NFD").toLowerCase();
const folded = (latin: string): string => levelled(small(latin).replace(/[^a-z]/g, ""));

/** The web addresses without their hosts, a line each: every part of the path and the query between slashes, its words put together as each is in `folded` letters, and then once more as they fold as one. */
function addressLines(urls: readonly string[]): string[] {
  const text = urls.map((url) => {
    const rest = url.trim().replace(/^\w+:\/\/[^/?#]*/, "").replace(/\s+/g, " ");
    try {
      return decodeURIComponent(rest);
    } catch {
      // Escapes of letters that are no UTF-8 (a Japanese site's own) are none of the name.
      return rest.replace(/%[\da-f]{2}/gi, " ");
    }
  });
  // All in one, for speed.
  const words = small(text.map((line) => line.replace(/\n/g, " ")).join("\n")).replace(/[/?&=#]+/g, "/").replace(/\p{M}+/gu, "").replace(/[^a-z/\n]+/g, " ");
  const joined = levelled(words).replace(/ /g, "");
  // Both, as nothing tells a join from a sound where an address has the words together: `itoumi` is Ito Umi, and `video-umi` has no `ou`.
  const asOne = levelled(joined).split("\n");
  return joined.split("\n").map((line, i) => `/${line}/${asOne[i]}/`);
}

/** How many of the addresses have the name, in either order; a name of one word only as a whole part, as it may stand in any other. */
function addressesWith(words: string[], lines: string[]): number {
  if (words.length === 0) return 0;
  const either = [words.join(""), [...words].reverse().join("")];
  const names = [...new Set([...either, ...either.map(levelled)])].map((name) => (words.length > 1 ? name : `/${name}/`));
  return lines.filter((line) => names.some((name) => line.includes(name))).length;
}

const hiragana = (text: string): string => text.normalize("NFKC").replace(/[\u30a1-\u30f6]/gu, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60));

const plain = (name: string): string => hiragana(name).replace(/[\s・]/gu, "");

/** How kana are read, in `folded` letters. A small ya, yu or yo takes the vowel's place before it: きょ is `kyo`. */
const reading = (kana: string): string => folded([...kana].reduce((read, k) => ("ゃゅょぁぃぅぇぉ".includes(k) ? read.replace(/[iueo]$/, "") : read) + (MORAE[k] ?? ""), ""));

/** The kana of a name, each run with where it stands. */
interface Run {
  read: string;
  first: boolean;
  last: boolean;
}

function runsOf(name: string): Run[] {
  const text = hiragana(name).replace(/[\s・･=＝]+/gu, " ").trim();
  return [...text.matchAll(KANA)].map(({ 0: run, index }) => ({ read: reading(run), first: index === 0, last: index + run.length === text.length })).filter((r) => r.read !== "");
}

/** How well the words read as the kana: 1 when each run is a word, or all of them together; less for a part of a word, as in 真由み. */
function fit(words: string[], runs: Run[]): number {
  if (runs.length === 0) return 0;
  const all = words.join("");
  const turned = [...words].reverse().join("");
  const one = ({ read, first, last }: Run): number => {
    if (first && last ? all === read || turned === read : words.includes(read)) return 1;
    return words.some((w) => (first && w.startsWith(read)) || (last && w.endsWith(read)) || (!first && !last && w.includes(read))) ? 0.5 : 0;
  };
  return runs.reduce((sum, run) => sum + one(run), 0) / runs.length;
}

/** 1 when the given name stands first, -1 when the surname does, 0 when the kana do not tell. */
function givenFirst(words: string[], runs: Run[]): number {
  const [first, ...others] = words;
  const last = others.at(-1);
  if (!first || !last) return 0;
  const starts = runs.find((r) => r.first)?.read;
  const ends = runs.find((r) => r.last)?.read;
  const surnameLast = (starts?.startsWith(last) || (starts && last.startsWith(starts)) ? 1 : 0) + (ends?.endsWith(first) || (ends && first.endsWith(ends)) ? 1 : 0);
  const surnameFirst = (starts?.startsWith(first) || (starts && first.startsWith(starts)) ? 1 : 0) + (ends?.endsWith(last) || (ends && last.endsWith(ends)) ? 1 : 0);
  return Math.sign(surnameLast - surnameFirst);
}

/** Written as a name is, and no handle: each word with a capital, and nothing in it but letters. */
const asName = (alias: string): boolean => alias.split(/\s+/).every((word) => /^\p{Lu}[\p{L}\p{M}'’.-]*$/u.test(word)) && !/\.\p{L}/u.test(alias);

/** Told once each: a Performer with many aliases is in many Scenes. */
const told = new Map<string, string>();

/** The name in Latin letters of one JAVStash lists by another; null when it is in those already, or there is none. `urls`: the web addresses it lists for them. */
export function latinNameOf(name: string, aliases: readonly string[], urls: readonly string[] = []): string | null {
  if (isLatin(name)) return null;
  const latin = [...new Set(aliases.map((a) => a.trim()))].filter(isLatin);
  if (latin.length < 2) return latin[0] ?? null;
  const key = [name, ...aliases, fnv1a(urls.join("\n"))].join("\n");
  let best = told.get(key);
  if (best === undefined) {
    best = bestOf(name, aliases, latin, urls);
    if (told.size >= 2_000) told.clear();
    told.set(key, best);
  }
  return best;
}

function bestOf(name: string, aliases: readonly string[], latin: string[], urls: readonly string[]): string {
  const addresses = addressLines(urls);
  const runs = runsOf(name);
  // One that begins as the name does may be the name written otherwise, and one all in kana how a name in kanji is read: neither speaks for another.
  const others = aliases.filter((a) => JAPANESE.test(a) && plain(a).slice(0, 2) !== plain(name).slice(0, 2) && (runs.length > 0 || KANJI.test(a))).map(runsOf);
  const read = new Map(latin.map((alias) => [alias, alias.split(/\s+/).map(folded).filter(Boolean)]));
  /** In how many of the aliases a word is. */
  const times = (word: string) => [...read.values()].filter((words) => words.includes(word)).length;
  // One or two letters are a stage name of one word; more, in kanji, a surname and a given name.
  const letters = [...name].filter((c) => JAPANESE.test(c)).length;
  const wordsMeant = /[\s・]/u.test(name.trim()) || letters > 2 ? 2 : 1;
  const ranked = latin.map((alias) => {
    const words = read.get(alias)!;
    const own = fit(words, runs);
    return {
      alias,
      by: [own, asName(alias) ? 1 : 0, words.length < wordsMeant ? 0 : addressesWith(words, addresses), own < 1 && others.some((o) => fit(words, o) === 1) ? 0 : 1, -Math.abs(words.length - wordsMeant), words.reduce((sum, w) => sum + times(w), 0) / words.length, givenFirst(words, runs), runs.length > 0 ? 0 : words.at(-1)!.length - words[0]!.length, -alias.length],
    };
  });
  ranked.sort((a, b) => {
    const at = a.by.findIndex((x, i) => x !== b.by[i]);
    return at < 0 ? (a.alias < b.alias ? -1 : 1) : b.by[at]! - a.by[at]!;
  });
  return ranked[0]!.alias;
}
