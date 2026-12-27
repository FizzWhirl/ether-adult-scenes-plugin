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

/** Kanji, hiragana and katakana, with their marks for a repeat (々) and a long vowel (ー). */
const LETTER = "\\u3005-\\u3007\\u3041-\\u3096\\u309d-\\u309f\\u30a1-\\u30fa\\u30fc-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\u{20000}-\\u{323af}";
const UNSPACED = new RegExp(`[${LETTER}]`, "u");
/** Those, and letters in another width than their usual one (ＡＶ, ｱ). */
const TO_CUT = new RegExp(`[${LETTER}\\uff01-\\uff9f]`, "u");
const PIECES = new RegExp(`[${LETTER}]+|[^${LETTER}]+`, "gu");
const ACROSS = new RegExp(`([${LETTER}]) +(?=([${LETTER}]))`, "gu");
/** Pairs a search looks for, of a longer run: enough to tell one title from the others. */
const MOST_PAIRS = 12;

/** `wordsIn`'s letters, a text at a time: small, without their marks (が as か), and of the usual width. In Ether's engine a title so cut takes 0.14 ms, and `wordsIn`, letter by letter, 0.23. */
const folded = (text: string): string => text.normalize("NFKC").toLowerCase().normalize("NFD").replace(/\p{Mn}+/gu, "");
const wordsOf = (text: string): string[] => text.split(/[^\p{L}\p{Nd}]+/u).filter(Boolean);
const lettersOf = (run: string): string[] | string => (/[\ud800-\udfff]/.test(run) ? [...run] : run);

/** The words of a text as the index keeps them. */
export function indexedWords(given: string): string[] {
  if (!TO_CUT.test(given)) return wordsIn(given);
  const text = folded(given);
  const words = new Set<string>();
  for (const word of wordsOf(text)) {
    if (!UNSPACED.test(word)) words.add(word);
    else for (const piece of word.match(PIECES)!) {
      if (!UNSPACED.test(piece)) words.add(piece);
      else {
        const run = lettersOf(piece);
        const last = run.length - 1;
        for (let i = 0; i < last; i++) words.add(run[i]! + run[i + 1]!);
        words.add(run[last]!);
      }
    }
  }
  if (text.includes(" ")) for (const [, before, after] of text.matchAll(ACROSS)) words.add(before! + after!);
  return [...words];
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
