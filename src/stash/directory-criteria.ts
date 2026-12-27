// Stash's criteria for Performers, Studios and Tags as StashDB's query (`directoryCriteria`), and that query tested
// on a row at hand (`checkedHere`), for the lists StashDB cannot search: a Viewer's starred and rated rows. What the
// first writes the second reads, key for key.

import type { NameKind } from "../catalogue/kind.ts";
import type { StashPerformer, StashStudio, StashTag } from "../stashdb/client.ts";
import { asksNothing, idsOf, isSet, passes, UnsupportedFilter, withModifier, type DateCriterion, type IntCriterion, type StringCriterion } from "./criteria.ts";

const ENUM = (v: string) => v.trim().toUpperCase().replace(/[\s-]+/g, "_");
const SIMPLE = ["EQUALS", "NOT_EQUALS", "GREATER_THAN", "LESS_THAN"];

/** A Stash int criterion as StashDB's, which has one value and no BETWEEN. */
function intInput(c: IntCriterion, what: string) {
  if (typeof c.value !== "number" || !SIMPLE.includes(c.modifier ?? "EQUALS")) throw new UnsupportedFilter(withModifier(what, c.modifier));
  return { value: c.value, modifier: c.modifier ?? "EQUALS" };
}

function textValue(c: StringCriterion, what: string, modifiers = ["EQUALS", "INCLUDES"]): string {
  if (!c.value?.trim() || !modifiers.includes(c.modifier ?? "EQUALS")) throw new UnsupportedFilter(withModifier(what, c.modifier));
  return c.value.trim();
}

/** Criteria StashDB has no way to ask, by Stash name, in StashFlow's words. */
const DIRECTORY_LABELS: Record<string, string> = {
  tags: "tags", groups: "groups", url: "URL", tag_count: "number of tags", scene_count: "number of Scenes",
  image_count: "number of images", gallery_count: "number of galleries", play_count: "play count", o_counter: "O-count",
  weight: "weight", penis_length: "penis length", details: "details", measurements: "measurements", circumcised: "circumcision",
  death_year: "year of death", is_missing: "missing data", stash_id_endpoint: "StashDB id", created_at: "date added",
  updated_at: "date updated", custom_fields: "custom fields", sort_name: "sort name", description: "description",
  performer_count: "number of Performers", studio_count: "number of Studios", group_count: "number of groups",
  marker_count: "number of markers", parent_count: "number of parent tags", child_count: "number of children",
  children: "child tags", organized: "organized",
};

/**
 * Stash Performer, Studio or Tag criteria as StashDB query input. Criteria answered from the
 * Viewer's own data (favourites, rating) are left to the caller; any other StashDB cannot ask
 * throws `UnsupportedFilter`.
 */
export function directoryCriteria(kind: NameKind, criteria: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(criteria)) {
    if (!isSet(raw) || raw === false || asksNothing(raw)) continue;
    if (key === "filter_favorites" || key === "favorite" || key === "rating100") continue;
    // Checked on the rows themselves (`countTests`).
    if (key === "scene_count" || key === "marker_count") continue;
    const c = raw as IntCriterion & StringCriterion & DateCriterion;
    switch (`${kind}:${key}`) {
      case "performer:name":
      case "studio:name":
      case "tag:name":
        out.name = textValue(c, "name");
        break;
      // StashDB ignores `alias` (2026-11-25); `names` matches names and aliases by part.
      case "performer:aliases":
        out.names = textValue(c, "aliases");
        break;
      case "tag:aliases":
      case "studio:aliases":
        out.names = textValue(c, "aliases");
        break;
      case "performer:disambiguation":
        out.disambiguation = { value: textValue(c, "disambiguation", ["EQUALS", "NOT_EQUALS", "INCLUDES", "EXCLUDES"]), modifier: c.modifier ?? "EQUALS" };
        break;
      case "performer:gender": {
        const g = raw as { value?: unknown; value_list?: unknown[]; modifier?: string };
        const list = g.value_list ?? (typeof g.value === "string" ? [g.value] : []);
        if (list.length !== 1 || !["EQUALS", "INCLUDES"].includes(g.modifier ?? "EQUALS")) throw new UnsupportedFilter("more than one gender, or excluding one");
        out.gender = String(list[0]);
        break;
      }
      case "performer:country":
        out.country = { value: textValue(c, "country", ["EQUALS", "NOT_EQUALS", "INCLUDES", "EXCLUDES"]), modifier: c.modifier ?? "EQUALS" };
        break;
      case "performer:ethnicity":
        out.ethnicity = ENUM(textValue(c, "ethnicity", ["EQUALS"]));
        break;
      case "performer:eye_color":
      case "performer:hair_color":
        out[key] = { value: ENUM(textValue(c, key.replace("_", " "), ["EQUALS", "NOT_EQUALS"])), modifier: c.modifier ?? "EQUALS" };
        break;
      case "performer:fake_tits": {
        const v = textValue(c, "breast type", ["EQUALS", "NOT_EQUALS"]).toLowerCase();
        out.breast_type = { value: /natural|no/.test(v) ? "NATURAL" : "FAKE", modifier: c.modifier ?? "EQUALS" };
        break;
      }
      case "performer:height_cm":
        out.height = intInput(c, "height");
        break;
      case "performer:birth_year":
        out.birth_year = intInput(c, "birth year");
        break;
      case "performer:age":
        out.age = intInput(c, "age");
        break;
      case "performer:career_start":
      case "performer:career_end": {
        const year = Number(String(c.value ?? "").slice(0, 4));
        if (!year) throw new UnsupportedFilter(key.replace("_", " "));
        out[`${key}_year`] = intInput({ value: year, modifier: c.modifier }, key.replace("_", " "));
        break;
      }
      case "performer:birthdate":
      case "performer:death_date": {
        if (!c.value || !SIMPLE.includes(c.modifier ?? "EQUALS")) throw new UnsupportedFilter(withModifier(key.replace("_", " "), c.modifier));
        out[key === "birthdate" ? "birthdate" : "deathdate"] = { value: String(c.value).slice(0, 10), modifier: c.modifier ?? "EQUALS" };
        break;
      }
      case "performer:tattoos":
      case "performer:piercings": {
        if (c.modifier === "IS_NULL" || c.modifier === "NOT_NULL") out[key] = { modifier: c.modifier };
        else out[key] = { location: textValue(c, key), modifier: "INCLUDES" };
        break;
      }
      case "performer:studios": {
        const ids = idsOf(raw);
        if (ids.length !== 1) throw new UnsupportedFilter("more than one Studio");
        out.studio_id = ids[0];
        break;
      }
      case "studio:parents": {
        const ids = idsOf(raw);
        if (ids.length > 0) out.parent = { value: ids, modifier: "INCLUDES" };
        break;
      }
      case "performer:ignore_auto_tag":
      case "studio:ignore_auto_tag":
      case "tag:ignore_auto_tag":
        break;
      default:
        throw new UnsupportedFilter(DIRECTORY_LABELS[key] ?? key.replace(/_/g, " "));
    }
  }
  return out;
}

const lower = (v: unknown) => (typeof v === "string" ? v.toLowerCase() : "");

/** A StashDB string criterion (`{value, modifier}`) tested on one value. */
function textTest(c: { value?: unknown; modifier?: string }, actual: string | null | undefined): boolean {
  const a = lower(actual);
  const v = lower(c.value);
  switch (c.modifier ?? "EQUALS") {
    case "EQUALS":
      return a === v;
    case "NOT_EQUALS":
      return a !== v;
    case "INCLUDES":
      return a.includes(v);
    case "EXCLUDES":
      return !a.includes(v);
    case "IS_NULL":
      return !actual;
    case "NOT_NULL":
      return !!actual;
    default:
      return false;
  }
}

/** Whole years between a `YYYY-MM-DD` birth date and today, as StashDB's age filter counts. */
function ageOf(birth: string | null | undefined): number | null {
  const m = birth ? /^(\d{4})-(\d{2})-(\d{2})/.exec(birth) : null;
  if (!m) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - Number(m[1]);
  if (now.getUTCMonth() + 1 < Number(m[2]) || (now.getUTCMonth() + 1 === Number(m[2]) && now.getUTCDate() < Number(m[3]))) age--;
  return age;
}

/** A date criterion on `YYYY-MM-DD` strings, which compare in order. */
function dateTest(c: { value?: unknown; modifier?: string }, actual: string | null | undefined): boolean {
  if (!actual) return false;
  const a = actual.slice(0, 10);
  const v = String(c.value ?? "");
  switch (c.modifier ?? "EQUALS") {
    case "EQUALS":
      return a === v;
    case "NOT_EQUALS":
      return a !== v;
    case "GREATER_THAN":
      return a > v;
    case "LESS_THAN":
      return a < v;
    default:
      return false;
  }
}

const modList = (list: unknown): { location: string; description: string | null }[] => (Array.isArray(list) ? list : []);

/** `localMatch`, or null when a criterion can be checked only by StashDB. */
export function checkedHere<T>(asked: Record<string, unknown>): ((row: T) => boolean) | null {
  try {
    return localMatch(asked) as unknown as (row: T) => boolean;
  } catch (caught) {
    if (caught instanceof UnsupportedFilter) return null;
    throw caught;
  }
}

/**
 * StashDB query input (as `directoryCriteria` builds it) as a test on one StashDB row, for lists
 * StashDB cannot search: the Viewer's favourites and rated rows. Every criterion must pass.
 */
export function localMatch(input: Record<string, unknown>): (row: StashPerformer | StashStudio | StashTag) => boolean {
  const tests = Object.entries(input).map(([key, c]): ((row: Record<string, any>) => boolean) => {
    const crit = c as { value?: unknown; modifier?: string; location?: string };
    switch (key) {
      case "name":
        // JAVStash's by both names, so that the setting of which is shown changes nothing.
        return (r) => [r.name, r.latin ?? ""].some((name) => lower(name).includes(lower(c)));
      case "alias":
        return (r) => (r.aliases ?? []).some((a: string) => lower(a).includes(lower(c)));
      case "names":
        return (r) => [r.name, ...(r.aliases ?? [])].some((a: string) => lower(a).includes(lower(c)));
      case "disambiguation":
      case "country":
        return (r) => textTest(crit, r[key]);
      case "gender":
      case "ethnicity":
        return (r) => r[key] === c;
      case "eye_color":
      case "hair_color":
      case "breast_type":
        return (r) => textTest(crit, r[key]);
      case "height":
        return (r) => passes(crit as IntCriterion, r.height ?? null);
      case "birth_year":
        return (r) => passes(crit as IntCriterion, r.birth_date ? Number(String(r.birth_date).slice(0, 4)) : null);
      case "age":
        return (r) => passes(crit as IntCriterion, ageOf(r.birth_date));
      case "career_start_year":
      case "career_end_year":
        return (r) => passes(crit as IntCriterion, r[key] ?? null);
      case "birthdate":
        return (r) => dateTest(crit, r.birth_date);
      case "deathdate":
        return (r) => dateTest(crit, r.death_date);
      case "tattoos":
      case "piercings": {
        if (crit.modifier === "IS_NULL") return (r) => modList(r[key]).length === 0;
        if (crit.modifier === "NOT_NULL") return (r) => modList(r[key]).length > 0;
        const want = lower(crit.location);
        return (r) => modList(r[key]).some((m) => lower(m.location).includes(want) || lower(m.description).includes(want));
      }
      case "parent": {
        const ids = (crit.value as string[] | undefined) ?? [];
        return (r) => ids.includes(r.parent?.id);
      }
      default:
        // `studio_id`: a Performer's Studios are not read for a list; checking them would cost a
        // StashDB request per row.
        throw new UnsupportedFilter("a Studio together with favourites or your rating");
    }
  });
  return (row) => tests.every((t) => t(row as Record<string, any>));
}
