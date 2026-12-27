// Which of JAVStash's Performers and Studios are ones StashDB or ThePornDB has too, so that a list has each once
// (docs/javstash/spec.md, "Performers, Studios and Tags"). Decided as a list that shows both is asked for
// (`stash/javstash-extras.ts`), for the rows it reads.
//
// - **A Performer** by the rule ThePornDB's are paired by (`theporndb/performer-pairs.ts`): JAVStash's link to them on StashDB or
//   ThePornDB decides alone; else a name or alias in common, JAVStash's Latin alias among them, with the same whole birthday or a web
//   address in common, and never when two whole birthdays differ. A name alone is not enough: many go by one given name. A pairing is
//   kept for good where ThePornDB's are, so either's page has the Scenes of both, and a star on one is on the other.
// - **A Studio** when its name is the same letter for letter, as the lists of its Scenes are by name; or when name and web address
//   agree (`sameStudioAcrossSources`), and is then kept as a twin.
// - **A Tag** when its name is the same letter for letter.

import { sourceOfId } from "../catalogue/scene-id.ts";
import type { Host, KvService } from "../host.ts";
import { inGroups } from "../http-many.ts";
import { PERFORMERS_BY_ID, type StashDB, type StashPerformer, type StashStudio } from "../stashdb/client.ts";
import { stashDbPerformerOf, writePair } from "../theporndb/performer-pair-store.ts";
import { refOf, samePerformerAcrossSources, type StashDbPerformerFacts } from "../theporndb/performer-pairs.ts";
import { noteStudioTwin } from "../theporndb/stashdb-lists.ts";
import { sameStudioAcrossSources } from "../theporndb/studio-pairs.ts";

/** A row of StashDB's or ThePornDB's, as far as it tells who it is. */
export interface OtherRow {
  id: string;
  name: string;
  aliases?: string[];
  urls?: { url: string }[];
  disambiguation?: string | null;
  gender?: string | null;
  birth_date?: string | null;
}

const LINKED = /^https?:\/\/(?:www\.)?(stashdb\.org|theporndb\.net)\/performers\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/i;

/** The ids JAVStash's links name them by on StashDB and ThePornDB. */
const linkedIds = (p: StashPerformer): string[] =>
  p.urls.flatMap(({ url }) => {
    const [, site, uuid] = LINKED.exec(url.trim()) ?? [];
    return uuid ? [site!.toLowerCase() === "stashdb.org" ? uuid.toLowerCase() : `tpdb-${uuid.toLowerCase()}`] : [];
  });

const wholeDay = (date: string | null | undefined) => (date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null);
const factsOf = (row: OtherRow): StashDbPerformerFacts => ({
  id: row.id, name: row.name, disambiguation: row.disambiguation ?? null, aliases: row.aliases ?? [], birth_date: row.birth_date ?? null, urls: row.urls ?? [], deleted: false,
});

/**
 * The Performer each of these of JAVStash's is paired with, by `javs-` id: known before, or surely one of `others`, or the one
 * JAVStash's link names, whom StashDB is asked for (one request for them all). Storage or StashDB failing leaves one unpaired, for the next list.
 */
export async function pairPerformers(host: Host, theirs: StashPerformer[], others: OtherRow[], stashdb: StashDB | null, now = Date.now()): Promise<Map<string, string>> {
  const paired = new Map<string, string>();
  const read = new Map<string, Promise<string | null>>();
  const kv: Pick<KvService, "get"> = {
    get: (key) => {
      if (!read.has(key)) read.set(key, Promise.resolve(host.kv.get(key)));
      return read.get(key)!;
    },
  };
  const pair = async (p: StashPerformer, other: Parameters<typeof refOf>[0]) => {
    paired.set(p.id, other.id);
    await writePair(host.kv, p.id, refOf(other), now).catch(() => undefined);
  };
  const candidates = others.map(factsOf);
  const toAsk = new Map<string, StashPerformer[]>();
  for (const p of theirs) {
    const known = await stashDbPerformerOf(kv, p.id).catch(() => null);
    if (known) {
      paired.set(p.id, known);
      continue;
    }
    const linked = linkedIds(p);
    const one = candidates.find((c) => linked.includes(c.id.toLowerCase())) ?? samePerformerAcrossSources({ name: p.name, aliases: p.aliases, birthday: wholeDay(p.birth_date), links: p.urls.map((u) => u.url) }, candidates);
    const onStashDb = linked.find((id) => sourceOfId(id) === "stashdb");
    if (one && !(onStashDb && sourceOfId(one.id) !== "stashdb" && stashdb)) await pair(p, one);
    else if (onStashDb && stashdb) toAsk.set(onStashDb, [...(toAsk.get(onStashDb) ?? []), p]);
  }
  for (const ids of inGroups([...toAsk.keys()], PERFORMERS_BY_ID)) {
    const found = await stashdb!.performersById?.(ids).catch(() => []);
    for (const other of found ?? []) if (other && !other.deleted) for (const p of toAsk.get(other.id.toLowerCase()) ?? []) await pair(p, other);
  }
  return paired;
}

/** Those of JAVStash's Studios that are one of `others`, by `javs-` id. */
export async function sameStudios(kv: KvService, theirs: StashStudio[], others: OtherRow[]): Promise<Map<string, string>> {
  const same = new Map<string, string>();
  for (const s of theirs) {
    const spelled = others.find((o) => o.name === s.name);
    const one = spelled ?? others.find((o) => [s.name, ...(s.aliases ?? [])].some((name) => s.urls.some(({ url }) => sameStudioAcrossSources({ name, url }, { name: o.name, aliases: o.aliases ?? [], urls: o.urls ?? [], deleted: false }))));
    if (!one) continue;
    same.set(s.id, one.id);
    // Written otherwise there: its Scenes are found by JAVStash's name too.
    if (!spelled) await noteStudioTwin(kv, one.id, s.id);
  }
  return same;
}

/** Those of JAVStash's Tags that are one of `others`, by `javs-` id. */
export const sameTags = (theirs: { id: string; name: string }[], others: OtherRow[]): Map<string, string> => {
  const byName = new Map(others.map((o) => [o.name, o.id]));
  return new Map(theirs.flatMap((t) => (byName.has(t.name) ? [[t.id, byName.get(t.name)!] as const] : [])));
};
