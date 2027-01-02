// The Scene index in durable blobs (docs/scene-index/spec.md, "The index"). Scenes are in parts of up
// to 65,536 rows of one source (`part-format.ts`), none ever changed: what is put becomes a small part
// of its own, which also says which rows of older parts are gone or marked anew. `upkeep` makes one
// larger part of several small ones, and writes a part again once much of it is gone.
//
// A list is asked of every part and put together (`match.ts`, `order.ts`), so parts may overlap in
// date, and a Scene is put without a look at where it belongs. The list of parts is `part-list.ts`'s.

import { isBackgroundWork } from "../call-kind.ts";
import { tellOfScenes } from "../directory/collect.ts";
import type { Host } from "../host.ts";
import { BlobGone, Unnamed } from "./bytes.ts";
import { chooseAhead, isLeftUnfinished, keepChosen, recallChosen } from "./kept-chosen.ts";
import { keepUnderAge, recallUnderAge } from "./kept-under-age.ts";
import { askOfEvery, countsOf, isOfEveryTitle, listedFor, matchesOf, valuesOf, type Matches } from "./match.ts";
import { pageOf } from "./order.ts";
import { contentOf, draftOf, markTerms, type Draft } from "./part-build.ts";
import { beginAgain, deleteBlobs, deleteOldLists, inTurn, MaybeSwitched, readList, stateAt, switchTo, whileUpkeep, type PartsChange, type Read, type Turn } from "./part-list.ts";
import { changesOf, mergedContent, withoutKnown, type MergeInput } from "./part-merge.ts";
import { writeBody, writePart, type PartBody } from "./part-write.ts";
import { countChanges, noChanges, PART_ROWS, type RowChanges, type MarkedRow } from "./part-format.ts";
import { INDEX_SOURCES, type IndexAsk, type IndexSource, type IndexStatus, type IndexView, type KnownScene, type LeftOutRow, type SceneIndex, type TitleKeys } from "./scene-index.ts";
import { putValues } from "./put-values.ts";
import { englishRecords } from "./shown-titles.ts";
import type { StashScene } from "../stashdb/client.ts";
import { readPart, type IndexState, type PartEntry } from "./state.ts";
import { HELD_TERM, TWIN_UNDER_AGE, type Term } from "./terms.ts";
import { given, sameMarks, settleTitles } from "./titles.ts";

/** What a reader waits at most for the turn, to begin an index again that lost a blob. */
const READER_WAITS_MS = 2_000;
/** Rows whose titles are settled again in one change (`SceneIndex.settleTagged`): a third of a page of StashDB's walk. */
const SETTLED_AT_ONCE = 1_000;

/** The state to ask, of a revision that is still kept or as it stands, with what other instances worked out of its parts. */
async function stateNow(host: Host, rev?: number): Promise<IndexState> {
  const state = stateAt(host, await readList(host), rev);
  await recallUnderAge(host, state);
  return state;
}

/** `until`: when a change gives up waiting for the turn (ms). */
export function durableIndex(host: Host, until = Infinity): SceneIndex {
  const now = () => stateNow(host);
  const changed = (plan: Planner) => sound(host, until, () => change(host, until, plan));
  return {
    put: async (source, scenes, marksOf) => {
      const drafts = new Map<string, Draft>();
      const values = putValues(host);
      const news: typeof scenes = [];
      // Whoever wrote a row told the lists of its Scene, and most a page fetches have theirs: somebody waiting does not wait for that again.
      const state = source === "held" || isBackgroundWork(host) ? null : await sound(host, until, now);
      for (const scene of scenes) {
        const draft = draftOf(scene, values);
        drafts.set(draft.id, draft);
        if (!state || !hasRow(state, source, draft)) news.push(scene);
      }
      await tellOfScenes(host, news.map((given) => ("level" in given ? given : "scene" in given ? given.scene : given)));
      const plan = putting(host, source, [...drafts.values()], marksOf === undefined ? undefined : Number(marksOf));
      if ((await changed(plan)) > CROWDED && isBackgroundWork(host)) await sound(host, until, () => upkeep(host, until));
    },
    mark: async (marks) => void (await changed(marking(marks))),
    remove: async (ids, only) =>
      void (await changed(({ state }) => {
        const plan = noPlan();
        state.find(ids, (_, i, row) => (!only || state.entries[i]!.source === only) && addRow(plan.gone, i, row));
        return plan;
      })),
    settleTagged: async (after) => {
      let last: string | null = null;
      await changed(({ state }) => {
        const all = state.taggedOut().filter(([id]) => id > after).sort(([a], [b]) => (a < b ? -1 : 1));
        const some = all.slice(0, SETTLED_AT_ONCE);
        last = some.length < all.length ? some.at(-1)![0] : null;
        const again = new Map<number, number[]>();
        for (const [, i, row] of some) addRow(again, i, row);
        return { ...noPlan(), again };
      });
      return last;
    },
    at: (mark) => sound(host, Date.now() + READER_WAITS_MS, async () => viewOf(host, await stateNow(host, mark === undefined ? undefined : Number(mark)))),
    upkeep: () => sound(host, until, async () => {
      const did = await upkeep(host, until);
      if (did !== "nothing") return did === "some";
      const state = await now();
      return (await keepUnderAge(host, state)) || chooseAhead(host, state);
    }),
    unfinished: () => isLeftUnfinished(host),
    crowded: () => sound(host, Date.now() + READER_WAITS_MS, async () => {
      const { parts } = (await readList(host)).list;
      return parts.filter(isTiny).length > CROWDED && fullTier(parts) !== null;
    }),
    status: () => sound(host, Date.now() + READER_WAITS_MS, async () => {
      const state = await now();
      const { list, begun } = await readList(host);
      const rows: IndexStatus["rows"] = { stashdb: 0, theporndb: 0, held: 0, javstash: 0 };
      state.entries.forEach((e, i) => (rows[e.source] += e.n - state.goneCount(i)));
      return { rows, bytes: [...list.parts, ...list.left].reduce((n, p) => n + p.bytes, 0), begun };
    }),
    begun: () => sound(host, Date.now() + READER_WAITS_MS, async () => (await readList(host)).begun),
  };
}

/** Does this, and once more when a blob of the index is gone: of the index begun again, by this or by another meanwhile. */
async function sound<T>(host: Host, until: number, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (caught) {
    if (!(caught instanceof BlobGone)) throw caught;
    await beginAgain(host, until);
    return work();
  }
}

function viewOf(host: Host, first: IndexState): IndexView {
  let state = first;
  /** Asks the view's state; once a blob of it is gone, the index begun again. */
  const ask = <T>(of: () => T | Promise<T>): Promise<T> => {
    let asked = false;
    return sound(host, Date.now() + READER_WAITS_MS, async () => {
      if (asked) state = await stateNow(host);
      asked = true;
      return of();
    });
  };
  /** Asks it of a list's rows. */
  const askList = <T>(asked: IndexAsk, of: (matches: Matches) => T, withCodeTwins = false): Promise<T> => ask(async () => {
    const every = isOfEveryTitle(state, asked) ? askOfEvery(asked).every : null;
    if (every) await recallChosen(host, state, every);
    try {
      return of(matchesOf(host, state, asked, withCodeTwins));
    } finally {
      if (every) await keepChosen(host, every);
    }
  });
  return {
    get mark() {
      return String(state.rev);
    },
    get size() {
      return state.size;
    },
    page: (asked) => askList(asked, (matches) => ({ ids: pageOf(state, matches, asked), count: matches.count })),
    counts: (groups, asked) => askList(asked, (matches) => countsOf(host, state, matches, groups, asked.listed)),
    values: (field, asked, from = 0, until = Infinity) => askList(asked, (matches) => valuesOf(state, matches, field, from, until), true),
    known: (ids) => ask(() => {
      const asked = [...new Set(ids)];
      const rows = new Map<number, [id: string, row: number][]>();
      state.find(asked, (at, i, row) => rows.set(i, [...(rows.get(i) ?? []), [asked[at]!, row]]));
      const out = new Map<string, KnownScene>();
      for (const [i, own] of rows) {
        const part = state.parts[i]!;
        const length = part.numbers("index");
        for (const [id, row] of own) out.set(id, { source: state.entries[i]!.source, released: part.releasedAt(row), duration: length(row) });
      }
      return out;
    }),
    listedAs: (ids, asked = {}) => ask(() => {
      const wanted = [...new Set(ids)];
      const places = new Map<number, string>();
      const rows: [i: number, row: number][] = [];
      state.find(wanted, (at, i, row) => {
        places.set(i * 65_536 + row, wanted[at]!);
        rows.push([i, row]);
      });
      return new Map([...listedFor(host, state, rows, asked)].flatMap(([place, [i, row]]): [string, string][] => {
        const id = places.get(place);
        return id === undefined ? [] : [[id, state.parts[i]!.id(row)]];
      }));
    }),
    leftOutByAge: (ids) => ask(() => {
      const asked = [...new Set(ids)];
      const out = new Map<string, LeftOutRow>();
      state.find(asked, (at, i, row) => {
        const marks = state.marksOf(i, row);
        const own = state.isUnderAge(i, row);
        if (own || marks.includes(TWIN_UNDER_AGE) || state.localLeftOut(i).includes(row)) out.set(asked[at]!, { held: marks.includes(HELD_TERM), own });
      });
      return out;
    }),
    heldLeftOut: () => ask(() => state.heldLeftOut()),
    leftOutBeside: (scenes) => ask(() => {
      const asIfPut = planOf(host, state, scenes);
      settleTitles(state, asIfPut);
      return new Set(asIfPut.fresh.map(({ draft }) => draft).filter((d) => d.marks.includes(TWIN_UNDER_AGE)).map((d) => d.id));
    }),
    titleKeys: (ids) => ask(() => {
      const out = new Map<string, TitleKeys>();
      const asked = [...new Set(ids)];
      state.find(asked, (at, i, row) => {
        const keys = state.parts[i]!.twinKeysOf("stashdb", [row]).get(row);
        if (keys) out.set(asked[at]!, { released: state.parts[i]!.releasedAt(row), keys });
      });
      return out;
    }),
    english: (ids, asPut = []) => ask(() => englishRecords(state, ids, asPut.length > 0 ? planOf(host, state, asPut) : undefined)),
    stashDbTwins: (ids) => ask(() => {
      const theirs: { id: string; keys: number[] }[] = [];
      const asked = [...new Set(ids)];
      state.find(asked, (at, i, row) => theirs.push({ id: asked[at]!, keys: state.parts[i]!.twinKeysOf("theporndb", [row]).get(row) ?? [] }));
      const byKey = new Map<number, string[]>();
      state.findTwins("stashdb", theirs.flatMap(({ keys }) => keys), (key, i, row) => byKey.set(key, [...(byKey.get(key) ?? []), state.parts[i]!.id(row)]));
      return new Map(theirs.flatMap(({ id, keys }): [string, string][] => {
        const twins = [...new Set(keys.flatMap((k) => byKey.get(k) ?? []))];
        return twins.length === 1 ? [[id, twins[0]!]] : [];
      }));
    }),
  };
}

// ---- a change ----

/** What a change is to the parts there are: rows by the part's place in the state. */
interface Plan {
  fresh: { source: IndexSource; draft: Draft }[];
  gone: Map<number, number[]>;
  marks: Map<number, Map<number, Term[]>>;
  /** As `Changed.again`. */
  again?: Map<number, number[]> | undefined;
}
const noPlan = (): Plan => ({ fresh: [], gone: new Map(), marks: new Map() });
/** These Scenes as if they were put, for a question alone. */
function planOf(host: Host, state: IndexState, scenes: StashScene[]): Plan {
  const known = putValues(host);
  const plan: Plan = { ...noPlan(), fresh: scenes.map((scene) => ({ source: "held", draft: draftOf({ scene, fields: {} }, known) })) };
  state.find(plan.fresh.map(({ draft }) => draft.id), (_, i, row) => addRow(plan.gone, i, row));
  return plan;
}
const isNothing = (p: Plan): boolean => p.fresh.length === 0 && p.gone.size === 0 && p.marks.size === 0 && !p.again?.size;
/** Settles a plan's titles. Whether there is something to write: of titles only looked at again there may be nothing. */
function settled(state: IndexState, plan: Plan): boolean {
  settleTitles(state, plan);
  return !isNothing({ ...plan, again: undefined });
}
function addRow(rows: Map<number, number[]>, i: number, row: number): void {
  const have = rows.get(i);
  if (have) have.push(row);
  else rows.set(i, [row]);
}
function setMarks(plan: Plan, i: number, row: number, marks: Term[]): void {
  const have = plan.marks.get(i);
  if (have) have.set(row, marks);
  else plan.marks.set(i, new Map([[row, marks]]));
}

/**
 * What a change comes to in a state of the index. It is asked again, in the writer's turn, when another change came first;
 * `written`: the rows its part has by then.
 */
type Planner = (of: { state: IndexState; read: Read; written?: ReadonlySet<Draft> }) => Plan;

/** Whether a source's own row of the Scene says what this one would, but for its marks. */
function hasRow(state: IndexState, source: IndexSource, { id, sign }: Draft): boolean {
  let has = false;
  state.find([id], (_, i, row) => (has ||= state.entries[i]!.source === source && state.parts[i]!.sign(row) === sign));
  return has;
}

/** `marksOf`: the state as of which the marks given were read. A row marked since keeps what it has now. */
function putting(host: Host, source: IndexSource, drafts: Draft[], marksOf?: number): Planner {
  const asked = drafts.map((d) => d.marks);
  return ({ state, read, written }) => {
    const plan = noPlan();
    const have = drafts.map((): [i: number, row: number][] => []);
    const ids = drafts.map((d) => d.id);
    state.find(ids, (at, i, row) => have[at]!.push([i, row]));
    const marksAt = (at: number): Term[] | null => (have[at]![0] ? given(state.marksOf(...have[at]![0])) : null);
    const earlier = marksOf === undefined ? state : stateAt(host, read, marksOf);
    const before = new Map<number, Term[]>();
    if (earlier !== state) earlier.find(ids, (at, i, row) => before.set(at, given(earlier.marksOf(i, row))));
    drafts.forEach((draft, at) => {
      const rows = have[at]!;
      const now = marksAt(at);
      draft.marks = asked[at]!;
      if (earlier !== state) {
        const had = before.get(at);
        if (now && !(had && sameMarks(had, now))) draft.marks = now;
        // Taken out since, as its item was removed.
        else if (!now && had) draft.marks = draft.marks.filter((t) => t !== HELD_TERM);
      }
      // A walk's row stays the walk's when a held Scene is written again.
      const walk = rows.map(([i]) => state.entries[i]!.source).find((s) => s !== "held");
      const own = source === "held" ? (walk ?? source) : source;
      const [i, row] = rows[0] ?? [-1, -1];
      if (!written?.has(draft) && rows.length === 1 && state.entries[i]!.source === own && state.parts[i]!.sign(row) === draft.sign) {
        // The row stands. A page of Scenes that come to be held is this, and marks alone are far less to write than the rows.
        if (!sameMarks(now!, given(draft.marks))) setMarks(plan, i, row, given(draft.marks));
        return;
      }
      plan.fresh.push({ source: own, draft });
      for (const [part, r] of rows) addRow(plan.gone, part, r);
    });
    return plan;
  };
}

const marking = (marks: Map<string, Record<string, unknown>>): Planner => ({ state }) => {
  const plan = noPlan();
  const ids = [...marks.keys()];
  state.find(ids, (at, i, row) => {
    const now = markTerms(marks.get(ids[at]!)!);
    if (!sameMarks(given(state.marksOf(i, row)), now)) setMarks(plan, i, row, now);
  });
  return plan;
};

/** A part of a change, stored but for what it says of others. */
interface ReadyPart {
  source: IndexSource;
  drafts: Draft[];
  /** The marks its rows are written with. */
  marks: Term[][];
  body: PartBody;
}
/** A change worked out of the state `read` stands at. */
interface Ready {
  read: Read;
  plan: Plan;
  parts: ReadyPart[];
}

async function partOf(host: Host, source: IndexSource, own: Draft[], stored: Unnamed): Promise<ReadyPart> {
  const { drafts, ...content } = contentOf(source, own);
  return { source, drafts, marks: drafts.map((d) => d.marks), body: await writeBody(host, content, stored.add) };
}
async function partsOf(host: Host, fresh: Plan["fresh"], stored: Unnamed): Promise<ReadyPart[]> {
  const parts: ReadyPart[] = [];
  for (const source of INDEX_SOURCES) {
    const drafts = fresh.filter((f) => f.source === source).map((f) => f.draft);
    for (let from = 0; from < drafts.length; from += PART_ROWS) parts.push(await partOf(host, source, drafts.slice(from, from + PART_ROWS), stored));
  }
  return parts;
}

/** Work a change out of a state, and store its rows; null when it changes nothing. */
async function readied(host: Host, read: Read, planner: Planner, stored: Unnamed): Promise<Ready | null> {
  const state = stateAt(host, read);
  const plan = planner({ state, read });
  if (isNothing(plan) || !settled(state, plan)) return null;
  return { read, plan, parts: await partsOf(host, plan.fresh, stored) };
}

/** The same change of the state there is now, with the rows stored already; null when it changes nothing any more. */
async function readiedAgain(host: Host, { parts }: Ready, read: Read, planner: Planner, stored: Unnamed): Promise<Ready | null> {
  const state = stateAt(host, read);
  const sources = new Map(parts.flatMap((p) => p.drafts.map((d) => [d, p.source] as const)));
  const plan = planner({ state, read, written: new Set(sources.keys()) });
  // A walk has come to a Scene put as held: its row is to be with the walk's.
  if (plan.fresh.some(({ source, draft }) => (sources.get(draft) ?? source) !== source)) {
    await stored.drop(host);
    return readied(host, read, planner, stored);
  }
  if (isNothing(plan) || !settled(state, plan)) return null;
  return { read, plan, parts: [...parts, ...(await partsOf(host, plan.fresh.filter((f) => !sources.has(f.draft)), stored))] };
}

/** What a change says of the rows there are, and of its own whose marks are no more those they were written with. */
function saidBy({ read, plan, parts }: Ready, state: IndexState): RowChanges {
  const at = read.list.rev + 1;
  const numbers = state.entries.map((e) => e.p);
  const marked = new Map([...plan.marks].map(([i, rows]) => [numbers[i]!, [...rows].map(([row, marks]): MarkedRow => ({ row, at, marks })).sort((a, b) => a.row - b.row)]));
  parts.forEach(({ drafts, marks }, k) => {
    const own = drafts.flatMap((d, row): MarkedRow[] => (sameMarks(d.marks, marks[row]!) ? [] : [{ row, at, marks: d.marks }]));
    if (own.length > 0) marked.set(read.list.next + k, own);
  });
  return { gone: new Map([...plan.gone].map(([i, rows]) => [numbers[i]!, Uint16Array.from(new Set(rows)).sort()])), marked };
}

/** Switch the index to what `work` makes of the list as it is; the blobs it stores are deleted when that does not come about. */
async function switching(host: Host, turn: Turn, stored: Unnamed, work: (read: Read, stored: Unnamed) => Promise<PartsChange | null>): Promise<PartsChange | null> {
  const last = new Unnamed();
  try {
    const read = await readList(host);
    const to = await work(read, last);
    if (!to) return null;
    await switchTo(host, turn, read, to);
    stored.keep();
    return to;
  } catch (caught) {
    if (caught instanceof MaybeSwitched) stored.keep();
    else await last.drop(host);
    throw caught;
  }
}

/**
 * Change the index as `plan` says of a state of it, and say how many of the smallest parts it has then. One that changes nothing writes nothing.
 *
 * The change is worked out and its rows are stored before the turn is taken, as that is nearly all of the work. In the turn it is looked at
 * again only when another change came first, and then only for what that one brought (`IndexState.find`).
 */
async function change(host: Host, until: number, plan: Planner): Promise<number> {
  const rows = new Unnamed();
  try {
    const first = await readList(host);
    if (!isBackgroundWork(host) && first.list.parts.filter(isTiny).length >= MOST_TINY) throw new NotTidied();
    let ready = await readied(host, first, plan, rows);
    if (!ready) return 0;
    return await inTurn(host, until, async (turn) => {
      let tiny = 0;
      const done = await switching(host, turn, rows, async (read, stored) => {
        if (ready && read.raw !== ready.read.raw) {
          ready = await readiedAgain(host, ready, read, plan, rows);
          await turn.renew();
        }
        if (!ready) return null;
        const says = saidBy(ready, stateAt(host, read));
        const parts = ready.parts.length > 0 ? ready.parts : [await partOf(host, "held", [], rows)];
        const add: PartsChange["add"] = [];
        for (const { source, drafts, body } of parts) {
          const own = add.length === 0 ? says : noChanges();
          add.push({ source, n: drafts.length, says: countChanges(own), ...(await body.end(own, stored.add)) });
        }
        tiny = read.list.parts.filter(isTiny).length + add.length;
        return { add };
      });
      if (!done) await rows.drop(host);
      return done ? tiny : 0;
    });
  } catch (caught) {
    await rows.drop(host);
    throw caught;
  }
}

// ---- upkeep ----

/**
 * How many parts of about one size are made into one, or as many as fill a part or a merge (`MERGE_BYTES`): many of the smallest, as each is
 * only the few Scenes a walk brought. The pages of StashDB's walk (`ROWS_PAGE_SIZE`) are of the last, so each row
 * of it is written twice, and not three times: a merge is a third of the work of its put.
 */
const TIERS = [{ from: 0, under: 512, parts: 32 }, { from: 512, under: 2048, parts: 8 }, { from: 2048, under: 32_768, parts: 24 }] as const;
/**
 * And no more than so many bytes of them at once, by which a merge's time goes and not by its rows: a minute of Ether's engine on a Mac at a request's priority, three to
 * five times that at a job's. A JAVStash row takes some 800 bytes in a put, for its Japanese words, and an English one half that: its parts are of some 29,000 rows.
 */
const MERGE_BYTES = 24 << 20;
/** From this many rows, a part's names are left out that another so large has, and it is written again for the rows gone. */
const LARGE = 4096;
const isTiny = (e: PartEntry): boolean => e.n < TIERS[0].under;
/** With this many of the smallest, lists get slow: a step of Background work that puts more does one of upkeep itself, and after a Viewer's request the index's task does (`SceneIndex.crowded`). */
const CROWDED = 80;
/**
 * With this many of the smallest no request adds another: Background work has not run for a day or more. Each makes a list
 * 2 to 3 ms slower (docs/scene-index/spec.md, "The index as built").
 */
const MOST_TINY = 1_000;
/** What the index does not take until Background work has tidied it. */
class NotTidied extends Error {
  constructor() {
    super(`its ${MOST_TINY} small parts wait for Background work`);
  }
}
/** A large part is written again once this share of its rows is gone; or the one with most, once this many rows in all are gone or marked. */
const GONE_SHARE = 0.25;
const MOST_CHANGES = 100_000;
/** Parts that left are deleted this many at a time, or once one has waited this long: each time writes the list. */
const DELETE_AT_ONCE = 64;
const DELETE_AFTER_MS = 5 * 60_000;

/** Whether there was anything to do; null while another does it. */
async function upkeep(host: Host, until: number): Promise<"some" | "nothing" | null> {
  return whileUpkeep(host, async (turn) => {
    const { list } = await readList(host);
    const now = Date.now();
    const due = list.left.filter((l) => l.until <= now);
    if (due.length >= DELETE_AT_ONCE || due.some((l) => l.until + DELETE_AFTER_MS <= now)) {
      await deleteBlobs(host, due);
      await inTurn(host, until, async (writing) => {
        const read = await readList(host);
        await deleteOldLists(host, read);
        await switchTo(host, writing, read, { add: [], drop: new Set(due.map((l) => l.p)) });
      });
    } else if (toMerge(stateAt(host, await readList(host)))) await merge(host, until, turn);
    else return "nothing";
    return "some";
  });
}

/** The parts of about one size that are enough to be made into one; null when none are. */
function fullTier(entries: PartEntry[]): PartEntry[] | null {
  // Parts that only say something of others go with the smallest of any source.
  const only = entries.filter((e) => e.n === 0);
  for (const { from, under, parts } of TIERS) {
    for (const source of INDEX_SOURCES) {
      // One of half a merge's bytes has been merged, or need not be.
      const own = entries.filter((e) => e.source === source && e.n > 0 && e.n >= from && e.n < under && e.bytes < MERGE_BYTES / 2);
      const more = from === 0 ? only : [];
      const sum = (of: (e: PartEntry) => number) => own.reduce((n, e) => n + of(e), 0);
      if (own.length + more.length < parts && sum((e) => e.n) < PART_ROWS && sum((e) => e.bytes) < MERGE_BYTES) continue;
      let [rows, bytes] = [PART_ROWS, MERGE_BYTES];
      return [...more, ...own.filter((e) => e.n <= rows && e.bytes <= bytes && (rows -= e.n) >= 0 && (bytes -= e.bytes) >= 0)];
    }
  }
  return null;
}

/** The parts to write as one next; null when none are. */
function toMerge(state: IndexState): PartEntry[] | null {
  const { entries } = state;
  const full = fullTier(entries);
  if (full) return full;
  const again = toWriteAgain(entries.map((e, i) => ({ e, n: e.n, gone: state.goneCount(i), marked: state.marked(i)?.rows.length ?? 0 })));
  return again && [again.e];
}

/**
 * The part to write again for the changes to its rows; null when none is. Its changes are done with once it is, though the small parts that
 * say them go on doing so until they are merged themselves (`PartEntry.says`): counted by those, each step would write one more large part.
 */
export function toWriteAgain<P extends { n: number; gone: number; marked: number }>(parts: readonly P[]): P | null {
  const old = parts.find(({ n, gone }) => n > 0 && (gone === n || (n >= LARGE && gone > n * GONE_SHARE)));
  if (old) return old;
  const changes = ({ gone, marked }: P): number => gone + marked;
  if (parts.reduce((sum, p) => sum + changes(p), 0) <= MOST_CHANGES) return null;
  return parts.reduce((a, b) => (changes(b) > changes(a) ? b : a));
}

/** Write some parts as one, without the rows gone and with the marks they have now. */
async function merge(host: Host, until: number, turn: Turn): Promise<void> {
  const built = stateAt(host, await readList(host));
  const inputs = toMerge(built);
  if (!inputs) return;
  const out = new Set(inputs.map((e) => e.p));
  const others = new Set(built.entries.filter((e) => !out.has(e.p)).map((e) => e.p));
  const withRows = inputs.filter((e) => e.n > 0);
  const merged = withRows.map((e): MergeInput => {
    const i = built.entries.indexOf(e);
    return { part: built.parts[i]!, gone: built.gone(i)?.bits ?? null, marked: built.marked(i)?.byRow() ?? null };
  });
  const says = changesOf(inputs.filter((e) => e.says > 0).map((e) => readPart(host, e).changes), (p) => others.has(p));
  const source = withRows[0]?.source ?? "held";
  const { content, maps } = mergedContent(source, merged, inputs.map((e) => built.parts[built.entries.indexOf(e)]!), built.tags());
  const large = (n: number): boolean => n >= LARGE;
  if (large(content.n)) content.names = withoutKnown(content.names, built.entries.flatMap((e, i) => (others.has(e.p) && large(e.n) ? [built.parts[i]!] : [])));
  const add: PartsChange["add"] = [];
  // One with no row left may have names that others count on it for.
  if (content.n > 0 || countChanges(says) > 0 || [...content.names.values()].some((l) => l.names.length > 0)) add.push({ source, n: content.n, says: countChanges(says), ...(await writePart(host, content, says, (blob) => turn.goOn(blob))) });
  // From here on it is not taken for one that stopped, whose blobs are deleted.
  await turn.goOn();
  const done = await inTurn(host, until, (writing) => switching(host, writing, new Unnamed(), async (read, stored) => {
    // Another merged them meanwhile, or the index began again.
    const listed = new Set(read.list.parts.map((e) => e.p));
    if (!(await turn.stillGoesOn()) || inputs.some((e) => !listed.has(e.p))) return null;
    // What was said of the inputs while they were merged is said of the new part.
    const since = read.list.parts.filter((e) => e.from > built.rev && e.says > 0).map((e) => readPart(host, e).changes);
    const now = translated(since, withRows.map((e) => e.p), maps, read.list.next);
    if (countChanges(now) === 0) return { add, out };
    const { drafts: _, ...none } = contentOf("held", []);
    return { add: [...add, { source: "held", n: 0, says: countChanges(now), ...(await writePart(host, none, now, stored.add)) }], out };
  }));
  if (!done) await turn.dropMade(host);
}

/** What some parts say of the rows of others, said of the part those became. */
function translated(since: RowChanges[], inputs: number[], maps: Int32Array[], part: number): RowChanges {
  const own = since.map(({ gone, marked }): RowChanges => {
    const rows = inputs.flatMap((p, i) => [...(gone.get(p) ?? [])].map((r) => maps[i]![r]!).filter((r) => r >= 0));
    const marks = inputs.flatMap((p, i) => (marked.get(p) ?? []).map((m) => ({ ...m, row: maps[i]![m.row]! })).filter((m) => m.row >= 0));
    return { gone: new Map(rows.length > 0 ? [[part, Uint16Array.from(rows).sort()]] : []), marked: new Map(marks.length > 0 ? [[part, marks.sort((a, b) => a.row - b.row)]] : []) };
  });
  return changesOf(own, () => true);
}
