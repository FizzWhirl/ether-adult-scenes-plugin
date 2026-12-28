// What to import: which Scenes are held in Ether, and shown in lists, by their Performers' genders and
// ages, the Tags and Studios left out, and a shortest length; and which genders the Performers screens list.
//
// Every Scene a source answers with carries each Performer's gender, so each is checked as it is
// written (`keepScene`): one that fails is not written, and one written before is removed. Changing a
// choice makes the next sync read StashDB's days to import again (`filterKey`), like a change of item shape.
// The Scene index holds every Scene whatever the choice, and a list asks it for those kept (`index/what-to-import.ts`).

import type { Host, KindItemInput } from "../host.ts";
import type { StashDB, StashScene } from "../stashdb/client.ts";
import { leftOutByAge } from "./adults-only.ts";
import { ageAt } from "./ages.ts";
import { sceneDuration } from "./item.ts";
import { readApiKey, stashdbFor } from "../stashdb/key.ts";
import { javStashNow, readJavStashKey } from "../javstash/key.ts";
import { readThePornDBKey, thePornDBFor } from "../theporndb/key.ts";
import { readSettings, settingsForViewer } from "./settings.ts";

/** StashDB's Performer genders, as the settings list them. */
export const GENDER_VALUES = ["FEMALE", "MALE", "TRANSGENDER_FEMALE", "TRANSGENDER_MALE", "INTERSEX", "NON_BINARY"] as const;

export interface CatalogueFilters {
  /** Keep a Scene only if at least one Performer has one of these. Empty: no such rule. */
  keep: string[];
  /** Skip a Scene if any Performer has one of these. */
  drop: string[];
  /** The Performers screens (StashFlow's and Ether's Performers tab) list only these. Empty: everyone. */
  list: string[];
  /** Leave out Scenes with any of these Tags (StashDB names). */
  noTags?: string[];
  /** Leave out Scenes of these Studios, or of a Studio whose parent is one (StashDB names). */
  noStudios?: string[];
  /** Leave out Scenes shorter than this many minutes, when their length is known; 0 or absent: any. */
  minMinutes?: number;
  /**
   * Leave out Scenes where a Performer of a Required gender (`keep`; every Performer when none is
   * Required) with a known age was younger, or older, on the Scene's date; 0 or absent: any.
   */
  minAge?: number;
  maxAge?: number;
}

export const NO_FILTERS: CatalogueFilters = { keep: [], drop: [], list: [] };

/** The settings beside the genders'. */
export const IMPORT_SETTINGS = { noTags: "excludeTags", noStudios: "excludeStudios", minMinutes: "minMinutes", minAge: "minAge", maxAge: "maxAge" } as const;

/** Each gender's setting (2026-11-24): `required`, `allowed` (the default) or `excluded`. */
export const GENDER_SETTING = (g: (typeof GENDER_VALUES)[number]) => `gender${GENDER_KEYS[g]}`;

/** A text list as the settings form keeps it: an array, or one string of comma-separated names. */
function names(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return [...new Set(raw.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()))].sort();
}
const whole = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * Each gender's suffix in settings: one dropdown per gender for the import, `genderFemale`
 * (required, allowed or excluded).
 */
const GENDER_KEYS: Record<(typeof GENDER_VALUES)[number], string> = {
  FEMALE: "Female",
  MALE: "Male",
  TRANSGENDER_FEMALE: "TransFemale",
  TRANSGENDER_MALE: "TransMale",
  INTERSEX: "Intersex",
  NON_BINARY: "NonBinary",
};

/**
 * The setting for the Performers screens' list: the genders picked, as `GENDER_VALUES`. Left
 * empty, the screens list the Required genders, or everyone when none is Required: an Owner who
 * requires a gender nearly always wants that one listed, and the rule alone cannot tell two Allowed
 * genders apart, so the pick is there to overrule it.
 */
const LIST_GENDERS_SETTING = "listGenders";

/** The genders the Performers screens list (empty: everyone), given the Required ones. */
function listedGenders(picked: unknown, required: string[]): string[] {
  const chosen = names(picked);
  const list = GENDER_VALUES.filter((g) => chosen.includes(g));
  return list.length > 0 ? list : required;
}

/** What to import, as the Owner set it. Throws when the settings cannot be read (`readSettings`). */
export const readFilters = async (host: Host): Promise<CatalogueFilters> => filtersIn(await readSettings(host));

/** What to import in these settings. */
export function filtersIn(s: Record<string, unknown>): CatalogueFilters {
  const chosen = (value: string) => GENDER_VALUES.filter((g) => s[GENDER_SETTING(g)] === value);
  const keep = chosen("required");
  const out: CatalogueFilters = { keep, drop: chosen("excluded"), list: listedGenders(s[LIST_GENDERS_SETTING], keep) };
  const minAge = whole(s[IMPORT_SETTINGS.minAge]);
  const maxAge = whole(s[IMPORT_SETTINGS.maxAge]);
  if (minAge) out.minAge = minAge;
  if (maxAge) out.maxAge = maxAge;
  const minMinutes = whole(s[IMPORT_SETTINGS.minMinutes]);
  const noTags = names(s[IMPORT_SETTINGS.noTags]);
  const noStudios = names(s[IMPORT_SETTINGS.noStudios]);
  if (minMinutes) out.minMinutes = minMinutes;
  if (noTags.length) out.noTags = noTags;
  if (noStudios.length) out.noStudios = noStudios;
  return out;
}

/** What to import, for a Viewer's request: as last read while the settings cannot be; no filter when they never were (`settingsForViewer`). */
export const filtersForViewer = async (host: Host): Promise<CatalogueFilters> => {
  const settings = await settingsForViewer(host);
  return settings ? filtersIn(settings) : NO_FILTERS;
};

/** The genders a Viewer's Performers screens list. */
export const listedForViewer = async (host: Host): Promise<string[]> => (await filtersForViewer(host)).list;

/** Whether any of the Tag, Studio, length or age filters is set. */
const narrows = (f: CatalogueFilters) => !!(f.minMinutes || f.minAge || f.maxAge || f.noTags?.length || f.noStudios?.length);

/** What decides which Scenes are in the catalogue; a change means reading the days to import again. */
export function filterKey(f: CatalogueFilters): string {
  const genders = f.keep.length === 0 && f.drop.length === 0 ? "" : `keep=${f.keep.join(",")};drop=${f.drop.join(",")}`;
  if (!narrows(f)) return genders;
  const others = JSON.stringify({ m: f.minMinutes ?? 0, a: f.minAge ?? 0, b: f.maxAge ?? 0, t: f.noTags ?? [], s: f.noStudios ?? [] });
  return `${genders || "keep=;drop="};more=${others}`;
}

/** The filters a `filterKey` was made from; "" (or absent) is no filters. */
export function filtersOfKey(key: string | undefined): CatalogueFilters {
  const m = key ? /^keep=([^;]*);drop=([^;]*)(?:;more=(.*))?$/.exec(key) : null;
  if (!m) return NO_FILTERS;
  const list = (s: string) => s.split(",").filter((v) => v !== "");
  const out: CatalogueFilters = { keep: list(m[1]!), drop: list(m[2]!), list: [] };
  if (m[3]) {
    try {
      const s = JSON.parse(m[3]) as { m?: number; a?: number; b?: number; t?: string[]; s?: string[] };
      if (s.m) out.minMinutes = s.m;
      if (s.a) out.minAge = s.a;
      if (s.b) out.maxAge = s.b;
      if (s.t?.length) out.noTags = s.t;
      if (s.s?.length) out.noStudios = s.s;
    } catch {
      // Unreadable: as none.
    }
  }
  return out;
}

/** Whether every Tag and Studio `now` leaves out was left out by `before`. */
export const leavesOutNoMore = (before: Pick<CatalogueFilters, "noTags" | "noStudios">, now: Pick<CatalogueFilters, "noTags" | "noStudios">): boolean =>
  (now.noTags ?? []).every((t) => (before.noTags ?? []).includes(t)) && (now.noStudios ?? []).every((t) => (before.noStudios ?? []).includes(t));

/**
 * Whether every Scene `before` kept is still kept by `now`. Checked on the sets, not per Scene, so it may say
 * no when none is lost, never the reverse.
 */
export function keepsAllOf(before: CatalogueFilters, now: CatalogueFilters): boolean {
  const wider =
    leavesOutNoMore(before, now) &&
    (now.minMinutes ?? 0) <= (before.minMinutes ?? 0) &&
    (now.minAge ?? 0) <= (before.minAge ?? 0) &&
    (!now.maxAge || (!!before.maxAge && now.maxAge >= before.maxAge));
  if (!wider) return false;
  // The ages judge the Required genders' Performers, or everyone when none is Required.
  const judgesNoMore = before.keep.length === 0 || (now.keep.length > 0 && now.keep.every((g) => before.keep.includes(g)));
  if ((now.minAge || now.maxAge) && !judgesNoMore) return false;
  const none = (f: CatalogueFilters) => f.keep.length === 0 && f.drop.length === 0;
  if (none(now)) return true;
  if (none(before)) return false;
  const dropsNoMore = now.drop.every((g) => before.drop.includes(g));
  const keepsWider = now.keep.length === 0 || (before.keep.length > 0 && before.keep.every((g) => now.keep.includes(g)));
  return dropsNoMore && keepsWider;
}

/** Whether `now` may keep a Scene that `before` left out: a walk made with `before` is then made again. */
export const mayKeepMore = (before: CatalogueFilters, now: CatalogueFilters): boolean => !keepsAllOf(now, before);

/**
 * Whether a Scene belongs in the catalogue. One the plugin leaves out for a Performer's age never
 * does, whatever is chosen (`adults-only.ts`). With any gender rule set, a Scene whose Performers
 * have no gender on StashDB (or that lists none) is skipped: nothing shows that it matches.
 */
export function keepScene(scene: StashScene, f: CatalogueFilters): boolean {
  if (leftOutByAge(scene)) return false;
  if (narrows(f) && !passes(scene, f)) return false;
  if (f.keep.length === 0 && f.drop.length === 0) return true;
  const present = new Set(scene.performers.flatMap(({ performer }) => (performer.gender ? [performer.gender] : [])));
  if (present.size === 0) return false;
  if (f.keep.length > 0 && !f.keep.some((g) => present.has(g))) return false;
  return !f.drop.some((g) => present.has(g));
}

/** Whether a held Scene has a Tag, or is of a Studio or parent Studio, left out: `passes`' rule on what its item says. */
export function hasNameLeftOut(item: { fields?: KindItemInput["fields"] }, f: Pick<CatalogueFilters, "noTags" | "noStudios">): boolean {
  const { tags, studio, network } = item.fields ?? {};
  if (f.noTags?.length && Array.isArray(tags) && tags.some((t) => f.noTags!.includes(t))) return true;
  return !!f.noStudios?.length && [studio, network].some((name) => typeof name === "string" && f.noStudios!.includes(name));
}

/** The Tag, Studio, length and age filters on one Scene. */
function passes(scene: StashScene, f: CatalogueFilters): boolean {
  if (f.noTags?.length && scene.tags.some((t) => f.noTags!.includes(t.name))) return false;
  if (f.noStudios?.length && scene.studio && (f.noStudios.includes(scene.studio.name) || (scene.studio.parent && f.noStudios.includes(scene.studio.parent.name)))) return false;
  if (f.minMinutes) {
    const seconds = sceneDuration(scene);
    if (seconds !== null && seconds < f.minMinutes * 60) return false;
  }
  if (f.minAge || f.maxAge) {
    // Performers of a Required gender (or all, when none is), each on the Scene's date; no birth date, no judgement.
    const date = scene.release_date ?? scene.production_date;
    for (const { performer: p } of scene.performers) {
      if (!date || !p.birth_date || (f.keep.length > 0 && !(p.gender && f.keep.includes(p.gender)))) continue;
      const age = ageAt(p.birth_date, date);
      if (age === null) continue;
      if ((f.minAge && age < f.minAge) || (f.maxAge && age > f.maxAge)) return false;
    }
  }
  return true;
}

/** At most this many names left out are asked of ThePornDB by Test: each is a request of its paced pool. */
const THEPORNDB_NAMES_ASKED = 4;

/**
 * The Tag and Studio names left out that the install's Catalogue sources do not know, for the Test
 * button: an unknown one leaves nothing out. Each is asked of the sources with a key, StashDB, then JAVStash
 * (a request for the Tags and one for the Studios), then ThePornDB (its exact name, at once, `getNow`, at most
 * `THEPORNDB_NAMES_ASKED` of them): each those the ones before it lack. Named is one they all lack; one that
 * JAVStash or ThePornDB could not be asked about is not. Null when every name is known,
 * or none is set, or no source has a key.
 */
export async function leftOutNamesNote(host: Host, given?: StashDB): Promise<string | null> {
  const f = await readFilters(host);
  if (!f.noTags?.length && !f.noStudios?.length) return null;
  const key = given ? null : await readApiKey(host);
  const db = given ?? (key ? stashdbFor(host, key) : null);
  const asked: string[] = [];
  let tags = [...(f.noTags ?? [])];
  let studios = [...(f.noStudios ?? [])];
  // Each source is asked for the names those before it lack.
  const missing = async (list: string[], find: (n: string[]) => Promise<({ name: string } | null)[]>) =>
    list.length ? (await find(list)).flatMap((x, i) => (x ? [] : [list[i]!])) : [];
  if (db) {
    asked.push("StashDB");
    tags = await missing(tags, (n) => db.tagsNamed(n));
    studios = await missing(studios, (n) => db.studiosNamed(n));
  }
  const javKey = tags.length || studios.length ? await readJavStashKey(host) : null;
  if (javKey) {
    asked.push("JAVStash");
    const jav = javStashNow(host, javKey);
    // Names it could not be asked about are not named.
    tags = await missing(tags, (n) => jav.tagsNamed(n)).catch(() => []);
    studios = await missing(studios, (n) => jav.studiosNamed(n)).catch(() => []);
  }
  const token = tags.length || studios.length ? await readThePornDBKey(host) : null;
  if (token) {
    asked.push("ThePornDB");
    const tpdb = thePornDBFor(host, token);
    let requests = 0;
    // Whether ThePornDB surely lacks the name: false when it holds it, or could not be asked.
    const lacks = async (path: "/tags" | "/sites", name: string) => {
      if (requests++ >= THEPORNDB_NAMES_ASKED) return false;
      try {
        const answer = await tpdb.getNow<{ data?: { name?: unknown }[] }>(path, { q: name, page: 1, per_page: 25 });
        return !(answer?.data ?? []).some((x) => typeof x.name === "string" && x.name.trim().toLowerCase() === name.toLowerCase());
      } catch {
        return false;
      }
    };
    const surelyLacked = async (path: "/tags" | "/sites", names: string[]) => {
      const out: string[] = [];
      for (const name of names) if (await lacks(path, name)) out.push(name);
      return out;
    };
    tags = await surelyLacked("/tags", tags);
    studios = await surelyLacked("/sites", studios);
  }
  if (asked.length === 0) return null;
  const who = asked.length === 1 ? `${asked[0]} does not know` : asked.length === 2 ? `neither ${asked[0]} nor ${asked[1]} knows` : `none of ${asked.slice(0, -1).join(", ")} and ${asked.at(-1)} knows`;
  const out: string[] = [];
  if (tags.length) out.push(`Tags ${who}: ${tags.join(", ")}.`);
  if (studios.length) out.push(`Studios ${who}: ${studios.join(", ")}.`);
  return out.length ? `What to import: ${out.join(" ")} Check the spelling.` : null;
}

/** Whether a Performer shows in Performer lists. One with no gender shows unless lists are limited. */
export function listsPerformer(gender: string | null | undefined, f: CatalogueFilters): boolean {
  return f.list.length === 0 || (!!gender && f.list.includes(gender));
}
