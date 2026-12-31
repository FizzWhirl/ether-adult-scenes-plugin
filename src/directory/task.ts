// The Background work that keeps the lists of Performers, Studios and Tags (docs/scene-index/spec.md, "The lists"): what was told since is put in the
// table, rows of several sources that are one are joined (`pairs.ts`), and all are counted (`count.ts`). No Viewer waits for any of it: until then a list
// has the new rows beside the table (`state.ts`).
//
// - **What came since goes in the small table** beside the large one at 2,000 rows, and all of that in the large one once it is an eighth of it, or a day old: some
//   40 MB of every source's Performers are written anew each time, and nine times what they come to in a first import.
// - **Many small notes are gathered** in few.
// - **Lists that are not there though the index is filled** (an update from before them, or Ether lost both their tables) are made by a count: whom the index has, by id,
//   whose sources are then asked for their names. ThePornDB's Performers and Studios are asked for by a Scene of each, a hundred a request, and not by a walk of all its Scenes.
// - **They are counted** soon after an install; at once when what is listed changes (What to import, a source's key or card); again when the index has grown
//   by half, and when a source's walk ends; and once a day while the index changes, if somebody used the list in the last week. Only the numbers are written then.
// - **Its source is asked** of a row it told too little of, some at a time and each once: StashDB for the web addresses of one who may be another source's, and for
//   the ids and other names of Tags, which JAVStash is asked for next; and for whom the index has under an id nobody told of, ThePornDB too.
//   One that refuses or fails rests, and the others go on. One whose turn is still to come is waited for with the names alone it is to be asked of first: another's answer ends their asking.
// - **A step asks each source once,** and takes about what its request does: it looks at the rows to ask for alone. Then the source rests until its pace has a turn again.
// - **A walk goes first:** while a source's Scenes come in, that source is asked only each `WALK_FIRST_MS`, and after any other's answer the walk may have the job (`WALK_NEXT_MS`).
// - A list being scrolled keeps the table it is of: none is made meanwhile that would take it away, but for what the Owner changed.

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { readIndexFilling } from "../catalogue/index-filling.ts";
import { everWritten } from "../catalogue/scene-writes.ts";
import { CATALOGUE_SOURCES, type CatalogueSourceName } from "../catalogue/source.ts";
import { indexHasAllOf, keyWhileAsked, sourceAsked } from "../catalogue/source-asked.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { untilJavStashTurn } from "../javstash/client.ts";
import { javStashFor } from "../javstash/key.ts";
import { javStashRefused } from "../javstash/refusals.ts";
import { PERFORMERS_BY_ID, StashDBError, type StashDB } from "../stashdb/client.ts";
import { stashdbFor } from "../stashdb/key.ts";
import { FIRST, QUEUE } from "../work/chooser.ts";
import { BlobGone } from "../index/bytes.ts";
import { ODD } from "../index/ids.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { type ThePornDB, untilNextTurn } from "../theporndb/client.ts";
import { thePornDBFor } from "../theporndb/key.ts";
import { STASHDB_RETRY_MS, thePornDBRefused } from "../theporndb/refusals.ts";
import { GRAPH_SCENES, graphScenes, sceneFromGraph } from "../theporndb/scenes-by-id.ts";
import { isKeyed } from "../kv-records.ts";
import { readJSON } from "../storage.ts";
import { stopped, type Task, type TaskStep } from "../work/task.ts";
import { countOn, countsNow, forgetCount, numbered, together, type Numbers } from "./count.ts";
import { type Names, namesShown } from "../javstash/names.ts";
import { type Change, factsOfScenes, named, ownNames, performerFacts, studioFacts, tagFacts, type Facts } from "./facts.ts";
import { knownPairs, notePairs } from "./known-pairs.ts";
import { pairs } from "./pairs.ts";
import { atOf, gatherNotes, inUse, isScrolled, keepBeside, keepNotes, keepTable, KINDS, lastRead, letGoOfBefore, NOTES_BESIDE, notesIn, notedSince, notesOf, overTables, puttingIn, readNotes, readTables, rowsFor, rowsIn, rowsToAsk, rowsWith, type Tables } from "./state.ts";
import { SHAPE_OF, LENT, TO_ASK, type Column, type ColumnName, type Table } from "./table.ts";

const WORDS: Record<NameKind, string> = { studio: "Studios", tag: "Tags", performer: "Performers" };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A list somebody used this lately is counted again each day. */
const LATELY_MS = 7 * DAY;
const JUST_NOW_MS = 10 * 60_000;
/** The index has grown by so much that the numbers order nothing. */
const GROWN = 1.5;
/** What came since is put in the large table at this share of its rows, and at so many at most: a step on the slow cores a job runs on has 5 minutes. */
const SHARE = 1 / 8;
const MOST_BESIDE = 20_000;
/** Notes of so many rows are put in the small table: a list reads them all, a second or two of them. */
const NOTED = 1_000;
/** Or so many told longer ago than `JUST_NOW_MS`, so at most once in that time: each instance puts them beside the table anew, at some 5 ms a row. */
const NOTED_LONG_AGO = 50;
/** And of so many at most in one step, before anything is put in the large one. */
const MOST_NOTED = 5_000;
/** Those a source is asked of in one request. */
const AT_ONCE: Record<NameKind, number> = { performer: PERFORMERS_BY_ID, studio: 25, tag: 100 };
/** And ThePornDB of its Performers: a hundred Scenes tell of a hundred of them, about, where there are more to choose from. */
const THEIRS_AT_ONCE = 200;

/**
 * From one asking of a source to the next while its Scenes come in. They share a pace: with a turn whenever one came the asking had them all, and with one in four the walk keeps nine
 * tenths of its speed. It is not left out altogether: whom the index had before there were lists is in none until named, and ThePornDB's walk takes days.
 */
const WALK_FIRST_MS = 10_000;
/** After an asking of others meanwhile: the walk, which waits for its own turns, is stepped then. */
const WALK_NEXT_MS = 1_000;

type Now = Awaited<ReturnType<typeof countsNow>> & { walking: boolean };
type Due = "name anew" | "count now" | "put in" | "put beside" | "gather" | "count";
type Todo = { kind: NameKind; due: Due; current: () => Promise<Now> } | { kind: NameKind; due: "ask"; rows: Asked[] };

/** The sources whose Scenes are still being brought in. */
async function walked(host: Host): Promise<CatalogueSourceName[]> {
  const out: CatalogueSourceName[] = [];
  for (const source of CATALOGUE_SOURCES) if (!(await indexHasAllOf(host, source)) && (await sourceAsked(host, source))) out.push(source);
  return out;
}

/** Without what is held they would be counted again at once; where no Scene was ever written, nothing is. */
const isFilled = async (host: Host): Promise<boolean> => (await readIndexFilling(host)).held === "in" || !(await everWritten(host));

/** What there is to do for a kind before its sources are asked. */
async function dueOf(host: Host, kind: NameKind, now: number, current: () => Promise<Now>): Promise<Due | null> {
  const tables = await readTables(host, kind);
  const { now: made, before, lost } = tables;
  if (lost && (await isFilled(host))) return "count";
  const notes = await notesSince(host, kind, tables);
  const noted = rowsIn(notes);
  const beside = noted + (made?.beside?.head.rows ?? 0);
  if (!made && noted === 0) return (await isFilled(host)) && (await current()).counts.view.size > 0 ? "count" : null;
  const age = now - (made?.head.at ?? 0);
  // The Owner chose the other names of JAVStash's Performers, or other Scenes to be listed: no list goes on as it was.
  if (kind === "performer" && made && (made.head.by ?? "latin") !== (await namesShown(host))) return "name anew";
  if (made?.counted && (await isFilled(host)) && made.counted.asked !== (await current()).asked) return "count now";
  // The one before is let go as the next is made.
  if (!before || !(await inUse(host, kind, atOf(before), now))) {
    if (made && noted >= MOST_NOTED) return "put beside";
    if (beside > 0 && (beside >= Math.min(MOST_BESIDE, (made?.head.rows ?? 0) * SHARE) || age >= DAY)) return "put in";
    if (noted >= NOTED || (made && noted - rowsIn(notedSince(notes, now - JUST_NOW_MS)) >= NOTED_LONG_AGO)) return "put beside";
    if (await isToGather(host, kind, notes, now)) return "gather";
    if (made && (await isFilled(host)) && (await isToCount(host, kind, tables, now, current))) return "count";
  }
  return null;
}

/** The notes in no table yet. */
async function notesSince(host: Host, kind: NameKind, { now }: Tables): Promise<string[]> {
  const within = new Set(notesIn(now));
  return (await notesOf(host, kind)).filter((key) => !within.has(key));
}

/** Not while a list is scrolled, whose pages go by the notes of its first, but for so many that Ether's keys may run out. */
const isToGather = async (host: Host, kind: NameKind, notes: string[], now: number): Promise<boolean> =>
  notes.length >= NOTES_BESIDE && rowsIn(notes) < notes.length * 50 && (notes.length >= 10 * NOTES_BESIDE || !(await isScrolled(host, kind, now)));

async function isToCount(host: Host, kind: NameKind, { now: made }: Tables, now: number, current: () => Promise<Now>): Promise<boolean> {
  const last = made?.counted;
  if (!last) return true;
  const { counts, walking } = await current();
  if ((counts.view.size > last.size && counts.view.size >= last.size * GROWN) || (last.walking && !walking)) return true;
  return counts.view.mark !== last.mark && now - last.at >= DAY && now - (await lastRead(host, kind)) < LATELY_MS;
}

async function next(host: Host, now: number): Promise<Todo | null> {
  await hearRests(host, now);
  let known: Promise<Now> | undefined;
  const current = () => (known ??= (async () => ({ ...(await countsNow(host)), walking: (await walked(host)).length > 0 }))());
  const dues = new Map<NameKind, Due | null>();
  for (const kind of KINDS) dues.set(kind, await dueOf(host, kind, now, current));
  for (const due of ["name anew", "count now", "put in", "put beside", "gather", "count"] as const) {
    for (const kind of KINDS) if (dues.get(kind) === due) return { kind, due, current };
  }
  for (const kind of KINDS) {
    const rows = await askable(host, kind, now);
    if (rows.length > 0) return { kind, due: "ask", rows };
  }
  return null;
}

/** The rows whose line begins with another name than the one to show: JAVStash's once the Owner chose, and those that show the name of one they are shown for. */
function misnamed(table: Table, by: Names): Change[] {
  const out: Change[] = [];
  const change = (row: number, lent?: string) => {
    const had = table.draftOf(row);
    const draft = named(had, by, lent);
    if (draft.name !== had.name || (draft.values.own ?? 0) !== (had.values.own ?? 0)) out.push({ draft, row, added: -1 });
  };
  const own = table.column("own");
  const lead = table.column("lead");
  const lentTo = new Map<number, string>();
  const isAnew = (table.head.by ?? "latin") !== by;
  const shape = table.numbered().readText().column("shape");
  for (let row = shape.indexOf(SHAPE_OF.javstash); row !== -1; row = shape.indexOf(SHAPE_OF.javstash, row + 1)) {
    if (isAnew) change(row);
    // StashDB's row of who JAVStash has too has JAVStash's own name, where that is what shows (docs/javstash/spec.md, "Names").
    if (by === "javstash" && lead[row] !== 0) lentTo.set(table.rowNumbered(lead[row]!), ownNames(table.draftOf(row)).name);
  }
  for (const [row, name] of lentTo) change(row, name);
  for (let row = own.indexOf(LENT); row !== -1; row = own.indexOf(LENT, row + 1)) if (!lentTo.has(row)) change(row);
  return out;
}

/** Puts the notes in the small table, the oldest first: as many as a step is for. */
async function putBeside(host: Host, kind: NameKind, now: number): Promise<number> {
  await letGoOfBefore(host, kind);
  const tables = await readTables(host, kind);
  const kept = new Set(await notesOf(host, kind));
  const all = await notesSince(host, kind, tables);
  let many = 1;
  while (many < all.length && rowsIn(all.slice(0, many)) < MOST_NOTED) many++;
  const notes = all.slice(0, many);
  const { table, added, replaced } = await rowsWith(host, kind, notes);
  let asks = countOf(table.column("asked"), TO_ASK) + countOf(added.column("asked"), TO_ASK);
  const asked = table.column("asked");
  for (const row of replaced) if (asked[row] === TO_ASK) asks--;
  await keepBeside(host, kind, added.withColumns({}, Math.max(now, atOf(tables.now) + 1)), [...(tables.now!.beside?.notes ?? []).filter((key) => kept.has(key)), ...notes], asks);
  return added.rows;
}

/** Makes the table anew: with what came since, joined, and with these numbers. */
async function make(host: Host, kind: NameKind, now: number, numbers?: Numbers, listed?: Pick<Now, "asked" | "counts">): Promise<number> {
  await letGoOfBefore(host, kind);
  const { now: made } = await readTables(host, kind);
  const all = await notesOf(host, kind);
  const at = Math.max(now, atOf(made) + 1);
  const { table: before, added } = await rowsFor(host, kind);
  const fresh = new Set(added.column("no"));
  let table = added.rows > 0 ? before.merged(added, at) : before;
  let own: Column | undefined;
  if (numbers) {
    const found = await numbered(host, kind, table, numbers);
    ({ own } = found);
    if (found.lacking.length > 0) {
      table = table.with(found.lacking.map((draft) => ({ draft, row: -1 })), at);
      ({ own } = await numbered(host, kind, table, numbers));
    }
  }
  const { columns, found } = pairs(kind, table, fresh, await knownPairs(host, kind, table));
  if (own) {
    // A Scene is told of before it is in the index: who came with one just now is not without because it was counted in between.
    const lately = (await readNotes(host, notedSince(all, now - JUST_NOW_MS))).filter((facts) => facts.seen).map((facts) => facts.id);
    for (const row of table.rowsOf(lately).values()) if (own[row] === 0) own[row] = 1;
  }
  if (own) columns.scenes = together(table, own, columns.lead ?? table.column("lead"));
  await notePairs(host, kind, found);
  const anew = Object.fromEntries(Object.entries(columns).filter(([name, column]) => !same(table.column(name as ColumnName), column)));
  table = table.withColumns(anew as Partial<Record<ColumnName, Column>>, at);
  if (kind === "performer") {
    const by = await namesShown(host);
    const names = misnamed(table, by);
    if (names.length > 0) table = table.with(names, at);
    table.head.by = by;
  }
  const asks = countOf(table.column("asked"), TO_ASK);
  const counted = numbers ? { at: now, asked: listed!.asked, heldOnly: listed!.counts.ask.heldOnly ?? [], mark: numbers.mark, size: numbers.size, ...(numbers.walking ? { walking: true as const } : {}) } : made?.counted;
  await keepTable(host, kind, table, all, asks, counted);
  return table.rows;
}
const same = (a: Column, b: Column): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
function countOf(column: Column, wanted: number): number {
  let n = 0;
  for (let at = column.indexOf(wanted); at !== -1; at = column.indexOf(wanted, at + 1)) n++;
  return n;
}

type Source = ReturnType<typeof sourceOfId>;
interface Asked {
  id: string;
  name: string;
  /** Whose it is; `local`: no source's yet, a name alone. */
  source: Source;
}
/** The rows to ask a source of, of each source so many; of names alone, those there is a source left to ask of. */
function toAsk({ parts, asked }: Awaited<ReturnType<typeof rowsToAsk>>, most: Record<Source, number>, isLeft: (name: string) => boolean): Asked[] {
  const out: Asked[] = [];
  const all = Object.values(most).reduce((a, b) => a + b);
  /** Shapes whose source has its share: most rows are passed over by this alone. */
  const full = new Set<number>();
  for (const [part, rows] of parts) {
    const shape = part.column("shape");
    for (let i = 0; i < rows.length && out.length < all; i++) {
      const row = rows[i]!;
      if (full.has(shape[row]!)) continue;
      const source = part.sourceOf(row);
      if (most[source] === 0) {
        if (shape[row] !== ODD) full.add(shape[row]!);
        continue;
      }
      const id = part.idOf(row);
      if (asked.has(id) || (source === "local" && !isLeft(id))) continue;
      most[source]--;
      out.push({ id, source, name: ownNames({ ...part.named(row), values: { own: part.column("own")[row]! } }).name });
    }
  }
  return out;
}
/** A source that is left alone, until when, and what a step answers that waits for it alone. In memory: another instance asks it once more, but for a walk's (`WALKED_KEY`). */
interface Rest {
  until: number;
  step: TaskStep;
  /** It answers: its turn is still to come. Else it refused or failed, and the others go on without it. */
  isTurn?: true;
}
const resting = instanceMemory(() => new Map<CatalogueSourceName, Rest>());
const restNow = (host: Host, source: CatalogueSourceName, now: number): Rest | null => {
  const rest = resting(host).get(source);
  return rest && rest.until > now ? rest : null;
};
/** Until when each source whose Scenes come in is left alone. In storage, as Ether gives the job's calls to whichever instance is free; written only as such a source is asked. */
const WALKED_KEY = "directory/walked";
type Walked = Partial<Record<CatalogueSourceName, number>>;
const readWalked = async (host: Host): Promise<Walked> => (await readJSON<Walked>(host.kv, WALKED_KEY, isKeyed).catch(() => null)) ?? {};
/** Has this instance leave alone what another one asked. */
async function hearRests(host: Host, now: number): Promise<void> {
  for (const [source, until] of Object.entries(await readWalked(host)) as [CatalogueSourceName, number][]) {
    if (until > now && until <= now + WALK_FIRST_MS && !restNow(host, source, now)) resting(host).set(source, { until, isTurn: true, step: { done: false, progress: `${DOING}: waiting, as Scenes are being brought in.` } });
  }
}

/** The names alone a source said it has nothing of, by source and kind, for as long as another is still to be asked of them. */
const unknownTo = instanceMemory(() => new Map<string, Set<string>>());
function unknown(host: Host, source: CatalogueSourceName, kind: NameKind): Set<string> {
  const all = unknownTo(host);
  const key = `${source} ${kind}`;
  if (!all.has(key)) all.set(key, new Set());
  return all.get(key)!;
}
/** Those of these sources that are asked of names alone, the one whose answer goes first first. A Studio of its name alone may be ThePornDB's; a Tag's page opens by its name. */
const ofNames = (kind: NameKind, on: readonly CatalogueSourceName[]): CatalogueSourceName[] =>
  (["stashdb", "javstash", "theporndb"] as const).filter((source) => on.includes(source) && (source !== "theporndb" || kind === "studio"));
/**
 * The source to ask of a name alone now: the first that did not say it has none, of those that answer. Null while that one's turn is still to come, as
 * what a later one says of the name ends the asking, and the earlier would never be asked.
 */
function nextOf(host: Host, kind: NameKind, name: string, on: readonly CatalogueSourceName[], now: number): CatalogueSourceName | null {
  for (const source of ofNames(kind, on)) {
    if (unknown(host, source, kind).has(name)) continue;
    const rest = restNow(host, source, now);
    if (!rest) return source;
    if (rest.isTurn) return null;
  }
  return null;
}
/** How many names alone there may be to ask of now, at most so many: past a source whose turn is still to come, those it has none of. Else each look would go through all there are. */
function mostNames(host: Host, kind: NameKind, on: readonly CatalogueSourceName[], now: number, most: number): number {
  for (const source of ofNames(kind, on)) {
    const rest = restNow(host, source, now);
    if (!rest) return most;
    if (rest.isTurn) most = Math.min(most, unknown(host, source, kind).size);
  }
  return 0;
}
const sourcesAsked = async (host: Host): Promise<CatalogueSourceName[]> => {
  const on: CatalogueSourceName[] = [];
  for (const source of CATALOGUE_SOURCES) if (await sourceAsked(host, source)) on.push(source);
  return on;
};
/** How long a source that answered is left alone: until its next turn, or longer while its Scenes come in. */
async function untilNext(host: Host, source: CatalogueSourceName, walking: CatalogueSourceName[]): Promise<number> {
  const turn = source === "stashdb" ? 0 : await (source === "javstash" ? untilJavStashTurn : untilNextTurn)(host.kv);
  return walking.includes(source) ? Math.max(WALK_FIRST_MS, turn) : turn;
}
/** One request's worth of the rows some source is there to be asked of; `evenResting`: or will be. */
async function askable(host: Host, kind: NameKind, now: number, evenResting = false): Promise<Asked[]> {
  if (((await readTables(host, kind)).now?.asks ?? 0) === 0) return [];
  const on = await sourcesAsked(host);
  const some = (source: CatalogueSourceName, many = AT_ONCE[kind]) => (on.includes(source) && (evenResting || !restNow(host, source, now)) ? many : 0);
  const local = evenResting ? (ofNames(kind, on).length > 0 ? AT_ONCE[kind] : 0) : mostNames(host, kind, on, now, AT_ONCE[kind]);
  const most = { stashdb: some("stashdb"), javstash: some("javstash"), theporndb: kind === "performer" ? some("theporndb", THEIRS_AT_ONCE) : 0, local };
  if (Object.values(most).every((many) => many === 0)) return [];
  return toAsk(await rowsToAsk(host, kind), most, (name) => (evenResting ? ofNames(kind, on).some((source) => !unknown(host, source, kind).has(name)) : nextOf(host, kind, name, on, now) !== null));
}

/** What a step says of a source that refused or failed, and when it may be asked again. */
function restOf(source: CatalogueSourceName, caught: unknown, now: number): Rest {
  const isSilent = source === "stashdb" && caught instanceof StashDBError && caught.failure === "unreachable";
  const refused = isSilent
    ? { done: false, progress: `${DOING}: StashDB did not answer (${caught.message.slice(0, 200)}); trying again later.`, continueInMs: caught.retryInMs || STASHDB_RETRY_MS }
    : source === "theporndb" ? thePornDBRefused(caught, DOING) : source === "javstash" ? javStashRefused(caught, DOING) : null;
  const step = refused ?? stopped(DOING)(caught);
  // Another took the turn of its pace.
  const isTurn = (caught as { failure?: unknown } | null)?.failure === "paced";
  return { until: now + (step.continueInMs ?? HOUR), step, ...(isTurn ? { isTurn } : {}) };
}
/** The answer of a step with nothing to do but wait for a source that rests; null when none is waited for. */
async function waiting(host: Host, now: number): Promise<TaskStep | null> {
  const [first] = [...resting(host).values()].filter(({ until }) => until > now).sort((a, b) => a.until - b.until);
  if (!first) return null;
  for (const kind of KINDS) if ((await askable(host, kind, now, true)).length > 0) return first.step.done ? first.step : { ...first.step, continueInMs: Math.max(0, first.until - Date.now()) };
  return null;
}

/**
 * Asks each source once what it has of these: of its own rows, and of the names alone it is the next for (`nextOf`), so JAVStash of those StashDB has none of. What one tells is
 * kept whatever another does, with that they were asked. A row no source told of stays to be asked while one that has not said it has none refused, failed or waits for its turn.
 */
async function ask(host: Host, kind: NameKind, rows: Asked[], now: number, walking: CatalogueSourceName[]): Promise<Facts[]> {
  const out: Facts[] = [];
  const on = await sourcesAsked(host);
  const done = new Set<Asked>();
  const mineOf = (source: CatalogueSourceName): Asked[] => rows.filter((row) => !done.has(row) && (row.source === "local" ? nextOf(host, kind, row.name, on, now) === source : row.source === source));
  /** What the source tells of these: null when it does not answer. */
  const from = async <T>(source: CatalogueSourceName, mine: Asked[], work: (key: string) => Promise<T>): Promise<T | null> => {
    const key = mine.length > 0 && !restNow(host, source, now) ? await keyWhileAsked(host, source) : null;
    if (key === null) return null;
    try {
      const told = await work(key);
      const until = Date.now() + (await untilNext(host, source, walking));
      resting(host).set(source, { until, isTurn: true, step: { done: false, progress: askingFor(kind) } });
      // What it told goes before a storage that has no room.
      if (walking.includes(source)) await Promise.resolve(host.kv.put(WALKED_KEY, JSON.stringify({ ...(await readWalked(host)), [source]: until }))).catch(() => undefined);
      return told;
    } catch (caught) {
      // The index let go of a file as it was read: no fault of the source's.
      if (caught instanceof BlobGone) throw caught;
      resting(host).set(source, restOf(source, caught, Date.now()));
      return null;
    }
  };
  for (const source of ["stashdb", "javstash"] as const) {
    const mine = mineOf(source);
    const answer = await from(source, mine, (key) => told(source === "stashdb" ? stashdbFor(host, key) : javStashFor(host, key), kind, mine));
    if (!answer) continue;
    out.push(...answer.filter((f) => !!f));
    mine.forEach((row, i) => {
      if (answer[i] || row.source !== "local") done.add(row);
      else unknown(host, source, kind).add(row.name);
    });
  }
  const theirs = kind === "tag" ? [] : mineOf("theporndb");
  const answer = await from("theporndb", theirs, (key) => byTheirScenes(host, thePornDBFor(host, key), kind as "performer" | "studio", theirs, now));
  if (answer) {
    out.push(...answer);
    // One of whom no Scene was among those is asked for with the next, but where none told of any.
    const got = new Set(answer.map((one) => (kind === "studio" ? one.name : one.id)));
    for (const row of theirs) {
      if (got.has(kind === "studio" ? row.name : row.id) || (got.size === 0 && row.source !== "local")) done.add(row);
      else if (got.size === 0) unknown(host, "theporndb", kind).add(row.name);
    }
  }
  for (const row of rows) {
    if (row.source !== "local") continue;
    if (!done.has(row) && ofNames(kind, on).some((source) => !unknown(host, source, kind).has(row.name))) continue;
    done.add(row);
    for (const source of CATALOGUE_SOURCES) unknown(host, source, kind).delete(row.name);
  }
  // The row itself was asked for, whoever answered, and under whichever id.
  const answered = new Set(out.map((facts) => facts.id));
  return [...out, ...[...done].filter((row) => !answered.has(row.id)).map(({ id, name }) => ({ id, name, asItWas: true as const, asked: true as const }))];
}
/** What ThePornDB tells of these by some Scenes the index has of any of them, in one request: others each time, as it may fail on one for good. */
async function byTheirScenes(host: Host, tpdb: ThePornDB, kind: "performer" | "studio", rows: Asked[], now: number): Promise<Facts[]> {
  const view = await sceneIndex(host).at();
  const facets: Record<string, string[]> = kind === "performer" ? { performerIds: rows.map(({ id }) => id) } : { studio: rows.map(({ name }) => name) };
  const { ids } = await view.page({ query: { facets }, sources: { theporndb: [], held: [] }, everyRow: true, random: now % 2 ** 31, offset: 0, limit: GRAPH_SCENES });
  const { found } = await graphScenes(tpdb, ids.filter((id) => sourceOfId(id) === "theporndb").map(thePornDBUuidOf));
  const facts = factsOfScenes(found.map((scene) => sceneFromGraph(scene, null)), () => false)[kind];
  const wanted = new Set(rows.map((row) => (kind === "studio" ? row.name : row.id)));
  return facts.filter((one) => wanted.has(kind === "studio" ? one.name : one.id)).map((one) => ({ ...one, asked: true as const }));
}
async function told(db: StashDB, kind: NameKind, rows: Asked[]): Promise<(Facts | null | false)[]> {
  const asked = { asked: true as const };
  if (kind === "performer") return (await db.performersById!(rows.map((r) => r.id))).map((p) => p && !p.deleted && { ...performerFacts(p as Parameters<typeof performerFacts>[0], true), ...asked });
  const names = rows.map((r) => r.name);
  return kind === "studio" ? (await db.studiosNamed(names)).map((s) => s && { ...studioFacts(s, true), ...asked }) : (await db.tagsNamed(names)).map((t) => t && { ...tagFacts(t, true), ...asked });
}

const askingFor = (kind: NameKind): string => `Asking for the other names of the ${WORDS[kind]}`;
const DOING = "Putting Performers, Studios and Tags in one list";
async function step(host: Host, now: number): Promise<TaskStep> {
  const todo = await next(host, now);
  if (!todo) {
    await forgetCount(host);
    return (await waiting(host, now)) ?? { done: true, progress: "The lists of Performers, Studios and Tags are current." };
  }
  const { kind, due } = todo;
  let progress: string;
  if (todo.due === "ask") {
    const walking = await walked(host);
    const facts = await ask(host, kind, todo.rows, now, walking);
    await keepNotes(host, kind, facts);
    // With nothing else to do it comes back at the turn it waits for: a step only to be refused one would take longer than the request on slow cores.
    const rest = (await next(host, Date.now())) ? null : await waiting(host, Date.now());
    return rest ?? { done: false, progress: askingFor(kind), continueInMs: walking.length > 0 ? WALK_NEXT_MS : 0 };
  }
  if (due === "gather") {
    await gatherNotes(host, kind, await notesSince(host, kind, await readTables(host, kind)));
    progress = `Gathering what is new of the ${WORDS[kind]}`;
  } else if (due === "put beside") {
    const rows = await puttingIn(kind, () => putBeside(host, kind, now));
    progress = `Put ${rows.toLocaleString("en")} new or changed ${WORDS[kind]} beside the list`;
  } else if (due === "put in" || due === "name anew") {
    const rows = await puttingIn(kind, () => make(host, kind, now));
    progress = `Listed ${rows.toLocaleString("en")} ${WORDS[kind]}`;
  } else {
    const is = await todo.current();
    const numbers = await countOn(host, kind, is);
    if (!numbers) return { done: false, progress: `Counting the Scenes of the ${WORDS[kind]}`, continueInMs: 0 };
    try {
      await puttingIn(kind, () => make(host, kind, now, numbers, is));
    } finally {
      // A share Ether's cache lost fails it: begun again at the next run.
      await forgetCount(host);
    }
    progress = `Counted the Scenes of the ${WORDS[kind]}`;
  }
  return { done: false, progress, continueInMs: 0 };
}

export const directoryTask: Task = {
  id: "directory",
  name: "Performers, Studios and Tags",
  does: "Lists the Performers, Studios and Tags of every Catalogue source as one",
  // Each is made far less often: this is how soon its turn comes among the long queues.
  periodMs: HOUR,
  wanted: async (host, now) => {
    const todo = await overTables(host, () => next(host, now));
    return todo && (todo.due === "count now" || todo.due === "name anew" ? FIRST : QUEUE);
  },
  step: (host, now) => overTables(host, () => step(host, now)).catch(stopped(DOING)),
  runNow: async (host, now) => {
    resting(host).clear();
    return ((await next(host, now)) ?? (await waiting(host, now))) !== null;
  },
};
