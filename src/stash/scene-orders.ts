// All Studios, all Performers and all Tags in order of their number of Scenes, from the Scene index:
// made by Background work, as every value of a field has to be gone through (`IndexView.values`; its times
// are in the spec, "Counts"), and read a page at a time by StashFlow's lists (`directory.ts`,
// `theporndb-directory.ts`). A Viewer's request never makes one.
//
// - **Which rows:** those of the source whose lists answer (`listsFrom`). StashDB's and JAVStash's by what they are asked
//   for them by (a Studio's or Tag's name, a Performer's id): those a listed Scene of that source has. ThePornDB's by id;
//   a Studio or Tag whose id nothing here gave has its name in place of it. One with no Scene listed is left out.
// - **Its number** is what its page lists (`index-counts.ts`): a twin's Scenes and an old
//   name's are added to it, a Scene that has both twice.
// - **No Viewer's own:** a Scene listed only because one Viewer touched it moves nothing here. The number a
//   row shows is that Viewer's, asked as the page is.
// - **When** (`isDue`): the number on a row is counted as it is shown, so only its place can be out of date. Soon after an
//   install; again when the index has grown by half, and when a source's walk ends, or most rows would be missing; when What to
//   import changes, and once a day while the index changes, if somebody used it in the last week; once a week for the
//   names alone (`namesListed`). The order before it stands
//   until then. An order somebody scrolls is not made again, and one made because What to import changed leaves their scroll on the
//   one before (`standingOrder`).
// - **How:** a step goes through what values it has time for, and keeps them as blobs (`NEXT_KEY` says how far it
//   is); the last puts them together. All of one order is of one state of the index. In the job it is a long queue
//   (`work/chooser.ts`): behind the sync and what a Viewer waits for, taking turns with a walk for the minute it needs.

import type { NameKind } from "../catalogue/kind.ts";
import { isThePornDbId, sourceOfId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { readIndexFilling } from "../catalogue/index-filling.ts";
import { everWritten } from "../catalogue/scene-writes.ts";
import { CATALOGUE_SOURCES, type CatalogueSourceName } from "../catalogue/source.ts";
import { indexHasAllOf, listsFrom, sourceAsked } from "../catalogue/source-asked.ts";
import { sceneIndex, type IndexSource, type ListedField } from "../index/scene-index.ts";
import { plain, withoutWebEnding } from "../matching/fold-name.ts";
import { blobText } from "../ascii-json.ts";
import { readJSON } from "../storage.ts";
import { allThePornDBNames, thePornDBNames } from "../theporndb/names.ts";
import { allPerformerTwins } from "../theporndb/performer-pair-store.ts";
import { allStudioTwins } from "../theporndb/stashdb-lists.ts";
import { QUEUE } from "../work/chooser.ts";
import { stopped, wantedAs, type Task, type TaskStep } from "../work/task.ts";
import { blobRef, LIBRARY_KEY } from "./images.ts";
import { indexCounts, type IndexCounts } from "./index-counts.ts";
import { IN_USE_MS, makeOrder, ordersOf, runsOf, standingOrder, type KeptUp, type Numbered, type Runs, type SceneOrder } from "./kept-order.ts";
import { keptNames } from "./known-names.ts";
import { renamedTags } from "./tag-ids.ts";

const KINDS: readonly NameKind[] = ["studio", "tag", "performer"];
const WORDS: Record<NameKind, string> = { studio: "Studios", tag: "Tags", performer: "Performers" };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** An order somebody used this lately is made again each day, and its names, read this lately, once in as long. */
const LATELY_MS = 7 * DAY;
/** The index has grown by so much that the order lacks many rows. */
const GROWN = 1.5;
/** A step begins no other share of the values past this: on the slow cores a job runs on it is 5 s at most, and other tasks and a Viewer's lookup wait for its end. */
const STEP_MS = 2500;
/** Values a blob of a share holds, under 1 MB of them: a fast step has a hundred thousand, and `cache.open` gives 8 MiB at most on the least grant (`internal/plugins/hosted.go`). */
const VALUES_A_BLOB = 20_000;
/** The order being made. */
export const NEXT_KEY = "stash/scene-orders-next";

/** Going through one field's values, of these sources' Scenes. */
interface Pass {
  field: ListedField;
  sources: IndexSource[];
}
interface Making {
  /** Which order, and what was asked of every Scene for it. */
  asked: string;
  mark: string;
  /** As it was begun. */
  kept: KeptUp;
  pass: number;
  from?: number;
  /** The shares so far: which pass each is of, and its blob. */
  shares: [pass: number, ref: string][];
}

const ALL: IndexSource[] = ["stashdb", "theporndb", "held", "javstash"];

/** A name is StashDB's or JAVStash's when their own Scenes have it, so those are gone through apart; an id says so itself. */
function passesOf(kind: NameKind, whose: CatalogueSourceName): Pass[] {
  if (kind === "performer") return [{ field: "performerIds", sources: ALL }];
  const fields: ListedField[] = kind === "studio" ? ["studio", "network"] : ["tags"];
  return fields.flatMap((field) => (whose === "theporndb" ? [{ field, sources: ALL }] : [{ field, sources: [whose] }, { field, sources: ALL.filter((s) => s !== whose) }]));
}
/** Whether a pass is of the Scenes of the source whose rows they are. */
const isOwn = ({ sources }: Pass, whose: CatalogueSourceName): boolean => sources.length === 1 && sources[0] === whose;

type Run = [n: number, keys: string[]];
/**
 * Some values by their number of Scenes, so that the last step has few loops over them. `others`: the ids of another source's
 * Performers, which count for the Performer they are paired with.
 */
interface Share {
  own: Run[];
  others: Run[];
}

/** Whose a value is: a row of the order, another's (`Share.others`), or nobody's. */
const isWhose = (kind: NameKind, whose: CatalogueSourceName) => (value: string): keyof Share | null => {
  if (kind !== "performer" || sourceOfId(value) === whose) return "own";
  // Nobody is paired with a Performer of JAVStash's: theirs are paired with the others'.
  return whose === "javstash" ? null : "others";
};

/** The values of a step, by number, in blobs of Ether's cache; null when it keeps none. */
async function kept(host: Host, whoseIs: ReturnType<typeof isWhose>, { values, counts }: { values: string[]; counts: number[] }): Promise<string[] | null> {
  const refs: string[] = [];
  for (let from = 0; from < values.length; from += VALUES_A_BLOB) {
    const by = { own: new Map<number, string[]>(), others: new Map<number, string[]>() };
    for (let i = from; i < Math.min(values.length, from + VALUES_A_BLOB); i++) {
      const to = whoseIs(values[i]!);
      if (to) add(by[to], counts[i]!, values[i]!);
    }
    const share: Share = { own: [...by.own], others: [...by.others] };
    const ref = await Promise.resolve(host.cache?.put(LIBRARY_KEY, "scene-order-share.json", { body: JSON.stringify(share) })).then(blobRef, () => undefined);
    if (!ref) return null;
    refs.push(ref);
  }
  return refs;
}
function add<K, V>(to: Map<K, V[]>, key: K, value: V): void {
  const have = to.get(key);
  if (have) have.push(value);
  else to.set(key, [value]);
}

/** What the names of a StashDB Studio or Tag are written as on other Scenes, each to StashDB's name. */
async function otherNames(host: Host, kind: "studio" | "tag", names: ReadonlySet<string>): Promise<Map<string, string>> {
  if (kind === "tag") return renamedTags(host);
  // A twin has the Studio's name but for case and punctuation, or a web ending (`studio-pairs.ts`). One with an
  // alias of it cannot be told here: its Scenes are in the number shown, not in the order.
  const ids = await allStudioTwins(host.kv);
  const twins = [...(await thePornDBNames(host, "studio", ids.filter(isThePornDbId))).values(), ...(await keptNames(host, "studio", ids)).values()];
  if (twins.length === 0) return new Map();
  const spelled = new Map<string, string>();
  for (const name of names) {
    const bare = withoutWebEnding(name);
    if (bare !== name) spelled.set(plain(bare), name);
  }
  for (const name of names) spelled.set(plain(name), name);
  return new Map(twins.flatMap((twin) => {
    const name = names.has(twin) ? undefined : spelled.get(plain(twin));
    return name ? [[twin, name] as const] : [];
  }));
}

/** The Performers of an order from its shares, those of one number as they come: an id says nothing to order by. No Scene names one by two of their ids: its source names each once. */
async function performersOf(host: Host, whose: CatalogueSourceName, shares: (() => Promise<Share>)[]): Promise<Runs> {
  const twins = new Map([...(await allPerformerTwins(host.kv))].filter(([, id]) => sourceOfId(id) === whose));
  const paired = new Map([...twins.values()].map((id) => [id, 0]));
  const runs = new Map<number, string[][]>();
  for (const read of shares) {
    const { own, others } = await read();
    const alone = (n: number) => (id: string): boolean => {
      const theirs = twins.get(id) ?? id;
      const had = paired.get(theirs);
      if (had !== undefined) paired.set(theirs, had + n);
      return had === undefined;
    };
    // With no pairing the ids are taken by the run, none looked at.
    for (const [n, ids] of own) add(runs, n, twins.size === 0 ? ids : ids.filter(alone(n)));
    if (twins.size > 0) for (const [n, ids] of others) ids.forEach(alone(n));
  }
  for (const [id, n] of paired) if (n > 0) add(runs, n, [id]);
  return { byNumber: new Map([...runs].map(([n, lists]) => [n, lists.flat()])), ids: true };
}

/** The Studios or Tags of an order from its shares, read one after another. */
async function namedOf(host: Host, kind: "studio" | "tag", whose: CatalogueSourceName, shares: (() => Promise<Share>)[], isTheirs: (share: number) => boolean): Promise<Numbered[]> {
  const numbers = new Map<string, number>();
  const theirs = new Set<string>();
  for (const [at, read] of shares.entries()) {
    for (const [n, names] of (await read()).own) {
      for (const name of names) {
        numbers.set(name, (numbers.get(name) ?? 0) + n);
        if (isTheirs(at)) theirs.add(name);
      }
    }
  }
  if (whose === "theporndb") {
    const ids = new Map([...(await allThePornDBNames(host, kind))].map(([id, name]) => [name, id]));
    return [...numbers].map(([name, n]) => ({ key: ids.get(name) ?? name, name, n }));
  }
  const out = new Map<string, number>();
  const others = whose === "stashdb" ? await otherNames(host, kind, theirs) : new Map<string, string>();
  for (const [written, n] of numbers) {
    const name = others.get(written) ?? written;
    if (theirs.has(written) || theirs.has(name)) out.set(name, (out.get(name) ?? 0) + n);
  }
  return [...out].map(([key, n]) => ({ key, name: key, n }));
}

/** Changed when the index leaves other Scenes out of every list, so that the orders from before are made again: now, those with a Performer under 18 (`catalogue/adults-only.ts`). */
const NOT_LISTED = "under-18";
/**
 * What an order is of, the key of the one as things are now, and what is asked of every Scene for it. The key is without the day from
 * which on Scenes are not listed yet (`rowsAsked`), or each would be another question.
 */
const keysOf = (kind: NameKind, whose: CatalogueSourceName, { ask }: IndexCounts) => {
  const of = `${kind}:${whose}`;
  return { of, key: JSON.stringify([of, ask, NOT_LISTED], (name, value: unknown) => (name === "released" ? "later" : value)), asked: JSON.stringify([of, ask, NOT_LISTED]) };
};
/** The source whose rows are put in order: StashDB while none can be asked. */
const ordersFrom = async (host: Host): Promise<CatalogueSourceName> => (await listsFrom(host)) ?? "stashdb";
/** The counts as they are for no Viewer in particular. */
const forAll = (host: Host) => indexCounts(host, async () => []);

/** Every row of a kind in order of its Scenes, for a page of a list (`first`: its first). Null until Background work has made one. */
export async function sceneOrder(host: Host, kind: NameKind, whose: CatalogueSourceName, first: boolean): Promise<SceneOrder | null> {
  const { of, key } = keysOf(kind, whose, await forAll(host));
  return standingOrder(host, of, key, { first });
}

/**
 * The names of the Studios (networks among them) or Tags with a Scene listed, as last put in order; none until Background work has. For
 * reading a search, so up to a week old: a name that came since is looked up on its source as any the index lacks.
 */
export async function namesListed(host: Host, kind: "studio" | "tag"): Promise<string[]> {
  const whose = await ordersFrom(host);
  const { of, key } = keysOf(kind, whose, await forAll(host));
  const numbers = await (await standingOrder(host, of, key, { names: true }))?.numbers();
  const keys = [...(numbers?.keys() ?? [])];
  if (whose !== "theporndb") return keys;
  const names = await allThePornDBNames(host, kind);
  return keys.map((id) => names.get(id) ?? id);
}

interface Todo {
  kind: NameKind;
  whose: CatalogueSourceName;
  key: string;
  asked: string;
  counts: IndexCounts;
  /** When an order of it was last used. */
  usedAt: number;
  kept: KeptUp;
}

/** Whether a source's Scenes are still being brought in. */
async function isWalking(host: Host): Promise<boolean> {
  for (const source of CATALOGUE_SOURCES) if (!(await indexHasAllOf(host, source)) && (await sourceAsked(host, source))) return true;
  return false;
}

/** Whether an order is to be made, by those there are of its kind. `now`: what it would be made of. */
function isDue({ all, mine }: Awaited<ReturnType<typeof ordersOf>>, { mark, size, walking }: { mark: string; size: number; walking: boolean }, now: number): boolean {
  const last = mine ?? all[0];
  if (!last?.kept) return true;
  const since = (at: number | undefined) => now - (at ?? 0);
  const idle = since(Math.max(...all.map((o) => o.used)));
  if (!mine && idle < LATELY_MS) return true;
  if (idle < IN_USE_MS) return false;
  if (size >= last.kept.size * GROWN || (last.kept.walking && !walking)) return true;
  if (mark === last.mark) return false;
  return (since(last.at) >= DAY && idle < LATELY_MS) || (since(last.at) >= LATELY_MS && since(last.kept.named) < LATELY_MS);
}

/** The first kind whose order is to be made. */
async function next(host: Host, now: number): Promise<Todo | null> {
  // Without what is held it would be made again at once; where no Scene was ever written, nothing is.
  if ((await readIndexFilling(host)).held !== "in" && (await everWritten(host))) return null;
  const counts = await forAll(host);
  const whose = await ordersFrom(host);
  const { mark, size } = counts.view;
  const walking = await isWalking(host);
  for (const kind of KINDS) {
    const { of, key, asked } = keysOf(kind, whose, counts);
    const orders = await ordersOf(host, of, key);
    // Of nothing it would be an empty list; without one, the list is in its source's own order.
    if (!isDue(orders, { mark, size, walking }, now) || (await counts.view.page({ ...counts.ask, offset: 0, limit: 0 })).count === 0) continue;
    const most = (times: (number | undefined)[]) => Math.max(0, ...times.map((at) => at ?? 0));
    const named = most(orders.all.map((o) => o.kept?.named));
    return { kind, whose, key, asked, counts, usedAt: most(orders.all.map((o) => o.used)), kept: { of, size, ...(walking ? { walking } : {}), ...(named ? { named } : {}) } };
  }
  return null;
}

const readMaking = (host: Host) => readJSON<Making>(host.kv, NEXT_KEY, (m) => typeof m?.asked === "string" && Array.isArray(m.shares)).catch(() => null);

async function forget(host: Host, making: Making | null): Promise<void> {
  if (!making) return;
  await host.kv.delete(NEXT_KEY);
  for (const ref of new Set(making.shares.map(([, ref]) => ref))) await Promise.resolve(host.cache?.delete(ref)).catch(() => undefined);
}

const notKept = (kind: NameKind): TaskStep => ({ done: true, failed: true, progress: `The order of the ${WORDS[kind]} could not be kept in Ether's cache; it is tried again later.` });

async function step(host: Host, now: number): Promise<TaskStep> {
  const until = Date.now() + STEP_MS;
  const todo = await next(host, now);
  if (!todo) {
    await forget(host, await readMaking(host));
    return { done: true, progress: "The orders by number of Scenes are current." };
  }
  const { kind, whose, key, asked } = todo;
  const { ask } = todo.counts;
  const passes = passesOf(kind, whose);
  const begun = await readMaking(host);
  // Of the state it was begun on; one asked otherwise since, or whose state is no longer kept, begins again.
  let view = begun?.asked === asked ? await sceneIndex(host).at(begun.mark) : null;
  const goesOn = begun !== null && view?.mark === begun.mark;
  if (!goesOn) {
    await forget(host, begun);
    view = todo.counts.view;
  }
  let making: Making = goesOn ? begun : { asked, mark: view!.mark, kept: todo.kept, pass: 0, shares: [] };
  if (making.pass < passes.length) {
    do {
      const { field, sources } = passes[making.pass]!;
      const { next: from, ...found } = await view!.values(field, { ...ask, sources: Object.fromEntries(sources.map((s) => [s, ask.sources?.[s] ?? []])) }, making.from, until);
      const refs = await kept(host, isWhose(kind, whose), found);
      if (!refs) return notKept(kind);
      const { from: _, ...rest } = making;
      making = { ...rest, ...(from === null ? { pass: making.pass + 1 } : { from }), shares: [...making.shares, ...refs.map((ref): Making["shares"][number] => [making.pass, ref])] };
    } while (making.pass < passes.length && Date.now() < until);
    await host.kv.put(NEXT_KEY, JSON.stringify(making));
    return { done: false, progress: `Counting the Scenes of the ${WORDS[kind]}`, continueInMs: 0 };
  }
  const shares = making.shares.map(([, ref]) => async () => JSON.parse(blobText(await host.cache!.open(ref))) as Share);
  try {
    const runs = kind === "performer" ? await performersOf(host, whose, shares) : runsOf(await namedOf(host, kind, whose, shares, (at) => isOwn(passes[making.shares[at]![0]]!, whose)));
    await makeOrder(host, { key, mark: making.mark, kept: making.kept }, runs, now, todo.usedAt);
  } finally {
    // A share Ether's cache lost fails it: begun again at the next run.
    await forget(host, making);
  }
  if ((await ordersOf(host, making.kept.of, key)).mine?.mark !== making.mark) return notKept(kind);
  const left = await next(host, now);
  const progress = `Put the ${WORDS[kind]} in order of their Scenes`;
  return left ? { done: false, progress, continueInMs: 0 } : { done: true, progress: `${progress}.` };
}

export const sceneOrdersTask: Task = {
  id: "scene-orders",
  name: "Order by Scenes",
  does: "Puts Studios, Performers and Tags in order of their number of Scenes",
  // Each is made far less often: this is how soon its turn comes among the long queues.
  periodMs: HOUR,
  wanted: wantedAs(QUEUE, async (host, now) => (await next(host, now)) !== null),
  step: (host, now) => step(host, now).catch(stopped("Ordering by number of Scenes")),
  runNow: async (host, now) => (await next(host, now)) !== null,
};
