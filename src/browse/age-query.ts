// An Age in the Scene asked of a Scene's Performers, as filters of the numbers a Scene carries.
//
// Every Scene carries each gender's youngest and oldest Age in the Scene as numbers (`AGE_FIELDS`,
// item shape 12). "Every Performer of these genders with a known age is between lo and hi" is then:
// the Scene has a number of one of the genders, no gender's youngest is under lo, and none's
// oldest is over hi. A range never matches a Scene without the field, so a gender the Scene does not have rules nothing out.
// The opposite ("no men over 50", `noAgeWithin`) is exclusions alone, and so is a gender left out altogether
// ("no men", `noneCredited`), of the text field `genders`.

import { AGE_FIELDS, MAX_AGE } from "../catalogue/ages.ts";
import { GENDERS, UNKNOWN_AGE_GENDERS_FIELD } from "../catalogue/item.ts";
import type { AgesAsked, BrowseFacetAlt, KindBrowseQuery } from "../host.ts";
import { writeRange } from "./number-range.ts";

/** What an age adds to a browse; each part is merged into the query's own. */
interface AgeParts {
  empty: Record<string, boolean>;
  anyOf: BrowseFacetAlt[][];
  excludeFacets: Record<string, string[]>;
}

/** "Has a value" as an any-of alternative, which takes values only; a stored 0 is one (`number-range.ts`). */
const HAS_VALUE = "0..";

const fieldsOf = (genders: string[]) => genders.flatMap((g) => (AGE_FIELDS[g] ? [AGE_FIELDS[g]] : []));

/**
 * The browse parts for "every Performer of these genders with a known age is in range".
 *
 * One gender: its numbers are there (`empty`). Several: any one's are, as an any-of group of "has
 * a value".
 */
function everyAgeWithin(asked: AgesAsked): AgeParts {
  const fields = fieldsOf(asked.genders);
  const parts: AgeParts = { empty: {}, anyOf: [], excludeFacets: {} };
  if (fields.length === 1) parts.empty[fields[0]!.youngest] = false;
  else parts.anyOf.push(fields.map((f) => ({ field: f.youngest, values: [HAS_VALUE] })));
  for (const f of fields) {
    parts.excludeFacets[f.youngest] = [writeRange(-Infinity, asked.lo - 1)];
    // Above the top too when it is the oldest age a filter can name (`MAX_AGE`): an older one is
    // recorded as it is (a birth date of 1850), and "over 40" lists no one recorded as 174.
    parts.excludeFacets[f.oldest] = [writeRange(asked.hi + 1, Infinity)];
  }
  if (asked.holes?.length) parts.excludeFacets.ages = asked.holes.map(String);
  if (asked.strict) parts.excludeFacets[UNKNOWN_AGE_GENDERS_FIELD] = asked.genders.flatMap((g) => (GENDERS[g] ? [GENDERS[g]] : []));
  return parts;
}

/**
 * The browse parts for the opposite question: no Performer of these genders is known to be `lo` to
 * `hi`. A Scene without the genders passes, so nothing is asked to be there: exclusions alone.
 * Up to the oldest age a search can name, a gender's oldest alone says it (one of them is `lo` or
 * over). Between two ages, the Scene is left out when the gender's youngest or its oldest is one
 * of them: two numbers cannot say who is between them, so three of a gender aged below, inside and
 * above the range pass. No age (lo > hi) leaves nothing out.
 */
function noAgeWithin(asked: AgesAsked): AgeParts {
  const parts: AgeParts = { empty: {}, anyOf: [], excludeFacets: {} };
  if (asked.lo > asked.hi) return parts;
  const toTheTop = asked.hi >= MAX_AGE;
  for (const f of fieldsOf(asked.genders)) {
    parts.excludeFacets[f.oldest] = [writeRange(asked.lo, toTheTop ? Infinity : asked.hi)];
    if (!toTheTop) parts.excludeFacets[f.youngest] = [writeRange(asked.lo, asked.hi)];
  }
  return parts;
}

/**
 * The browse parts for a gender left out altogether: the Scene's `genders` (every credited
 * Performer's gender, as `GENDERS` spells it) holds none of them. One exclusion of a text field.
 */
function noneCredited(asked: AgesAsked): AgeParts {
  return { empty: {}, anyOf: [], excludeFacets: { genders: asked.genders.flatMap((g) => (GENDERS[g] ? [GENDERS[g]] : [])) } };
}

/**
 * A query with its ages written as filters of fields: each as "has a
 * value", an any-of group and exclusions, merged into the query's own. The query itself when it asks no age.
 */
export function writeAges(q: KindBrowseQuery): KindBrowseQuery {
  const { ages = [], ...rest } = q;
  if (ages.length === 0) return q;
  const empty = { ...rest.empty };
  const anyOf = [...(rest.anyOf ?? [])];
  const excludeFacets = Object.fromEntries(Object.entries(rest.excludeFacets ?? {}).map(([f, v]) => [f, [...v]]));
  for (const asked of ages) {
    const parts = asked.not && asked.atAll ? noneCredited(asked) : asked.not ? noAgeWithin(asked) : everyAgeWithin(asked);
    Object.assign(empty, parts.empty);
    anyOf.push(...parts.anyOf);
    for (const [field, values] of Object.entries(parts.excludeFacets)) {
      const have = (excludeFacets[field] ??= []);
      for (const v of values) if (!have.includes(v)) have.push(v);
    }
  }
  return { ...rest, ...(Object.keys(excludeFacets).length > 0 ? { excludeFacets } : {}), ...(Object.keys(empty).length > 0 ? { empty } : {}), ...(anyOf.length > 0 ? { anyOf } : {}) };
}
