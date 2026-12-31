// What a source tells of a Performer, a Studio or a Tag, as the lists' table keeps it (`table.ts`): of each Scene it is on, and of
// itself when an app opens its page.
//
// A Scene tells less than the record: ThePornDB's GraphQL no other names, StashDB's and JAVStash's walks a Tag's name alone. So what is not
// told changes nothing, and only a record (`whole`) takes a name away.

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { fnv1a } from "../fnv.ts";
import { isLatin } from "../javstash/latin-name.ts";
import { latinIn, type Names, nameShown } from "../javstash/names.ts";
import { personName, plain, withoutWebEnding } from "../matching/fold-name.ts";
import type { RowPerformer, RowScene, StashPerformer, StashScene, StashStudio, StashTag } from "../stashdb/client.ts";
import { siteOf } from "../theporndb/studio-pairs.ts";
import { linkOf } from "../theporndb/performer-pairs.ts";
import { type Draft, LATIN_NEXT, LENT, SHOWN, TO_ASK, type Table, type Worded } from "./table.ts";

export interface Facts {
  id: string;
  name: string;
  /** Its other names. */
  also?: string[];
  /** JAVStash's Performers': their name in Latin letters, null for none, of an answer that tells their web addresses (`latin-name.ts`). */
  latin?: string | null;
  /** They are all it has. */
  whole?: true;
  /** What tells it from another of its name. */
  note?: string;
  /** `YYYY-MM-DD`, `YYYY-MM` or `YYYY`. */
  born?: string;
  /** When its source added it (RFC 3339). */
  added?: string;
  /** The year a career began. */
  career?: number;
  words?: Partial<Record<Worded, string>>;
  /** The Studio above, by id. */
  above?: string;
  /** Who it is: on another source by its source's own link, or whom its source merged it into. */
  is?: string;
  links?: string[];
  /** A Scene an app lists has it. */
  seen?: true;
  /** Told by what was kept of it once: of one that is known it says only that it is `seen`. */
  asItWas?: true;
  /** Its source was asked of it, or StashDB of who it is, or told its web addresses unasked: whatever it said. */
  asked?: true;
}

const LINKED = /^https?:\/\/(?:www\.)?(stashdb\.org|theporndb\.net)\/performers\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/i;
/** Whom web addresses name on another source: StashDB's before ThePornDB's. */
function linkedTo(id: string, links: string[]): string | undefined {
  const named = links.flatMap((url) => {
    const [, site, uuid] = LINKED.exec(url.trim()) ?? [];
    return uuid ? [site!.toLowerCase() === "stashdb.org" ? uuid.toLowerCase() : `tpdb-${uuid.toLowerCase()}`] : [];
  }).filter((other) => sourceOfId(other) !== sourceOfId(id));
  return named.find((other) => sourceOfId(other) === "stashdb") ?? named[0];
}

/** The gender of one whose source has them with none: it is known not to be another. */
export const NO_GENDER = "NONE";

/** A word as the sources' own lists of them have it: `Dark blonde` is `DARK_BLONDE`. */
const asWord = (v: string): string => v.trim().toUpperCase().replace(/[\s-]+/g, "_");

type Told = Partial<Pick<StashPerformer, "disambiguation" | "aliases" | "gender" | "birth_date" | "ethnicity" | "country" | "hair_color" | "eye_color" | "breast_type" | "career_start_year" | "created" | "urls">> & {
  id: string;
  name: string;
  identity?: { links: string[] };
};
export function performerFacts(p: { [K in keyof Told]: Told[K] | null } & Pick<Told, "id" | "name">, whole = false): Facts {
  const links = p.urls?.map((u) => u.url) ?? p.identity?.links ?? [];
  const words: Facts["words"] = {};
  for (const [column, word] of [["gender", p.gender], ["ethnicity", p.ethnicity], ["country", p.country], ["hair", p.hair_color], ["eyes", p.eye_color], ["breasts", p.breast_type]] as const) if (word) words[column] = asWord(word);
  // StashDB says so of few, and its own lists leave them out where genders are chosen.
  if (p.gender === null && sourceOfId(p.id) === "stashdb") words.gender = NO_GENDER;
  const is = linkedTo(p.id, links);
  return {
    id: p.id, name: p.name, words,
    ...(p.aliases && (whole || p.aliases.length > 0) ? { also: p.aliases } : {}),
    ...(p.urls && p.aliases && sourceOfId(p.id) === "javstash" ? { latin: latinIn({ id: p.id, name: p.name, aliases: p.aliases, urls: p.urls }).latin ?? null } : {}),
    ...(whole ? { whole: true as const } : {}),
    ...(p.disambiguation ? { note: p.disambiguation } : {}),
    ...(p.birth_date ? { born: p.birth_date } : {}),
    ...(p.created ? { added: p.created } : {}),
    ...(p.career_start_year ? { career: p.career_start_year } : {}),
    ...(is ? { is } : {}),
    ...(links.length > 0 ? { links } : {}),
    ...(p.urls ? { asked: true as const } : {}),
  };
}
type ToldStudio = Pick<StashStudio, "id" | "name"> & Partial<Pick<StashStudio, "aliases" | "created" | "urls">> & { url?: string | null; parent?: { id?: string } | null };
export function studioFacts(s: ToldStudio, whole = false): Facts {
  const links = s.urls?.map((u) => u.url) ?? (s.url ? [s.url] : []);
  return {
    id: s.id, name: s.name,
    ...(s.aliases && (whole || s.aliases.length > 0) ? { also: s.aliases } : {}),
    ...(whole ? { whole: true as const } : {}),
    ...(s.created ? { added: s.created } : {}),
    ...(s.parent?.id ? { above: s.parent.id } : {}),
    ...(links.length > 0 ? { links } : {}),
    ...(s.urls ? { asked: true as const } : {}),
  };
}
export const tagFacts = (t: Pick<StashTag, "id" | "name"> & Partial<StashTag>, whole = false): Facts => ({
  id: t.id, name: t.name,
  ...(t.aliases && (whole || t.aliases.length > 0) ? { also: t.aliases } : {}),
  ...(whole ? { whole: true as const } : {}),
  ...(t.created ? { added: t.created } : {}),
});

/** What these Scenes tell of their Performers, Studios and Tags, each once, and whether one an app lists has them. A Tag of which only the name is told has it as its id. */
export function factsOfScenes(scenes: readonly (RowScene | StashScene)[], isListed: (scene: RowScene) => boolean): Record<NameKind, Facts[]> {
  const found = { performer: new Map<string, Facts>(), studio: new Map<string, Facts>(), tag: new Map<string, Facts>() };
  for (const scene of scenes) {
    const seen = isListed(scene);
    const add = (to: Map<string, Facts>, id: string | undefined, name: string, facts: () => Facts) => {
      if (!id || !name) return;
      let one = to.get(id);
      if (!one) to.set(id, (one = facts()));
      if (seen) one.seen = true;
    };
    for (const { performer } of scene.performers) if (!(performer as RowPerformer).deleted) add(found.performer, performer.id, performer.name, () => performerFacts(performer));
    // The Studio above first: the one under it names it.
    for (const one of [scene.studio?.parent, scene.studio]) if (one) add(found.studio, one.id, one.name, () => studioFacts(one as ToldStudio));
    for (const tag of scene.tags) {
      const id = (tag as { id?: string }).id || tag.name;
      add(found.tag, id, tag.name, () => tagFacts({ ...tag, id }));
    }
  }
  return { performer: [...found.performer.values()], studio: [...found.studio.values()], tag: [...found.tag.values()] };
}

const DAY = 86_400_000;
const bornOf = (born: string): number => {
  const [, y, m, d] = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(born) ?? [];
  return y ? Number(y) * 10_000 + Number(m ?? 0) * 100 + Number(d ?? 0) : 0;
};
const daysOf = (time: string): number => {
  const ms = Date.parse(time);
  return ms > 0 ? Math.min(65_535, Math.floor(ms / DAY)) : 0;
};
export const bornText = (born: number): string | null => {
  if (born === 0) return null;
  const text = String(born);
  return `${text.slice(0, 4)}${text.slice(4, 6) === "00" ? "" : `-${text.slice(4, 6)}${text.slice(6) === "00" ? "" : `-${text.slice(6)}`}`}`;
};

/** A name as rows of several sources are found to share one: a Performer's words, a Studio's letters. */
const comparedName: Record<NameKind, (name: string) => string> = { performer: personName, studio: (name) => plain(withoutWebEnding(name)), tag: () => "" };
/** A name or web address as the table keeps it. */
export const numberOf = (text: string): number => fnv1a(text) >>> 0;
const numbersOf = (texts: (string | null)[]): number[] => [...new Set(texts.flatMap((t) => (t ? [numberOf(t)] : [])))];

const blank = (id: string, name: string): Draft => ({ id, name, also: [], note: "", values: {}, words: {}, names: [], links: [] });

/** What its source calls it, and its other names there, whichever its line begins with; and `latin`, the one of them that was chosen as the name in Latin letters: told of one that shows another's name (`LENT`) only with its `id`. */
export function ownNames({ id, name, also, values }: Pick<Draft, "name" | "also" | "values"> & { id?: string }): { name: string; also: string[]; latin?: string } {
  if (values.own === LATIN_NEXT) return { name, also, latin: also[0]! };
  if (values.own === SHOWN) return { name: also[0]!, also: [...also.slice(1), name], latin: name };
  if (!values.own) return { name, also };
  // Its own name is first of the others, and the Latin one next (`named`).
  const [own, ...others] = also;
  const latin = id && sourceOfId(id) === "javstash" && !isLatin(own!) ? others[0] : undefined;
  return { name: own!, also: others, ...(latin && isLatin(latin) ? { latin } : {}) };
}
/** A row of a Performer with the name to show at the head of its line: JAVStash's as chosen, or the one `lent` to it. `latin`: its name in Latin letters. */
export function named(draft: Draft, by: Names, lent?: string, latin = ownNames(draft).latin): Draft {
  const { name, also } = ownNames(draft);
  const { own: _, ...values } = draft.values;
  const shown = lent ?? nameShown({ name, ...(latin ? { latin } : {}) }, by);
  const latinFirst = latin ? [latin, ...also.filter((n) => n !== latin)] : also;
  if (shown === name && latin) return { ...draft, name, also: latinFirst, values: { ...values, own: LATIN_NEXT } };
  return shown === name ? { ...draft, name, also, values } : { ...draft, name: shown, also: [name, ...latinFirst.filter((n) => n !== shown)], values: { ...values, own: lent === undefined ? SHOWN : LENT } };
}

/** The row a table is to have for what was told now, from the one it has; null when nothing in it is new. `aboveNow`: the Studio a row is under now, by id. */
function draftedWith(kind: NameKind, had: Draft, told: Facts, by: Names, isNew: boolean, aboveNow: () => string | null): Draft | null {
  const { own: _, ...own } = had.values;
  const { latin: hadLatin, ...hadNames } = ownNames(had);
  const draft: Draft = { ...had, ...hadNames, values: own };
  const others = told.whole ? (told.also ?? []) : [...draft.also, ...(told.also ?? []), ...(draft.name === told.name ? [] : [draft.name])];
  const also = [...new Set(others.map((n) => n.trim()))].filter((n) => n !== "" && n !== told.name);
  const values = { ...draft.values };
  const words = { ...draft.words, ...told.words };
  if (told.born) values.born = bornOf(told.born);
  if (told.added) values.added = daysOf(told.added);
  if (told.career && told.career > 1900) values.career = Math.min(255, told.career - 1900);
  if (told.seen && !values.scenes) values.scenes = 1;
  if (told.asked && (!values.asked || values.asked === TO_ASK)) values.asked = daysOf(new Date().toISOString());
  const links = told.links ? numbersOf(told.links.map(kind === "studio" ? siteOf : linkOf)) : draft.links;
  const above = told.above && told.above !== (draft.above ?? aboveNow()) ? told.above : draft.above;
  const next: Draft = { id: told.id, name: told.name, also, note: told.note ?? draft.note, values, words, names: numbersOf([told.name, ...also].map(comparedName[kind])), links, ...(above ? { above } : {}), ...(told.is ?? draft.is ? { is: (told.is ?? draft.is)! } : {}) };
  if (kind !== "performer") return !isNew && same(draft, next) ? null : next;
  // What tells no addresses leaves the choice made by them, and that there was none to choose, but for an alias that is new.
  const isSameName = draft.name === told.name;
  const kept = hadLatin && isSameName && also.includes(hadLatin) ? hadLatin : latinIn({ id: told.id, name: told.name, aliases: isSameName && !hadLatin ? also.filter((n) => !draft.also.includes(n)) : also }).latin;
  const row = named(next, by, had.values.own === LENT ? had.name : undefined, told.latin === undefined ? kept : (told.latin ?? undefined));
  // Of the rows as they are kept: one that shows another's name does not keep that it has no Latin one.
  return !isNew && same(draft, next) && ownNames(row).latin === hadLatin ? null : row;
}

/** Whether two drafts of one row say the same, whatever the order of its other names. */
function same(a: Draft, b: Draft): boolean {
  return a.name === b.name && a.above === b.above && a.note === b.note && isAll(a.also, b.also) && isAll(a.links, b.links) && isEach(a.values, b.values) && isEach(a.words, b.words);
}
const isAll = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((v) => b.includes(v));
/** What is nothing is as good as not there. */
function isEach(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  for (const key in a) if ((a[key] || 0) !== (b[key] || 0)) return false;
  for (const key in b) if (b[key] && !a[key]) return false;
  return true;
}

/** A row anew: in place of the table's `row`, or of the one that came since at `added` (-1: neither). */
export interface Change {
  draft: Draft;
  row: number;
  added: number;
}
/** What a table, and the rows that came since (`state.ts`), lack of what was told. */
export function changesTo(kind: NameKind, table: Table, told: readonly Facts[], since?: { added: Table; replaced: ReadonlySet<number> }): Change[] {
  const by = table.head.by ?? since?.added.head.by ?? "latin";
  const byId = new Map<string, Change & { changed: boolean }>();
  const ids = told.flatMap((facts) => (facts.is ? [facts.id, facts.is] : [facts.id]));
  const [rows, newer] = [table.rowsOf(ids), since?.added.rowsOf(ids)];
  const added = since?.added;
  /** The `no` of the row an id is shown by, 0 for one there is none of, or without a name; -1 for one told now. */
  const shownBy = (id: string): number => {
    const told = byId.get(id);
    if (told && told.row === -1 && told.added === -1) return -1;
    const at = newer?.get(id);
    const [of, row] = at === undefined ? [table, rows.get(id)] : [added!, at];
    return row === undefined || of.isUnnamed(row) ? 0 : of.column("lead")[row]! || of.column("no")[row]!;
  };
  const idNumbered = (no: number): string | null => {
    const at = added?.rowNumbered(no) ?? -1;
    if (at !== -1) return added!.idOf(at);
    const row = table.rowNumbered(no);
    return row === -1 ? null : table.idOf(row);
  };
  for (const facts of told) {
    let one = byId.get(facts.id);
    if (!one) {
      const at = newer?.get(facts.id) ?? -1;
      const row = at === -1 ? (rows.get(facts.id) ?? -1) : -1;
      const isNew = at === -1 && row === -1;
      // A Tag known by a source's id needs no row of its name alone.
      if (isNew && facts.id === facts.name && (table.rowsNamed(facts.name).length > 0 || (added?.rowsNamed(facts.name).length ?? 0) > 0)) continue;
      one = { draft: isNew ? blank(facts.id, facts.name) : at !== -1 ? added!.draftOf(at) : table.draftOf(row), row, added: at, changed: isNew };
      byId.set(facts.id, one);
    }
    const { draft } = one;
    const isKnown = facts.asItWas && !(one.changed && one.row === -1 && one.added === -1);
    const told = isKnown ? { id: facts.id, name: ownNames(draft).name, ...(facts.seen ? { seen: true as const } : {}), ...(facts.asked ? { asked: true as const } : {}) } : facts;
    const next = draftedWith(kind, draft, told, by, one.changed && draft.names.length === 0, () => (one!.draft.values.above ? idNumbered(one!.draft.values.above) : null));
    if (next) [one.draft, one.changed] = [next, true];
    // One shown as itself that is another now.
    else if (told.is && !draft.values.lead && ![0, draft.values.no].includes(shownBy(told.is))) [one.draft, one.changed] = [{ ...draft, is: told.is }, true];
  }
  return [...byId.values()].filter((one) => one.changed);
}
