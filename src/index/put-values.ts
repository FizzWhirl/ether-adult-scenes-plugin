// What a part needs of the values of the Scenes put together, worked out once each: they have most of
// their Tags, Studios, Performers and looks from a few, and a letter of text is dear in Ether's engine.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { plain } from "../matching/fold-name.ts";
import { cutWords, type CutWords } from "./cut-words.ts";
import { LISTED_FIELDS, type ListedField } from "./row.ts";
import { personKept, termOf, type Term } from "./terms.ts";

const isListed = (field: string): field is ListedField => (LISTED_FIELDS as readonly string[]).includes(field);
/** A field's value as text: a person's is the name. */
export const valueText = (value: unknown): string => (typeof value === "object" && value !== null ? String((value as { name?: unknown }).name ?? "") : String(value ?? ""));

/** Values an instance keeps from one put to the next: a walk's pages share most Tags, Studios and Performers. About 8 MB; four times as many saved a page 4% (2026-12-27). */
const VALUES_KEPT = 30_000;

export class PutValues {
  /** Of all fields. */
  size = 0;
  private readonly known = new Map<string, Map<string, Term>>();
  private readonly words = new Map<string, CutWords>();
  private readonly folded = new Map<string, string>();
  /** The values of the listed fields as they are written, by their terms. */
  readonly names = new Map<Term, [ListedField, string]>();
  of(field: string, value: string): Term {
    return this.add(this.values(field), field, value);
  }
  private readonly anys = new Map<string, Term>();
  /** That a row has any value of the field. */
  any(field: string): Term {
    let term = this.anys.get(field);
    if (term === undefined) this.anys.set(field, (term = this.of("any", field)));
    return term;
  }
  /** The terms of a field's values, and that it has any, into a row's; people by the name Ether finds them by. */
  into(row: Set<Term>, field: string, given: unknown, people = false): void {
    const values = this.values(field);
    let any = false;
    const list = Array.isArray(given) ? given : [given];
    for (let i = 0; i < list.length; i++) {
      const v: unknown = list[i];
      const value = typeof v === "string" ? v : valueText(v);
      if (value === "") continue;
      any = true;
      row.add(values.get(value) ?? this.add(values, field, value, people));
    }
    if (any) row.add(this.any(field));
  }
  /** The words of a Tag's, Studio's or Performer's name. */
  wordsOf(name: string): CutWords {
    let words = this.words.get(name);
    if (!words) this.words.set(name, (words = cutWords(name)));
    return words;
  }
  /** `plain`, of such a name. */
  readonly plain = (name: string): string => {
    let folded = this.folded.get(name);
    if (folded === undefined) this.folded.set(name, (folded = plain(name)));
    return folded;
  };
  private values(field: string): Map<string, Term> {
    let values = this.known.get(field);
    if (!values) this.known.set(field, (values = new Map()));
    return values;
  }
  private add(values: Map<string, Term>, field: string, value: string, people = false): Term {
    let term = values.get(value);
    if (term === undefined) {
      this.size++;
      values.set(value, (term = termOf(field, people ? personKept(value) : value)));
      if (isListed(field)) this.names.set(term, [field, value]);
    }
    return term;
  }
}

const kept = instanceMemory(() => ({ values: new PutValues() }));
/** Those of the instance: what is worked out here follows from the text alone. */
export function putValues(host: Host): PutValues {
  const own = kept(host);
  if (own.values.size > VALUES_KEPT) own.values = new PutValues();
  return own.values;
}
