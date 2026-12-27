// JAVStash's own Performers, Studios and Tags in a name search beside StashDB's or ThePornDB's (docs/javstash/spec.md, "Performers,
// Studios and Tags"), as ThePornDB's Performers come beside StashDB's (`thePornDBPerformerExtras`): after the other source's rows,
// less those that surely are one of them (`javstash/performer-pairs.ts`) and those with no Scene listed. One request of JAVStash's
// answers a hundred rows, kept a while (`javstash/kept-lists.ts`). While JAVStash cannot be asked the list is the other source's alone.

import { listedForViewer } from "../catalogue/filters.ts";
import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { performersNamed } from "../javstash/named-performers.ts";
import { pairPerformers, sameStudios, sameTags, type OtherRow } from "../javstash/performer-pairs.ts";
import { viewerAnswerBy } from "../lookups/answer-time.ts";
import type { StashDB, StashPerformer, StashStudio, StashTag } from "../stashdb/client.ts";
import { toStashPerformer, toStashStudio, toStashTag } from "./directory-rows.ts";
import type { IndexCounts } from "./index-counts.ts";
import { javStashOf, noteNames } from "./known-names.ts";
import { rowsFrom } from "./list-places.ts";
import { stashDbPhotos } from "./performer-photos.ts";
import { type FindFilter, pageAsked } from "./scenes.ts";
import { extraWords, genderAllowed } from "./theporndb-directory.ts";

/** Rows a request asks for, and the most requests one answer makes. */
const A_REQUEST = 100;
const MOST_REQUESTS = 3;
/** The most rows a page of a list holds. */
const MOST_ROWS = 200;
/** What the answer keeps of its time once JAVStash is done with. */
const MARGIN_MS = 1000;

interface Search {
  filter: FindFilter;
  criteria: Record<string, unknown>;
  starred: string[];
  ratings?: Record<string, number>;
  indexed: IndexCounts;
  /** Whether a row of so many Scenes is listed. */
  keep: (scenes: number) => boolean;
  /** How many rows the list has without JAVStash's. */
  count: number;
  /** The first of those, the same on each page, by which JAVStash's are told apart. */
  others: (words: string) => Promise<OtherRow[]>;
  /** StashDB, to ask who JAVStash's links name; null while no key of it is saved. */
  stashdb: StashDB | null;
  answerBy?: number | undefined;
}
type RowOf<K extends NameKind> = K extends "performer" ? StashPerformer : K extends "studio" ? StashStudio : StashTag;

/** A list with JAVStash's own rows after its last, as many as this page has room for, and in its count. Never throws. */
export async function withJavStash<L extends string, T extends { count: number } & Record<L, { id: string; name: string }[]>>(host: Host, kind: NameKind, list: L, found: T, q: Search): Promise<T> {
  const words = extraWords(q.filter, q.criteria);
  if (!words) return found;
  try {
    const until = (q.answerBy ?? viewerAnswerBy(undefined, Date.now())) - MARGIN_MS;
    const site = await javStashOf(host, until);
    if (!site) return found;
    const { count, rows } = await extras(host, kind, words, site, q, until);
    return { ...found, count: found.count + count, [list]: [...found[list], ...rows] };
  } catch {
    return found;
  }
}

async function extras(host: Host, kind: NameKind, words: string, site: StashDB, q: Search, until: number): Promise<{ count: number; rows: { id: string; name: string }[] }> {
  const { page, perPage } = pageAsked(q.filter, MOST_ROWS);
  const from = (page - 1) * perPage;
  const others = await q.others(words);
  const there = new Set(others.map((o) => o.id));
  const allowed = kind === "performer" ? genderAllowed(q.criteria, await listedForViewer(host)) : () => true;
  /** The other source's Performer each of JAVStash's is paired with. */
  const paired = new Map<string, string>();
  const sameAs = (rows: RowOf<NameKind>[]) =>
    kind === "performer" ? pairPerformers(host, rows as StashPerformer[], others, q.stashdb) : kind === "studio" ? sameStudios(host.kv, rows as StashStudio[], others) : sameTags(rows, others);
  const lacking = async (rows: RowOf<NameKind>[]) => {
    await noteNames(host, kind, rows);
    const same = await sameAs(rows);
    for (const [id, other] of same) paired.set(id, other);
    const own = rows.filter((r) => !there.has(same.get(r.id) ?? "") && allowed(r as StashPerformer));
    const scenes = await q.indexed.of(kind, own);
    return own.filter((_, i) => q.keep(scenes[i]!) && (kind === "studio" || scenes[i]! > 0));
  };
  const named = kind === "performer" ? await performersNamed(host, site, q.indexed, words) : null;
  const read = async (n: number): Promise<{ rows: RowOf<NameKind>[]; total: number }> => {
    if (named) {
      const ids = named.slice((n - 1) * A_REQUEST, n * A_REQUEST);
      return { rows: ids.length === 0 ? [] : (await site.performersListed(ids)).flatMap((p) => p ?? []), total: named.length };
    }
    const input = { names: words, page: n, per_page: A_REQUEST, ...(kind === "performer" ? { sort: "POPULARITY", direction: "DESC" as const } : { sort: "NAME", direction: "ASC" as const }) };
    if (kind === "performer") return site.performers(input).then((r) => ({ rows: r.performers, total: r.count }));
    if (kind === "studio") return site.studios(input).then((r) => ({ rows: r.studios, total: r.count }));
    return site.tags(input).then((r) => ({ rows: r.tags, total: r.count }));
  };
  const key = JSON.stringify(["javstash extras", kind, words, q.criteria.gender ?? null, q.criteria.scene_count ?? null]);
  const room = Math.max(0, perPage - Math.max(0, q.count - from));
  const { count, list } = await rowsFrom(host, key, { size: A_REQUEST, read, keep: lacking, most: MOST_REQUESTS, deadlineMs: until }, Math.max(0, from - q.count), room);
  const scenes = await q.indexed.of(kind, list);
  const starred = (id: string) => q.starred.includes(id) || q.starred.includes(paired.get(id) ?? "");
  const rating = (id: string) => q.ratings?.[id] ?? q.ratings?.[paired.get(id) ?? ""] ?? null;
  const { stashdb } = q;
  // One found by a name StashDB does not have, but known to be one of its Performers.
  const onStashDb = (id: string) => (stashdb && kind === "performer" && sourceOfId(paired.get(id) ?? id) === "stashdb" ? paired.get(id) : undefined);
  const photoOf = await stashDbPhotos(host, async () => stashdb!, list.flatMap(({ id }) => onStashDb(id) ?? []));
  return {
    count,
    rows: list.map((row, i) => {
      if (kind === "performer") {
        const shown = toStashPerformer(row as StashPerformer, scenes[i]!, starred(row.id), rating(row.id));
        return { ...shown, image_path: photoOf(onStashDb(row.id) ?? "") ?? shown.image_path };
      }
      return kind === "studio" ? toStashStudio(row as StashStudio, scenes[i]!, starred(row.id), rating(row.id)) : toStashTag(row as StashTag, scenes[i]!, starred(row.id));
    }),
  };
}
