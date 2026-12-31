// Scenes as a new part of the Scene index: each as its terms, numbers and words (`Draft`), then all
// of them in the part's order.

import { countWords, cutWords, type CutWords } from "./cut-words.ts";
import { digitsOf, idKey, ODD, shapeOf, type Shape } from "./ids.ts";
import { sortedBy, sortedById } from "./in-order.ts";
import { bySide, type CodeSide, type KeySide, type PartContent, type TwinRows, type TwinSide, type WordRows } from "./part-format.ts";
import { pairText } from "./pairs.ts";
import { inOrder } from "./part-lists.ts";
import { MARKS } from "./marks.ts";
import { ALL_AGE_FIELDS, AS_ITS_ITEM, DEBUTS, LISTED_FIELDS, LOOKS, rowOf, type IndexRow, type ListedField } from "./row.ts";
import type { IndexSource, SceneToIndex } from "./scene-index.ts";
import { sortTitle } from "./sort-title.ts";
import { MIN_AGE } from "../catalogue/ages.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { RowScene } from "../stashdb/client.ts";
import { codeKey, keyOfCode, twinKeys } from "./twins.ts";
import { PutValues, valueText } from "./put-values.ts";
import { forGender, genderKept, HIGH, LISTED_SPAN, NUMBERS, OWN_STASH_ID_NOT, termOf, TEXTS, UNDER_AGE_TERMS, type Term } from "./terms.ts";

export interface Draft {
  id: string;
  released: number;
  title: string;
  /** `inTitle`, and those only `elsewhere`, but for the pairs of Japanese letters (`CutWords`): of these all there are, those of its Tags too, to be told apart by `contentOf`. */
  words: { inTitle: string[]; elsewhere: string[]; pairs: { inTitle: number[]; ofTags: number[][]; elsewhere: number[][] }; count: number };
  terms: Term[];
  /** In order. */
  marks: Term[];
  numbers: Map<string, number>;
  /** `twinKeys`, as a part takes them. */
  twins: number[];
  /** `codeKey`, as a part takes it: none or one, but for a Local Scene's file. */
  codes: number[];
  /** Values of the listed fields by their terms: those of all the Scenes put with it, and of others. */
  names: ReadonlyMap<Term, [ListedField, string]>;
  /** It has a Performer under 18 (`Part.underAge`). */
  underAge: boolean;
  /** The same for the same Scene, its marks apart. */
  sign: number;
}

/** What a field holds, but for the marks, which are kept apart. */
const KINDS: ReadonlyMap<string, "number" | "text" | "id"> = new Map([
  ...[...NUMBERS].map((field) => [field, "number"] as const),
  ...[...TEXTS].filter((field) => !MARKS.includes(field)).map((field) => [field, field === "stashId" ? "id" : "text"] as const),
]);
export function markTerms(fields: Record<string, unknown>, values = new PutValues()): Term[] {
  const out = new Set<Term>();
  for (const key of MARKS) if (fields[key] !== undefined) values.into(out, key, fields[key]);
  return [...out].sort((a, b) => a - b);
}

/** Of Scenes as their source gives them, all but the marks: one is asked of again and again on its way in, and a letter of text is dear in Ether's engine. */
const drafted = new WeakMap<RowScene, Omit<Draft, "marks">>();

/** `known`: what is worked out already, of the Scenes put with it and before it. */
export function draftOf(given: SceneToIndex, known = new PutValues()): Draft {
  // Those a caller gives beside a Scene are its marks and nothing else.
  const marks = markTerms(("level" in given || "scene" in given ? given.fields : undefined) ?? {}, known);
  if (!("scene" in given) || given.titleKeys) return { ...contentOfRow(given, known), marks };
  let own = drafted.get(given.scene);
  if (!own) drafted.set(given.scene, (own = contentOfRow(given, known)));
  return { ...own, marks };
}

function contentOfRow(given: SceneToIndex, known: PutValues): Omit<Draft, "marks"> {
  const as = "titleKeys" in given ? given.titleKeys : undefined;
  const row = as ? { ...rowOf(given), released: as.released } : rowOf(given);
  const { fields } = row;
  const terms = new Set<Term>();
  const numbers = new Map<string, number>([["added", row.added], ["index", row.length]]);
  if (row.year) numbers.set("year", row.year);
  for (const field in fields) {
    const value = fields[field];
    if (value === undefined || value === null) continue;
    const kind = KINDS.get(field);
    if (kind === "number") {
      const n = Number(value);
      if (Number.isFinite(n)) numbers.set(field, n);
    } else if (kind === "id") {
      // Every Scene the plugin writes has its own id there, which its id finds.
      terms.add(known.any(field));
      if (value !== row.id) terms.add(OWN_STASH_ID_NOT).add(termOf(field, String(value)));
    } else if (kind === "text") known.into(terms, field, value);
  }
  for (const [given, { values, debut }] of row.looks) {
    const gender = genderKept(given);
    for (const key of LOOKS) if (values[key]) known.into(terms, forGender(key, gender), values[key], key === "featured");
    if (debut) terms.add(known.of(forGender(DEBUTS, gender), "yes"));
    // Of a Scene the Featured Performers of all genders are its Performers; an item may say otherwise.
    if (given === AS_ITS_ITEM && fields.performers) known.into(terms, "performers", fields.performers, true);
  }
  if (row.saysDebuts) terms.add(known.any(DEBUTS));
  // The words of `searchedWords`, name by name, as the index keeps them.
  const { words: inTitle, pairs } = cutWords(row.title);
  const allPairs: Draft["words"]["pairs"] = { inTitle: pairs, ofTags: [], elsewhere: [] };
  const had = new Set(inTitle);
  const tags = listOf(fields.tags);
  for (let i = 0; i < tags.length; i++) {
    const { words, pairs } = known.wordsOf(tags[i]!);
    for (let w = 0; w < words.length; w++) had.add(words[w]!);
    if (pairs.length > 0) allPairs.ofTags.push(pairs);
  }
  // A word of a Tag is had from the Tag (`tag-words.ts`).
  const elsewhere: string[] = [];
  const add = ({ words, pairs }: CutWords) => {
    for (const w of words) if (!had.has(w) && !elsewhere.includes(w)) elsewhere.push(w);
    if (pairs.length > 0) allPairs.elsewhere.push(pairs);
  };
  for (const name of [...listOf(fields.studio), ...listOf(fields.performers)]) add(known.wordsOf(name));
  // A run counts by its last letter, so no pair does.
  const count = countWords(had) + countWords(elsewhere);
  // Not counted: such a Scene would stand after those of the other sources.
  for (const name of row.also ?? []) add(known.wordsOf(name));
  const own = [...terms];
  const code = codeKey(row);
  const codes = [...(code === null ? [] : [code]), ...(row.fileCodes ?? []).map(keyOfCode)];
  return {
    id: row.id, released: row.released, title: sortTitle(row.title), words: { inTitle, elsewhere, pairs: allPairs, count }, terms: own,
    numbers, twins: as?.keys ?? twinKeys(row, known.plain).map((key) => twinKeyOf(key, row.released)), codes: codes.map((key) => key * 65_536), names: known.names,
    underAge: UNDER_AGE_TERMS.some((t) => terms.has(t)) || Object.values(ALL_AGE_FIELDS).some(({ youngest }) => (numbers.get(youngest) ?? MIN_AGE) < MIN_AGE), sign: signOf(row, own, numbers, [...codes, ...(as?.keys ?? [])]),
  };
}
const listOf = (value: unknown): string[] => (value === undefined || value === null ? [] : Array.isArray(value) ? (value.every((v) => typeof v === "string") ? value : value.map(valueText)) : [valueText(value)]);

/** The order its terms and numbers come in does not count. `codes`: keys its terms do not say. */
function signOf(row: Pick<IndexRow, "title" | "released" | "also">, terms: Term[], numbers: Draft["numbers"], codes: number[]): number {
  let sign = termOf("title", row.title) | 0;
  if (row.also) sign = (sign + termOf("also", [...row.also].sort().join("\n"))) | 0;
  // A term as its upper 32 bits and its lower 32, which share some.
  for (let i = 0; i < terms.length; i++) {
    const t = terms[i]!;
    const low = t | 0;
    sign = (sign + Math.imul(t / HIGH, 0x9e3779b1) + Math.imul(low ^ (low >>> 15), 0x85ebca6b)) | 0;
  }
  // Each number with its field's own multiplier, so that two that trade places do not come to the same.
  const number = (field: string, v: number) => (sign = (sign + Math.imul(Math.imul(v, 0x9e3779b1) ^ Math.imul(v / 2 ** 32 + 1, 0x85ebca6b), byField(field))) | 0);
  for (const [field, v] of numbers) number(field, v);
  number("released", row.released);
  for (const code of codes) number("code", code);
  return sign >>> 0;
}
const multipliers = new Map<string, number>();
function byField(field: string): number {
  let by = multipliers.get(field);
  if (by === undefined) multipliers.set(field, (by = termOf("number", field) | 1));
  return by;
}

/** Twin keys by whose rows they are, in the order a part keeps them. */
export function twinRows(hashes: Uint32Array, rows: Uint16Array): TwinRows {
  const n = hashes.length;
  const sort = new Float64Array(n);
  for (let i = 0; i < n; i++) sort[i] = hashes[i]! * 65_536 + rows[i]!;
  sort.sort();
  const out = { hashes: new Uint32Array(n), rows: new Uint16Array(n) };
  for (let i = 0; i < n; i++) {
    out.hashes[i] = Math.floor(sort[i]! / 65_536);
    out.rows[i] = sort[i]! % 65_536;
  }
  return out;
}
/** A day as 16 bits, from its time in Unix seconds. */
export const dayBits = (released: number): number => Math.floor(released / 86_400) & 65_535;
/** What is kept of a twin key: 32 bits of it and the day, which is part of what it says. Two of the few million keys are the same by chance for about two Scenes. */
const twinKeyOf = (key: string, released: number): number => parseInt(key.slice(0, 8), 16) * 65_536 + dayBits(released);
/** Whose Scene an id is, of the two a twin is of: a StashDB Scene may be only held until the walk comes to it. */
export const twinSide = (id: string): TwinSide => (sourceOfId(id) === "theporndb" ? "theporndb" : "stashdb");

/** The side a row's product code is on. */
export const codeSide = (id: string): CodeSide => `${sourceOfId(id)}Codes`;

function twinsOf(drafts: Draft[], side: KeySide): TwinRows {
  const keys = drafts.flatMap((d, row) => (twinSide(d.id) === side || codeSide(d.id) === side ? (twinSide(d.id) === side ? d.twins : d.codes).map((key) => [Math.floor(key / 65_536), row] as const) : []));
  return twinRows(Uint32Array.from(keys, (k) => k[0]), Uint16Array.from(keys, (k) => k[1]));
}
function namesOf(drafts: Draft[]): PartContent["names"] {
  // Of the Scenes put, only those written count.
  const written = new Set<Term>();
  for (const { terms } of drafts) for (const term of terms) if (term < LISTED_SPAN * LISTED_FIELDS.length) written.add(term);
  const known = [...new Set(drafts.map((d) => d.names))];
  const own = new Map(LISTED_FIELDS.map((field) => [field, new Map<Term, string>()]));
  for (const term of written) {
    // A field's having any value is a term too, and no value's.
    const of = known.find((names) => names.has(term))?.get(term);
    if (of) own.get(of[0])!.set(term, of[1]);
  }
  return new Map([...own].map(([field, names]) => {
    const terms = Float64Array.from(names.keys()).sort();
    return [field, { terms, names: Array.from(terms, (term) => names.get(term)!) }];
  }));
}

/** The order of a part's rows: newest first, those with no date last, then by id. */
export function dateOrder(released: Float64Array, byId: Uint16Array): Uint16Array {
  const values = new Float64Array(released.length);
  for (let r = 0; r < values.length; r++) values[r] = released[r] === 0 ? 2 ** 36 : -released[r]!;
  return sortedBy(values, byId);
}
/** The rows in the order of their ids, by their new places: `order` is the old row at each. */
export function renumbered(byId: Uint16Array, order: Uint16Array): Uint16Array {
  const place = new Uint16Array(order.length);
  for (let i = 0; i < order.length; i++) place[order[i]!] = i;
  const out = new Uint16Array(byId.length);
  for (let i = 0; i < byId.length; i++) out[i] = place[byId[i]!]!;
  return out;
}

const EMPTY: Term[] = [];
/** The number of each row's set of marks, 0 being none. */
export class MarkSets {
  readonly sets: Term[][] = [EMPTY];
  private readonly at = new Map<string, number>([["", 0]]);
  of(marks: Term[]): number {
    const key = marks.join();
    let at = this.at.get(key);
    if (at === undefined) {
      this.at.set(key, (at = this.sets.length));
      this.sets.push(marks);
    }
    return at;
  }
}

function rowsBy<K>(drafts: Draft[], of: (d: Draft) => K[]): Map<K, number[]> {
  const out = new Map<K, number[]>();
  drafts.forEach((d, row) => {
    for (const key of of(d)) {
      const rows = out.get(key);
      if (rows) rows.push(row);
      else out.set(key, [row]);
    }
  });
  return out;
}

/** Of each pair of letters the rows that have it, in order. A pair is a word of a row once: of its title, else of a Tag, where it is left to the Tag, else of another name. */
function pairsOf(drafts: Draft[]): () => WordRows | null {
  let most = 0;
  for (const { words: { pairs } } of drafts) most += pairs.inTitle.length + sizeOf(pairs.ofTags) + sizeOf(pairs.elsewhere);
  const all = new Float64Array(most);
  let count = 0;
  const add = (pairs: number[], place: number): void => {
    for (let i = 0; i < pairs.length; i++) all[count++] = pairs[i]! * PLACES + place;
  };
  drafts.forEach(({ words: { pairs } }, row) => {
    add(pairs.inTitle, row * 4);
    for (const own of pairs.ofTags) add(own, row * 4 + 1);
    for (const own of pairs.elsewhere) add(own, row * 4 + 2);
  });
  all.sort();
  const [inTitle, elsewhere] = [new Uint16Array(drafts.length), new Uint16Array(drafts.length)];
  let i = 0;
  return () => {
    while (i < most) {
      const pair = Math.floor(all[i]! / PLACES);
      const from = pair * PLACES;
      let [titles, others, last] = [0, 0, -1];
      for (; i < most; i++) {
        const place = all[i]! - from;
        if (place >= PLACES) break;
        const row = place >>> 2;
        if (row === last) continue;
        last = row;
        const whose = place & 3;
        if (whose === 0) inTitle[titles++] = row;
        else if (whose === 2) elsewhere[others++] = row;
      }
      if (titles + others > 0) return { word: pairText(pair), inTitle: inTitle.subarray(0, titles), elsewhere: elsewhere.subarray(0, others), full: false };
    }
    return null;
  };
}
/** A row, and in which of its names. */
const PLACES = 2 ** 18;
const sizeOf = (lists: number[][]): number => lists.reduce((n, l) => n + l.length, 0);

/** What a part of these Scenes holds, each id once, and which of them each row is. */
export function contentOf(source: IndexSource, given: Draft[]): PartContent & { drafts: Draft[] } {
  const n = given.length;
  const firstKeys = Float64Array.from(given, (d) => idKey(d.id));
  const firstById = sortedById(firstKeys, (r) => given[r]!.id);
  const order = dateOrder(Float64Array.from(given, (d) => d.released), firstById);
  const drafts = Array.from(order, (r) => given[r]!);
  const byId = renumbered(firstById, order);
  const shapes = Uint8Array.from(drafts, (d) => shapeOf(d.id));
  const low = new Uint8Array(n * 12);
  const odd = new Map<number, string>();
  drafts.forEach((d, row) => {
    const shape = shapes[row] as Shape;
    if (shape === ODD) return void odd.set(row, d.id);
    const digits = digitsOf(d.id, shape);
    for (let i = 0; i < 12; i++) low[row * 12 + i] = parseInt(digits.slice(8 + i * 2, 10 + i * 2), 16);
  });
  const fields = new Set(drafts.flatMap((d) => [...d.numbers.keys()]));
  const numbers = new Map([...fields].sort().map((f) => [f, Float64Array.from(drafts, (d) => d.numbers.get(f) ?? NaN)] as const));
  const place = new Uint16Array(n);
  byId.forEach((row, i) => (place[row] = i));
  const byTitle = Uint16Array.from([...drafts.keys()].sort((a, b) => (drafts[a]!.title < drafts[b]!.title ? -1 : drafts[a]!.title > drafts[b]!.title ? 1 : place[a]! - place[b]!)));
  const sets = new MarkSets();
  const marks = Uint16Array.from(drafts, (d) => sets.of(d.marks));

  const terms = rowsBy(drafts, (d) => d.terms);
  const termOrder = Float64Array.from(terms.keys()).sort();
  const inTitle = rowsBy(drafts, (d) => d.words.inTitle);
  const elsewhere = rowsBy(drafts, (d) => d.words.elsewhere);
  const words = [...new Set([...inTitle.keys(), ...elsewhere.keys()])].sort();
  let [t, w] = [0, 0];
  return {
    source, n, shapes, low, odd, byId, numbers, byTitle, marks, drafts,
    keys: Float64Array.from(order, (r) => firstKeys[r]!),
    released: Float64Array.from(drafts, (d) => d.released),
    signs: Uint32Array.from(drafts, (d) => d.sign),
    words: Uint16Array.from(drafts, (d) => d.words.count),
    markSets: sets.sets,
    twins: bySide((side) => twinsOf(drafts, side)),
    names: namesOf(drafts),
    titleAt: (at) => drafts[byTitle[at]!]!.title,
    nextTerm: () => {
      if (t === termOrder.length) return null;
      const term = termOrder[t++]!;
      return { term, rows: Uint16Array.from(terms.get(term)!) };
    },
    nextWord: inOrder(
      () => {
        const word = words[w++];
        return word === undefined ? null : { word, inTitle: Uint16Array.from(inTitle.get(word) ?? []), elsewhere: Uint16Array.from(elsewhere.get(word) ?? []), full: false };
      },
      pairsOf(drafts),
    ),
  };
}
