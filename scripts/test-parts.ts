// The test files, and how `npm test` (scripts/test.mjs) deals them out to runners.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Seconds a file took, by its path in the repository: those of `LONG` and more. */
export type Seconds = Record<string, number>;
export const LONG = 2;
/** What a file `test/seconds.json` does not name counts as. */
const SHORT = 0.7;

export const secondsOf = (root: string): Seconds => JSON.parse(readFileSync(join(root, "test/seconds.json"), "utf8")) as Seconds;

/** Every test file, by its path in the repository. */
export function testFiles(root: string): string[] {
  const under = (dir: string, end: string) => readdirSync(join(root, dir), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(end)).map((f) => `${dir}/${f}`);
  return [...under("test", ".test.ts"), ...under("bench", ".test.mjs")].sort();
}

/** The files in `count` parts that take about as long, each part's longest first: every file, from the longest, goes to the part with the least so far. */
export function inParts(files: string[], count: number, seconds: Seconds): string[][] {
  const of = (file: string) => seconds[file] ?? SHORT;
  const parts = Array.from({ length: count }, () => ({ files: [] as string[], takes: 0 }));
  for (const file of [...files].sort((a, b) => of(b) - of(a) || (a < b ? -1 : 1))) {
    const least = parts.reduce((x, y) => (y.takes < x.takes ? y : x));
    least.files.push(file);
    least.takes += of(file);
  }
  return parts.map((part) => part.files);
}

/** The files of the part named `<which>/<of how many>`. */
export function partNamed(name: string, files: string[], seconds: Seconds): string[] {
  const [, which, count] = /^([1-9]\d?)\/([1-9]\d?)$/.exec(name) ?? [];
  if (!which || Number(which) > Number(count)) throw new Error(`--part ${name}: which part of how many, such as 2/3`);
  return inParts(files, Number(count), seconds)[Number(which) - 1]!;
}
