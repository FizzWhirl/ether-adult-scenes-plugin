// A page of the lists of Performers, Studios and Tags, as StashFlow asks for one.

import type { NameKind } from "../catalogue/kind.ts";
import type { StashDB } from "../stashdb/client.ts";
import { findRows } from "../stash/directory.ts";
import { listSources, type Mine } from "../stash/directory-details.ts";
import { mineOf } from "./counts.ts";
import type { MemoryHost } from "./memory-host.ts";
import { stashGraphQL } from "./theporndb-install.ts";

interface ListedRow {
  id: string;
  name: string;
  alias_list?: string[];
  scene_count: number;
  favorite: boolean;
  rating100?: number | null;
  image_path: string | null;
}
const ASKED = {
  performer: ["FindPerformers", "performers", "performer_filter", "PerformerFilterType", " alias_list rating100"],
  studio: ["FindStudios", "studios", "studio_filter", "StudioFilterType", " rating100"],
  tag: ["FindTags", "tags", "tag_filter", "TagFilterType", ""],
} as const;

export async function listPage(w: { h: MemoryHost }, kind: NameKind, filter: Record<string, unknown> = {}, criteria: Record<string, unknown> = {}, viewer = "12"): Promise<{ count: number; rows: ListedRow[] }> {
  const [operation, field, criterion, type, more] = ASKED[kind];
  const name = `f${operation.slice(1)}`;
  const query = `query ${operation}($filter: FindFilterType, $${criterion}: ${type}) { ${name}(filter: $filter, ${criterion}: $${criterion}) { count ${field} { id name scene_count favorite image_path${more} } } }`;
  const got = (await stashGraphQL(w, operation, query, { filter: { page: 1, per_page: 40, ...filter }, [criterion]: criteria }, viewer))[name] as { count: number } & Record<string, ListedRow[]>;
  return { count: got.count, rows: got[field]! };
}
export const namesIn = ({ rows }: { rows: ListedRow[] }): string[] => rows.map((r) => r.name);

/** The same without a request around it, StashDB given. */
export async function rowsListed(host: MemoryHost, db: StashDB | undefined, kind: NameKind, filter: object = {}, { criteria = {}, shown = [], mine }: { criteria?: Record<string, unknown>; shown?: string[]; mine?: Mine } = {}): Promise<{ count: number; rows: ListedRow[] }> {
  const found = await findRows(host, kind, { filter: { page: 1, per_page: 25, ...filter }, criteria, mine: mine ?? (await mineOf(host)), shown }, await listSources(host, Date.now() + 10_000, undefined, db));
  return { count: found.count, rows: found.rows as ListedRow[] };
}
