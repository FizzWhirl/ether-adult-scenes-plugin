// The words the Scene index keeps of a text, and what a word of a search is looked for as. Of text in letters that have
// spaces between words, Ether's own (`wordsIn`, `soughtWords`).
//
// **Japanese and Chinese are written without spaces,** so a whole title may be one run of letters, and Ether's search
// finds none of its words but the first. Such a run is kept as each two letters that stand together, and its
// last alone, and a search for some of its letters is for the pairs in those: 海辺の has 海辺 and 辺の. So any
// part of a run is found, by the words the index has anyway, and it takes less room than the run itself would.
//
// - **What it says too much:** a title with all the pairs, apart, is found as well. Few searches are so long that it shows.
// - **A space between two such letters** is one people write or leave out (a Performer's names): the pair across it is kept too.
// - **Latin letters and digits in such a run** are a word of their own, as is one in wide letters (ＡＶ), which count as plain ones.
// - **A run kept whole,** in a part of the index an earlier build wrote, is still found by its beginning.
//
// Other text costs a look for such letters.

import { wordsIn, type SoughtWord } from "../browse/browse-match.ts";
import { pairOf, pairText } from "./pairs.ts";

/** Kanji, hiragana and katakana, with their marks for a repeat (々) and a long vowel (ー). */
const LETTER = "\\u3005-\\u3007\\u3041-\\u3096\\u309d-\\u309f\\u30a1-\\u30fa\\u30fc-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\u{20000}-\\u{323af}";
const UNSPACED = new RegExp(`[${LETTER}]`, "u");
/** Those, and letters in another width than their usual one (ＡＶ, ｱ). */
const TO_CUT = new RegExp(`[${LETTER}\\uff01-\\uff9f]`, "u");
const PIECES = new RegExp(`[${LETTER}]+|[^${LETTER}]+`, "gu");
const ACROSS = new RegExp(`([${LETTER}]) +(?=([${LETTER}]))`, "gu");
/** Pairs a search looks for, of a longer run: enough to tell one title from the others. */
const MOST_PAIRS = 12;

/** `wordsIn`'s letters, a text at a time: small, without their marks (が as か), and of the usual width. */
export const folded = (text: string): string => text.normalize("NFKC").toLowerCase().normalize("NFD").replace(/\p{Mn}+/gu, "");
// Never `split` or `matchAll`: each call of either makes its regular expression anew, 0.4 ms in Ether's engine for one that asks what a letter is.
const wordsOf = (text: string): string[] => text.match(/[\p{L}\p{Nd}]+/gu) ?? [];
const lettersOf = (run: string): string[] | string => (/[\ud800-\udfff]/.test(run) ? [...run] : run);

/**
 * The words of a text as the index keeps them. A pair is one number (`pairOf`): most of a Japanese title is pairs, some 90 a Scene with its
 * names, and numbers are put in order natively.
 */
export interface CutWords {
  /** One may be there twice. */
  pairs: number[];
  /** The rest, each once. */
  words: string[];
}

/** What a letter is to a text that is cut, by its UTF-16 unit: 0 when not looked at yet. */
const [SEPARATOR, SPACE, SPACED, UNSPACED_LETTER, BY_TEXT] = [1, 2, 3, 4, 5] as const;
const KINDS = new Uint8Array(65_536);
/** The letter as it is kept. */
const KEPT = new Uint16Array(65_536);
/** Looks a letter up by the same rules as a whole text; `BY_TEXT` for one that may be another beside its neighbours, or is more than one. */
function kindOf(unit: number): number {
  const letter = String.fromCharCode(unit);
  const own = folded(letter);
  let kind: number = BY_TEXT;
  if (!/[\p{M}\p{Cs}Σ]/u.test(letter) && own !== "") {
    if (own === " ") kind = SPACE;
    // 〇 is among `LETTER` and no letter to Unicode: one half of a pair only across a space, which is left to the text.
    else if (!/[\p{L}\p{Nd} ]/u.test(own)) kind = UNSPACED.test(own) ? BY_TEXT : SEPARATOR;
    else if (own.length === 1) kind = UNSPACED.test(own) ? UNSPACED_LETTER : SPACED;
  }
  KEPT[unit] = own.charCodeAt(0);
  return (KINDS[unit] = kind);
}

/** A text with letters to cut. One loop over it, letter by letter: nearly all have none but letters that are the same whatever stands beside them. */
function cutByLetter(text: string): CutWords | null {
  const pairs: number[] = [];
  const words: string[] = [];
  const add = (word: string): void => {
    if (!words.includes(word)) words.push(word);
  };
  const [kinds, kept] = [KINDS, KEPT];
  /** The unspaced letter before, 0 for none, and whether spaces alone stand between. */
  let last = 0;
  let apart = false;
  let run = "";
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    const kind = kinds[unit] || kindOf(unit);
    if (kind === UNSPACED_LETTER) {
      const letter = kept[unit]!;
      if (last > 0) pairs.push(last * 65_536 + letter);
      else if (run !== "") {
        add(run);
        run = "";
      }
      last = letter;
      apart = false;
      continue;
    }
    if (kind === BY_TEXT) return null;
    if (last > 0 && !apart) add(String.fromCharCode(last));
    if (kind === SPACED) {
      run += String.fromCharCode(kept[unit]!);
      last = 0;
      continue;
    }
    if (run !== "") {
      add(run);
      run = "";
    }
    if (kind === SPACE) apart = true;
    else last = 0;
  }
  if (run !== "") add(run);
  else if (last > 0 && !apart) add(String.fromCharCode(last));
  return { pairs, words };
}

/** The same of any text. */
function cutByText(given: string): CutWords {
  const text = folded(given);
  const pairs: number[] = [];
  const words = new Set<string>();
  const add = (first: string, second: string): void => void (first.length + second.length === 2 ? pairs.push(pairOf(first.charCodeAt(0), second.charCodeAt(0))) : words.add(first + second));
  for (const word of wordsOf(text)) {
    if (!UNSPACED.test(word)) words.add(word);
    else for (const piece of word.match(PIECES)!) {
      if (!UNSPACED.test(piece)) words.add(piece);
      else {
        const run = lettersOf(piece);
        const last = run.length - 1;
        for (let i = 0; i < last; i++) add(run[i]!, run[i + 1]!);
        words.add(run[last]!);
      }
    }
  }
  if (text.includes(" ")) {
    ACROSS.lastIndex = 0;
    for (let found = ACROSS.exec(text); found; found = ACROSS.exec(text)) add(found[1]!, found[2]!);
  }
  return { pairs, words: [...words] };
}

export function cutWords(given: string): CutWords {
  if (!TO_CUT.test(given)) return { pairs: [], words: wordsIn(given) };
  return cutByLetter(given) ?? cutByText(given);
}
/** The same, each as its text. */
export function indexedWords(given: string): string[] {
  const { pairs, words } = cutWords(given);
  return pairs.length === 0 ? words : [...new Set(pairs)].map(pairText).concat(words);
}

/**
 * How many words a text has to a reader, for the order of a search with no sort (fewest first): a run counts once, by its last letter,
 * as one kept whole does.
 */
export function countWords(words: Iterable<string>): number {
  let count = 0;
  for (const word of words) if (word.charCodeAt(0) < 0x3005 || [...word].length !== 2 || !UNSPACED.test(word)) count++;
  return count;
}

/** The words of the index that together are a word of a search in such letters; null for any other, which is looked for as it is. */
export function piecesOf({ word, starts }: SoughtWord): SoughtWord[] | null {
  if (!TO_CUT.test(word)) return null;
  const pieces = wordsOf(folded(word)).flatMap((w) => w.match(PIECES)!);
  return pieces.flatMap((piece, i): SoughtWord[] => {
    if (!UNSPACED.test(piece)) return [{ word: piece, starts: starts && i === pieces.length - 1 && piece.length >= 3 }];
    const run = [...piece];
    // One letter begins a pair, or is the last of its run.
    if (run.length === 1) return [{ word: piece, starts: true }];
    const pairs = run.length - 1;
    const step = Math.max(1, (pairs - 1) / (MOST_PAIRS - 1));
    return Array.from({ length: Math.min(pairs, MOST_PAIRS) }, (_, k) => Math.round(k * step)).map((at) => ({ word: run[at]! + run[at + 1]!, starts: false }));
  });
}

/** A product code typed without its hyphen: its letters, and its number. */
export function codeOf({ word, starts }: SoughtWord): SoughtWord[] | null {
  const [, letters, number] = /^([a-z0-9]*[a-z])(\d{2,})$/.exec(word) ?? [];
  return letters && number ? [{ word: letters, starts: false }, { word: number, starts: starts && number.length >= 3 }] : null;
}
