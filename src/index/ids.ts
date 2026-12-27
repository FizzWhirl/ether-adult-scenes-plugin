// Scene ids as 16 bytes: a UUID, ThePornDB's `tpdb-` or JAVStash's `javs-` before one, a Local
// Scene's `local-` before 32 digits. An id of any other shape (a test's, another adapter's one day) is kept as its text.
//
// `idKey` is a number in the order of the ids as text, but for ties, so that most comparisons need no text.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOCAL = /^[0-9a-f]{32}$/;
/** What stands before the digits, by shape. A shape is stored, so its number stays what it is. */
const STARTS = ["", "local-", "tpdb-", "", "javs-"] as const;
export type Shape = 0 | 1 | 2 | 3 | 4;
/** An id kept as text. */
export const ODD = 3;
/** The shapes in the order of their ids' text: a digit or a to f, then `j`, `l` and `t`. An id's place here is its zone. */
export const ZONES = [0, 4, 1, 2] as const satisfies readonly Shape[];

export function shapeOf(id: string): Shape {
  if (id.startsWith("local-")) return LOCAL.test(id.slice(6)) ? 1 : ODD;
  const shape = id.startsWith("tpdb-") ? 2 : id.startsWith("javs-") ? 4 : 0;
  return UUID.test(id.slice(STARTS[shape].length)) ? shape : ODD;
}

/** The 32 digits of an id of a known shape. */
export const digitsOf = (id: string, shape: Shape): string => (shape === 1 ? id.slice(6) : id.slice(STARTS[shape].length).replace(/-/g, ""));

export const SPAN = 2 ** 32;
/** The first eight digits and its zone: never more for one id than for another that comes after it. */
export function idKey(id: string): number {
  const start = id >= "tpdb-" ? 3 : id >= "local-" ? 2 : id >= "javs-" ? 1 : 0;
  const lead = STARTS[ZONES[start]!];
  if (!id.startsWith(lead)) return start * SPAN + SPAN - 1;
  const first = id.slice(lead.length, lead.length + 8);
  if (/^[0-9a-f]{8}$/.test(first)) return start * SPAN + parseInt(first, 16);
  let digits = "";
  for (const c of first) {
    if (!/[0-9a-f]/.test(c)) {
      // What follows a letter that is no digit is as near as the digits on its side of it.
      if (c > "f") digits += "ffffffff";
      else if (c > "9") digits += "9ffffffff";
      break;
    }
    digits += c;
  }
  return start * SPAN + parseInt(digits.slice(0, 8).padEnd(8, "0"), 16);
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
/** An id from its first four bytes as a number and the other twelve. Each byte by itself, as a loop takes twice as long: a field's values are ids by the hundred thousand. */
export function idOfBytes(shape: Shape, high: number, low: Uint8Array, at: number): string {
  const H = HEX;
  const dash = shape === 1 ? "" : "-";
  return `${STARTS[shape]}${H[high >>> 24]}${H[(high >>> 16) & 255]}${H[(high >>> 8) & 255]}${H[high & 255]}${dash}${H[low[at]!]}${H[low[at + 1]!]}${dash}${H[low[at + 2]!]}${H[low[at + 3]!]}${dash}${H[low[at + 4]!]}${H[low[at + 5]!]}${dash}${H[low[at + 6]!]}${H[low[at + 7]!]}${H[low[at + 8]!]}${H[low[at + 9]!]}${H[low[at + 10]!]}${H[low[at + 11]!]}`;
}
