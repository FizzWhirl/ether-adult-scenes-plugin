// A ThePornDB Scene that is surely a StashDB one is not listed beside it (docs/scene-index/spec.md,
// "Filling it"). The index settles it from its own rows, whichever came first, and keeps no record of
// it: worked out anew from the rows there are, so a StashDB Scene deleted later gives its twin back.
// While StashDB's Scenes cannot be fetched (`IndexAsk.heldOnly`), one not held is not listed, so its twin is.
//
// **Surely the same** is `strictTwin`'s rule (`theporndb/gap-fill.ts`), by what a row has: the same
// day, title, Studio and a Performer in common, and exactly one StashDB Scene that is so. A key says all
// four at once (`twinKeys`, one a Performer), so two rows are the same when they share one. Names are
// folded as the pairing folds them, but with no alias of a Studio or Performer: a Scene credited
// otherwise on the two sources is listed twice.
//
// **One Available or with a Local file is listed all the same:** it can be played, and the task that
// Merges held Scenes into StashDB's settles it (`theporndb/merge.ts`).
//
// **Beside a Scene the plugin leaves out for a Performer's age** (`catalogue/adults-only.ts`), whose row stays for this,
// none of the other source is listed, StashDB's or ThePornDB's: one that shares a key with it is enough, held, Available or not.
// Only what a row says itself counts for the other, never what it is left out for through a twin of its own.

import { UNTITLED_SCENE } from "../catalogue/item.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { plain, withoutWebEnding } from "../matching/fold-name.ts";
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
 * bytes); none for a row that lacks one of the four, or a Local Scene's. `folded`: `plain`, of a Studio's or Performer's name.
 */
export function twinKeys({ id, title, released, fields }: Pick<IndexRow, "id" | "title" | "released" | "fields">, folded: (name: string) => string = plain): string[] {
  const [name, studio] = [title === UNTITLED_SCENE ? "" : plain(title), folded(withoutWebEnding(String(fields.studio ?? "")))];
  if (released === 0 || name === "" || studio === "" || sourceOfId(id) === "local") return [];
  const performers = ((fields.performers as (string | { name: string })[] | undefined) ?? []).map((p) => folded(typeof p === "string" ? p : p.name)).filter((p) => p !== "");
  if (performers.length === 0) return [];
  const scene = hashed(`${Math.floor(released / 86_400)}|${name}|${studio}|`);
  return [...new Set(performers)].map((p) => hexOf(hashed(p, scene)));
}
