// Every action a workflow names is pinned to a full commit SHA. GitHub's own "require actions
// pinned to a full-length commit SHA" setting is off on this repository: it also refuses the
// actions other people's actions call by tag (StashFlow's stash-test-server calls actions/cache@v6),
// which stopped compat. This keeps the rule for what this repository names itself.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const dir = new URL("../.github/workflows/", import.meta.url);

/** Each step of a workflow's jobs, as its lines without comments, with the line it starts at. */
function stepsOf(file: string): { at: string; lines: string[] }[] {
  const steps: { at: string; lines: string[] }[] = [];
  let step: string[] | null = null;
  let indent = -1; // of the "- " that starts each step of the list being read
  readFileSync(new URL(file, dir), "utf8").split("\n").forEach((line, index) => {
    if (/^\s*(#.*)?$/.test(line)) return;
    const depth = line.search(/\S/);
    if (/^\s*steps:\s*$/.test(line)) {
      indent = depth + 2;
      step = null;
    } else if (depth < indent) {
      indent = -1;
      step = null;
    } else if (depth === indent && line[depth] === "-") {
      step = [line];
      steps.push({ at: `${file}:${index + 1}`, lines: step });
    } else step?.push(line);
  });
  return steps;
}
const steps = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)).flatMap(stepsOf);
const has = (step: { lines: string[] }, what: RegExp) => step.lines.some((line) => what.test(line));

describe("workflows", () => {
  it("name every action by a full commit SHA", () => {
    const loose: string[] = [];
    for (const file of readdirSync(dir).filter((name) => /\.ya?ml$/.test(name))) {
      readFileSync(new URL(file, dir), "utf8").split("\n").forEach((line, index) => {
        const uses = /^\s*(?:-\s+)?uses:\s*["']?([^\s"'#]+)/.exec(line)?.[1];
        if (!uses || uses.startsWith("./") || uses.startsWith("docker://")) return;
        if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(uses)) loose.push(`${file}:${index + 1} ${uses}`);
      });
    }
    assert.deepEqual(loose, []);
  });

  // actions/checkout otherwise leaves the job's token where every later step can use it: the
  // dependencies' install scripts, Ether's binary, the tests over other projects' releases.
  it("keep no token from a checkout for later steps", () => {
    const checkouts = steps.filter((step) => has(step, /^\s*(?:-\s+)?uses:\s*["']?actions\/checkout@/));
    assert.ok(checkouts.length > 5, "the steps are found");
    assert.deepEqual(checkouts.filter((step) => !has(step, /^\s+persist-credentials:\s*false\b/)).map((step) => step.at), []);
  });

  // A skipped job counts as a passed required check, so this one runs whatever became of the others.
  it("pass the check main requires only when every other job of ci passed", () => {
    const text = readFileSync(new URL("ci.yml", dir), "utf8");
    const jobs = [...text.slice(text.indexOf("\njobs:\n")).matchAll(/^  ([\w-]+):\n((?:(?:    .*)?\n)*)/gm)].map(([, name, body]) => ({ name: name!, body: body! }));
    const required = jobs.filter(({ body }) => /^    name: check \(24\)$/m.test(body));
    assert.equal(required.length, 1);
    const { name, body } = required[0]!;
    // `vouch` comes after it, and tells the same answer to pull requests a workflow opened.
    const others = jobs.map((job) => job.name).filter((job) => job !== name && job !== "vouch");
    assert.deepEqual(others, ["gate", "tests"]);
    assert.match(body, new RegExp(`^    needs: \\[${others.join(", ")}\\]$`, "m"));
    assert.match(body, /^    if: >-\n      \$\{\{ always\(\) && /m);
    const script = /^        run: \|\n([^]*)$/m.exec(body)![1]!;
    const exit = (gate: string, tests: string) => spawnSync("bash", ["-e", "-c", script], { env: { ...process.env, GATE: gate, TESTS: tests }, stdio: "ignore" }).status;
    assert.equal(exit("success", "success"), 0);
    for (const not of ["failure", "cancelled", "skipped", ""]) assert.deepEqual([exit(not, "success"), exit("success", not)], [1, 1], not);
    for (const job of others) assert.ok(body.includes(`${job.toUpperCase()}: \${{ needs.${job}.result }}`), job);
  });

  it("say what the required check said, under its own name, for a run a workflow started", () => {
    const text = readFileSync(new URL("ci.yml", dir), "utf8");
    const vouch = text.slice(text.indexOf("\n  vouch:\n"));
    assert.match(vouch, /^    needs: check$/m);
    assert.match(vouch, /-f "context=check \(24\)"/);
    assert.match(vouch, /needs\.check\.result == 'success' && 'success' \|\| 'failure'/);
  });

  // GitHub starts few scheduled runs, so a pull request would wait hours for each reading.
  it("start the next reading themselves: when a branch's checks end, and after each reading", () => {
    const ci = readFileSync(new URL("ci.yml", dir), "utf8");
    const vouch = ci.slice(ci.indexOf("\n  vouch:\n"));
    assert.match(vouch, /^      actions: write\b/m);
    assert.match(vouch, /^        if: vars\.AUTO_MERGE == 'on'$/m);
    assert.match(vouch, /gh workflow run auto-merge\.yml --ref main /);
    const script = readFileSync(new URL("../scripts/auto-merge.ts", import.meta.url), "utf8");
    assert.match(script, /if \(on\(\)\) gh\("workflow", "run", "auto-merge\.yml", "--ref", "main"\);/);
    // Those runs are the bot's, whom Claude Code's action refuses unless it is named.
    assert.match(readFileSync(new URL("auto-merge.yml", dir), "utf8"), /^          allowed_bots: "github-actions\[bot\]"$/m);
  });

  it("run only main's code where a review's answer is acted on, and only a reading token where the branch's runs", () => {
    const text = readFileSync(new URL("auto-merge.yml", dir), "utf8");
    const [, pick, review, act] = text.split(/^  (?:pick|review|act):$/m);
    for (const job of [pick!, act!]) assert.match(job, /^          ref: main$/m);
    assert.doesNotMatch(review!, /^      [\w-]+: write/m);
    assert.match(review!, /^          github_token: \$\{\{ github\.token \}\}$/m);
  });

  it("give the token to each step that pushes", () => {
    const pushes = steps.filter((step) => has(step, /^\s*(?:git push|node scripts\/(?:auto-merge|release-pr)\.ts)\b/));
    assert.ok(pushes.length > 0, "the steps are found");
    const without = pushes.filter((step) => !has(step, /^\s+GH_TOKEN:/) || !has(step, /^\s*gh auth setup-git\b/));
    assert.deepEqual(without.map((step) => step.at), []);
  });
});
