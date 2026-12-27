// `kinds.browse` as Ether answers it (`pluginitems/browse.go`): its facets, its sorts, a text `query` best first,
// ties broken by item ref. The plugin asks Ether for Scenes by id alone (`stash/scene-browse.ts`); the rest is what the
// Scene index is held against (`test/scene-index.test.ts`). One page; where more follow it has a cursor, which nothing asks with.
//
// A field sort (`field:<key>[:asc|:desc]`, ether#948, v0.3.28) as `browse_field_sort.go` answers
// it: refused unless the kind in `manifest.json` declares it on an indexed number field; ascending
// unless `:desc` or `desc: true` (a suffix wins); ties by ref in the same direction; a stored 0 a
// number like any other; then the items with no value, by Ether's sort title (`title-sort.ts`) and
// ref, either way.
//
// A library Rule (`rule`) is inside every browse and every total, as Ether puts the Viewer's
// visibility into each browse's WHERE (`appendVisibilityForViewer`, internal/pluginitems/
// visibility.go:49, from `buildBrowsePlan`, browse.go:515, v0.3.28): a hidden item is in no page
// and no total. Nothing tells the plugin a Rule changed.

import { searchedWords, searchTokens, textMatches } from "../browse/browse-match.ts";
import type { EtherBrowseQuery, KindBrowseQuery, KindItemInput, KindPage } from "../host.ts";
import { fieldSortColumn, parseFieldSort } from "../stash/field-sort.ts";
import { MANIFEST } from "./manifest.ts";
import { addedAtOf, facetFilter } from "./memory-host.ts";
import { titleSortKey } from "./title-sort.ts";

const ref = (item: KindItemInput) => `pk:test:scene:${item.id}`;
const cmp = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);
type Order = (a: KindItemInput, b: KindItemInput) => number;
const byRef: Order = (a, b) => cmp(ref(a), ref(b));
const byTitle: Order = (a, b) => cmp(titleSortKey(a.title), titleSortKey(b.title)) || byRef(a, b);

/** Whether the kind declares `field:<key>` on an indexed number field (`IndexedSortField`). */
function declaresFieldSort(kind: string, key: string): boolean {
  const decl = MANIFEST.ether.contributes.mediaKinds.find((k) => k.key === kind);
  const field = decl?.fields.find((f) => f.key === key);
  return Boolean(decl?.browse.sorts.includes(fieldSortColumn(key)) && field?.indexed && ["int", "float", "date", "duration"].includes(field.type));
}

/** An item's values for a field, as a browse's facets read them. */
export const fieldValues = (item: KindItemInput, field: string): string[] => {
  if (field === "released") return item.released ? [String(item.released)] : [];
  if (field === "year") return item.year ? [String(item.year)] : [];
  const v = (item.fields ?? {})[field];
  const list = Array.isArray(v) ? v : v === undefined ? [] : [v];
  return list.map((x) => (typeof x === "object" && x !== null ? (x as { name: string }).name : String(x)));
};

export interface EtherBrowse {
  browse: (kind: string, q: KindBrowseQuery | EtherBrowseQuery) => KindPage;
  /** The Viewer's library Rules: the items they leave visible (absent: every item). */
  rule?: (item: KindItemInput) => boolean;
}

/** `finds`: another text search than Ether's, in its place. */
export function etherBrowse(items: KindItemInput[], finds: typeof textMatches = textMatches): EtherBrowse {
  const out: EtherBrowse = {
    browse: (kind, q) => {
      let list = items.filter((i) => !out.rule || out.rule(i)).filter(facetFilter(q, fieldValues));
      // The items the same text search finds, unless it has no word (`appendBrowseExcludeQuery`, `pluginitems/browse_filters.go`, v0.4.2-beta.10).
      if (searchTokens(q.excludeQuery ?? "").length > 0) list = list.filter((i) => !finds(q.excludeQuery!, i));
      if (q.query) list = list.filter((i) => finds(q.query!, i));
      const found = [...list].sort(q.query ? bestFirst(q.query, finds) : orderOf(kind, q));
      // Ether gives each item with the title it sorts by (`core.KindItem.SortTitle`, scanned in
      // `pluginitems/store.go`, v0.4.2-beta.10).
      const page = found.slice(0, q.limit ?? 200).map((i) => ({ ...i, sortTitle: titleSortKey(i.title) }));
      return { items: page, ...(q.total === "exact" ? { total: found.length } : {}), ...(found.length > page.length ? { nextCursor: "more" } : {}) };
    },
  };
  return out;
}

/** The order a sort names (`parseBrowseSort`). */
function orderOf(kind: string, q: KindBrowseQuery | EtherBrowseQuery): Order {
  const field = parseFieldSort(q.sort, q.desc);
  if (field) {
    if (!declaresFieldSort(kind, field.key)) throw new Error("validation: sort: must name a field sort declared in browse.sorts");
    const sign = field.desc ? -1 : 1;
    const valueOf = (i: KindItemInput): number | null => {
      const v = (i.fields ?? {})[field.key];
      return typeof v === "number" ? v : null;
    };
    return (a, b) => {
      const [x, y] = [valueOf(a), valueOf(b)];
      if (x === null || y === null) return x === y ? byTitle(a, b) : x === null ? 1 : -1;
      return sign * (x - y) || sign * byRef(a, b);
    };
  }
  const [name = "title", dir] = (q.sort ?? "title").split(":");
  if (name === "released") {
    // In three segments (`release_browse.go`, ether 1ec271e9e): newest first, dated after 1970, dated before it, then undated;
    // oldest first, before, after, undated.
    const sign = dir === "asc" ? 1 : -1;
    const segment = (v: number) => (v === 0 ? 2 : (v > 0) === (sign === -1) ? 0 : 1);
    const date = (i: KindItemInput) => i.released ?? 0;
    return (a, b) => segment(date(a)) - segment(date(b)) || sign * (date(a) - date(b)) || byRef(a, b);
  }
  const col = ["added", "year", "rating", "index"].includes(name) ? name : "title";
  const sign = (dir ? dir === "desc" : col !== "title" && col !== "index") ? -1 : 1;
  const key = (i: KindItemInput): number | string =>
    col === "title" ? titleSortKey(i.title) : col === "added" ? addedAtOf(i) : col === "year" ? (i.year ?? 0) : col === "rating" ? (i.rating ?? 0) : (i.index ?? 0);
  return (a, b) => sign * cmp(key(a), key(b)) || byRef(a, b);
}

/**
 * What a text search finds, best first whatever `sort` was asked: Ether does not give its search the browse's sort
 * (`adapterKindBrowse`, `internal/app/frontend_adapter.go`, v0.4.1 to v0.4.2-beta.10). Those with every word in the title come first,
 * then the shorter text, by title among equals (`searchSQLite`, `pluginitems/search_sqlite.go`).
 */
function bestFirst(query: string, finds: typeof textMatches): Order {
  const rank = (i: KindItemInput) => [finds(query, { title: i.title }) ? 0 : 1, searchedWords(i).length] as const;
  return (a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1] || byTitle(a, b);
}
