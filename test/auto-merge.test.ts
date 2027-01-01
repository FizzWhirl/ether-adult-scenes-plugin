// What automation may merge without the Owner (scripts/auto-merge.ts, docs/adr/0014).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isAutomatic, ownersPaths, ownersReasons, readVerdict, unknownHashes, type Change, type ChangedFile } from "../scripts/auto-merge.ts";

const file = (path: string, patch = "+x", more: Partial<ChangedFile> = {}): ChangedFile => ({ path, additions: 1, deletions: 0, patch, ...more });
const change = (files: ChangedFile[], json: Change["json"] = {}, dependabot = false): Change => ({ files, json, dependabot });
const reasons = (...files: ChangedFile[]): string[] => ownersReasons(change(files));

describe("what a second reader's yes is enough for", () => {
  it("is a new StashFlow or Stash release, with what the adoption writes", () => {
    assert.deepEqual(reasons(
      file(".github/stashflow-release"),
      file(".github/stash-release"),
      { path: "test/fixtures/stashflow-v1.49.0-contract.json", from: "test/fixtures/stashflow-v1.48.0-contract.json", additions: 4000, deletions: 3000 },
      file("src/stash/schema.generated.ts", "+x", { additions: 3000 }),
      file("src/stash/scenes.ts", "+const a = 1;\n+// see https://example.org"),
      file("test/scenes.test.ts", '+  it("holds", () => {'),
      file("compat/stash-parity-baseline.txt"),
      file("CHANGELOG.md"),
      { path: "dist/plugin.js", additions: 9000, deletions: 9000 },
    ), []);
  });

  it("is a new Ether release checked, without a newer oldest one", () => {
    const files = [file(".github/ether-latest"), file(".github/ether-release.sha256"), file("upstream/contract.md"), file("docs/ether-043/review.md")];
    assert.deepEqual(reasons(...files), []);
    assert.equal(reasons(...files, file(".github/ether-release")).length, 1);
    assert.equal(reasons(...files, file("manifest.json")).length, 1);
  });

  for (const path of [".github/workflows/ci.yml", ".github/ether-release", "manifest.json", "settings.schema.json", "package.json", "scripts/ether-check.sh", "scripts/auto-merge.ts", "scripts/release-edit.ts", "compat/adopt.sh", "test/auto-merge.test.ts", "test/workflows.test.ts",
    "CLAUDE.md", "docs/CLAUDE.md", "src/CLAUDE.md", "docs/agents/implementer.md", "CODING_STANDARDS.md", "CONTEXT.md", ".claude/settings.json", "compat/.mcp.json", ".githooks/pre-commit", ".gitattributes", ".npmrc", "dist/other.js", "assets/icon.svg"]) {
    it(`is not a change to ${path}`, () => {
      assert.ok(reasons(file(path)).length > 0);
      assert.deepEqual(ownersPaths([{ path }], true), path === "package.json" ? [] : [path]);
      assert.equal(reasons(file("docs/moved.md", "", { from: path })).length, 1);
    });
  }

  it("is not new reach for the code: an address, the environment, code that is run", () => {
    for (const line of ['fetch("https://example.org")', "process.env.KEY", 'import { x } from "node:child_process"', "eval(text)", "await import(name)", 'process["env"]', "const { env } = process;", "/* */ eval(text)"]) {
      assert.equal(reasons(file("src/stash/a.ts", `+${line}`)).length, 1, line);
      assert.deepEqual(reasons(file("src/stash/a.ts", `-${line}`)), [], line);
    }
  });

  it("is a test that loads the plugin's own files, and no others", () => {
    const own = '    const { a } = await import("../src/stash/stash-scene.ts");';
    assert.deepEqual(reasons(file("test/a.test.ts", `+${own}`)), []);
    assert.equal(reasons(file("src/stash/a.ts", `+${own}`)).length, 1);
    for (const line of ["await import(name)", "await import(`../src/${name}.ts`)", 'await import("node:fs")', 'await import("../scripts/release.ts")', 'await import("../src/../scripts/release.ts")', 'await import("../src/a.ts" + name)', `${own} await import(name)`, `${own} eval(text)`]) {
      assert.equal(reasons(file("test/a.test.ts", `+${line}`)).length, 1, line);
    }
  });

  it("is the versions the README names, and not its words", () => {
    assert.deepEqual(reasons(file("README.md", "-Tested with StashFlow v1.48.0\n+Tested with StashFlow v1.49.1")), []);
    for (const [was, now] of [["1.48.0", "1.49.0-beta.2"], ["1.49.0-beta.2", "1.49.0-beta.3"], ["1.49.0-rc1", "1.49.0"]]) {
      assert.deepEqual(reasons(file("README.md", `-Tested with StashFlow v${was}\n+Tested with StashFlow v${now}`)), [], now);
    }
    for (const now of ["+Works with StashFlow v1.49.0-beta.2", "+Tested with StashFlow v1.49.0-based", "+Tested with StashFlow v1.49.0-beta-only"]) {
      assert.deepEqual(reasons(file("README.md", `-Tested with StashFlow v1.48.0\n${now}`)), ["it changes the README's words"], now);
    }
    assert.deepEqual(reasons(file("README.md", "+A new claim")), ["it changes the README's words"]);
  });

  it("is not nothing at all", () => {
    assert.deepEqual(reasons(), ["it changes nothing"]);
  });

  it("is not fewer tests, a skipped one, a diff left out, or a very large change", () => {
    assert.deepEqual(reasons(file("test/a.test.ts", '-  it("a", () => {\n+  // gone')), ["it removes tests"]);
    assert.equal(reasons(file("test/a.test.ts", '+  it.skip("a", () => {')).length, 1);
    assert.deepEqual(reasons(file("test/a.test.ts", "-    assert.equal(a, 1);\n+    a();")), ["it removes tests"]);
    for (const additions of [0, 5]) assert.equal(reasons({ path: "src/a.ts", additions, deletions: 0 }).length, 1);
    assert.deepEqual(reasons({ path: "src/b.ts", from: "src/a.ts", additions: 0, deletions: 0 }), []);
    assert.equal(reasons(file("src/a.ts", "+x", { additions: 2000 })).length, 1);
  });

  it("is not a sha256 of Ether's builds that its release does not give", () => {
    const known = "aa  ether_0.4.2_linux_amd64.tar.gz\nbb  ether_0.4.3_linux_amd64.tar.gz\n";
    assert.deepEqual(unknownHashes("bb  ether_0.4.3_linux_amd64.tar.gz\n", known), []);
    assert.deepEqual(unknownHashes("cc  ether_0.4.3_linux_amd64.tar.gz\n", known), ["cc  ether_0.4.3_linux_amd64.tar.gz"]);
  });
});

describe("an update of the build's tools", () => {
  const update = (range: string, entry: object = {}): string[] => ownersReasons(change([file("package.json"), file("package-lock.json")], {
    "package.json": { before: { name: "x", devDependencies: { esbuild: "^0.28.2", typescript: "^7.1.2" } }, after: { name: "x", devDependencies: { esbuild: "^0.28.2", typescript: range } } },
    "package-lock.json": { before: { packages: {} }, after: { packages: { "node_modules/typescript": { resolved: "https://registry.npmjs.org/typescript.tgz", ...entry } } } },
  }, true));

  it("is merged within a major version, from npm, with no new install script", () => {
    assert.deepEqual(update("^7.2.0"), []);
    assert.equal(update("^8.0.0").length, 1);
    assert.equal(update("^7.2.0", { resolved: "https://example.org/typescript.tgz" }).length, 1);
    assert.equal(update("^7.2.0", { hasInstallScript: true }).length, 1);
  });
});

describe("whose pull request it is", () => {
  const pr = { headRefName: "client/stashflow-v1.49.0", author: { login: "app/github-actions" }, isCrossRepository: false, labels: [] };
  it("is only a bot's, on its own kind of branch here, not handed over yet", () => {
    assert.equal(isAutomatic(pr), true);
    assert.equal(isAutomatic({ ...pr, author: { login: "someone" } }), false);
    assert.equal(isAutomatic({ ...pr, isCrossRepository: true }), false);
    for (const headRefName of ["release/next", "dependabot/github_actions/actions-1"]) assert.equal(isAutomatic({ ...pr, headRefName }), false, headRefName);
    assert.equal(isAutomatic({ ...pr, labels: [{ name: "ready-for-human" }] }), false);
  });
});

describe("a review's answer", () => {
  it("is read from its first two lines, and is the Owner's when it cannot be", () => {
    assert.deepEqual(readVerdict("merge: it holds\nurgent: yes\nText"), { do: "merge", why: "it holds", urgent: true });
    assert.deepEqual(readVerdict("`fix: a test`\nurgent: no"), { do: "fix", why: "a test", urgent: false });
    assert.equal(readVerdict("").do, "owner");
    assert.equal(readVerdict("I think we can merge: yes").do, "owner");
  });
});
