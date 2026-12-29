// `npm test`: every test file, the longest first. In the order of their names, which is `node --test`'s
// own, a long one near the end of the alphabet runs last and alone, with the other processes idle.
//
//   node scripts/test.mjs                 all of them, in as many processes as `node --test` takes
//   node scripts/test.mjs --part 2/3      the second of three parts, for a runner of its own (ci.yml)
//   node scripts/test.mjs --processes 4   in this many processes
//   node scripts/test.mjs --time          all of them, and test/seconds.json written again from it
//
// The parts are made by how long each file took (test/seconds.json), so they end at about the same
// time. That file needs no care: a file it does not name counts as a short one, and one that is out
// of date makes a part longer, never leaves a file out (test/test-parts.test.ts). Write it again
// when the parts end far apart.

import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { parseArgs } from "node:util";

import failures from "./failures-reporter.mjs";
import { LONG, partNamed, secondsOf, testFiles } from "./test-parts.ts";

const ROOT = resolve(import.meta.dirname, "..");
const { values } = parseArgs({ options: { part: { type: "string", default: "1/1" }, processes: { type: "string" }, time: { type: "boolean" } } });
if (values.time && values.part !== "1/1") throw new Error("--time times every file: leave out --part");
if (values.processes !== undefined && !/^[1-9]\d?$/.test(values.processes)) throw new Error(`--processes ${values.processes}: a number`);
const files = partNamed(values.part, testFiles(ROOT), secondsOf(ROOT));
console.log(`${files.length} test files (part ${values.part})`);

// Each file is a process that reads the plugin's whole source: compiled once, for all of them.
process.env.NODE_COMPILE_CACHE ??= join(tmpdir(), "node-compile-cache");
// Failed until the whole run's summary says otherwise: `run` itself leaves the exit code alone.
process.exitCode = 1;
const took = {};
const tests = run({ files: files.map((file) => join(ROOT, file)), concurrency: values.processes ? Number(values.processes) : true });
tests.on("test:summary", ({ file, success, duration_ms: ms }) => {
  if (file !== undefined) return void (took[relative(ROOT, file)] = ms / 1000);
  const unended = files.filter((f) => took[f] === undefined);
  if (unended.length > 0) return console.error(`never ended: ${unended.join(", ")}`);
  if (!success) return;
  process.exitCode = 0;
  if (!values.time) return;
  const long = Object.entries(took).filter(([, s]) => s >= LONG).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
  writeFileSync(join(ROOT, "test/seconds.json"), `${JSON.stringify(Object.fromEntries(long.map(([f, s]) => [f, Math.round(s)])), null, 2)}\n`);
});
tests.compose(new spec()).pipe(process.stdout);
tests.compose(failures).resume();
