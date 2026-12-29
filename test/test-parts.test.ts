// CI runs the tests in parts, each on a runner of its own (ci.yml, scripts/test.mjs): every file in exactly one of
// them, whatever test/seconds.json says, and a part with a failure fails.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { inParts, partNamed, secondsOf, testFiles } from "../scripts/test-parts.ts";

const ROOT = resolve(import.meta.dirname, "..");

describe("the parts CI runs the tests in", () => {
  const files = testFiles(ROOT);

  it("are of every test file there is", () => {
    const here = ["test", "bench"].flatMap((dir) => (readdirSync(join(ROOT, dir), { recursive: true }) as string[]).filter((f) => /\.test\.\w+$/.test(f)).map((f) => `${dir}/${f}`));
    assert.ok(here.includes("test/test-parts.test.ts"));
    assert.deepEqual([...files].sort(), here.sort());
  });

  it("hold each file exactly once, as ci.yml names them", () => {
    const lists = [...readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8").matchAll(/\["\d+\/\d+"[^\]]*\]/g)].map(([list]) => JSON.parse(list) as string[]);
    assert.equal(lists.length, 2, "for a private repository and a public one");
    for (const parts of lists) assert.deepEqual(parts.flatMap((part) => partNamed(part, files, secondsOf(ROOT))).sort(), files, parts.join(" "));
  });

  it("hold each file exactly once however many there are, with a new file and one that is gone", () => {
    const seconds = { "test/gone.test.ts": 90, "test/a.test.ts": 40, "test/b.test.ts": 3 };
    const some = ["test/a.test.ts", "test/b.test.ts", "test/c.test.ts", "test/new.test.ts"];
    for (let count = 1; count <= 6; count++) assert.deepEqual(inParts(some, count, seconds).flat().sort(), some, `${count}`);
    for (let count = 1; count <= 6; count++) assert.deepEqual(inParts(files, count, {}).flat().sort(), files, `${count}, nothing timed`);
  });

  it("take about as long, not as many files, the longest first", () => {
    const seconds = { a: 30, b: 10, c: 10, d: 9 };
    assert.deepEqual(inParts(["d", "c", "b", "a"], 2, seconds), [["a"], ["b", "c", "d"]]);
  });

  it("are named by which of how many", () => {
    for (const name of ["0/3", "4/3", "3", "1/0", "a/b", ""]) assert.throws(() => partNamed(name, files, {}), /which part/, name);
  });
});

describe("npm test", () => {
  /** What it exits with where these are the test files. */
  function exitOf(tests: Record<string, string>): number | null {
    const root = mkdtempSync(join(tmpdir(), "npm-test-"));
    try {
      for (const file of ["scripts/test.mjs", "scripts/test-parts.ts", "scripts/failures-reporter.mjs"]) cpSync(join(ROOT, file), join(root, file));
      for (const dir of ["test", "bench"]) mkdirSync(join(root, dir));
      writeFileSync(join(root, "package.json"), '{ "type": "module" }');
      writeFileSync(join(root, "test/seconds.json"), "{}");
      for (const [name, text] of Object.entries(tests)) writeFileSync(join(root, name), text);
      // Without NODE_TEST_CONTEXT, which tells a run within a test to run nothing.
      const { NODE_TEST_CONTEXT: _, ...env } = process.env;
      return spawnSync(process.execPath, [join(root, "scripts/test.mjs")], { env, stdio: "ignore" }).status;
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  const passes = 'import { it } from "node:test"; it("passes", () => {});';

  it("passes when every file does", () => assert.equal(exitOf({ "test/a.test.ts": passes, "bench/b.test.mjs": passes }), 0));

  it("fails when a test does, or a file ends without its tests", () => {
    for (const bad of ['import { it } from "node:test"; it("fails", () => { throw new Error("no"); });', "const = ;", "process.exit(3);", 'process.kill(process.pid, "SIGKILL");']) {
      assert.equal(exitOf({ "test/a.test.ts": passes, "test/b.test.ts": bad }), 1, bad);
    }
  });
});
