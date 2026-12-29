// Which rows are one title, so that a list has it once (docs/scene-index/spec.md, "Filling it"; docs/javstash/spec.md, "One title,
// once"). The index settles it from its own rows, whichever came first, and keeps no record of it: worked out anew from the
// rows there are (`titles.ts`), so a Scene deleted later gives its twin back. Of a title's rows JAVStash's is listed, else StashDB's, else ThePornDB's.
// While a source's Scenes cannot be fetched (`IndexAsk.heldOnly`), one not held is not listed, so its twin is.
//
// **ThePornDB's and StashDB's, by what they say** (`twinKeys`): `strictTwin`'s rule (`theporndb/gap-fill.ts`), by what a row has: the same
// day, title, Studio and a Performer in common, and exactly one StashDB Scene that is so. A key says all
// four at once, one a Performer, so two rows are the same when they share one. Names are
// folded as the pairing folds them, but with no alias of a Studio or Performer: a Scene credited
// otherwise on the two sources is listed twice.
//
// **A JAV title's, by its product code** (`codeKey`): the codes read the same (`pairingCode`) and the dates are at most `DAYS_APART` apart. JAVStash's title is
// in Japanese and its Studio and Performers are spelled its own way, so nothing else is asked. A code two rows of one source share within those dates pairs
// nothing, nor does one of three rows of which two are further apart. JAVStash holds JAV alone, so a row that pairs with one is JAV; no list says which Studios are.
//
// **One Available or with a Local file is listed all the same:** it can be played. The task that
// Merges held Scenes into StashDB's settles ThePornDB's (`theporndb/merge.ts`); nothing is Merged with JAVStash's (ADR-0012).
//
// **Beside one the plugin leaves out for a Performer's age or a Tag** (`catalogue/adults-only.ts`), whose row stays for this, no row of the title is listed, held,
// Available or not. Here any row that shares a key with it is of its title, also where several do and it cannot be told which of them are one.
// Only what a row says itself counts for the others, never what it is left out for through them.
// But not between two rows of one source with one product code and different Studios: a western Studio numbers its Scenes itself (`EP-10`), so those are two titles.
// Two of JAVStash's are one all the same: its codes are one title's each, whichever label each row names.
// A ThePornDB Scene Merged into StashDB's has the keys of StashDB's row, not its own (`TitleKeys`).
//
// **A Local Scene** is of no title here. One whose file is named by a code that JAVStash has for a title so left out is in no list either
// (`IndexState.localLeftOut`): JAVStash's codes are one title's each, whatever the file's length.

import { UNTITLED_SCENE } from "../catalogue/item.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { isLatin } from "../javstash/latin-name.ts";
import { plain, withoutWebEnding } from "../matching/fold-name.ts";
import { pairingCode } from "../matching/product-code.ts";
import type { IndexRow } from "./row.ts";

/** Two FNV-1a hashes of a text, 32 bits each, going on from those of the text before it. */
function hashed(text: string, [a, b]: [number, number] = [0x811c9dc5, 0x9e3779b9]): [number, number] {
  const { imul } = Math;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = imul(a ^ c, 0x01000193);
    b = imul(b ^ c, 0x01000193) + 0x5bd1e995;
  }
  return [a, b];
}
const hexOf = (hash: [number, number]): string => hash.map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");

/**
 * A row's keys: each of its Performers' names with its day, title and Studio, as 16 hex digits (8
 * bytes); none for a row that lacks one of the four, a Local Scene's, or a JAVStash one's, whose titles are told apart by product code (docs/javstash/spec.md, "One title, once"). `folded`: `plain`, of a Studio's or Performer's name.
 */
export function twinKeys({ id, title, released, fields }: Pick<IndexRow, "id" | "title" | "released" | "fields">, folded: (name: string) => string = plain): string[] {
  if (released === 0 || ["local", "javstash"].includes(sourceOfId(id))) return [];
  const [name, studio] = [title === UNTITLED_SCENE ? "" : plain(title), folded(withoutWebEnding(String(fields.studio ?? "")))];
  if (name === "" || studio === "") return [];
  const performers = ((fields.performers as (string | { name: string })[] | undefined) ?? []).map((p) => folded(typeof p === "string" ? p : p.name)).filter((p) => p !== "");
  if (performers.length === 0) return [];
  const scene = hashed(`${Math.floor(released / 86_400)}|${name}|${studio}|`);
  return [...new Set(performers)].map((p) => hexOf(hashed(p, scene)));
}

/** Two months: of 229 titles StashDB and JAVStash both have, 228 are dated no further apart (docs/research/javstash.md, section 8). */
export const DAYS_APART = 62;

/** 32 bits of a row's product code; null for one with no code that can be read or no date, and for a Local Scene. Of 1,500,000 codes a few hundred pairs differ and have one key, and next to none of those are of two sources and near in date. */
export function codeKey({ id, code, released }: Pick<IndexRow, "id" | "code" | "released">): number | null {
  const read = released === 0 || sourceOfId(id) === "local" ? null : pairingCode(code);
  return read === null ? null : keyOfCode(read);
}
/** The same of a code as `pairingCode` reads it. */
export function keyOfCode(read: string): number {
  // Codes differ in their last letters, which FNV alone leaves in the low bits, and the two hashes much alike: a part looks for a key by its high ones,
  // and two codes of a maker's with one key would be taken for one title.
  const [a, b] = hashed(read);
  let mixed = Math.imul(a ^ (a >>> 16), 0x85ebca6b) ^ b;
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

/**
 * Whether a title is one to show for JAVStash's Japanese one, by its key (`sortTitle`): in Latin letters, and more than a product code, which is what a
 * record without a title has for one. Romanised Japanese is taken too: letters alone do not tell it from English.
 */
export const isEnglish = (key: string): boolean => isLatin(key) && key !== UNTITLED_SCENE.toLowerCase() && (/\s/.test(key) || pairingCode(key.replace(/\d+/g, (run) => run.replace(/^0+(?=\d{3})/, ""))) === null);
