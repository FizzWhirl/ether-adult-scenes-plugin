// All Studios, all Performers and all Tags in order of their number of Scenes, from the Scene index:
// made and kept current by Background work, as going through every value takes up to a minute
// (`IndexView.values`), and read a page at a time by StashFlow's lists (`directory.ts`,
// `theporndb-directory.ts`). A Viewer's request never makes one.
//
// - **Which rows:** with a StashDB key StashDB's, by what it is asked for them by (a Studio's or Tag's
//   name, a Performer's id): those a listed Scene of StashDB's has. With ThePornDB alone its own, by id;
//   a Studio or Tag whose id nothing here gave has its name in place of it. One with no Scene listed is left out.
// - **Its number** is what its page lists (`index-counts.ts`): a ThePornDB twin's Scenes and an old
//   name's are added to it, a Scene that has both twice.
// - **No Viewer's own:** a Scene listed only because one Viewer touched it moves nothing here. The number a
//   row shows is that Viewer's, asked as the page is.
// - **When:** once what Ether holds is in the index, and again when What to import changes or a day begins; while
//   someone uses one or StashDB's walk goes on, each hour the index has changed. Until then the order before it stands.
// - **How:** a step takes one share of the values, and keeps it as a blob (`NEXT_KEY` says how far it
//   is); the last puts them together. All of one order is of one state of the index.

import type { NameKind } from "../catalogue/kind.ts";
import { isThePornDbId, sourceOfId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { readIndexFilling } from "../catalogue/index-filling.ts";
import { stashDbToAsk } from "../catalogue/source-asked.ts";
import type { IndexSource, ListedField } from "../index/scene-index.ts";
import { plain, withoutWebEnding } from "../matching/fold-name.ts";
import { asciiJson, asciiOf } from "../ascii-json.ts";
import { toBytes } from "../sources/bytes.ts";
import { readJSON } from "../storage.ts";
import { allThePornDBNames, thePornDBNames } from "../theporndb/names.ts";
import { allPerformerTwins } from "../theporndb/performer-pair-store.ts";
import { allStudioTwins } from "../theporndb/stashdb-lists.ts";
import { UPKEEP } from "../work/chooser.ts";
import { stopped, wantedAs, type Task, type TaskStep } from "../work/task.ts";
import { blobRef, LIBRARY_KEY } from "./images.ts";
import { indexCounts, type IndexCounts } from "./index-counts.ts";
import { IN_USE_MS, makeOrder, ordersOf, standingOrder, type Numbered, type SceneOrder } from "./kept-order.ts";
import { renamedTags } from "./tag-ids.ts";
import { thePornDBAnswersDirectory } from "./theporndb-directory.ts";

const KINDS: readonly NameKind[] = ["studio", "tag", "performer"];
const WORDS: Record<NameKind, string> = { studio: "Studios", tag: "Tags", performer: "Performers" };
const HOUR = 3_600_000;
/** An order someone used this lately is made again each hour. */
const USED_LATELY_MS = 7 * 24 * HOUR;
/** The order being made. */
export const NEXT_KEY = "stash/scene-orders-next";

/** Going through one field's values, of these sources' Scenes. */
interface Pass {
  field: ListedField;
  sources: IndexSource[];
}
interface Making {
  key: string;
  mark: string;
  pass: number;
  from?: number;
  /** The shares so far: which pass each is of, and its blob. */
  shares: [pass: number, ref: string][];
}

const STASHDB: IndexSource[] = ["stashdb"];
const OTHERS: IndexSource[] = ["theporndb", "held"];

/** With a StashDB key, a name is StashDB's when its own Scenes have it, so those are gone through apart; an id says so itself. */
function passesOf(kind: NameKind, thePornDB: boolean): Pass[] {
  if (kind === "performer") return [{ field: "performerIds", sources: [...STASHDB, ...OTHERS] }];
  const fields: ListedField[] = kind === "studio" ? ["studio", "network"] : ["tags"];
  return fields.flatMap((field) => (thePornDB ? [{ field, sources: [...STASHDB, ...OTHERS] }] : [{ field, sources: STASHDB }, { field, sources: OTHERS }]));
}

type Share = { values: string[]; counts: number[] };

/** The next share of the values, and where the one after it begins: the one place that goes through them. */
async function shareOf({ view, ask }: IndexCounts, { field, sources }: Pass, from: number | undefined): Promise<Share & { next: number | null }> {
  return view.values(field, { ...ask, sources: Object.fromEntries(sources.map((s) => [s, ask.sources?.[s] ?? []])) }, from);
}

/** What the names of a StashDB Studio or Tag are written as on other Scenes, each to StashDB's name. */
async function otherNames(host: Host, kind: "studio" | "tag", names: ReadonlySet<string>): Promise<Map<string, string>> {
  if (kind === "tag") return renamedTags(host);
  // A twin has the Studio's name but for case and punctuation, or a web ending (`studio-pairs.ts`). One with an
  // alias of it cannot be told here: its Scenes are in the number shown, not in the order.
  const spelled = new Map<string, string>();
  for (const name of names) spelled.set(plain(withoutWebEnding(name)), name);
  for (const name of names) spelled.set(plain(name), name);
  const twins = (await thePornDBNames(host, "studio", await allStudioTwins(host.kv))).values();
  return new Map([...twins].flatMap((twin) => {
    const name = names.has(twin) ? undefined : spelled.get(plain(twin));
    return name ? [[twin, name] as const] : [];
  }));
}

/** The rows of an order from its shares, read one after another. */
async function rowsOf(host: Host, kind: NameKind, thePornDB: boolean, shares: (() => Promise<Share>)[], isStashDb: (share: number) => boolean): Promise<Numbered[]> {
  if (kind === "performer") {
    if (thePornDB) return (await Promise.all(shares.map((read) => read()))).flatMap(({ values, counts }) => values.flatMap((key, i) => (isThePornDbId(key) ? [{ key, n: counts[i]! }] : [])));
    // No Scene names a Performer by two of their ids: its source names each once.
    const twins = await allPerformerTwins(host.kv);
    const paired = new Map([...twins.values()].map((id) => [id, 0]));
    const rows: Numbered[] = [];
    for (const read of shares) {
      const { values, counts } = await read();
      values.forEach((id, i) => {
        const theirs = twins.get(id) ?? id;
        if (paired.has(theirs)) paired.set(theirs, paired.get(theirs)! + counts[i]!);
        else if (sourceOfId(theirs) === "stashdb") rows.push({ key: theirs, n: counts[i]! });
      });
    }
    for (const [key, n] of paired) if (n > 0) rows.push({ key, n });
    return rows;
  }
  const numbers = new Map<string, number>();
  const stashDbs = new Set<string>();
  for (const [at, read] of shares.entries()) {
    const { values, counts } = await read();
    values.forEach((name, i) => {
      numbers.set(name, (numbers.get(name) ?? 0) + counts[i]!);
      if (isStashDb(at)) stashDbs.add(name);
    });
  }
  if (thePornDB) {
    const ids = new Map([...(await allThePornDBNames(host, kind))].map(([id, name]) => [name, id]));
    return [...numbers].map(([name, n]) => ({ key: ids.get(name) ?? name, name, n }));
  }
  const out = new Map<string, number>();
  const others = await otherNames(host, kind, stashDbs);
  for (const [written, n] of numbers) {
    const name = others.get(written) ?? written;
    if (stashDbs.has(written) || stashDbs.has(name)) out.set(name, (out.get(name) ?? 0) + n);
  }
  return [...out].map(([key, n]) => ({ key, name: key, n }));
}

/** What an order is of, and the key of the one as things are now. */
const keysOf = (kind: NameKind, thePornDB: boolean, counts: IndexCounts) => {
  const of = `${kind}:${thePornDB ? "theporndb" : "stashdb"}`;
  return { of, key: JSON.stringify([of, counts.ask]) };
};
/** The counts as they are for no Viewer in particular. */
const forAll = (host: Host, mark?: string) => indexCounts(host, async () => [], undefined, mark);

/** Every row of a kind in order of its Scenes, for a page of a list (`first`: its first). Null until Background work has made one. */
export async function sceneOrder(host: Host, kind: NameKind, thePornDB: boolean, first: boolean): Promise<SceneOrder | null> {
  const counts = await forAll(host);
  const { of, key } = keysOf(kind, thePornDB, counts);
  return standingOrder(host, of, key, first);
}

/** The names of the Studios (networks among them) or Tags with a Scene listed, as last put in order; none until Background work has. */
export async function namesListed(host: Host, kind: "studio" | "tag"): Promise<string[]> {
  const thePornDB = await thePornDBAnswersDirectory(host);
  const numbers = await (await sceneOrder(host, kind, thePornDB, false))?.numbers();
  const keys = [...(numbers?.keys() ?? [])];
  if (!thePornDB) return keys;
  const names = await allThePornDBNames(host, kind);
  return keys.map((id) => names.get(id) ?? id);
}

interface Todo {
  kind: NameKind;
  thePornDB: boolean;
  of: string;
  key: string;
  counts: IndexCounts;
  /** When an order of it was last used. */
  usedAt: number;
}

/** The first kind whose order is to be made. */
async function next(host: Host, now: number): Promise<Todo | null> {
  // Without what is held it would be made again at once.
  if ((await readIndexFilling(host)).held !== "in") return null;
  const counts = await forAll(host);
  const thePornDB = await thePornDBAnswersDirectory(host);
  const walking = await stashDbToAsk(host);
  for (const kind of KINDS) {
    const { of, key } = keysOf(kind, thePornDB, counts);
    const { all, mine } = await ordersOf(host, of, key);
    const usedAt = Math.max(0, ...all.map((o) => o.used));
    const idle = now - usedAt;
    const due = !mine || (mine.mark !== counts.view.mark && now - mine.at >= HOUR && idle >= IN_USE_MS && (walking || idle < USED_LATELY_MS));
    // Of nothing it would be an empty list; without one, the list is in its source's own order.
    if (due && (await counts.view.page({ ...counts.ask, offset: 0, limit: 1 })).count > 0) return { kind, thePornDB, of, key, counts, usedAt };
  }
  return null;
}

const readMaking = (host: Host) => readJSON<Making>(host.kv, NEXT_KEY, (m) => typeof m?.key === "string" && Array.isArray(m.shares)).catch(() => null);

async function forget(host: Host, making: Making | null): Promise<void> {
  if (!making) return;
  await host.kv.delete(NEXT_KEY);
  for (const ref of new Set(making.shares.map(([, ref]) => ref))) await Promise.resolve(host.cache?.delete(ref)).catch(() => undefined);
}

async function step(host: Host, now: number): Promise<TaskStep> {
  const todo = await next(host, now);
  if (!todo) {
    await forget(host, await readMaking(host));
    return { done: true, progress: "The orders by number of Scenes are current." };
  }
  const { kind, thePornDB, key, of } = todo;
  const passes = passesOf(kind, thePornDB);
  const begun = await readMaking(host);
  // Of the state it was begun on; one asked otherwise since, or whose state is no longer kept, begins again.
  const counts = begun?.key === key ? await forAll(host, begun.mark) : null;
  const goesOn = begun !== null && counts?.view.mark === begun.mark;
  if (!goesOn) await forget(host, begun);
  const from = goesOn ? counts! : todo.counts;
  const making: Making = goesOn ? begun : { key, mark: from.view.mark, pass: 0, shares: [] };
  const pass = passes[making.pass];
  if (pass) {
    const share = await shareOf(from, pass, making.from);
    const ref = await Promise.resolve(host.cache?.put(LIBRARY_KEY, "scene-order-share.json", { body: asciiJson({ values: share.values, counts: share.counts }) })).then(blobRef, () => undefined);
    if (!ref) return { done: true, failed: true, progress: `The order of the ${WORDS[kind]} could not be kept in Ether's cache; it is tried again later.` };
    const { from: _, ...rest } = making;
    await host.kv.put(NEXT_KEY, JSON.stringify({ ...rest, ...(share.next === null ? { pass: making.pass + 1 } : { from: share.next }), shares: [...making.shares, [making.pass, ref]] } satisfies Making));
    return { done: false, progress: `Counting the Scenes of the ${WORDS[kind]}`, continueInMs: 0 };
  }
  const shares = making.shares.map(([, ref]) => async () => JSON.parse(asciiOf(toBytes(await host.cache!.open(ref)))) as Share);
  try {
    const rows = await rowsOf(host, kind, thePornDB, shares, (at) => passes[making.shares[at]![0]]!.sources === STASHDB);
    await makeOrder(host, { key, of, mark: making.mark }, rows, now, todo.usedAt);
  } finally {
    // A share Ether's cache lost fails it: begun again at the next run.
    await forget(host, making);
  }
  const left = await next(host, now);
  if (left?.kind === kind) return { done: true, failed: true, progress: `The order of the ${WORDS[kind]} could not be kept in Ether's cache; it is tried again later.` };
  const progress = `Put the ${WORDS[kind]} in order of their Scenes`;
  return left ? { done: false, progress, continueInMs: 0 } : { done: true, progress: `${progress}.` };
}

export const sceneOrdersTask: Task = {
  id: "scene-orders",
  name: "Order by Scenes",
  does: "Puts Studios, Performers and Tags in order of their number of Scenes",
  periodMs: HOUR,
  wanted: wantedAs(UPKEEP, async (host, now) => (await next(host, now)) !== null),
  step: (host, now) => step(host, now).catch(stopped("Ordering by number of Scenes")),
  runNow: async (host, now) => (await next(host, now)) !== null,
};
