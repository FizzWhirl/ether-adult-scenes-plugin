// A term: a field and one value of it, as a number of 53 bits (50 bits of hash for a field whose
// values are listed, 52 for the others). Two values of one number could not be told apart: among
// 300,000 Performers that two are is one chance in 25,000.

import { BARRED_TAG_WRITINGS } from "../catalogue/adults-only.ts";
import { MIN_AGE } from "../catalogue/ages.ts";
import { GENDERS, LENGTH_MINUTES_FIELD } from "../catalogue/item.ts";
import { ALL_AGE_FIELDS, AS_ITS_ITEM, BORN_AFTER, DEBUTS, LISTED_FIELDS, LOOKS, NO_GENDER, UNDER_AGE, type ListedField } from "./row.ts";
import { HELD, MARKS, PLAYABLE } from "./marks.ts";

export type Term = number;
/** The upper 32 bits of a term's number, which a part's list of terms is searched by. */
export const HIGH = 2 ** 21;

/** Hashes of a field's name, which its values' go on from. */
const begun = new Map<string, [a: number, b: number, span: number, shift: number]>();
function begin(field: string): [number, number, number, number] {
  let a = 0x811c9dc5;
  let b = 0x9e3779b1;
  for (let i = 0; i < field.length; i++) {
    const c = field.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  const listed = LISTED_FIELDS.indexOf(field as ListedField);
  return [Math.imul(a ^ 0xffff, 16777619), Math.imul(b ^ 0xffff, 0x5bd1e995), listed < 0 ? 0x80000000 : listed * 0x20000000, listed < 0 ? 1 : 3];
}

/** FNV and a second stream over the same letters, each mixed at the end. */
export function termOf(field: string, value: string): Term {
  let start = begun.get(field);
  if (!start) begun.set(field, (start = begin(field)));
  let [a, b] = start;
  // A turn is dear in Ether's engine, and finding `Math.imul` a fifth of it.
  const { imul } = Math;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    a = imul(a ^ c, 16777619);
    b = imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  a = Math.imul(a ^ (a >>> 16) ^ b, 0x85ebca6b);
  b = Math.imul(b ^ (b >>> 13) ^ a, 0xc2b2ae35);
  const high = (a ^ (a >>> 13)) >>> 0;
  return (start[2] + (high >>> start[3])) * HIGH + ((b ^ (b >>> 16)) >>> 11);
}
/** The terms of a field whose values can be listed are together, before all others, so `values` can go through them alone: 2^50 for each field. */
export const LISTED_SPAN = 2 ** 50;

/** Whether a term is a Studio's. */
export const isStudio = (term: Term): boolean => Math.floor(term / LISTED_SPAN) === LISTED_FIELDS.indexOf("studio");

/** The item's number fields, of the kind's `int` and `date` ones (`manifest.json`), and the index's own. */
export const DATES: ReadonlySet<string> = new Set(["production"]);
export const NUMBERS: ReadonlySet<string> = new Set([
  "duration", LENGTH_MINUTES_FIELD, "production", "performerCount", "tagCount",
  ...Object.values(ALL_AGE_FIELDS).flatMap(({ youngest, oldest }) => [youngest, oldest]),
]);
/** Its text fields, and the index's own. A field in neither set holds nothing: Ether drops its value as an item is written. */
export const TEXTS: ReadonlySet<string> = new Set([
  "studio", "tags", ...MARKS, "genders", "network", "stashId", "ages", "hair", "eyes", "ethnicity", "country", "breasts", DEBUTS,
  "performerIds", "unknownAgeGenders", "sceneType", BORN_AFTER, UNDER_AGE,
]);
/**
 * Asked in a list's query alone, no field of a row: the JAVStash Scenes with every word of a name among what a search finds them by
 * (`IndexRow.also`). JAVStash names a Performer in Japanese, with the name the other sources have an alias.
 */
export const ALSO_NAMED = "alsoNamed";
export const PEOPLE: ReadonlySet<string> = new Set(["performers", "featured"]);

/** A Performer's gender StashDB does not name: shown only when every Performer is. */
const OTHER = "OTHER";
export const LOOK_GENDERS: readonly string[] = [...Object.keys(GENDERS), NO_GENDER, OTHER, AS_ITS_ITEM];
export const genderKept = (gender: string): string => (LOOK_GENDERS.includes(gender) ? gender : OTHER);

const BY_GENDER: ReadonlySet<string> = new Set([...LOOKS, DEBUTS]);
export const saysByGender = (field: string): boolean => BY_GENDER.has(field);
/** A field as it is kept for the Performers of one gender. */
export const forGender = (field: string, gender: string): string => `${field}@${gender}`;

/** Ether finds a person by name whatever its case and spacing. */
export const personKept = (name: string): string => (name.toLowerCase().match(/\S+/g) ?? []).join(" ");

/** The term of a row that has any value of a field. */
export const anyOf = (field: string): Term => termOf("any", field);
/** The rows whose `stashId` is not their own id: none, of what the plugin writes. */
export const OWN_STASH_ID_NOT = termOf("odd", "stashId");
/** The same of a row by its Tags, which one written before they left a Scene out says no other way. They lie together among a part's terms, so its rows of them are a few reads. */
export const BARRED_TAG_TERMS: readonly Term[] = BARRED_TAG_WRITINGS.map((name) => termOf("tags", name));
/** What says of a row that a Performer in it is under 18, besides the youngest ages of `ALL_AGE_FIELDS`: a birth after the Scene, its source's answer, and the ages of the genders that have no such field. A barred Tag is among its source's answer. */
export const UNDER_AGE_TERMS: readonly Term[] = [
  anyOf(BORN_AFTER),
  termOf(UNDER_AGE, "yes"),
  ...[OTHER, AS_ITS_ITEM].flatMap((gender) => Array.from({ length: MIN_AGE }, (_, age) => termOf(forGender("ages", gender), String(age)))),
];
/** Marks no item has, of a row not listed for another of its title (`twins.ts`): for a StashDB row. */
export const TWIN = termOf("twin", "yes");
/** For a JAVStash row. */
export const TWIN_JAVSTASH = termOf("twin", "javstash");
/** For a row held in Ether, of whichever source. */
export const TWIN_HELD = termOf("twin", "held");
/** For a row of its product code: what this one is found by counts for that one (`carried.ts`). */
export const TWIN_BY_CODE = termOf("twin", "code");
/** Of every row of a title that product codes tell, the one listed too: what a list asks besides is asked of such a title's rows together (`chosen.ts`). */
export const TWIN_CODED = termOf("twin", "coded");
/** Of a row that is out of every list for another row of its title, which has a Performer under 18 (`titles.ts`); none for one that has such a Performer itself. Not one of those `chosen.ts` or an id brings a row back from. */
export const TWIN_UNDER_AGE = termOf("twin", "underAge");
/** For a JAVStash row whose title another row of it has in English, and for that other (`shown-titles.ts`). */
export const TWIN_ENGLISH = termOf("twin", "english");
export const GIVES_ENGLISH = termOf("twin", "gives english");
export const TWIN_TERMS: readonly Term[] = [TWIN, TWIN_JAVSTASH, TWIN_HELD, TWIN_BY_CODE, TWIN_CODED, TWIN_UNDER_AGE, TWIN_ENGLISH, GIVES_ENGLISH];
/** Marks as terms (`marks.ts`). */
const termsOf = (marks: Readonly<Record<string, string>>): Term[] => Object.entries(marks).map(([field, value]) => termOf(field, value));
export const HELD_TERM = termsOf(HELD)[0]!;
export const PLAYABLE_TERMS: readonly Term[] = termsOf(PLAYABLE);
