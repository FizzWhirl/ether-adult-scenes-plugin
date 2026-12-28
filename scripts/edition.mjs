import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

export const removedSettings = ["hintProviders", "tpbHints", "porntubeHints", "asaHints"];
export const network = ["stashdb.org"];
export const icon = "assets/marketplace.svg";

export function editionOf(args) {
  const at = args.indexOf("--edition");
  if (at < 0) return false;
  if (args[at + 1] !== "marketplace") throw new Error("Unknown edition; use --edition marketplace");
  args.splice(at, 2);
  return true;
}

async function editionText(path, marketplace) {
  const source = await readFile(path, "utf8");
  if (!marketplace) return source.replace(/^[ \t]*\/\/ @(?:full-only|end-full|marketplace .*)\n/gm, "");
  const included = source.replace(/^[ \t]*\/\/ @full-only\n[\s\S]*?^[ \t]*\/\/ @end-full\n/gm, "");
  if (included.includes("// @full-only") || included.includes("// @end-full")) throw new Error(`Unpaired edition marker in ${path}`);
  const providerNote = /\btpb\b|porntube|porn tube|adult stremio addon|hint provider/i;
  return included.replace(/^[ \t]*\/\/ @marketplace (.*)$/gm, "$1")
    .replace(/^[ \t]*\/\/[^\n]*|^[ \t]*\/\*\*[\s\S]*?\*\//gm, (comment) => providerNote.test(comment) ? "" : comment);
}

export function editionSources(root, marketplace) {
  const src = resolve(root, "src");
  return {
    name: "edition-sources",
    setup(build) {
      build.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        if (relative(src, path).startsWith("..")) return;
        return { contents: await editionText(path, marketplace), loader: "ts", resolveDir: dirname(path) };
      });
    },
  };
}

export async function typecheckMarketplace(root) {
  const temp = join(root, ".tmp");
  await mkdir(temp, { recursive: true });
  const stage = await mkdtemp(join(temp, "marketplace-typecheck-"));
  try {
    const src = join(root, "src");
    await cp(src, join(stage, "src"), { recursive: true });
    const files = await readdir(src, { withFileTypes: true, recursive: true });
    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith(".ts")) continue;
      const path = join(file.parentPath, file.name);
      await writeFile(join(stage, "src", relative(src, path)), await editionText(path, true));
    }
    await writeFile(join(stage, "tsconfig.json"), JSON.stringify({
      extends: "../../tsconfig.json",
      include: ["src/entry.ts"],
    }));
    const check = spawnSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", stage], { stdio: "inherit" });
    if (check.error) throw check.error;
    if (check.status !== 0) throw new Error("Marketplace edition does not typecheck");
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
