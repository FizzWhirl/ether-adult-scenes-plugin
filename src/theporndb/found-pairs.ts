// Performers of two sources found to be one person, and Studios to be one, as the lists' table is made (`directory/pairs.ts`), beside those paired as a
// Scene is kept (`performer-pair-store.ts`), which reads these too: so either's page has the Scenes of both, and a star on one is on the other.
//
// There may be a hundred thousand, and storage is small: 256 keys (`theporndb/pair/found/<hh>`) of lines, each pair in two: under
// its own id, whom it is shown as (`>`), and under that one, whom that is shown for (`<`).

import { fnvBucket } from "../fnv.ts";
import type { KvService } from "../host.ts";

const FOUND_PREFIX = "theporndb/pair/found/";
const keyOf = (id: string) => FOUND_PREFIX + fnvBucket(id);
type Reads = Pick<KvService, "get">;

const linesOf = async (kv: Reads, id: string): Promise<string> => (await kv.get(keyOf(id))) ?? "";
function after(lines: string, start: string): string[] {
  const out: string[] = [];
  for (let at = lines.indexOf(start); at !== -1; at = lines.indexOf(start, at + 1)) out.push(lines.slice(at + start.length, lines.indexOf("\n", at + 1)));
  return out;
}

/** The Performer this one is shown as, by id; null when none was found. */
export const shownAs = async (kv: Reads, id: string): Promise<string | null> => after(await linesOf(kv, id.toLowerCase()), `\n${id.toLowerCase()}>`)[0] ?? null;
/** The Performers found to be this one. */
export const shownFor = async (kv: Reads, id: string): Promise<string[]> => after(await linesOf(kv, id.toLowerCase()), `\n${id.toLowerCase()}<`);

/** Every one found, with whom it is shown as. */
export async function allFound(kv: Pick<KvService, "get" | "list">): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const key of await kv.list(FOUND_PREFIX)) for (const line of ((await kv.get(key)) ?? "").split("\n")) {
    const at = line.indexOf(">");
    if (at !== -1) out.set(line.slice(0, at), line.slice(at + 1));
  }
  return out;
}

/** Keeps these pairs, `id` shown as `as`, each in place of the one `id` had. */
export async function noteFound(kv: KvService, pairs: { id: string; as: string }[]): Promise<void> {
  // Each key is read once: there are thousands of pairs the first time.
  const had = new Map<string, string>();
  for (const id of new Set(pairs.flatMap(({ id, as }) => [id, as]))) if (!had.has(keyOf(id))) had.set(keyOf(id), "");
  for (const key of had.keys()) had.set(key, (await kv.get(key)) || "\n");
  const texts = new Map(had);
  const lines = new Map<string, string[]>();
  const without = (id: string, line: string) => texts.set(keyOf(id), texts.get(keyOf(id))!.replace(`\n${line}\n`, "\n"));
  const add = (id: string, line: string) => void (lines.get(keyOf(id))?.push(line) ?? lines.set(keyOf(id), [line]));
  for (const { id, as } of new Map(pairs.map((pair) => [pair.id, pair])).values()) {
    const before = after(had.get(keyOf(id))!, `\n${id}>`)[0];
    if (before === as) continue;
    if (before !== undefined) {
      without(id, `${id}>${before}`);
      if (!texts.has(keyOf(before))) texts.set(keyOf(before), (await kv.get(keyOf(before))) || "\n");
      without(before, `${before}<${id}`);
    }
    add(id, `${id}>${as}\n`);
    add(as, `${as}<${id}\n`);
  }
  for (const [key, text] of texts) {
    const next = text + (lines.get(key) ?? []).join("");
    if (next !== had.get(key)) await kv.put(key, next);
  }
}
