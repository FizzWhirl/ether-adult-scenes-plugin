// By which of their names JAVStash's Performers are shown (docs/javstash/spec.md, "Names"): the Owner's setting "JAVStash's names", Latin
// letters where there are any, or as JAVStash has them.
//
// - **Everything inside goes by JAVStash's own name,** whatever the setting: the Scene index, Matching, pairing and what is kept. The Latin one
//   is beside it (`latin`), and the choice is made as a name goes out: here, and nowhere else.
// - **An item of Ether's is read by Ether's own pages, Vela and Rules, which ask the plugin nothing,** so its people fields have the names
//   shown (`itemNamedIn`), put there by the one write there is (`catalogue/scene-writes.ts`). Its hints have both, so `names-task.ts` can
//   name it the other way without JAVStash, and what reads those fields asks for JAVStash's own first (`ownNamed`).

import { settingsForViewer } from "../catalogue/settings.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { Host, KindItemInput } from "../host.ts";
import { latinNameOf } from "./latin-name.ts";

const NAMES_SETTING = "javstashNames";
export type Names = "latin" | "javstash";

export const namesIn = (settings: Record<string, unknown> | null): Names => (settings?.[NAMES_SETTING] === "javstash" ? "javstash" : "latin");
/** The names an app is shown now. Never throws. */
export const namesShown = async (host: Host): Promise<Names> => namesIn(await settingsForViewer(host));

/** A Performer as a Scene's item or a Local Scene's details keep one. */
export interface Person {
  id: string;
  /** Their source's name for them. */
  name: string;
  /** JAVStash's alone: their name in Latin letters, where `name` is not and there is one. */
  latin?: string;
}

interface Named {
  id: string;
  name: string;
  aliases?: readonly string[] | null;
}

/** The Latin name of a source's Performer, as `Person` has it: none for another source's than JAVStash's. */
export function latinIn({ id, name, aliases }: Named): Pick<Person, "latin"> {
  const latin = sourceOfId(id) === "javstash" ? latinNameOf(name, aliases ?? []) : null;
  return latin === null ? {} : { latin };
}

export const nameShown = ({ name, latin }: Omit<Person, "id">, by: Names): string => (by === "latin" ? (latin ?? name) : name);

/** The other names of a Performer shown by the name `shown`, their source's own among them when that is another. */
export const otherNames = ({ name, aliases }: Pick<Named, "name" | "aliases">, shown: string): string[] =>
  shown === name ? [...(aliases ?? [])] : [...new Set([name, ...(aliases ?? [])])].filter((other) => other !== shown);

/** A Performer's name as shown, and their other names. Any source's may be given: another's than JAVStash's has the name they have. */
export function shownNames(person: Named, by: Names): { name: string; aliases: string[] } {
  const name = nameShown({ name: person.name, ...latinIn(person) }, by);
  return { name, aliases: otherNames(person, name) };
}

/** A Performer's row with the name to show (`shownAs`); its `name` stays JAVStash's, which lists, pairing and filters go by. */
export function rowNamedIn<P extends { name: string; latin?: string; shownAs?: string }>(row: P, by: Names): P {
  const { shownAs: _, ...rest } = row;
  const shown = nameShown(row, by);
  return (shown === row.name ? rest : { ...rest, shownAs: shown }) as P;
}

type Entry = string | { name: string };
const nameOf = (entry: Entry): string => (typeof entry === "string" ? entry : entry.name);

/** The item with its people named so, whichever way they are named in it. Those a compilation's hints have no room for stay as JAVStash has them. */
export function itemNamedIn<I extends KindItemInput>(item: I, by: Names): I {
  const people = (item.hints as { stash?: { performers?: Person[] } } | undefined)?.stash?.performers ?? [];
  if (!people.some((p) => p.latin !== undefined)) return item;
  // Two people may have one name in Latin letters: it stands for both.
  const shown = new Map<string, Set<string>>();
  for (const p of people) for (const name of [p.name, p.latin]) if (name !== undefined) shown.set(name, (shown.get(name) ?? new Set()).add(nameShown(p, by)));
  const fields: Record<string, unknown> = { ...item.fields };
  for (const key of ["performers", "featured"]) {
    const entries = fields[key];
    if (!Array.isArray(entries)) continue;
    const named = new Map<string, Entry>();
    for (const entry of entries as Entry[]) for (const name of shown.get(nameOf(entry)) ?? [nameOf(entry)]) if (!named.has(name)) named.set(name, typeof entry === "string" ? name : { ...entry, name });
    fields[key] = [...named.values()];
  }
  return { ...item, fields };
}

/** The item with JAVStash's own names, as everything inside goes by. */
export const ownNamed = <I extends KindItemInput>(item: I): I => itemNamedIn(item, "javstash");
