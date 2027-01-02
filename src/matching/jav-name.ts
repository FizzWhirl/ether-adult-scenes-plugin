// JAV titles by their product code: what the indexers are searched for (`javSearches`), which names are a title's
// (`javSays`, asked by rule (f)) and which files of a Pack are not (`isOthersFile`), and which codes a name may carry (`codesNamed`), for finding its title in a Catalogue source.
//
// Only of a Scene known to be JAV (`SceneFacts.jav`): on StashDB most codes of that shape are western Studios' own numbers.
// A code is taken apart as `pairingCode` reads it. Everything here goes by the shape of names, never by a list of labels or sites:
//
// - **A title's name has its code:** nothing else tells one. JAVStash's titles, Studios and Performers are in Japanese, and Releases are named by the code.
// - **Digits before a label:** three are a shop's (`259LUXU-1234`), and a name may leave them out; one is the label's (`3DSVR-0702`). A name with three where the title
//   has none is not taken: `LUXU-1234` may be another title than `259LUXU-1234`.
// - **`-C`, `C`, `ch` or `uc` after the number** says that there are subtitles. Any other letters there are another title's (`RMD-633AI`).
// - **A date and a number** (`021415_01-10mu`) are used by several sites on one day, so the name has to say the site: beside them, by the code's
//   own ending or a word that ending is short for (`10musume`), or the Studio's Japanese name.
// - **Two groups** (`FC2-PPV-1234567`) are written with dashes, spaces or none, and without the second. Of 5,910 names on a JAV indexer on 2027-01-02, 405 had such
//   a code and 108 of those had spaces.
// - **A word may be joined to the code** with a dash (`HD-SONE-718`), and a number may look like a year where a name starts with the code (`DSVR-2040`).
// - **Never a title:** its neighbours, a part (`-A`, `-2`, `CD1`), and a name with a second code, which is a set, a compilation or a reissue.

import { TECH_WORD } from "./movie.ts";
import { nameCarriesCode, pairingCode } from "./product-code.ts";
import type { SceneFacts } from "./rule-f.ts";

const anyCase = (s: string): string => s.replace(/[A-Za-z]/g, (c) => `[${c.toUpperCase()}${c.toLowerCase()}]`);

interface Coded {
  is: "label";
  /** As the title writes it (`FC2-PPV`), without a shop's digits. */
  label: string;
  /** A shop's three digits before it, or "". */
  shop: string;
  /** As the title writes it. */
  digits: string;
  /** Its own letters or part: such a code is read by `nameCarriesCode`. */
  more: boolean;
}
interface Dated {
  is: "dated";
  day: string;
  between: string;
  number: string;
  site: string;
}

const DATED_CODE = /^(\d{6})([-_])(\d{2,3})-([a-z0-9]{2,12})$/;

/** A title's code taken apart; null for one of no shape read here, a date and number with no site among them. */
function codeRead(code: string | null | undefined): Coded | Dated | null {
  const text = (code ?? "").trim();
  const key = pairingCode(text);
  if (key === null) return null;
  const dated = DATED_CODE.exec(key);
  if (dated) return { is: "dated", day: dated[1]!, between: dated[2]!, number: dated[3]!, site: dated[4]! };
  const [, label, , letters, part] = /^(\d*[a-z][a-z0-9]*)-(\d+)([a-z]*)(\/\d+)?$/.exec(key) ?? [];
  if (!label) return null;
  if (letters || part) return { is: "label", label, shop: "", digits: "", more: true };
  const [, before, digits] = /^(.*?)[-_ ]?(\d+)$/.exec(text)!;
  const written = before!.replace(/[-_ ]/g, "").toLowerCase() === label ? before! : label;
  const [, shop, own] = /^(\d{3})([A-Za-z]{2,})$/.exec(written) ?? [];
  return { is: "label", label: own ?? written, shop: shop ?? "", digits: digits!, more: false };
}

/** The product code of a JAV title, when it is one read here. */
const codeOf = (scene: SceneFacts): Coded | Dated | null => (scene.jav && !scene.movie ? codeRead(scene.code) : null);

// ---- searched for ----

/**
 * What the indexers are asked for a JAV title: its code, in each spelling that is other words to an indexer. Empty when the Scene is no JAV title or
 * its code is not read. Not joined (`SONE718`): over 60 titles that found nothing more (docs/research/release-matching.md, "Release codes").
 */
export function javSearches(scene: SceneFacts): string[] {
  const code = codeOf(scene);
  if (!code) return [];
  if (code.is === "dated") return [`${code.day}${code.between}${code.number}`];
  const written = scene.code!.trim();
  if (code.more) return [written];
  const { shop, label, digits } = code;
  // A shop's spelling of its own is no Release's (`1nhdtc209`).
  if (!/[-_ ]/.test(written) && label.length > 1) return [`${label.toUpperCase()}-${short(digits)}`];
  if (shop) return [written, `${label}-${digits}`];
  // `FC2-PPV-1234567` is as often `FC2PPV-1234567`.
  if (/\d-[A-Za-z]+$/.test(label)) return [written, `${label.replace("-", "")}-${digits}`];
  return short(digits) === digits || label.length === 1 ? [written] : [written, `${label}-${short(digits)}`];
}

const significant = (digits: string): string => digits.replace(/^0+/, "") || "0";
/** A number as most Releases write it: three digits at least, or the two a title has. */
const short = (digits: string): string => significant(digits).padStart(Math.min(3, digits.length), "0");

// ---- named by ----

const ALONE = "(?![A-Za-z0-9])";
/** Subtitles, joined to the number; what is apart from it says nothing of which title it is, but for a part. */
const JOINED_AFTER = `(?:(?:[Cc][Hh]?|[Uu][Cc])${ALONE}|${ALONE})`;
/** One part of a title; `-26-05-10` is a date. */
const A_PART = "[-_. ]{0,3}(?:[Cc][Dd]|[Dd][Ii][Ss][CcKk]|[Pp][Aa][Rr][Tt]|[Pp][Tt])[-_. ]?\\d|[-_](?:[ABD-Gabd-g]|\\d{1,2})(?![A-Za-z0-9]|[-_.]\\d{2}(?!\\d))";
const SIZE_OR_YEAR = "(?:(?:19|20)\\d\\d|480|540|576|720|1080|1440|2160)(?!\\d)";
/** The first of several titles (`718~722`, `718-722`). */
const TO_ANOTHER = `\\s*[~～〜+,&]\\s*\\d{2,6}${ALONE}|-(?!${SIZE_OR_YEAR})\\d{3,6}${ALONE}`;

/** A name from its first word on, past its tags. */
const atStart = (name: string): string => name.replace(/^(?:\s*[[(【][^\])】]*[\])】])+/, "").trim();

/** A code anywhere: a dash, and no more letters after the number. `FC2PPV-` is a label as `FC2-PPV-` is. */
const CODE = new RegExp(`(?<![A-Za-z0-9])((?:\\d{3}|\\d)?[A-Za-z]{2,7}|[A-Za-z]{1,3}\\d(?:\\d|[A-Za-z]{2,4})?)-((?:[A-Za-z]{2,4}-?)?)(\\d{2,8})(?:[Cc][Hh]?|[Uu][Cc])?${ALONE}(?!\\.[A-Za-z]{2,3}@)`, "g");
/** A label that ends in a digit, its group and a long number need no dash: a fourth of such names have spaces (`FC2 PPV 1234567`, `FC2PPV 1234567`). */
const GROUPED = new RegExp(`(?<![A-Za-z0-9])([A-Za-z]{1,3}\\d)[-_ ]?([A-Za-z]{2,4})[-_ ]{1,2}(\\d{6,8})${ALONE}`, "g");
/** A year or a large size; 720 and 480 are titles' numbers too. */
const YEAR_OR_SIZE = /^(?:(?:19|20)\d\d|1080|1440|2160)$/;
/** A name that starts with a code in capitals whose number looks like a year (`DSVR-2040`), and no date (`HARBOUR-2026-07-19`). */
const STARTS_LIKE_YEAR = /^\d{0,3}[A-Z]{2,7}-\d{4}(?:-?C|ch|-?UC)?(?![A-Za-z0-9]|[-_. ]\d{2}[-_. ]\d{2}(?!\d))/;
interface CodeIn {
  label: string;
  /** Letters between its dash and its number, their own dash with them: `PPV-`, `BF`. */
  group: string;
  digits: string;
  /** With spaces for its dashes: as sure a title's name when it is the title's label, and else maybe a word and a day. */
  loose?: true;
}
/** The codes a name has; a word of its tech tail with a number is none (`HEVC-265`, `MP4-720`), but where the name starts with it (`VOD-033`). Nor is a year or a size, but there. */
function codesIn(name: string): CodeIn[] {
  const start = atStart(name), inTag = name.replace(/^[\s[(【]+/, "");
  const dashed = [...name.matchAll(CODE)].map(([, label, group, digits]): CodeIn => ({ label: label!, group: group!, digits: digits! }));
  const loose = [...name.matchAll(GROUPED)].map(([, label, group, digits]): CodeIn => ({ label: label!, group: `${group!}-`, digits: digits!, loose: true }));
  // `FC2 PPV-1234567` is read whole.
  const isHalf = (c: CodeIn) => c.group === "" && loose.some((l) => l.digits === c.digits && l.group === `${c.label}-`);
  const whole = dashed.filter((c) => !isHalf(c));
  return [...whole, ...loose.filter(({ digits }) => !whole.some((c) => c.digits === digits))].filter(({ label, digits }) => {
    const isTech = TECH_WORD.test(label.toLowerCase());
    if (YEAR_OR_SIZE.test(digits)) return !isTech && [start, inTag].some((text) => text.startsWith(`${label}-`) && STARTS_LIKE_YEAR.test(text));
    return !isTech || start.startsWith(`${label}-`);
  });
}
/** The label without the word a name has before it (`HD-SONE-718`, `site.com-SONE-718`), which looks like a label with letters of its own (`QXZ-BF-001`); null of any other. */
const pastWord = ({ label, group }: CodeIn): string | null => (group.endsWith("-") && !/\d$/.test(label) ? group.slice(0, -1) : null);
const DATED_IN = /(?<!\d)(\d{6})([-_ ])(\d{2,3})(?!\d)/g;

/** Without what a site puts before a name (`hhd800.com@SONE-718`). */
const withoutPoster = (name: string): string => name.replace(/^[^@/]{1,40}\.[A-Za-z]{2,4}@/, "");

/** A site's second one is named after it (`caribbeancompr`), and numbers its days alike. */
const SECOND = /pr$|premium$/;
/** Whether a word is the name of the site a code's ending is short for, or of its second one. */
function isSiteOrSecond(word: string, ending: string): boolean {
  const stem = ending.replace(SECOND, "");
  // Few letters begin many names (`mura`, Murakami): the site's has them twice over (`muramura`).
  return word === ending || word.startsWith(/\d/.test(stem) || stem.length >= 5 ? stem : stem + stem);
}
/** Whether the word a name has beside a date and number is the site a code's ending is short for. */
const isSite = (word: string | undefined, ending: string): boolean => word !== undefined && SECOND.test(word) === SECOND.test(ending) && isSiteOrSecond(word, ending);

const PART_NEXT = new RegExp(`^(?:${A_PART})`);
/** What stands between a site and its number without naming another. */
const BESIDE = /^(?:com|net|tv|www|hd|fhd|uhd|sd|4k|\d{3,4}p)$/;
/** A site's second one is one word, however it is written (`Caribbeancom Premium`). */
const wordsOf = (text: string): string[] => text.toLowerCase().replace(/([a-z])[-_. ]+premium(?![a-z])/g, "$1premium").split(/[^a-z0-9]+/).filter((w) => w !== "" && !BESIDE.test(w));

function carriesDated(code: Dated, scene: SceneFacts, name: string, file: boolean): boolean {
  const all = [...name.matchAll(DATED_IN)];
  const own = all.filter(([, day, , number]) => day === code.day && number === code.number);
  if (own.length === 0 || own.length < all.length) return false;
  const isPart = (after: string): boolean => {
    const [ending, word] = /^[-_. ]{1,3}([A-Za-z0-9]+)/.exec(after) ?? [];
    return PART_NEXT.test(ending && isSite(word!.toLowerCase(), code.site) ? after.slice(ending.length) : after);
  };
  if (!file && own.some((m) => isPart(name.slice(m.index + m[0].length)))) return false;
  const studio = scene.studio?.trim() ?? "";
  // Its Japanese name, not the start of another's (`カリビアンコム プレミアム`), and no word for the other of the two sites: of 140 names of a second one, 115 had the first's name.
  const isOthers = wordsOf(name).some((word) => isSiteOrSecond(word, code.site) && !isSite(word, code.site));
  if (!isOthers && /[^\x20-\x7e]/.test(studio) && name.replace(/[\s・]+(?=プレミアム)/g, "").split(studio).slice(1).some((after) => !/^[\p{L}ー]/u.test(after))) return true;
  return own.some((m) => {
    const [before, after] = [wordsOf(name.slice(0, m.index)).at(-1), wordsOf(name.slice(m.index + m[0].length))];
    return (isSite(before, code.site) && after[0] !== "premium") || isSite(after[0], code.site);
  });
}

/** A label of two groups whose number is long enough to tell the title without the second: `FC2-1234567` is `FC2-PPV-1234567`. */
const groupsOf = ({ label, digits }: Coded): [first: string, second: string] | null => {
  const [, first, second] = digits.length >= 6 ? (/^([A-Za-z]{1,3}\d)[-_ ]?([A-Za-z]{2,4})$/.exec(label) ?? []) : [];
  return first && second ? [first, second] : null;
};

function carriesLabel(code: Coded, name: string, file: boolean): boolean {
  const { label, shop, digits } = code;
  const groups = groupsOf(code);
  const own = groups ? `${anyCase(groups[0])}(?:[-_. ]?${anyCase(groups[1])})?` : anyCase(label).replace(/[-_ ]/g, "[-_. ]?");
  const number = `0*${significant(digits)}`;
  // Two digits are a number only as the title writes it, with its dash.
  const joined = label.length === 1 ? `-?${digits}` : `(?:[-_. ]{0,3}(?=\\d{3})${number}${digits.length === 2 ? `|[-_](?=\\d{2})${number}` : ""})`;
  const start = `(?<![A-Za-z0-9])(?:${shop ? `(?:${shop})?${own}` : `${own}|(?:[A-Za-z]_)?\\d{1,4}${own}(?=\\d{5})`})`;
  const after = `(?!${TO_ANOTHER}${file ? "" : `|${A_PART}`})`;
  if (!new RegExp(`${start}${joined}${JOINED_AFTER}${after}`).test(name)) return false;
  // Another number of the label, however it is written.
  const numbers = [...name.matchAll(new RegExp(`(?<![A-Za-z0-9])(?:${shop ? `(?:${shop})?` : ""}${own})${groups ? "[-_ ]{0,2}" : "[-_]?"}(\\d{3,${groups ? 8 : 6}})(?:[Cc][Hh]?|[Uu][Cc])?${ALONE}`, "g"))].map((m) => significant(m[1]!));
  return label.length === 1 || numbers.every((n) => n === significant(digits));
}

/** Whether a name has a product code or a date and number other than the title's. */
function namesAnother(code: Coded | Dated, name: string): boolean {
  // `Carib-010213-798`: the site, and the day.
  if (code.is === "dated") return codesIn(name).some(({ label, digits }) => digits !== code.day && !isSite(label.toLowerCase(), code.site));
  const own = `${code.shop}${code.label}`.replace(/[-_ ]/g, "").toLowerCase();
  const isOwn = (label: string) => label === own || (code.shop !== "" && label === own.slice(3)) || label === groupsOf(code)?.[0].toLowerCase();
  const read = (c: CodeIn): string[] => [`${c.label}${c.group}`, pastWord(c) ?? ""].map((label) => label.replace(/-/g, "").toLowerCase());
  return codesIn(name).some((c) => (read(c).some(isOwn) ? significant(c.digits) !== significant(code.digits) : !c.loose));
}

const JAPANESE = /[\u3041-\u30ff\u3400-\u9fff]/;

/**
 * What a name says of a JAV title: "its code"; "another", which it has instead, or besides; "no code", with nothing else in the name to tell
 * this title by; or null, when the Scene is judged as any other: no JAV title, a code not read here, or a title in Latin letters and a name with no code.
 * `file`: a Pack's file, by its path; a part number there is a piece of the whole title.
 */
export function javSays(scene: SceneFacts, given: string, file = false): "its code" | "another" | "no code" | null {
  const code = codeOf(scene);
  if (!code) return null;
  const name = withoutPoster(given);
  const last = file ? withoutPoster(name.slice(name.lastIndexOf("/") + 1)) : name;
  if (code.is === "label" && code.more) {
    if (nameCarriesCode(scene.code!, name, file)) return "its code";
  } else if (!namesAnother(code, last) && (code.is === "dated" ? carriesDated(code, scene, name, file) : carriesLabel(code, last, file) || (file && carriesLabel(code, name, file)))) return "its code";
  if (codesIn(last).length > 0 || last.search(DATED_IN) >= 0) return "another";
  return JAPANESE.test(scene.title) ? "no code" : null;
}

/** Whether a Pack's file is not this JAV title's, by its path: it has another code, or none and nothing else to tell the title by. */
export function isOthersFile(scene: SceneFacts, path: string): boolean {
  const said = javSays(scene, path, true);
  return said === "another" || said === "no code";
}

/** The product code of a JAV title in its shape read here: a name's code is its own (`javSays`), and `codeMatches` asks nothing else. */
export const hasJavCode = (scene: SceneFacts): boolean => codeOf(scene) !== null;

// ---- looked for ----

/** A code a name may carry. */
export interface NamedCode {
  /** As `pairingCode` reads it. */
  key: string;
  /** What the title's code may be, each to be asked for whole; none for a date and number, whose ending the name does not say. */
  spelled: string[];
  /** What its row in the Scene index may have for a code. */
  words: string[];
}

/** Codes read of one name: more are a set. */
const CODES_A_NAME = 2;
const YEAR = /^(?:19|20)\d\d$/;

/** `before`: all that is before the number, as the name has it (`SONE-`, `FC2-PPV-`, `MBR-BF`). */
function namedCode(before: string, digits: string): NamedCode | null {
  // `FC2PPV-1234567` is `FC2-PPV-1234567` to JAVStash.
  const label = before.toUpperCase().replace(/^([A-Z]{1,3}\d)([A-Z]{2,4}-)$/, "$1-$2");
  const key = pairingCode(`${label}${digits}`);
  if (key === null) return null;
  const n = significant(digits);
  const as = (...lengths: number[]) => [...new Set([digits, ...lengths.map((l) => n.padStart(l, "0"))])].map((d) => `${label}${d}`);
  return { key, spelled: n.length < 3 ? as(3, 2) : as(3), words: n.length < 3 ? as(3, 2) : as(3, 4) };
}

/**
 * Whether a file's name is surely a product code's: it starts with one in capitals, its dash and at least three digits, and has no date after it
 * as a studio's file does (`Harbour-305.16.06.24`). Others look like one too (`Lydia-Harbour-Video-001`).
 */
export const surelyCoded = (given: string): boolean => /^(?:(?:\d{3}|\d)?[A-Z]{2,7}(?:\d?-[A-Z]{2,4})?-\d{3,7}|[A-Z]{1,3}\d[-_ ]?[A-Z]{2,4}[-_ ]\d{6,8})(?:-?C|ch|-?UC)?(?![A-Za-z0-9]|[-_. ]\d{2}[-_. ]\d{2})/.test(atStart(withoutPoster(given))) && codesNamed(given).length > 0;

/**
 * The codes a Release's or a file's name may carry, to look their titles up by; whether it is a title's own name is for rule (f) to say of the Scene found.
 * A code with a dash and three digits may stand anywhere; one without (`sone00718`), or with two (`CPM-01`, as `Part-01` is), only at the name's start, as many words look like it.
 */
export function codesNamed(given: string): NamedCode[] {
  const name = withoutPoster(given);
  const found: (NamedCode | null)[] = [];
  for (const [, day, , number] of name.matchAll(DATED_IN)) found.push({ key: `${day}_${number}`, spelled: [], words: [`${day}_${number}`] });
  if (found.length === 0) for (const code of codesIn(name)) {
    const { label, group, digits } = code;
    const past = pastWord(code);
    if (past !== null && digits.length > 2) found.push(namedCode(`${past}-`, digits));
    if (digits.length > 2 || atStart(name).startsWith(`${label}-`)) found.push(namedCode(`${label}-${group}`, digits));
  }
  if (found.length === 0) {
    const [, label, digits] = /^(?:[a-z]_)?\d{0,4}?(\d?[a-z]{2,8})[_ ]?(\d{3,5})(?:ch?|uc)?(?![a-z0-9])/i.exec(atStart(name)) ?? [];
    // As a shop writes it, the digits before the label are the shop's.
    const read = label ? /^\d*([a-z].*)-/.exec(pairingCode(`${label}${digits}`) ?? "") : null;
    if (read && !YEAR.test(digits!)) found.push(namedCode(`${read[1]!}-`, digits!.length === 5 ? significant(digits!).padStart(3, "0") : digits!));
    const [one] = /(?<![A-Za-z0-9])[A-Za-z]\d{4}(?![A-Za-z0-9])/.exec(name) ?? [];
    if (!read && one) found.push({ key: pairingCode(one)!, spelled: [one.toLowerCase()], words: [one.toLowerCase()] });
  }
  const codes = found.filter((c): c is NamedCode => c !== null);
  const each = codes.filter((c, i) => codes.findIndex((o) => o.key === c.key) === i);
  return each.length > CODES_A_NAME ? [] : each;
}
