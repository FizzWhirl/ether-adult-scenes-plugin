// Ages in the Scene: how old a Performer was on a Scene's date, by dates known in full or in part, and the fields of a Scene's item
// that have them. Imports nothing, as the clients of the Catalogue sources judge what they answer by it (`adults-only.ts`).

const DATE = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/;

/**
 * Whole years from a birth date to a Scene's date. StashDB gives either as a day, a month or a
 * year (15 of 229 Performers' birth dates were a year alone, 2026-11-21); what is missing is read
 * as its first day. Null when either is not a date.
 */
export function ageAt(birth: string, date: string): number | null {
  return yearsBetween(dayNumber(birth, "first"), dayNumber(date, "first"));
}
/** The youngest they can have been, by what is known of the dates: born on the last day the birth date can be, in a Scene of the first of its. */
export function youngestAt(birth: string, date: string): number | null {
  return yearsBetween(dayNumber(birth, "last"), dayNumber(date, "first"));
}
/** The day from which on one with this birth date was surely `MIN_AGE`, as `releasedAt` counts it (`youngestAt`); null when it is not a date. */
export function adultFrom(birth: string): number | null {
  const day = dayNumber(birth, "last");
  return day === null ? null : Date.UTC(Math.floor(day / 10_000) + MIN_AGE, (Math.floor(day / 100) % 100) - 1, day % 100) / 1000;
}
/** A day is a year of 10,000: whole years are what is left of the difference. */
const yearsBetween = (b: number | null, d: number | null): number | null => (b === null || d === null ? null : Math.floor((d - b) / 10_000));
/** `2023-05-01` as 20,230,501. Read once each: a Scene's date is asked for each Performer, and theirs in every Scene of theirs. */
const dayNumbers = { first: new Map<string, number | null>(), last: new Map<string, number | null>() };
function dayNumber(text: string, missing: "first" | "last"): number | null {
  const known = dayNumbers[missing];
  let day = known.get(text);
  if (day === undefined) {
    const [year = 0, month = 0, date = 0] = (DATE.exec(text) ?? []).slice(1).map((n) => Number(n ?? 0));
    const m = month || (missing === "first" ? 1 : 12);
    // `0000-00-00` is no date, and `2020-00-00` a year alone.
    day = year > 0 ? year * 10_000 + m * 100 + (date || (missing === "first" ? 1 : new Date(Date.UTC(year, m, 0)).getUTCDate())) : null;
    if (known.size >= 5_000) known.clear();
    known.set(text, day);
  }
  return day;
}

/**
 * The Ages in the Scene a search or a filter can name: from `MIN_AGE` to `MAX_AGE`. A Scene with a
 * Performer under `MIN_AGE` is left out of the plugin (`adults-only.ts`, decided 2026-12-28). One
 * over `MAX_AGE` is kept as recorded: it comes from a wrong date, and passes no age that is asked for.
 */
export const MIN_AGE = 18;
export const MAX_AGE = 120;

/**
 * Every age `ages` may hold, as it spells them ("0" to "120"): "any of them" is a Scene with a
 * Featured Performer of known age, "none of them" one with none (the age filter's "is set" and
 * "is empty"). 121 values of Ether's 256 a browse.
 */
export const EVERY_AGE: readonly string[] = Array.from({ length: MAX_AGE + 1 }, (_, i) => String(i));

/**
 * The two number fields of each of StashDB's genders: the youngest and the oldest Age in the Scene
 * of its Performers. Declared in the manifest's scene kind, where a field can never be removed or
 * retyped once installed.
 */
export const AGE_FIELDS: Record<string, { youngest: string; oldest: string }> = {
  FEMALE: { youngest: "youngestFemale", oldest: "oldestFemale" },
  MALE: { youngest: "youngestMale", oldest: "oldestMale" },
  TRANSGENDER_FEMALE: { youngest: "youngestTransFemale", oldest: "oldestTransFemale" },
  TRANSGENDER_MALE: { youngest: "youngestTransMale", oldest: "oldestTransMale" },
  INTERSEX: { youngest: "youngestIntersex", oldest: "oldestIntersex" },
  NON_BINARY: { youngest: "youngestNonBinary", oldest: "oldestNonBinary" },
};
