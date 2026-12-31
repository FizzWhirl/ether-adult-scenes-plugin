// ThePornDB's Studios, Performers and Tags as ThePornDB itself tells of them: one that is opened, the pictures of a list's rows, and
// its own lists while the plugin knows of nobody yet (`directory.ts`).
//
// - **The time and the pace** are a search's (`viewerThePornDB`, `on-demand.ts`): ThePornDB is asked
//   until the answer's time, StashFlow's 15 s from when Ether took the request less a margin
//   (`viewerAnswerBy`, `X-Ether-Deadline`), each request `VIEWER_FETCH_MS` (4 s) at most, taking the
//   pool's next turn at once when it is at most `VIEWER_AHEAD_MS` (two turns) ahead of Background
//   work, else waiting for its turn in time when no other Viewer's request waits on the pace;
//   each turn is read back, so a tab page and a search never spend one turn twice.
// - **Kept briefly:** each answer, cut to what a row shows, is kept `LIVE_KEEP_MS` in one of
//   `LIVE_BUCKETS` storage keys, so StashFlow asking the same page again (on any instance) asks
//   ThePornDB nothing.
// - **Never an error:** paced, cooling down, slow or failing, the Viewer gets what is known: a
//   kept answer, the name kept Scenes gave, else none.
// - **A row's picture** is read from the newest Scene it has, those of a page in one request, as no answer of ThePornDB's gives several
//   Performers or Studios by id. A Performer whom a held Scene features has that Scene's, for nothing.
// - **Images** are ThePornDB's own addresses (`*.theporndb.net`), which the app loads itself, as StashDB's images are (`imageLink`); no
//   kept item holds them for Ether's image proxy, which serves only an item's own art.
// - **A single read** remembers the name (`rememberThePornDBNames`), so its Scene list, which
//   filters kept Scenes by name, finds its Scenes before any kept Scene named it. Opening a Studio or Performer also asks for its Scenes in
//   Background work (`theporndb/on-demand.ts`). A Tag opened or starred by a bare name nothing kept gives an id is asked of
//   ThePornDB live (`thePornDBTagNamed`).

import { fnv1a } from "../fnv.ts";
import { isThePornDbId, thePornDbId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import type { ThePornDB, TpdbSite } from "../theporndb/client.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import { thePornDBFor } from "../theporndb/key.ts";
import { rememberThePornDBNames, rememberThePornDBTagId, thePornDBNames } from "../theporndb/names.ts";
import { isBarredTag } from "../catalogue/adults-only.ts";
import type { NameKind } from "../catalogue/kind.ts";
import { viewerAnswerBy } from "../lookups/answer-time.ts";
import { askThePornDB, viewerThePornDB } from "../theporndb/on-demand.ts";
import { GRAPH_SCENES, graphShown, type ShownInScene } from "../theporndb/scenes-by-id.ts";
import { birthDateOf, performerGender, performerIdentity, rememberThePornDBNumbers } from "../theporndb/source.ts";
import { readJSON } from "../storage.ts";
import { asksNothing, isSet, UnsupportedFilter, type StringCriterion } from "./criteria.ts";
import type { IndexCounts } from "./index-counts.ts";
import { keptAnswer } from "./kept-answers.ts";
import { rowsFrom, type ListSource } from "./list-places.ts";
import { HELD_ONLY } from "../index/marks.ts";
import { heldScenes } from "./scene-browse.ts";
import type { StashHints } from "../catalogue/item.ts";
import { hearsAges } from "../catalogue/leave-by-age.ts";
import { type FindFilter, pageAsked } from "./scenes.ts";

/**
 * StashFlow fails on a null `created_at` or `updated_at` (`Time!` in Stash); ThePornDB's are not
 * kept, so a fixed time stands in, the same on every answer.
 */
export const KEPT_AT = "2000-01-01T00:00:00Z";

/** How long an answer is kept for StashFlow asking again. */
const LIVE_KEEP_MS = 10 * 60_000;
const LIVE_PREFIX = "theporndb/lists/";
const LIVE_BUCKETS = 16;
const ANSWERS_PER_BUCKET = 6;
/** ThePornDB serves no more a page. */
const TPDB_PAGE = 25;
/** The most one Stash page may hold. */
const MOST_ROWS = 200;
/** A Performer list stops here (`RESULT_CAP`); `/sites` and `/tags` were measured past it. */
const LAST_TPDB_PAGE = 400;
/** The most ThePornDB pages one answer reads to fill a page; its time (`answerBy`) allows fewer when none is kept. */
const MOST_TPDB_PAGES = 20;

// ---------------------------------------------------------------------------------------------
// Rows as kept: what a row shows, nothing else

interface StudioRef {
  id: string;
  name: string;
  logo: string | null;
}
interface StudioRow extends StudioRef {
  url: string | null;
  parent: StudioRef | null;
  numericId?: number;
}
interface PerformerRow {
  id: string;
  name: string;
  disambiguation: string | null;
  aliases: string[];
  image: string | null;
  gender: string | null;
  birthdate: string | null;
  details: string | null;
  country: string | null;
  ethnicity: string | null;
  hair: string | null;
  eyes: string | null;
  height: number | null;
  measurements: string | null;
  tattoos: string | null;
  piercings: string | null;
  careerStart: string | null;
  careerEnd: string | null;
  stashdbId?: string | null;
  numericId?: number;
}
interface TagRow {
  id: string;
  name: string;
}
type Row = StudioRow | PerformerRow | TagRow;

/** A page as kept: ThePornDB's total for the list, and the rows. */
interface PageRows<R> {
  total: number;
  rows: R[];
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** One of ThePornDB's own picture addresses (`cdn.`, `thumb.theporndb.net`); a site's own host is left out. */
function picture(v: unknown): string | null {
  const url = text(v);
  return url && /^https:\/\/([a-z0-9-]+\.)*theporndb\.net\//i.test(url) ? url : null;
}

const uuid = (v: unknown): string | null => (typeof v === "string" && isThePornDbId(`tpdb-${v}`) ? v.toLowerCase() : null);

function studioRef(s: Partial<TpdbSite> | null | undefined): StudioRef | null {
  const id = uuid(s?.uuid);
  const name = text(s?.name);
  return id && name ? { id: thePornDbId(id), name, logo: picture(s?.logo) } : null;
}

function studioRow(s: Partial<TpdbSite>): StudioRow | null {
  const ref = studioRef(s);
  if (!ref) return null;
  const above = [s.parent, s.network].map(studioRef).find((p) => p && p.id !== ref.id) ?? null;
  const url = text(s.url);
  return {
    ...ref,
    url: url && /^https?:\/\//i.test(url) ? url : null,
    parent: above,
    ...(typeof s.id === "number" && Number.isSafeInteger(s.id) ? { numericId: s.id } : {}),
  };
}

/** A year (`2012`), from a number or a string starting with one. */
function year(v: unknown): string | null {
  const m = /^(\d{4})/.exec(String(v ?? ""));
  return m && Number(m[1]) >= 1900 ? m[1]! : null;
}

function performerRow(p: Record<string, unknown>): PerformerRow | null {
  const id = uuid(p.id);
  const name = text(p.name);
  if (!id || !name) return null;
  const extras = (p.extras && typeof p.extras === "object" ? p.extras : {}) as Record<string, unknown>;
  const height = Number(/^\s*(\d+(?:\.\d+)?)/.exec(String(extras.height ?? ""))?.[1]);
  return {
    id: thePornDbId(id),
    name,
    disambiguation: text(p.disambiguation),
    aliases: Array.isArray(p.aliases) ? p.aliases.flatMap((a) => text(a) ?? []) : [],
    image: picture(p.image) ?? picture(p.thumbnail),
    gender: performerGender(p),
    birthdate: birthDateOf(extras as never),
    details: text(p.bio),
    country: text(extras.nationality),
    ethnicity: text(extras.ethnicity),
    hair: text(extras.hair_colour),
    eyes: text(extras.eye_colour),
    height: Number.isFinite(height) && height > 0 ? Math.round(height) : null,
    measurements: text(extras.measurements),
    tattoos: text(extras.tattoos),
    piercings: text(extras.piercings),
    careerStart: year(extras.career_start_year),
    careerEnd: year(extras.career_end_year),
    stashdbId: performerIdentity(extras as never).stashdb,
    ...(typeof p._id === "number" && Number.isSafeInteger(p._id) ? { numericId: p._id } : {}),
  };
}

function tagRow(t: Record<string, unknown>): TagRow | null {
  const id = uuid(t.uuid);
  const name = text(t.name);
  return id && name ? { id: thePornDbId(id), name } : null;
}

// ---------------------------------------------------------------------------------------------
// Rows as StashFlow reads them; every other field it selects is filled empty (`selection.ts`)

const stashStudioRef = (s: StudioRef) => ({ __typename: "Studio", id: s.id, name: s.name, image_path: s.logo });

function toStudio(s: StudioRow, starred: string[], scenes = 0) {
  return {
    ...stashStudioRef(s),
    created_at: KEPT_AT,
    updated_at: KEPT_AT,
    details: null,
    url: s.url,
    urls: s.url ? [s.url] : [],
    aliases: [],
    favorite: starred.includes(s.id),
    rating100: null,
    scene_count: scenes,
    image_count: 0,
    gallery_count: 0,
    parent_studio: s.parent ? stashStudioRef(s.parent) : null,
    child_studios: [],
  };
}

/** `"blonde"` as Stash's free text: `"Blonde"`. */
const capital = (v: string | null) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : null);

function toPerformer(p: PerformerRow, starred: string[], scenes = 0) {
  return {
    __typename: "Performer",
    id: p.id,
    name: p.name,
    created_at: KEPT_AT,
    updated_at: KEPT_AT,
    disambiguation: p.disambiguation,
    alias_list: p.aliases,
    gender: p.gender,
    birthdate: p.birthdate,
    death_date: null,
    country: p.country,
    ethnicity: capital(p.ethnicity),
    eye_color: capital(p.eyes),
    hair_color: capital(p.hair),
    height_cm: p.height,
    weight: null,
    measurements: p.measurements,
    fake_tits: null,
    penis_length: null,
    circumcised: null,
    career_start: p.careerStart,
    career_end: p.careerEnd,
    tattoos: p.tattoos,
    piercings: p.piercings,
    details: p.details,
    url: null,
    urls: [],
    image_path: p.image,
    favorite: starred.includes(p.id),
    rating100: null,
    tags: [],
    scene_count: scenes,
    image_count: 0,
    gallery_count: 0,
    group_count: 0,
  };
}

function toTag(t: TagRow, starred: string[], scenes = 0) {
  return {
    __typename: "Tag",
    id: t.id,
    name: t.name,
    aliases: [],
    description: null,
    created_at: KEPT_AT,
    updated_at: KEPT_AT,
    image_path: null,
    favorite: starred.includes(t.id),
    scene_count: scenes,
    performer_count: 0,
    image_count: 0,
    gallery_count: 0,
  };
}

/** A row known only by the name a kept Scene gave it. */
function namedRow(kind: NameKind, id: string, name: string): Row {
  if (kind === "studio") return { id, name, logo: null, url: null, parent: null };
  if (kind === "tag") return { id, name };
  return {
    id, name, disambiguation: null, aliases: [], image: null, gender: null, birthdate: null, details: null, country: null, ethnicity: null,
    hair: null, eyes: null, height: null, measurements: null, tattoos: null, piercings: null, careerStart: null, careerEnd: null,
  };
}

// ---------------------------------------------------------------------------------------------
// Asking ThePornDB within the Viewer's request, answers kept briefly

interface LiveBucket {
  v: 1;
  /** By the request's path and query: when it was answered, and the rows kept (null: ThePornDB has none). */
  e: Record<string, { at: number; a: unknown }>;
}

const bucketOf = (key: string): string => LIVE_PREFIX + (fnv1a(key) % LIVE_BUCKETS);

const readBucket = async (host: Host, key: string): Promise<LiveBucket> =>
  (await readJSON<LiveBucket>(host.kv, key, (v) => typeof v === "object" && v !== null && (v as LiveBucket).v === 1 && typeof (v as LiveBucket).e === "object").catch(() => null)) ?? { v: 1, e: {} };

/** ThePornDB as one Viewer's request asks it: kept answers first, then live while the budget lasts. */
interface Live {
  /** The kept answer, else ThePornDB's shaped by `shape`, kept; null: ThePornDB has none; undefined: not known now. */
  ask<V>(path: string, query: Record<string, string | number>, shape: (answer: unknown) => V | null): Promise<V | null | undefined>;
  /** What these Scenes of ThePornDB's show of their Studio or Performers, in one request. Throws when they cannot be had now. */
  shownIn(kind: "performer" | "studio", scenes: string[]): Promise<ShownInScene[]>;
}

/** `answerBy`: when the Viewer's answer is due (`viewerAnswerBy`); ThePornDB is asked until then. */
function live(host: Host, answerBy = viewerAnswerBy(undefined, Date.now())): Live {
  let client: Promise<ThePornDB | null> | undefined;
  /** Once one request is refused (paced, cooling down, failing), the rest of this answer asks nothing. */
  let stopped = false;
  const keyOf = (path: string, query: Record<string, string | number>) =>
    `${path}?${Object.keys(query).sort().map((k) => `${k}=${query[k]}`).join("&")}`;
  async function kept<V>(path: string, query: Record<string, string | number>): Promise<V | null | undefined> {
    const key = keyOf(path, query);
    const entry = (await readBucket(host, bucketOf(key))).e[key];
    return entry && Date.now() - entry.at < LIVE_KEEP_MS ? (entry.a as V | null) : undefined;
  }
  async function keep(key: string, a: unknown): Promise<void> {
    try {
      const bucket = bucketOf(key);
      const now = Date.now();
      const others = Object.entries((await readBucket(host, bucket)).e)
        .filter(([k, e]) => k !== key && now - e.at < LIVE_KEEP_MS)
        .sort((x, y) => y[1].at - x[1].at)
        .slice(0, ANSWERS_PER_BUCKET - 1);
      await host.kv.put(bucket, JSON.stringify({ v: 1, e: Object.fromEntries([...others, [key, { at: now, a }]]) } satisfies LiveBucket));
    } catch {
      // Storage full or busy: asked again next time.
    }
  }
  const asked = () => (client ??= keyWhileAsked(host, "theporndb").then((token) => (token ? viewerThePornDB(thePornDBFor(host, token), answerBy) : null), () => null));
  return {
    async shownIn(kind, scenes) {
      const tpdb = await asked();
      if (!tpdb) throw new Error("ThePornDB is not asked");
      return graphShown(tpdb, kind, scenes.map(thePornDBUuidOf));
    },
    async ask(path, query, shape) {
      const known = await kept<ReturnType<typeof shape>>(path, query);
      if (known !== undefined) return known;
      if (stopped) return undefined;
      const tpdb = await asked();
      if (!tpdb) return undefined;
      try {
        const answer = await tpdb.getNow<unknown>(path, query);
        const shaped = answer === null ? null : shape(answer);
        await keep(keyOf(path, query), shaped);
        return shaped;
      } catch {
        stopped = true;
        return undefined;
      }
    },
  };
}

const LIST_PATH: Record<NameKind, string> = { studio: "/sites", performer: "/performers", tag: "/tags" };
const ROW_OF: Record<NameKind, (x: Record<string, unknown>) => Row | null> = {
  studio: (x) => studioRow(x as Partial<TpdbSite>),
  performer: performerRow,
  tag: tagRow,
};

/** A list's page as kept: its rows and ThePornDB's total. */
function pageShape(kind: NameKind) {
  return (answer: unknown): PageRows<Row> | null => {
    const a = answer as { data?: unknown; meta?: { total?: unknown } };
    if (!Array.isArray(a?.data)) return null;
    const rows = a.data.flatMap((x) => (x && typeof x === "object" ? (ROW_OF[kind](x as Record<string, unknown>) ?? []) : []));
    const total = Number(a.meta?.total);
    return { total: Number.isFinite(total) ? total : rows.length, rows };
  };
}

/** One item's record (`/sites/<uuid>`), as a row. */
function itemShape(kind: NameKind) {
  return (answer: unknown): Row | null => {
    const data = (answer as { data?: unknown })?.data;
    return data && typeof data === "object" ? ROW_OF[kind](data as Record<string, unknown>) : null;
  };
}

// ---------------------------------------------------------------------------------------------
// The lists

/** Criteria not asked of ThePornDB: nothing is counted yet, and auto-tag is not a thing. */
const DROPPED = new Set(["scene_count", "marker_count", "ignore_auto_tag"]);

/** The words a list is searched for: `q`, else a name or alias criterion. Anything else is refused. */
function searchOf(filter: FindFilter, criteria: Record<string, unknown>): string {
  let words = filter.q?.trim() ?? "";
  for (const [key, raw] of Object.entries(criteria)) {
    if (DROPPED.has(key) || !isSet(raw) || raw === false || asksNothing(raw)) continue;
    const c = raw as StringCriterion;
    if ((key === "name" || key === "aliases") && (c.modifier ?? "EQUALS") !== "EXCLUDES" && (c.modifier ?? "EQUALS") !== "NOT_EQUALS" && text(c.value)) {
      words ||= text(c.value)!;
      continue;
    }
    throw new UnsupportedFilter(`${key.replace(/_/g, " ")} (ThePornDB's lists are searched by name only)`);
  }
  return words;
}

/** Kodi's `per_page: -1` is 2 of ThePornDB's pages, so that paced requests finish inside the deadline. */
const pageOf = (filter: FindFilter) => pageAsked(filter, MOST_ROWS, 2 * TPDB_PAGE);

/** ThePornDB's list a page at a time, less the rows `keep` leaves out. */
function tpdbBatches<R extends Row>(kind: NameKind, ask: Live, query: Record<string, string | number>, keep: (rows: R[]) => R[] | Promise<R[]>): ListSource<R, R> {
  return {
    size: TPDB_PAGE,
    read: async (page) => {
      const got = page > LAST_TPDB_PAGE ? null : await ask.ask(LIST_PATH[kind], { ...query, page, per_page: TPDB_PAGE }, pageShape(kind));
      return got ? { rows: got.rows as R[], total: Math.min(got.total, LAST_TPDB_PAGE * TPDB_PAGE) } : null;
    },
    keep,
    most: MOST_TPDB_PAGES,
    // `ask` stops at the Viewer's time itself.
    deadlineMs: Infinity,
  };
}

/** One item: kept or live, else the name a kept Scene gave it, else null. */
async function itemRow(host: Host, kind: NameKind, ask: Live, id: string): Promise<Row | null> {
  const path = `${LIST_PATH[kind]}/${thePornDBUuidOf(id)}`;
  const got = await ask.ask(path, {}, itemShape(kind));
  if (got) return got;
  const name = (await thePornDBNames(host, kind, [id])).get(id);
  return name ? namedRow(kind, id.toLowerCase(), name) : null;
}

/** The Scenes of these rows, by id. */
async function scenesOf(kind: NameKind, rows: Row[], indexed: IndexCounts): Promise<Map<string, number>> {
  const n = rows.length > 0 ? await indexed.of(kind, rows) : [];
  return new Map(n.map((scenes, i) => [rows[i]!.id, scenes]));
}

/** The pictures of those of these Performers a held Scene features, from their newest. */
async function heldPictures(host: Host, ids: string[], { view }: IndexCounts): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const page = await view.page({ query: { facets: { performerIds: ids, ...HELD_ONLY }, sort: "released:desc" }, offset: 0, limit: PICTURED_SCENES });
  for (const item of await heldScenes(host, page.ids).catch(() => [])) {
    const thumbs = new Map(((item.fields?.featured ?? []) as { name: string; thumb?: string }[]).map((p) => [p.name, p.thumb]));
    for (const { id, name } of (item.hints as { stash?: StashHints } | undefined)?.stash?.performers ?? []) {
      const thumb = thumbs.get(name.trim());
      if (thumb && !out.has(id)) out.set(id, thumb);
    }
  }
  return out;
}

/** Held Scenes read for a page's pictures. */
const PICTURED_SCENES = 100;

function rememberPerformerNumber(host: Host, id: string, numericId: number | undefined): Promise<void> {
  if (numericId === undefined) return Promise.resolve();
  return rememberThePornDBNumbers(host, [[`performers/${thePornDBUuidOf(id)}`, numericId]]).catch(() => undefined);
}

async function rememberDirectoryRows(host: Host, kind: NameKind, rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  await rememberThePornDBNames(host, rows.map((r) => [kind, r.id, r.name])).catch(() => undefined);
  if (kind === "performer" || kind === "studio") {
    const prefix = kind === "performer" ? "performers" : "sites";
    const nums: [string, number][] = (rows as (PerformerRow | StudioRow)[]).flatMap((r) =>
      r.numericId !== undefined ? [[`${prefix}/${thePornDBUuidOf(r.id)}`, r.numericId]] : [],
    );
    if (nums.length > 0) await rememberThePornDBNumbers(host, nums).catch(() => undefined);
  }
}

/** Stash's Performer sorts ThePornDB has, as its `orderBy`: ascending, then descending. */
const PERFORMER_ORDERS: Record<string, [string, string]> = {
  name: ["asc_name", "desc_name"],
  created_at: ["reverse_created", "recently_created"],
  updated_at: ["reverse_updated", "recently_updated"],
};
/** ThePornDB's own list of a kind, less the barred Tags (`adults-only.ts`) and the Performers of genders not shown; one ThePornDB gives no gender is kept. */
export async function thePornDBList(host: Host, kind: NameKind, filter: FindFilter, criteria: Record<string, unknown>, shown: string[], answerBy: number | undefined): Promise<{ count: number; rows: ReturnType<typeof toRow>[] }> {
  const words = searchOf(filter, criteria);
  const order = kind === "performer" ? PERFORMER_ORDERS[filter.sort ?? ""]?.[filter.direction === "DESC" ? 1 : 0] : undefined;
  const { page, perPage } = pageOf(filter);
  const keep = (rows: Row[]) => (kind === "performer" && shown.length > 0 ? (rows as PerformerRow[]).filter((p) => !p.gender || shown.includes(p.gender)) : kind === "tag" ? rows.filter(({ name }) => !isBarredTag(name)) : rows);
  const source = tpdbBatches<Row>(kind, live(host, answerBy), { ...(words ? { q: words } : {}), ...(order ? { orderBy: order } : {}) }, keep);
  const { count, list } = await rowsFrom(host, JSON.stringify(["theporndb now", kind, words, order ?? null, shown]), source, (page - 1) * perPage, perPage);
  await rememberDirectoryRows(host, kind, list);
  return { count, rows: list.map((row) => toRow(kind, row)) };
}
const toRow = (kind: NameKind, row: Row) => (kind === "studio" ? toStudio(row as StudioRow, []) : kind === "performer" ? toPerformer(row as PerformerRow, []) : toTag(row, []));

/** What a list shows of these Performers or Studios of ThePornDB's that only ThePornDB tells, by id. None of one it does not tell now. */
export async function thePornDBPictures(host: Host, kind: "performer" | "studio", rows: { id: string; name: string }[], indexed: IndexCounts, answerBy: number | undefined): Promise<Map<string, Pick<ShownInScene, "image" | "url">>> {
  const out = new Map<string, Pick<ShownInScene, "image" | "url">>();
  const held = kind === "performer" ? await heldPictures(host, rows.map((r) => r.id), indexed) : new Map<string, string>();
  for (const [id, image] of held) if (picture(image)) out.set(id, { image, url: null });
  const left = rows.filter(({ id }) => !out.has(id)).slice(0, GRAPH_SCENES);
  if (left.length === 0) return out;
  const shown = await keptAnswer(host, ["theporndb", kind, left.map((r) => r.id).sort()], async () => {
    const { view, ask: { query: _, ...listed } } = indexed;
    const scenes = new Set<string>();
    for (const { id, name } of left) {
      const facets: Record<string, string[]> = kind === "studio" ? { studio: [name] } : { performerIds: [id] };
      const { ids } = await view.page({ ...listed, query: { facets, sort: "released:desc" }, offset: 0, limit: SCENES_A_ROW });
      const theirs = ids.find(isThePornDbId);
      if (theirs) scenes.add(theirs);
    }
    return scenes.size === 0 ? [] : live(host, answerBy).shownIn(kind, [...scenes]);
  }).catch(() => []);
  for (const { id, image, url } of shown) out.set(thePornDbId(id), { image: picture(image), url });
  return out;
}
/** A row's newest Scenes looked at for one of ThePornDB's: a title another source has too is listed as that one's. */
const SCENES_A_ROW = 5;

// ---------------------------------------------------------------------------------------------
// One Studio, Performer or Tag a Viewer opens

/** One item for a single read: live while ThePornDB is asked, its name remembered; else the name kept Scenes gave. */
async function openedRow(host: Host, kind: NameKind, id: string, answerBy?: number): Promise<Row | null> {
  if ((await keyWhileAsked(host, "theporndb").catch(() => null)) === null) {
    const name = (await thePornDBNames(host, kind, [id])).get(id);
    return name ? namedRow(kind, id, name) : null;
  }
  const row = await itemRow(host, kind, live(host, answerBy), id);
  if (row && row.id === id.toLowerCase()) {
    await rememberThePornDBNames(host, [[kind, id, row.name]]);
    if (kind === "performer") await rememberPerformerNumber(host, id, (row as PerformerRow).numericId);
  }
  return row ? { ...row, id } : null;
}

/** A ThePornDB Studio by its id, with its Scenes asked for; null when nothing names it. */
export async function thePornDBStudio(host: Host, id: string, starred: string[], answerBy: number | undefined, indexed: IndexCounts) {
  await askThePornDB(host, { kind: "studio", id });
  const row = (await openedRow(host, "studio", id, answerBy)) as StudioRow | null;
  return row ? toStudio(row, starred, (await scenesOf("studio", [row], indexed)).get(row.id)) : null;
}

/** At most this many are asked for by one answer: a request each. */
const NAMED_AT_ONCE = 10;
/** The names of these by id, those ThePornDB says in time. */
export async function thePornDBNamed(host: Host, kind: NameKind, ids: string[], answerBy: number | undefined): Promise<[id: string, name: string][]> {
  return (await Promise.all(ids.slice(0, NAMED_AT_ONCE).map((id) => openedRow(host, kind, id, answerBy)))).flatMap((row) => (row?.name ? [[row.id, row.name] as [string, string]] : []));
}

/** A ThePornDB Performer by their id, with their Scenes asked for; null when nothing names them. */
export async function thePornDBPerformer(host: Host, id: string, starred: string[], answerBy: number | undefined, indexed: IndexCounts) {
  await askThePornDB(host, { kind: "performer", id });
  const row = (await openedRow(host, "performer", id, answerBy)) as PerformerRow | null;
  return row ? toPerformer(row, starred, (await scenesOf("performer", [row], indexed)).get(row.id)) : null;
}

/**
 * The id of ThePornDB's Tag with exactly this name (`stash/tag-ids.ts`), its name remembered; null
 * when it has none, undefined when it could not be asked in time.
 */
export async function thePornDBTagNamed(host: Host, name: string, answerBy?: number): Promise<string | null | undefined> {
  const page = await live(host, answerBy).ask(LIST_PATH.tag, { q: name, page: 1, per_page: TPDB_PAGE }, pageShape("tag"));
  if (!page) return page;
  const found = page.rows.find((r) => r.name === name);
  if (found) {
    await rememberDirectoryRows(host, "tag", [found]);
    await rememberThePornDBTagId(host, name, found.id);
  }
  return found?.id ?? null;
}

/** A ThePornDB Tag by its id; null when nothing names it. */
export async function thePornDBTag(host: Host, id: string, starred: string[], answerBy: number | undefined, indexed: IndexCounts) {
  const row = (await openedRow(host, "tag", id, answerBy)) as TagRow | null;
  return row ? toTag(row, starred, (await scenesOf("tag", [row], indexed)).get(row.id)) : null;
}
