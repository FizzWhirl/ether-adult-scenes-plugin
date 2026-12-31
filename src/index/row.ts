// What the index keeps of a Scene: every value its Ether item can be filtered, searched or sorted
// by, apart from any setting. A value that depends on the genders the Performers screens list
// (`featured`, `ages`, the looks, `debuts`) is kept for each gender, and put together as a list is
// asked (`match.ts`). Read by the functions the item itself is built with (`catalogue/item.ts`), so
// the two cannot disagree.

import { isBarredTag, leftOutByAge } from "../catalogue/adults-only.ts";
import type { CatalogueFilters } from "../catalogue/filters.ts";
import { AGE_FIELDS, ageAt } from "../catalogue/ages.ts";
import { itemTitle, Looks, plainFields, releasedAt, rowWithoutControls, sceneDate, sceneDuration } from "../catalogue/item.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { ownNamed, type Person } from "../javstash/names.ts";
import type { RowScene } from "../stashdb/client.ts";
import type { SceneToIndex } from "./scene-index.ts";

/** The gender of a Performer who has none on their source. */
export const NO_GENDER = "NONE";
/** Whose looks a row made from an item alone has: always shown, as the item says them. */
export const AS_ITS_ITEM = "ITEM";

/** The fields whose values are kept as they are written, so that `values` can list them. */
export const LISTED_FIELDS = ["studio", "network", "tags", "performerIds"] as const;
export type ListedField = (typeof LISTED_FIELDS)[number];

/** The item's list fields that say what its Featured Performers are like. */
export const LOOKS = ["featured", "ages", "hair", "eyes", "ethnicity", "country", "breasts"] as const;
export const DEBUTS = "debuts";

/**
 * Two number fields and a text one the index has and an item has not, for What to import, which
 * judges a Performer without a gender too, and one born after the Scene (`keepScene`).
 */
const NO_GENDER_AGES = { youngest: "youngestNoGender", oldest: "oldestNoGender" } as const;
export const BORN_AFTER = "bornAfter";
/**
 * A text field of the index's own: "yes" for a Scene left out for a Performer's age
 * or a Tag (`catalogue/adults-only.ts`), which the ages in its row need not say. Of a row made from an item it says a Tag alone: the ages are there (`Part.underAge`).
 */
export const UNDER_AGE = "underAge";
/** Each gender's youngest and oldest age fields, a Performer's without one among them. */
export const ALL_AGE_FIELDS: Record<string, { youngest: string; oldest: string }> = { ...AGE_FIELDS, [NO_GENDER]: NO_GENDER_AGES };

interface GenderLooks {
  values: Partial<Record<(typeof LOOKS)[number], string[]>>;
  debut: boolean;
}

export interface IndexRow {
  id: string;
  title: string;
  /**
   * What a search finds a JAVStash Scene by besides its names: its product code, which its title leaves out, and its Performers' aliases,
   * as nearly all are named in Japanese there with their Latin name an alias. The other sources' rows have Ether's words alone.
   */
  also?: string[];
  /** Its product code, as its source writes it (`codeKey`). */
  code?: string;
  /** The product codes a Local Scene's file is named by, as `pairingCode` reads them. */
  fileCodes?: string[];
  /** Unix seconds; 0 with no date, as Ether stores it. */
  released: number;
  /** 0 with no date. A Scene of 1970-01-01 has this year and a `released` of 0. */
  year: number;
  /** When its source recorded it, in Unix seconds; 0 when not known. */
  added: number;
  /** The item's `index`: its length in seconds; 0 when not known. */
  length: number;
  /** The item's fields that no setting changes. */
  fields: Record<string, unknown>;
  /** By StashDB's gender (`NO_GENDER`), or `AS_ITS_ITEM`. */
  looks: Map<string, GenderLooks>;
  /** Whether its item has a `debuts` at all: a Local Scene's has none, neither "yes" nor "no". */
  saysDebuts: boolean;
}

const seconds = (time: string | null | undefined): number => {
  const ms = time ? Date.parse(time) : NaN;
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
};
const names = (v: unknown): string[] => (Array.isArray(v) ? v : []).map((x) => (typeof x === "object" && x !== null ? String((x as { name?: unknown }).name ?? "") : String(x)));

/** The looks among an item's fields. */
function looksIn(fields: Record<string, unknown>): GenderLooks {
  const values: GenderLooks["values"] = {};
  for (const key of LOOKS) if (fields[key] !== undefined) values[key] = names(fields[key]);
  return { values, debut: fields[DEBUTS] === "yes" };
}

const NOT_OWN: ReadonlySet<string> = new Set([...LOOKS, DEBUTS]);
const withoutLooks = (fields: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(fields).filter(([key]) => !NOT_OWN.has(key)));

const codeIn = (code: unknown): Pick<IndexRow, "code"> => (typeof code === "string" && code !== "" ? { code } : {});
const fileCodesIn = (codes: unknown): Pick<IndexRow, "fileCodes"> => (Array.isArray(codes) ? { fileCodes: codes.filter((c) => typeof c === "string") } : {});
function alsoOf(code: unknown, otherNames: string[]): Pick<IndexRow, "also"> {
  const also = [...(typeof code === "string" ? [code] : []), ...otherNames];
  return also.length > 0 ? { also } : {};
}

export function rowOf(given: SceneToIndex): IndexRow {
  if ("level" in given) {
    const { title, fields: named = {} } = ownNamed(given);
    // By its own Tags: of an English one of another record, that record's row speaks for the title.
    const fields = names(named.tags).some(isBarredTag) ? { ...named, [UNDER_AGE]: "yes" } : named;
    const hints = given.hints as { code?: unknown; fileCodes?: unknown; performerNames?: string[]; stash?: { performers?: Person[] } } | undefined;
    const latin = (hints?.stash?.performers ?? []).flatMap((p) => p.latin ?? []);
    return {
      id: given.id,
      title,
      // A Local Scene has the Latin names alone, of JAVStash's Performers it credits.
      ...(sourceOfId(given.id) === "javstash" ? alsoOf(hints?.code, [...new Set([...(hints?.performerNames ?? []), ...latin])]) : alsoOf(null, latin)),
      ...codeIn(hints?.code),
      ...fileCodesIn(hints?.fileCodes),
      released: given.released ?? 0,
      year: given.year ?? 0,
      added: seconds(given.etag),
      length: given.index ?? 0,
      fields: withoutLooks(fields),
      looks: new Map([[AS_ITS_ITEM, looksIn(fields)]]),
      saysDebuts: fields[DEBUTS] !== undefined,
    };
  }
  const scene = rowWithoutControls("scene" in given ? given.scene : given);
  const date = sceneDate(scene);
  const released = releasedAt(date);
  const performers: string[] = [];
  const byGender = new Map<string, { looks: Looks; featured: string[] }>();
  for (const { performer } of scene.performers) {
    const gender = performer.gender || NO_GENDER;
    let own = byGender.get(gender);
    if (!own) byGender.set(gender, (own = { looks: new Looks(date), featured: [] }));
    own.looks.add(performer);
    // As `performerPeople` has them: each name once.
    const name = performer.name.trim();
    if (name !== "" && !own.featured.includes(name)) own.featured.push(name);
    if (name !== "" && !performers.includes(name)) performers.push(name);
  }
  const looks = new Map<string, GenderLooks>();
  for (const [gender, { looks: { values, debut }, featured }] of byGender) looks.set(gender, { values: featured.length > 0 ? { featured, ...values } : values, debut });
  const fields: Record<string, unknown> = { performers, ...plainFields(scene) };
  if ("scene" in given) for (const [key, value] of Object.entries(given.fields)) if (!NOT_OWN.has(key)) fields[key] = value;
  agesForImport(scene, date, fields);
  if (leftOutByAge(scene)) fields[UNDER_AGE] = "yes";
  return {
    id: scene.id,
    title: itemTitle(scene),
    ...(sourceOfId(scene.id) === "javstash" ? alsoOf(scene.code, scene.performers.flatMap(({ performer }) => performer.aliases ?? [])) : {}),
    ...codeIn(scene.code),
    released: released ?? 0,
    year: released === undefined ? 0 : new Date(released * 1000).getUTCFullYear(),
    added: seconds(scene.created),
    length: sceneDuration(scene) ?? 0,
    fields,
    looks,
    saysDebuts: true,
  };
}

/** The index's own fields (`NO_GENDER_AGES`, `BORN_AFTER`). */
function agesForImport(scene: RowScene, date: string | null, fields: Record<string, unknown>): void {
  if (!date) return;
  const ages: number[] = [];
  const bornAfter = new Set<string>();
  for (const { performer: p } of scene.performers) {
    const age = p.birth_date ? ageAt(p.birth_date, date) : null;
    if (age === null) continue;
    if (age < 0) bornAfter.add(p.gender || NO_GENDER);
    else if (!p.gender) ages.push(age);
  }
  if (ages.length > 0) Object.assign(fields, { [NO_GENDER_AGES.youngest]: Math.min(...ages), [NO_GENDER_AGES.oldest]: Math.max(...ages) });
  if (bornAfter.size > 0) fields[BORN_AFTER] = [...bornAfter];
}

/** Whether a gender's looks show when these genders are listed (`listsPerformer`). */
export const showsLooks = (gender: string, listed: CatalogueFilters["list"]): boolean => gender === AS_ITS_ITEM || listed.length === 0 || listed.includes(gender);
