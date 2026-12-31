// One pull request that releases everything merged since the last version, for the Owner to approve by merging
// (docs/adr/0014). `.github/workflows/release-pr.yml` runs it daily, and tags what is merged.
//
//   node scripts/release-pr.ts plan [--now]        which version to ask for, as `version=`, when one is due (`--now`: due or not)
//   node scripts/release-pr.ts ask <version>       open or refresh the pull request with the release this tree holds
//
// Between the two the workflow makes the release commit's files (`release-edit.ts apply`, `npm run build`)
// in a step without a token, as the build runs the dependencies' code.

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { SOON } from "./auto-merge.ts";
import { section, unwrap } from "./release-edit.ts";

const BRANCH = "release/next";
/** What a release changes in the tree, as `release.sh` commits it. */
const FILES = ["manifest.json", "CHANGELOG.md", "src/plugin-id.ts", "dist/plugin.js"];
/** The least time between two releases, and before one the Owner closed is offered again. */
const EVERY_DAYS = 7;
const DAY = 86_400_000;

/** Something new raises the minor version, anything else the patch. A major version is the Owner's to make (`release.sh`). */
export function nextVersion(version: string, notes: string): string {
  const [, major, minor, patch] = /^(\d+)\.(\d+)\.(\d+)$/.exec(version) ?? [];
  if (major === undefined) throw new Error(`main is at ${version}, which only scripts/release.sh follows with another`);
  return /^### (?:New|Added)\b/m.test(notes) ? `${major}.${Number(minor) + 1}.0` : `${major}.${minor}.${Number(patch) + 1}`;
}

/** Whether to ask the Owner now: a week after the last release or refusal, or at once for an urgent fix. */
export function isDue(state: { now: number; releasedAt: number; closedAt: number; open: boolean; urgentAt: number }): boolean {
  if (state.open) return true;
  const last = Math.max(state.releasedAt, state.closedAt);
  // To the nearest day, so that a daily run does not make a week eight days.
  return Math.round((state.now - last) / DAY) >= EVERY_DAYS || state.urgentAt > last;
}

interface Merged {
  number: number;
  title: string;
  mergedAt: string;
  author: { login: string };
  labels: Array<{ name: string }>;
}

/** What the pull request says: the notes as an Owner will read them, and what was merged. */
export function askBody(version: string, notes: string, merged: ReadonlyArray<Pick<Merged, "number" | "title" | "author">>): string {
  return [
    `**Merge this to publish Adult Scenes ${version}.** Close it to leave it for a week.`,
    unwrap(notes),
    "## Merged since the last release",
    merged.map((pr) => `- #${pr.number} ${pr.title}${/bot|^app\//.test(pr.author.login) ? " (automatic)" : ""}`).join("\n") || "- Nothing by pull request",
    "The checks and Ether's own install check run on this pull request, and again before the version is published. Nobody has tried this version on a running Ether. The entry in Ether's Marketplace is updated by hand.",
    "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
  ].join("\n\n");
}

const run = (command: string, ...args: string[]): string => execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 << 20 }).trim();
const list = <T>(...args: string[]): T[] => JSON.parse(run("gh", ...args)) as T[];
const time = (values: Array<string | null | undefined>): number => Math.max(0, ...values.map((value) => (value ? Date.parse(value) : 0)));
const manifestVersion = (): string => (JSON.parse(readFileSync("manifest.json", "utf8")) as { version: string }).version;

interface Asked {
  number: number;
  isCrossRepository: boolean;
  state: string;
  closedAt: string | null;
  body: string;
  headRefOid: string;
}
const asked = (): Asked[] =>
  list<Asked>("pr", "list", "--state", "all", "--head", BRANCH, "--limit", "20", "--json", "number,isCrossRepository,state,closedAt,body,headRefOid")
    // Anyone's fork can have a branch of this name.
    .filter((pr) => !pr.isCrossRepository);

/** When the last version came out. */
function lastRelease(released: string): string {
  const releases = list<{ tagName: string; publishedAt: string }>("release", "list", "--exclude-drafts", "--limit", "50", "--json", "tagName,publishedAt").filter(({ tagName }) => /^v\d/.test(tagName));
  // A failed scheduled run is what GitHub tells the Owner of, so a release that never came out must fail here.
  if (!releases.some(({ tagName }) => tagName === `v${released}`)) throw new Error(`main is at ${released}, which was never published: scripts/release.sh ${released} takes it up`);
  return releases.map(({ publishedAt }) => publishedAt).reduce((a, b) => (a > b ? a : b));
}
const mergedSince = (since: string): Merged[] =>
  list<Merged>("pr", "list", "--state", "merged", "--base", "main", "--limit", "100", "--json", "number,title,mergedAt,author,labels").filter((pr) => pr.mergedAt > since && !/^Release \d/.test(pr.title));

function plan(now: boolean): void {
  const notes = section(readFileSync("CHANGELOG.md", "utf8"), "Unreleased");
  const own = asked();
  const open = own.find((pr) => pr.state === "OPEN");
  const current = manifestVersion();
  const since = lastRelease(current);
  if (notes === "") {
    // Released by hand meanwhile, or taken back: there is nothing left to approve.
    if (open) run("gh", "pr", "close", String(open.number), "--delete-branch", "--comment", "Nothing is left to release.");
    return console.log("nothing an Owner or Viewer would notice has changed since the last release");
  }
  const next = nextVersion(current, notes);
  const merged = mergedSince(since);
  const due = isDue({
    now: Date.now(),
    releasedAt: Date.parse(since),
    closedAt: time(own.filter((pr) => pr.state === "CLOSED").map((pr) => pr.closedAt)),
    open: open !== undefined,
    urgentAt: time(merged.filter((pr) => pr.labels.some(({ name }) => name === SOON)).map((pr) => pr.mergedAt)),
  });
  if (!due && !now) return console.log(`${next} waits: the last release or refusal is under ${EVERY_DAYS} days old, and nothing merged is urgent`);
  if (open) {
    // An unchanged one is left alone and notifies nobody. Main's ruleset takes only a branch that holds all of main.
    run("git", "fetch", "-q", "origin", BRANCH);
    const behind = run("git", "rev-list", "--count", `${open.headRefOid}..HEAD`) !== "0";
    if (!behind && open.body.replace(/\r/g, "").trim() === askBody(next, notes, merged).trim()) return console.log(`#${open.number} is up to date`);
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${next}\n`);
  console.log(`asking for ${next}`);
}

function ask(version: string): void {
  if (manifestVersion() !== version) throw new Error(`this tree is not ${version}: scripts/release-edit.ts apply makes it`);
  const released = (JSON.parse(run("git", "show", "HEAD:manifest.json")) as { version: string }).version;
  const body = askBody(version, section(readFileSync("CHANGELOG.md", "utf8"), version), mergedSince(lastRelease(released)));
  const title = `Release ${version}`;
  run("git", "switch", "-q", "-C", BRANCH);
  run("git", "config", "user.name", "github-actions[bot]");
  run("git", "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
  run("git", "commit", "-q", "--no-verify", "-m", title, "--", ...FILES);
  run("git", "push", "-q", "--force", "origin", BRANCH);
  const open = asked().find((pr) => pr.state === "OPEN");
  if (open) run("gh", "pr", "edit", String(open.number), "--title", title, "--body", body);
  else run("gh", "pr", "create", "--base", "main", "--head", BRANCH, "--title", title, "--assignee", process.env.GITHUB_REPOSITORY_OWNER!, "--body", body);
  // A pull request opened with a workflow's token starts no checks of its own.
  run("gh", "workflow", "run", "ci.yml", "--ref", BRANCH);
  console.log(`asked for ${version}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [command, argument] = process.argv.slice(2);
  if (command === "plan") plan(argument === "--now");
  else if (command === "ask" && argument) ask(argument);
  else {
    console.error("usage: node scripts/release-pr.ts plan [--now] | ask <version>");
    process.exit(2);
  }
}
