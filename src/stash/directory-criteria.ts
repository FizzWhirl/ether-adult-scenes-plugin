// Stash's criteria for Performers, Studios and Tags as a stash-box's query (`directoryCriteria`), and that query as what is asked of the
// lists' own table (`tableCriteria`). What the table does not know is left to the source: asked of it, or tested on the rows it gives
// (`localMatch`) for a Viewer's starred and rated ones.

import type { NameKind } from "../catalogue/kind.ts";
import type { Ask } from "../directory/find.ts";
import type { StashPerformer } from "../stashdb/client.ts";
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

type Text = { value?: unknown; modifier?: string };
/** A word of the table's as a test: one nobody told passes no test but for that. */
const wordTest = (c: Text) => (word: string | null) => (word === null ? c.modifier === "IS_NULL" : textTest({ ...c, value: ENUM(String(c.value ?? "")) }, word));

const day = (date: unknown): number => Number(String(date ?? "").replace(/-/g, "").padEnd(8, "0"));
/** `YYYYMMDD`, a part not known 00: what compares as the dates do. */
const bornTest = ({ value, modifier = "EQUALS" }: Text) => (born: number) =>
  born !== 0 && { EQUALS: born === day(value), NOT_EQUALS: born !== day(value), GREATER_THAN: born > day(value), LESS_THAN: born < day(value) }[modifier] === true;

/**
 * A query (`directoryCriteria`) as the table's, and what of it the table cannot judge: `left`. A row of which the thing asked is not
 * known is left out.
 */
export function tableCriteria(asked: Record<string, unknown>): { ask: Pick<Ask, "named" | "numbers" | "worded" | "note" | "above">; left: Record<string, unknown> } {
  const left: Record<string, unknown> = {};
  const named: NonNullable<Ask["named"]> = [];
  const worded: NonNullable<Ask["worded"]> = {};
  const born: ((n: number) => boolean)[] = [];
  const ask: ReturnType<typeof tableCriteria>["ask"] = {};
  const now = new Date();
  const today = now.getUTCFullYear() * 10_000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
  for (const [key, c] of Object.entries(asked)) {
    const text = c as Text;
    const int = c as IntCriterion;
    switch (key) {
      case "name":
      case "names":
        named.push({ words: String(c), first: key === "name" });
        break;
      case "disambiguation":
        ask.note = (note) => textTest(text, note);
        break;
      case "gender":
        worded.gender = (word) => word === ENUM(String(c));
        break;
      case "ethnicity":
        worded.ethnicity = (word) => word === c;
        break;
      case "country":
        worded.country = wordTest(text);
        break;
      case "eye_color":
        worded.eyes = wordTest(text);
        break;
      case "hair_color":
        worded.hair = wordTest(text);
        break;
      case "breast_type":
        worded.breasts = wordTest(text);
        break;
      case "birthdate":
        born.push(bornTest(text));
        break;
      case "birth_year":
        born.push((n) => passes(int, n === 0 ? null : Math.floor(n / 10_000)));
        break;
      case "age":
        // Of a whole birthday alone.
        born.push((n) => passes(int, n % 100 === 0 ? null : Math.floor((today - n) / 10_000)));
        break;
      case "career_start_year":
        ask.numbers = { career: (n) => passes(int, n === 0 ? null : 1900 + n) };
        break;
      case "parent":
        ask.above = (text.value as string[] | undefined) ?? [];
        break;
      default:
        left[key] = c;
    }
  }
  if (named.length > 0) ask.named = named;
  if (Object.keys(worded).length > 0) ask.worded = worded;
  if (born.length > 0) ask.numbers = { ...ask.numbers, born: (n) => born.every((passes) => passes(n)) };
  return { ask, left };
}

/** What the table leaves of a query (`tableCriteria`) as a test on a source's own row of a Performer. Every criterion must pass. */
export function localMatch(left: Record<string, unknown>): (row: StashPerformer) => boolean {
  const tests = Object.entries(left).map(([key, c]): ((row: StashPerformer) => boolean) => {
    const crit = c as { value?: unknown; modifier?: string; location?: string };
    switch (key) {
      case "height":
        return (r) => passes(crit as IntCriterion, r.height ?? null);
      case "career_end_year":
        return (r) => passes(crit as IntCriterion, r.career_end_year ?? null);
      case "deathdate":
        return (r) => dateTest(crit, r.death_date);
      case "tattoos":
      case "piercings": {
        if (crit.modifier === "IS_NULL") return (r) => modList(r[key]).length === 0;
        if (crit.modifier === "NOT_NULL") return (r) => modList(r[key]).length > 0;
        const want = lower(crit.location);
        return (r) => modList(r[key]).some((m) => lower(m.location).includes(want) || lower(m.description).includes(want));
      }
      default:
        // `studio_id`: a Performer's Studios are not read for a list; checking them would cost a request a row.
        throw new UnsupportedFilter("a Studio together with favourites or your rating");
    }
  });
  return (row) => tests.every((t) => t(row));
}
