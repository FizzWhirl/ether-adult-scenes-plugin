// In which language JAVStash's Performers, titles and Tags are shown (docs/javstash/spec.md, "The language"): the Owner's setting "JAVStash's
// language", English or Latin letters where there are any, or as JAVStash has it.
//
// - **Everything inside goes by JAVStash's own,** whatever the setting: the Scene index, Matching, pairing and what is kept. A Performer's Latin name
//   is beside it (`latin`), and so are the title and Tags another source's record of the title has (`English`, got by `english.ts`). The choice is made as they go out: here, and nowhere else,
//   but for a list by title, which the index puts in the order of the titles shown (`index/shown-titles.ts`).
// - **An item of Ether's is read by Ether's own pages, Vela and Rules, which ask the plugin nothing,** so its title, Tags and people are those
//   shown (`itemNamedIn`), put there by the one write there is (`catalogue/scene-writes.ts`). Its hints have both, so `names-task.ts` can
//   write it the other way without JAVStash, and what reads those fields asks for JAVStash's own first (`ownNamed`).

import { settingsForViewer } from "../catalogue/settings.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { withoutTypeTags } from "../catalogue/type-tags.ts";
import type { Host, KindItemInput } from "../host.ts";
import { latinNameOf } from "./latin-name.ts";

const LANGUAGE_SETTING = "javstashLanguage";
export type Names = "latin" | "javstash";

export const namesIn = (settings: Record<string, unknown> | null): Names => (settings?.[LANGUAGE_SETTING] === "javstash" ? "javstash" : "latin");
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
  /** The web addresses their source lists for them: a sign of which alias is the Latin name. */
  urls?: readonly { url: string }[] | null;
}

/** The Latin name of a source's Performer, as `Person` has it: none for another source's than JAVStash's. Whatever JAVStash is asked for the aliases of tells the addresses too. */
export function latinIn({ id, name, aliases, urls }: Named): Pick<Person, "latin"> {
  if (!aliases || aliases.length === 0 || sourceOfId(id) !== "javstash") return {};
  let had = foundLatin.get(aliases);
  if (!had) foundLatin.set(aliases, (had = []));
  let one = had.find((h) => h.name === name && h.urls === urls);
  if (!one) had.push((one = { name, urls, latin: latinNameOf(name, aliases, urls?.map((u) => u.url)) }));
  return one.latin === null ? {} : { latin: one.latin };
}
/** Notes the Latin name chosen before for one with these very names, so that `latinIn` need not choose. */
export function noteLatin({ name, aliases, urls }: Named, latin: string | null): void {
  if (aliases && !foundLatin.has(aliases)) foundLatin.set(aliases, [{ name, urls, latin }]);
}
/** By the aliases as an answer has them, with all else a name was chosen by: a Performer is asked of some four times on a page's way to Ether, now with their addresses and now without. */
const foundLatin = new WeakMap<readonly string[], (Pick<Named, "name" | "urls"> & { latin: string | null })[]>();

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

interface Held {
  stash?: { performers?: Person[] };
}
export const peopleIn = (item: Pick<KindItemInput, "hints">): Person[] => (item.hints as Held | undefined)?.stash?.performers ?? [];
/** An item's people by the Latin names known now (`latin`, by id), shown as before by `itemNamedIn` alone. */
export function itemWithLatin<I extends KindItemInput>(given: I, latin: ReadonlyMap<string, string>): I {
  const people = peopleIn(given);
  if (!people.some((p) => latin.has(p.id) && latin.get(p.id) !== p.latin)) return given;
  // By JAVStash's own names first: the fields may have the Latin ones that were.
  const item = ownNamed(given);
  const hints = item.hints as Held;
  return { ...item, hints: { ...hints, stash: { ...hints.stash, performers: people.map((p) => ({ ...p, ...(latin.has(p.id) ? { latin: latin.get(p.id)! } : {}) })) } } };
}

type Entry = string | { name: string };
const nameOf = (entry: Entry): string => (typeof entry === "string" ? entry : entry.name);

/** What a JAVStash Scene has from other sources' records of its title: a title and Tags in English, either alone too. `mark` names those records as they were (`EnglishRecords`). */
export interface English {
  mark: string;
  title?: string;
  tags?: string[];
}
/** The same in an item's hints, with JAVStash's own beside it: the item's fields have the one that is shown. */
interface KeptEnglish extends English {
  own?: { title: string; tags: string[] };
}

export const englishIn = (item: Pick<KindItemInput, "hints">): KeptEnglish | undefined => (item.hints as { stash?: { english?: KeptEnglish } } | undefined)?.stash?.english;

/** An item's Tags as its own source has them, without those of the plugin's that say its type. */
export function ownTags(item: Pick<KindItemInput, "fields" | "hints">): string[] {
  const { tags } = englishIn(item)?.own ?? item.fields ?? {};
  return Array.isArray(tags) ? withoutTypeTags(tags.filter((t): t is string => typeof t === "string")) : [];
}
/** Every title an item may be shown by. */
export const titlesOf = (item: Pick<KindItemInput, "title" | "hints">): string[] => [...new Set([item.title, englishIn(item)?.own?.title, englishIn(item)?.title])].filter((t) => t !== undefined);

/** An item's title and Tags as shown, whichever it has in its fields. */
export function wordsShown(item: Pick<KindItemInput, "title" | "fields" | "hints">, by: Names): { title: string; tags: string[] } {
  const { own, title, tags } = englishIn(item) ?? {};
  if (!own) return { title: item.title, tags: ownTags(item) };
  return by === "latin" ? { title: title ?? own.title, tags: tags ?? own.tags } : own;
}

/** The item with its title and Tags so, whichever it has. Not `tagCount`, which stays JAVStash's, as a list asks for it. */
export function itemWordedIn<I extends KindItemInput>(item: I, by: Names): I {
  if (!englishIn(item)?.own) return item;
  const { title, tags } = wordsShown(item, by);
  return { ...item, title, fields: { ...item.fields, tags } };
}

/** The item with its title, Tags and people so, whichever way they are in it. Those a compilation's hints have no room for stay as JAVStash has them. */
export function itemNamedIn<I extends KindItemInput>(given: I, by: Names): I {
  const item = itemWordedIn(given, by);
  const people = peopleIn(item);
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

/** The item with JAVStash's own title, Tags and names, as everything inside goes by. */
export function ownNamed<I extends KindItemInput>(given: I): I {
  const item = itemNamedIn(given, "javstash");
  const tags = ownTags(item);
  return Array.isArray(item.fields?.tags) && tags.length < item.fields.tags.length ? { ...item, fields: { ...item.fields, tags } } : item;
}
