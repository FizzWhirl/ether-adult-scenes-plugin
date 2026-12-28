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
// - A list being scrolled keeps the table it is of: none is made meanwhile that would take it away, but for what the Owner changed.

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { readIndexFilling } from "../catalogue/index-filling.ts";
import { everWritten } from "../catalogue/scene-writes.ts";
import { CATALOGUE_SOURCES } from "../catalogue/source.ts";
import { indexHasAllOf, keyWhileAsked, sourceAsked } from "../catalogue/source-asked.ts";
import type { Host } from "../host.ts";
import { javStashFor } from "../javstash/key.ts";
import { javStashRefused } from "../javstash/refusals.ts";
import { PERFORMERS_BY_ID, type StashDB } from "../stashdb/client.ts";
import { stashdbFor } from "../stashdb/key.ts";
import { FIRST, QUEUE } from "../work/chooser.ts";
import { sceneIndex } from "../index/scene-index.ts";
import type { ThePornDB } from "../theporndb/client.ts";
import { thePornDBFor } from "../theporndb/key.ts";
import { thePornDBRefused } from "../theporndb/refusals.ts";
import { GRAPH_SCENES, graphScenes, sceneFromGraph } from "../theporndb/scenes-by-id.ts";
import { stopped, type Task, type TaskStep } from "../work/task.ts";
import { countOn, countsNow, forgetCount, numbered, together, type Numbers } from "./count.ts";
import { type Names, namesShown } from "../javstash/names.ts";
import { type Change, factsOfScenes, named, ownNames, performerFacts, studioFacts, tagFacts, type Facts } from "./facts.ts";
import { knownPairs, notePairs } from "./known-pairs.ts";
import { pairs } from "./pairs.ts";
import { atOf, gatherNotes, inUse, isScrolled, keepBeside, keepNotes, keepTable, KINDS, lackedBy, lastRead, letGoOfBefore, NOTES_BESIDE, notesIn, notedSince, notesOf, overTables, readNotes, readTables, rowsFor, rowsIn, rowsWith, type Rows, type Tables } from "./state.ts";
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
/** And of so many at most in one step, before anything is put in the large one. */
const MOST_NOTED = 5_000;
/** Those a source is asked of in one request. */
const AT_ONCE: Record<NameKind, number> = { performer: PERFORMERS_BY_ID, studio: 25, tag: 100 };
/** And ThePornDB of its Performers: a hundred Scenes tell of a hundred of them, about, where there are more to choose from. */
const THEIRS_AT_ONCE = 200;

type Now = Awaited<ReturnType<typeof countsNow>> & { walking: boolean };
type Due = "name anew" | "count now" | "put in" | "put beside" | "gather" | "count" | "ask";

/** Whether a source's Scenes are still being brought in. */
async function isWalking(host: Host): Promise<boolean> {
  for (const source of CATALOGUE_SOURCES) if (!(await indexHasAllOf(host, source)) && (await sourceAsked(host, source))) return true;
  return false;
}

/** Without what is held they would be counted again at once; where no Scene was ever written, nothing is. */
const isFilled = async (host: Host): Promise<boolean> => (await readIndexFilling(host)).held === "in" || !(await everWritten(host));

/** What there is to do for a kind. */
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
    if (noted >= NOTED) return "put beside";
    if (await isToGather(host, kind, notes, now)) return "gather";
    if (made && (await isFilled(host)) && (await isToCount(host, kind, tables, now, current))) return "count";
  }
  return made && made.asks > 0 && (await askable(host, kind)).length > 0 ? "ask" : null;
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

async function next(host: Host, now: number): Promise<{ kind: NameKind; due: Due; current: () => Promise<Now> } | null> {
  let known: Promise<Now> | undefined;
  const current = () => (known ??= (async () => ({ ...(await countsNow(host)), walking: await isWalking(host) }))());
  for (const want of ["name anew", "count now", "put in", "put beside", "gather", "count", "ask"] as const) {
    for (const kind of KINDS) {
      const due = await dueOf(host, kind, now, current);
      if (due === want) return { kind, due, current };
    }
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

interface Asked {
  id: string;
  name: string;
}
/** The rows to ask a source of, as they are now, of each source so many. */
function toAsk({ table, added, replaced }: Rows, most: Record<ReturnType<typeof sourceOfId>, number>): Asked[] {
  const out: Asked[] = [];
  const all = Object.values(most).reduce((a, b) => a + b);
  for (const part of [table, added]) {
    const asked = part.column("asked");
    for (let row = asked.indexOf(TO_ASK); row !== -1 && out.length < all; row = asked.indexOf(TO_ASK, row + 1)) {
      const id = part.idOf(row);
      const source = sourceOfId(id);
      if (most[source] === 0 || (part === table && replaced.has(row))) continue;
      most[source]--;
      out.push({ id, name: ownNames({ ...part.named(row), values: { own: part.column("own")[row]! } }).name });
    }
  }
  return out;
}
/** Those of them some source is there to be asked of, one request's worth. */
async function askable(host: Host, kind: NameKind): Promise<Asked[]> {
  const [stashdb, javstash, theirs] = [await sourceAsked(host, "stashdb"), await sourceAsked(host, "javstash"), await sourceAsked(host, "theporndb")];
  const some = (is: boolean, many = AT_ONCE[kind]) => (is ? many : 0);
  // A Studio of its name alone may be ThePornDB's; a Tag's page opens by its name.
  const most = { stashdb: some(stashdb), javstash: some(javstash), theporndb: some(theirs && kind === "performer", THEIRS_AT_ONCE), local: some(stashdb || javstash || (theirs && kind === "studio")) };
  return toAsk(await rowsFor(host, kind), most);
}

/** Asks StashDB, then JAVStash of those it lacks, then ThePornDB, what they have of these: with that they were asked. */
async function ask(host: Host, kind: NameKind, rows: Asked[], now: number): Promise<Facts[]> {
  const out: Facts[] = [];
  const isTheirs = ({ id }: Asked) => sourceOfId(id) === "theporndb";
  let left = rows.filter((row) => !isTheirs(row));
  for (const source of ["stashdb", "javstash"] as const) {
    const mine = left.filter(({ id }) => sourceOfId(id) === source || (sourceOfId(id) !== "stashdb" && sourceOfId(id) !== "javstash"));
    const key = mine.length > 0 ? await keyWhileAsked(host, source) : null;
    if (key === null) continue;
    const answers = await told(source === "stashdb" ? stashdbFor(host, key) : javStashFor(host, key), kind, mine);
    const got = new Set(mine.filter((_, i) => answers[i]));
    out.push(...answers.filter((f) => !!f));
    left = left.filter((row) => !got.has(row));
  }
  const waiting = new Set<Asked>();
  const theirs = kind === "studio" ? left.filter(({ id, name }) => id === name) : rows.filter(isTheirs);
  const key = theirs.length > 0 && kind !== "tag" ? await keyWhileAsked(host, "theporndb") : null;
  if (key !== null) {
    const told = await byTheirScenes(host, thePornDBFor(host, key), kind as "performer" | "studio", theirs, now);
    out.push(...told);
    // One of whom no Scene was among those is asked for with the next, but where none told of any.
    const got = new Set(told.map((facts) => (kind === "studio" ? facts.name : facts.id)));
    if (got.size > 0) for (const row of theirs) if (!got.has(kind === "studio" ? row.name : row.id)) waiting.add(row);
  }
  // The row itself was asked for, whoever answered.
  return [...out, ...rows.filter((row) => !waiting.has(row)).map(({ id, name }) => ({ id, name, asItWas: true as const, asked: true as const }))];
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

const DOING = "Putting Performers, Studios and Tags in one list";
async function step(host: Host, now: number): Promise<TaskStep> {
  const todo = await next(host, now);
  if (!todo) {
    await forgetCount(host);
    return { done: true, progress: "The lists of Performers, Studios and Tags are current." };
  }
  const { kind, due, current } = todo;
  let progress: string;
  if (due === "ask") {
    try {
      const facts = await ask(host, kind, await askable(host, kind), now);
      await keepNotes(host, kind, lackedBy(kind, await rowsFor(host, kind), facts));
    } catch (caught) {
      const refused = javStashRefused(caught, DOING) ?? thePornDBRefused(caught, DOING);
      if (refused) return refused;
      throw caught;
    }
    progress = `Asking for the other names of the ${WORDS[kind]}`;
  } else if (due === "gather") {
    await gatherNotes(host, kind, await notesSince(host, kind, await readTables(host, kind)));
    progress = `Gathering what is new of the ${WORDS[kind]}`;
  } else if (due === "put beside") {
    const rows = await putBeside(host, kind, now);
    progress = `Put ${rows.toLocaleString("en")} new or changed ${WORDS[kind]} beside the list`;
  } else if (due === "put in" || due === "name anew") {
    const rows = await make(host, kind, now);
    progress = `Listed ${rows.toLocaleString("en")} ${WORDS[kind]}`;
  } else {
    const is = await current();
    const numbers = await countOn(host, kind, is);
    if (!numbers) return { done: false, progress: `Counting the Scenes of the ${WORDS[kind]}`, continueInMs: 0 };
    try {
      await make(host, kind, now, numbers, is);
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
    const todo = await next(host, now);
    return todo && (todo.due === "count now" || todo.due === "name anew" ? FIRST : QUEUE);
  },
  step: (host, now) => overTables(host, () => step(host, now)).catch(stopped(DOING)),
  runNow: async (host, now) => (await next(host, now)) !== null,
};
