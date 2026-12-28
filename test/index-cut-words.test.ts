// How a text becomes the words the Scene index keeps (`src/index/cut-words.ts`), and a title its sort key: each quick way
// against the rule read plainly, letter by letter over every one there is.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cutWords, indexedWords } from "../src/index/cut-words.ts";
import { pairText } from "../src/index/pairs.ts";
import { sortTitle } from "../src/index/sort-title.ts";
import { chance } from "../src/testing/index-cases.ts";
import { titleSortKey } from "../src/testing/title-sort.ts";

const UNSPACED = /[\u3005-\u3007\u3041-\u3096\u309d-\u309f\u30a1-\u30fa\u30fc-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{323af}]/u;

/** The rule: small letters without marks; runs of letters and digits; of Japanese ones each two neighbours, spaces between them or not, and the last of a run alone. 〇, a sign and no letter, has a neighbour across a space alone. */
function wordsByRule(text: string): Set<string> {
  const letters = [...text.normalize("NFKC").toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "")];
  const words = new Set<string>();
  let run = "";
  const isUnspaced = (letter = "") => /\p{L}/u.test(letter) && UNSPACED.test(letter);
  letters.forEach((letter, i) => {
    if (isUnspaced(letter)) words.add(isUnspaced(letters[i + 1]) ? letter + letters[i + 1]! : letter);
    if (UNSPACED.test(letter) && letters[i + 1] === " ") {
      const next = letters.slice(i + 1).find((l) => l !== " ") ?? "";
      if (UNSPACED.test(next)) words.add(letter + next);
    }
    const spaced = !UNSPACED.test(letter) && /[\p{L}\p{Nd}]/u.test(letter);
    if (spaced) run += letter;
    if (run !== "" && (!spaced || i === letters.length - 1)) {
      words.add(run);
      run = "";
    }
  });
  return words;
}
const sorted = (words: Iterable<string>): string[] => [...words].sort();
const EVERY_UNIT = Array.from({ length: 65_536 }, (_, i) => i).filter((i) => i < 0xd800 || i > 0xdfff).map((i) => String.fromCharCode(i));

describe("the words of a Japanese text", () => {
  it("are those the rule says, whatever letter stands among them", () => {
    for (const letter of EVERY_UNIT) for (const text of [`日${letter}本`, `${letter} の a${letter}b`]) assert.deepEqual(sorted(indexedWords(text)), sorted(wordsByRule(text)), JSON.stringify(text));
  });

  it("are those the rule says of any mixture, its pairs as numbers and each other word once", () => {
    const c = chance(336);
    const bits = ["日", "本", "の夜", "〇", "ガ", "カ\u3099", "ﾊﾟ", "ー", "々", "𠮷", "Red", "É", "Σ", "ΟΔΟΣ", "ＡＢ", "１２", "12", " ", "  ", "\u3000", "・", "、", "!", "ß", "İ", "ﬁ", "㍿", "\u200b", "e\u0301", "가", "𝐀"];
    for (let i = 0; i < 20_000; i++) {
      const text = `${Array.from({ length: 1 + c.under(8) }, () => c.one(bits)).join("")}春`;
      const { pairs, words } = cutWords(text);
      assert.deepEqual(sorted(new Set([...pairs.map(pairText), ...words])), sorted(wordsByRule(text)), JSON.stringify(text));
      assert.equal(new Set(words).size, words.length, text);
      const texts = new Set(pairs.map(pairText));
      assert.ok(!words.some((w) => texts.has(w)), `${text}: a word is a pair or not, never both`);
    }
  });
});

describe("a title's sort key", () => {
  it("is Ether's, whatever letter is in it", () => {
    for (const letter of EVERY_UNIT) for (const title of [`日${letter}本 2`, `${letter}a${letter}`]) assert.equal(sortTitle(title), titleSortKey(title), JSON.stringify(title));
  });
});
