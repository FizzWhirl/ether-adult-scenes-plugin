// The Tags and Studios left out by What to import that no Catalogue source knows, for the Test button.

import type { Host } from "../host.ts";
import { javStashNow, readJavStashKey } from "../javstash/key.ts";
import type { StashDB } from "../stashdb/client.ts";
import { readApiKey, stashdbFor } from "../stashdb/key.ts";
import { readThePornDBKey, thePornDBFor } from "../theporndb/key.ts";
import { readFilters } from "./filters.ts";
import { sourceAsked } from "./source-asked.ts";

/** At most this many names left out are asked of ThePornDB by Test: each is a request of its paced pool. */
const THEPORNDB_NAMES_ASKED = 4;

/**
 * The Tag and Studio names left out that the install's Catalogue sources do not know, for the Test
 * button: an unknown one leaves nothing out. Each is asked of the sources with a key, StashDB, then JAVStash
 * (a request for the Tags and one for the Studios), then ThePornDB (its exact name, at once, `getNow`, at most
 * `THEPORNDB_NAMES_ASKED` of them): each those the ones before it lack. Named is one they all lack; one that
 * JAVStash or ThePornDB could not be asked about is not. Null when every name is known,
 * or none is set, or no source has a key, or one that has is not asked now (`sourceAsked`).
 */
export async function leftOutNamesNote(host: Host, given?: StashDB): Promise<string | null> {
  const f = await readFilters(host);
  if (!f.noTags?.length && !f.noStudios?.length) return null;
  // One not asked now may be the one that knows a name.
  for (const { source, saved } of [{ source: "stashdb", saved: given ? async () => null : readApiKey }, { source: "theporndb", saved: readThePornDBKey }, { source: "javstash", saved: readJavStashKey }] as const) {
    if ((await saved(host)) !== null && !(await sourceAsked(host, source))) return null;
  }
  const key = given ? null : await readApiKey(host);
  const db = given ?? (key ? stashdbFor(host, key) : null);
  const asked: string[] = [];
  let tags = [...(f.noTags ?? [])];
  let studios = [...(f.noStudios ?? [])];
  // Each source is asked for the names those before it lack.
  const missing = async (list: string[], find: (n: string[]) => Promise<({ name: string } | null)[]>) =>
    list.length ? (await find(list)).flatMap((x, i) => (x ? [] : [list[i]!])) : [];
  if (db) {
    asked.push("StashDB");
    tags = await missing(tags, (n) => db.tagsNamed(n));
    studios = await missing(studios, (n) => db.studiosNamed(n));
  }
  const javKey = tags.length || studios.length ? await readJavStashKey(host) : null;
  if (javKey) {
    asked.push("JAVStash");
    const jav = javStashNow(host, javKey);
    // Names it could not be asked about are not named.
    tags = await missing(tags, (n) => jav.tagsNamed(n)).catch(() => []);
    studios = await missing(studios, (n) => jav.studiosNamed(n)).catch(() => []);
  }
  const token = tags.length || studios.length ? await readThePornDBKey(host) : null;
  if (token) {
    asked.push("ThePornDB");
    const tpdb = thePornDBFor(host, token);
    let requests = 0;
    // Whether ThePornDB surely lacks the name: false when it holds it, or could not be asked.
    const lacks = async (path: "/tags" | "/sites", name: string) => {
      if (requests++ >= THEPORNDB_NAMES_ASKED) return false;
      try {
        const answer = await tpdb.getNow<{ data?: { name?: unknown }[] }>(path, { q: name, page: 1, per_page: 25 });
        return !(answer?.data ?? []).some((x) => typeof x.name === "string" && x.name.trim().toLowerCase() === name.toLowerCase());
      } catch {
        return false;
      }
    };
    const surelyLacked = async (path: "/tags" | "/sites", names: string[]) => {
      const out: string[] = [];
      for (const name of names) if (await lacks(path, name)) out.push(name);
      return out;
    };
    tags = await surelyLacked("/tags", tags);
    studios = await surelyLacked("/sites", studios);
  }
  if (asked.length === 0) return null;
  const who = asked.length === 1 ? `${asked[0]} does not know` : asked.length === 2 ? `neither ${asked[0]} nor ${asked[1]} knows` : `none of ${asked.slice(0, -1).join(", ")} and ${asked.at(-1)} knows`;
  const out: string[] = [];
  if (tags.length) out.push(`Tags ${who}: ${tags.join(", ")}.`);
  if (studios.length) out.push(`Studios ${who}: ${studios.join(", ")}.`);
  return out.length ? `What to import: ${out.join(" ")} Check the spelling.` : null;
}
