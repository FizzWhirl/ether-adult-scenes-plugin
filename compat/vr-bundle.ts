// The plugin of the throwaway Ether of vr-ether.ts: this checkout's, with StashDB and the indexers made up inside it (vr-entry.ts). Never the released one.

import { build } from "esbuild";
import { fileURLToPath } from "node:url";

import type { MadeScene } from "./vr-entry.ts";

/** Its script, written nowhere. */
export async function vrBundle(made: MadeScene[]): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL("vr-entry.ts", import.meta.url))],
    write: false, bundle: true, format: "iife", platform: "neutral", target: ["es2022"], logLevel: "silent", define: { MADE: JSON.stringify(made) },
  });
  return outputFiles[0]!.text;
}
