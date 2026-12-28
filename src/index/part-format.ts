// A part of the Scene index: up to 65,536 rows of one source, with everything a list asks of them.
// A part is never changed. What later parts say of its rows (gone, or marked anew) is kept in those
// (`RowChanges`), until the part is written again without them.
//
// Rows are numbered newest first by release date, those with no date last, then by id: the order
// lists are asked for most is the rows' own. Its sections:
//   - ids: the first four bytes, the other twelve, and the rows in the order of the ids;
//   - number fields: a column by row, and the rows in the order of the number (then of the id), with
//     bitmaps at some of its numbers (`Steps`), so a range is two bitmaps and a few hundred rows;
//   - terms (`terms.ts`): each one's rows, a list or a bitmap (`rows.ts`), found by the term's number;
//   - words, in order, each with the rows that have it in the title, and those that have it only in
//     another name. Not those that have it in a Tag: the Tag's own rows say so, and which Tags have a
//     word is known from their names (`tag-words.ts`). For a word of many Tags they are all there (`full`);
//   - titles in order, as the key they are sorted by, and each row's place among them.
// `part-write.ts` writes it and `part.ts` reads it.

import type { BlobRef, ColumnAt } from "./bytes.ts";
import type { IndexSource, ListedField } from "./scene-index.ts";
import type { TagWords } from "./tag-words.ts";
import type { Term } from "./terms.ts";

export const PART_ROWS = 65_536;
/** Terms a step of the list the terms are searched by, words a block, and titles a block. */
export const TERM_STEP = 128;
export const WORD_BLOCK = 32;
export const TITLE_BLOCK = 32;
export const NAME_BLOCK = 256;
export const ID_BYTES = 17;

/** A term's record: the upper half of its number, the lower with how many rows it has, and its rows or where they are. */
export const TERM_WORDS = 3;
export const COUNT_BITS = 2048;
/** More rows than the record can say: the count is before them. */
export const LONG = 2046;
export const BITMAP = 2047;
/** Every row has it: nothing is kept. */
export const EVERY = 0;

/** What a part says of rows in older parts: which are gone, and which have other marks now. By part, rows in order. */
export interface RowChanges {
  gone: Map<number, Uint16Array>;
  marked: Map<number, MarkedRow[]>;
}
/** `at`: the revision that said so; the newest holds. */
export interface MarkedRow {
  row: number;
  at: number;
  marks: Term[];
}
export const noChanges = (): RowChanges => ({ gone: new Map(), marked: new Map() });
export const countChanges = (c: RowChanges): number => [...c.gone.values(), ...c.marked.values()].reduce((n, rows) => n + rows.length, 0);

/** The rows of one term or word as they come: `rows` is only good until the next. */
export interface TermRows {
  term: Term;
  rows: Uint16Array;
}
export interface WordRows {
  word: string;
  inTitle: Uint16Array;
  elsewhere: Uint16Array;
  /** `elsewhere` has the rows of some part's Tags with the word already, so it is to have all of them. */
  full: boolean;
}

/** What a part is written from. Its rows are in the part's order already. */
export interface PartContent {
  source: IndexSource;
  n: number;
  /** `idKey` of each row, its shape, and the twelve bytes after the first four. */
  keys: Float64Array;
  shapes: Uint8Array;
  low: Uint8Array;
  odd: Map<number, string>;
  /** The rows in the order of their ids. */
  byId: Uint16Array;
  released: Float64Array;
  /** Tells a Scene that has not changed: of everything of a row but its marks. */
  signs: Uint32Array;
  words: Uint16Array;
  /** Each row's place in `markSets`. */
  marks: Uint16Array;
  markSets: Term[][];
  /** The number fields, with `year`, `added` and `index` among them; NaN for a row without. */
  numbers: Map<string, Float64Array>;
  /** The rows in the order of their titles, and the key of the title at a place, asked in order. */
  byTitle: Uint16Array;
  titleAt(place: number): string;
  /** Every term but the marks', in order; null after the last. */
  nextTerm(): TermRows | null;
  nextWord(): WordRows | null;
  /** The keys rows are one title by (`twins.ts`), by whose row it is. */
  twins: Record<KeySide, TwinRows>;
  /** The values of the listed fields as they are written, in the order of their terms. */
  names: Map<ListedField, Names>;
  /** Every Tag the index knows, by the words of its name; not needed of a part too small to have any word's Tags in it. */
  tags?: TagWords;
}

/** Twin keys of the two sources that have them, each source's product codes, and those a Local Scene's file is named by. */
export const KEY_SIDES = ["stashdb", "theporndb", "javstashCodes", "stashdbCodes", "theporndbCodes", "localCodes"] as const;
export type KeySide = (typeof KEY_SIDES)[number];
export type TwinSide = "stashdb" | "theporndb";
export type CodeSide = Exclude<KeySide, TwinSide>;
/** For each side, what `of` it is. */
export const bySide = <T>(of: (side: KeySide) => T): Record<KeySide, T> => Object.fromEntries(KEY_SIDES.map((side) => [side, of(side)])) as Record<KeySide, T>;
/** Rows' keys: 32 bits of each, in order, and the row, whose day is the rest of a twin key. */
export interface TwinRows {
  hashes: Uint32Array;
  rows: Uint16Array;
}
export interface Names {
  terms: Float64Array;
  names: string[];
}

/** A number field in a part's head. */
export interface NumberAt {
  /** How many rows have it. */
  count: number;
  /** The number by row, or, when few rows have one, by place in `order`. */
  column: ColumnAt;
  byRow: boolean;
  /** The rows that have it, by number, then id. */
  order: number;
  steps: Steps;
}
/**
 * Some of a field's numbers in order, each with how many rows have a smaller one, and the bitmap of
 * the rows with it or a larger one (0: none kept). `every`: no number of the field is left out.
 */
export interface Steps {
  at: [number: number, before: number, bitmap: number][];
  every: boolean;
}

export interface PartHead {
  v: 1;
  source: IndexSource;
  n: number;
  blobs: BlobRef[];
  size: number;
  /** Where each zone of ids starts in their order, and where the last ends (`ZONES`). A part with no JAVStash id leaves its zone out: four numbers, not five. */
  zones: number[];
  shapes: ColumnAt;
  odd: [row: number, id: string][];
  high: number;
  low: number;
  byId: number;
  released: ColumnAt;
  /** Rows with a date: those before this one. */
  dated: number;
  signs: number;
  words: NumberAt;
  marks: ColumnAt;
  markSets: Term[][];
  numbers: Record<string, NumberAt>;
  /** Fields that follow from another in every row: `lengthMinutes` and `index` from `duration`, `year` from the date. */
  follows: string[];
  /** `numbers`: `titleNumber` of the first title of each block. */
  titles: { order: number; place: number; keys: number; starts: number; numbers: number; blocks: number };
  terms: { count: number; list: number; steps: number; rows: number };
  vocabulary: { blocks: number; firsts: number; firstsSize: number; starts: number; data: number };
  /** A side no row has a key of may be left out. */
  twins: Partial<Record<KeySide, { count: number; hashes: number; rows: number }>>;
  /** By listed field, in blocks of `NAME_BLOCK`, each a JSON list; or, of ids alone, each its shape and 16 bytes. */
  names: Partial<Record<ListedField, { count: number; terms: number; starts: number; data: number; ids: boolean }>>;
  /** What it says of other parts lies in the head's blob, before the head (`PartBody`); absent: with the rest. */
  apart?: true;
  gone: [part: number, count: number][];
  goneRows: number;
  marked: [part: number, count: number][];
  markedRows: number;
  markedAt: number;
  markedSet: number;
  changedSets: Term[][];
}

/** Where a part is: its head's blob, place and length. */
export type HeadRef = [blob: BlobRef, offset: number, length: number];

export const yearOf = (released: number): number => (released === 0 ? NaN : new Date(released * 1000).getUTCFullYear());
