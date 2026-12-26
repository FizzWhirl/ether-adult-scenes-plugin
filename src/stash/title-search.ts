// A Scene's title typed into StashFlow's search box finds that Scene (live miss, 2026-11-22).
//
// The search box is read for names (`understand.ts`), and what it names is ANDed with the words
// left over. A title is a sentence, and its words collide with names: "Play Nice or Watch Him Fuck
// Her" read "watch" and "fuck" as Tags, and "Hotel Vixen Late Checkout" read Hotel as a Tag (which
// its Scene lacks) and Vixen as its Studio, so neither title found its Scene. So a search that may be
// a title (`mayBeTitle`) has the Scenes whose title it is (`isTitleOf`) first, before the reading's own
// list (`questionOf`, `index-list.ts`).

import { fold, isQuietWord } from "./understand.ts";

/** Words a search needs, at least, to be taken for a title. */
export const TITLE_WORDS = 3;
/** Scenes put first as the search's title, at most. */
export const MAX_TITLE_FIRST = 25;

/** Which list answered a search: the reading, the words as typed, or a title with the reading after it. */
export type AnsweredBy = "read" | "typed" | "title";

const words = (s: string) => fold(s).split(" ").filter(Boolean);

/**
 * Whether a search is this title, or nearly: at least `TITLE_WORDS` words, found in the title in
 * a row ("Hotel Vixen Late Checkout" in "Hotel Vixen: Late Checkout"), or in order and most of
 * the title's words. Case, accents and punctuation do not count.
 */
export function isTitleOf(q: string, title: string): boolean {
  const qw = words(q);
  const tw = words(title);
  if (qw.length < TITLE_WORDS || tw.length === 0) return false;
  for (let i = 0; i + qw.length <= tw.length; i++) if (qw.every((w, k) => tw[i + k] === w)) return true;
  let at = 0;
  for (const w of qw) {
    at = tw.indexOf(w, at);
    if (at < 0) return false;
    at++;
  }
  return qw.length / tw.length >= 0.6;
}

/**
 * Whether a search may be a title: enough words, and a stop word, or words the rules left unless
 * the reading says it is no title (`ScenePlan.notTitle`: looks, Tags, ages or years and one word,
 * "blonde milff kitchen").
 */
export function mayBeTitle(typed: string, leftText: boolean, notTitle = false): boolean {
  const all = typed.split(/\s+/).filter(Boolean);
  if (all.length < TITLE_WORDS) return false;
  if (all.some((w) => isQuietWord(fold(w)))) return true;
  return leftText && !notTitle;
}
