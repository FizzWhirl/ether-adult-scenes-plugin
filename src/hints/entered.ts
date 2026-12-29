// The Stremio addons the Owner added, by address, on the plugin's own page (`page.ts`). Kept in the
// plugin's storage and not as a setting: Ether's settings form has no plain "add another" (a `list` is
// one line with commas, `rows` a folding card each, a search picker is for choosing from a known list).

import type { Host } from "../host.ts";
import { kvRecords } from "../kv-records.ts";

export const ENTERED_KEY = "hints/entered";
/** Each is asked on a Play that has nothing stored. */
export const MOST_ADDONS = 5;

interface Entered {
  v: 1;
  /** As `baseOf` has them, in the order added. */
  bases: string[];
}
const records = kvRecords<Entered>((v) => Array.isArray(v.bases) && v.bases.every((one) => typeof one === "string"), () => ({ v: 1, bases: [] }));

/** An address as entered, as its requests begin: with or without `/manifest.json`, `stremio://` as the addons' own pages link it. Null when it is none. */
export function baseOf(entered: string): string | null {
  const m = /^(?:(https?|stremio):\/\/)?([a-z0-9][a-z0-9._-]*|\[[0-9a-f:]+\])(:\d{1,5})?(\/[^\s?#]*)?(?:[?#]\S*)?$/i.exec(entered.trim());
  // Without `https://`, a word alone is no address.
  if (!m || (!m[1] && !m[2]!.includes("."))) return null;
  const path = (m[4] ?? "").replace(/\/(?:manifest\.json|configure)?\/?$/i, "").replace(/\/+$/, "");
  return `${m[1]?.toLowerCase() === "http" ? "http" : "https"}://${m[2]!.toLowerCase()}${m[3] ?? ""}${path}`;
}

/** The addresses added. Throws when they cannot be read. */
export const enteredBases = async (host: Host): Promise<string[]> => (await records.read(host.kv, ENTERED_KEY)).bases;

/** The same for asking them: none when they cannot be read, as a hint is only a help. */
export const providerBases = (host: Host): Promise<string[]> => enteredBases(host).catch(() => []);

export const addBase = (host: Host, base: string): Promise<void> =>
  records.change(host.kv, ENTERED_KEY, ({ bases }) => (bases.includes(base) || bases.length >= MOST_ADDONS ? null : { v: 1, bases: [...bases, base] }));

export const removeBase = (host: Host, base: string): Promise<void> =>
  records.change(host.kv, ENTERED_KEY, ({ bases }) => (bases.includes(base) ? { v: 1, bases: bases.filter((one) => one !== base) } : null));
