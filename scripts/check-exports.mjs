// Fails on an `export` in `src` that no other file imports, and on one that only tests import and
// its own module does not use: code nothing runs but its test. An export says "others depend on
// this", so one that is not true costs a look around the repo at each change.
//
// It reads the import and export lines as this repo writes them (named, `* as`, `await import`), not the types.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** What only tests use and is kept in `src` all the same, each with why. */
const FOR_TESTS = new Set([
  // The way into what a module holds for itself.
  "restartInstanceForTest", "setLearnBatchForTests",
  // Held against the manifest, and against what Ether takes of a page.
  "DECLARED_LIMITS", "LOCAL_LIBRARY_SPEC",
  // A row of the table of states that `readiness.ts` documents, and a list `scripts/generate-stash-schema.mjs` writes.
  "awaitsFirstCheck", "ENUM_TYPES",
]);

const texts = new Map();
function read(dir) {
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "fixtures") continue;
    const path = join(dir, e.name);
    if (e.isDirectory()) read(path);
    else if (/\.(?:ts|mjs)$/.test(e.name)) texts.set(path, readFileSync(join(ROOT, path), "utf8"));
  }
}
["src", "test", "compat", "bench", "scripts"].forEach(read);

const listed = (names) => names.split(",").map((n) => n.trim().replace(/^type\s+/, "")).filter(Boolean);
/** By file, the names others import of it, and who does; "*" for all of them. */
const imported = new Map();
for (const [by, text] of texts) {
  const note = (from, names) => {
    const file = relative(ROOT, resolve(ROOT, dirname(by), from));
    const own = imported.get(file) ?? new Map();
    imported.set(file, own);
    for (const name of names) own.set(name, [...(own.get(name) ?? []), by]);
  };
  for (const [, names, from] of text.matchAll(/(?:import|export)\s+(?:type\s+)?(\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+"(\.[^"]+)"/g)) {
    note(from, names.startsWith("*") ? ["*"] : listed(names.slice(1, -1)).map((n) => n.split(/\s+as\s+/)[0]));
  }
  for (const [, names, from, name] of text.matchAll(/(?:\{([^{}]*)\}\s*=\s*await\s+)?import\(\s*"(\.[^"]+)"\s*\)(?:\.(\w+))?/g)) {
    note(from, names ? listed(names).map((n) => n.split(":")[0].trim()) : [name ?? "*"]);
  }
}

const isTest = (file) => file.startsWith("test/") || file.startsWith("src/testing/");
const unused = [];
const testsOnly = [];
for (const [file, text] of texts) {
  if (!file.startsWith("src/")) continue;
  const code = text.replace(/^\s*\/\/.*$|\/\*[\s\S]*?\*\/|\s\/\/ .*$/gm, "");
  const names = [...code.matchAll(/^export\s+(?:async\s+|abstract\s+)?(?:const|let|function\*?|class|interface|type|enum)\s+(\w+)/gm)].map((m) => m[1]);
  for (const [, own] of code.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm)) names.push(...listed(own).map((n) => n.split(/\s+as\s+/).at(-1)));
  const uses = imported.get(file);
  for (const name of names) {
    const by = [...(uses?.get(name) ?? []), ...(uses?.get("*") ?? [])];
    if (by.length === 0) unused.push(`${file}: ${name}`);
    else if (!isTest(file) && by.every(isTest) && code.match(new RegExp(`\\b${name}\\b`, "g")).length === 1 && !FOR_TESTS.has(name)) testsOnly.push(`${file}: ${name} (${by[0]})`);
  }
}
if (unused.length > 0) console.error(`Exports nothing imports; take the \`export\` away, or the code when nothing uses it:\n  ${unused.join("\n  ")}`);
if (testsOnly.length > 0) console.error(`Only tests use these; move them to src/testing/, or test what uses the code:\n  ${testsOnly.join("\n  ")}`);
if (unused.length + testsOnly.length > 0) process.exit(1);
