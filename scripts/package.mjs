// The add-on package: the one list of files Ether installs, written as a `.etherpkg`, and
// Ether's own install check run over exactly those files.
//
// Ether refuses an install whose copy or settings break its rules (sentence case, one-sentence
// hints, table empty states as objects; `internal/plugins/manifest.go` LintCopy). Those
// refusals used to surface only when installing on a live Ether. `ether plugin check <dir>`
// runs the same checks offline in about a second, so `npm run check` runs it. It is given a
// folder holding only the package files: pointed at the repo it walks into `.claude/worktrees`
// and fails reading a `node_modules` there.
//
// The Ether binary is `$ETHER_BIN`, else `~/.ether-test/bin/ether` where there is one, else `ether` on the PATH. Build it from the Ether this
// add-on targets (`.github/ether-release`).
//
// Usage:
//   node scripts/package.mjs check            # Ether's install check over the package
//   node scripts/package.mjs pack <out.etherpkg>

import { editionOf, icon, network, removedSettings } from "./edition.mjs";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Every file the installed add-on needs, relative to the repo root. */
export const PACKAGE_FILES = ["manifest.json", "settings.schema.json", "dist/plugin.js", "assets/stash.png", "assets/stash.svg", "NOTICE"];

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error?.code === "ENOENT") {
    console.error(`${cmd} not found. Set ETHER_BIN to an Ether binary built from the Ether this add-on targets.`);
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status ?? 1);
}

/** `$ETHER_BIN`, else the test Ether's binary where this machine has one (`~/.ether-test/bin/ether`), else `ether` on the PATH. */
function etherBin() {
  if (process.env.ETHER_BIN) return process.env.ETHER_BIN;
  const local = join(homedir(), ".ether-test", "bin", "ether");
  return existsSync(local) ? local : "ether";
}

const args = process.argv.slice(2);
const marketplace = editionOf(args);
const [mode, out] = args;
const files = marketplace ? ["manifest.json", "settings.schema.json", "dist/plugin.js", icon, "LICENSE"] : PACKAGE_FILES;

function stage(dir) {
  for (const file of files) {
    const source = marketplace && file === "dist/plugin.js" ? ".tmp/marketplace/plugin.js" : file;
    cpSync(join(ROOT, source), join(dir, file), { recursive: true });
  }
  if (!marketplace) return;

  const edit = (file, change) => {
    const path = join(dir, file);
    const doc = JSON.parse(readFileSync(path, "utf8"));
    change(doc);
    writeFileSync(path, JSON.stringify(doc, null, 2) + "\n");
  };
  edit("manifest.json", (manifest) => {
    manifest.adult = true;
    manifest.minEther = "0.4.2";
    manifest.name = "Stash apps";
    manifest.description = "For adults only (18+). Browse the StashDB catalogue in Stash apps and play through your own sources.";
    manifest.ether.summary = "For adults only (18+). Browse StashDB and play through your own sources.";
    manifest.ether.icon = icon;
    manifest.ether.repo = "https://github.com/FizzWhirl/ether-adult-scenes-plugin";
    manifest.ether.permissions.network = network;
    const contributes = manifest.ether.contributes;
    for (const adapter of contributes.frontendAdapters) adapter.icon = icon;
    for (const integration of contributes.integrations) integration.logo = icon;
    contributes.mediaKinds.find(({ key }) => key === "scene").fields.push({
      key: "marketplaceReview", type: "string", label: "Catalogue review", indexed: true, rules: false,
    });
    contributes.setup.steps.find(({ key }) => key === "import").body =
      "Choose which Scenes to import. The Catalogue leaves out Scenes that sexualise minors or where a credited Performer was under 18 on the Scene's date.";
    contributes.setup.steps.find(({ key }) => key === "stashflow").body =
      "Turn Stash on in Apps and create a sign-in. In StashFlow, use the Server address as Stash URL, choose Bearer Token, and paste the Access token. In Kodi's Stash add-on, insert \`kodi:<token>@\` before the host in the Server address and leave the API key empty.";
  });
  edit("settings.schema.json", (settings) => {
    for (const group of settings.groups) group.fields = group.fields.filter(({ key }) => !removedSettings.includes(key));
  });
}
if (mode === "check") {
  const dir = mkdtempSync(join(tmpdir(), "stash-apps-pkg-"));
  try {
    stage(dir);
    run(etherBin(), ["plugin", "check", dir]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else if (mode === "pack" && out) {
  // Staged with one fixed time on every file, so the same sources pack to the same bytes and a
  // release's SHA-256 can be reproduced.
  const dir = mkdtempSync(join(tmpdir(), "stash-apps-pack-"));
  try {
    const fixed = new Date("2000-01-01T00:00:00Z");
    stage(dir);
    for (const file of files) {
      const path = join(dir, file);
      if (marketplace) chmodSync(path, 0o644);
      utimesSync(path, fixed, fixed);
    }
    rmSync(resolve(out), { force: true });
    run("zip", ["-X", "-q", "-D", resolve(out), ...files], { cwd: dir, env: { ...process.env, TZ: "UTC" } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else {
  console.error("usage: node scripts/package.mjs check | pack <out.etherpkg>");
  process.exit(2);
}
