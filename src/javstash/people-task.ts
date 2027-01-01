// The pictures of JAVStash's Performers and Studios fetched ahead by Background work (docs/javstash/spec.md, "Pictures"; `people-pictures.ts`), so that
// a list of those most looked at waits for none: an app's own requests stop at 45 in a minute.
//
// - **Once a day the lists' own table says who they are:** the Viewers' Favourites, then those with most Scenes (`MOST_AHEAD`). One StashDB has too is
//   left out, as StashDB's picture is shown. JAVStash is asked for a hundred of them at once, which picture is whose, and then for each picture.
// - **Each is asked for once** (`ASKED_KEY`), and no picture is fetched here of which there ever was a copy: Ether's cache drops what was opened longest
//   ago, and is not filled in circles. What an app asks for is fetched all the same.
// - **The list somebody looks at goes first:** the rows of the pages after the one opened, of Tags too, which that page did not ask for: those of the same hundred rows,
//   and the next hundred once the last of these is opened, each time in one request. Then the pictures of them all.
// - **The covers of Scenes go before any of it** (`covers-task.ts`).

import { javStashUuidOf, sourceOfId } from "../catalogue/scene-id.ts";
import type { NameKind } from "../catalogue/kind.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import { Listed } from "../directory/find.ts";
import { overTables, readTables, rowsFor } from "../directory/state.ts";
import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { isKeyed } from "../kv-records.ts";
import { count } from "../numbers.ts";
import { cachedImage } from "../stash/images.ts";
import { allFavourites } from "../stash/viewer-state.ts";
import { StashDBError, type StashDB, type StashPerformer, type StashStudio } from "../stashdb/client.ts";
import { sha256Hex } from "../playback/sha256.ts";
import { readJSON } from "../storage.ts";
import { FIRST, QUEUE, type Level } from "../work/chooser.ts";
import { QUEUE_PERIOD_MS, stopped, type Task, type TaskStep } from "../work/task.ts";
import { untilJavStashTurn } from "./client.ts";
import { picturesTask } from "./covers-task.ts";
import { javStashWalked } from "./index-state.ts";
import { arePagesKept, keepPages, pictureOf } from "./kept-lists.ts";
import { javStashFor } from "./key.ts";
import { AlreadyAsked } from "./minute.ts";
import { fetchPortraitAhead, keptPortraits, notePortraits, picturesLacking } from "./people-pictures.ts";
import { javStashRefused } from "./refusals.ts";

type Pictured = "performer" | "studio";
const PICTURED: readonly Pictured[] = ["performer", "studio"];

/** Those with most Scenes whose picture is kept: some 60% of all the Performers on JAVStash's Scenes, and nearly all Studios (docs/javstash/spec.md, "Pictures"). */
export const MOST_AHEAD: Record<Pictured, number> = { performer: 2_000, studio: 500 };
/** Favourites of a kind, before them. */
const MOST_STARRED = 300;
/** They are looked for among so many rows of a list: further down nobody scrolls. */
const LOOKED_THROUGH = 20_000;
/** Some 3,200 pictures of 60 KB, beside the covers' 512 MB, of the 2 GiB Ether's cache gives a library. */
export const PEOPLE_BYTES = 192 * 1024 * 1024;
const AT_ONCE = 100;
const DAY = 86_400_000;

const STATE_KEY = "javstash/people/state";
interface State {
  v: 1;
  /** When they were last all gone through. */
  passedAt: number;
  /** The pictures still to fetch, each with whose it is; `until`: it did not come, and is not tried before then (ms). */
  queue: { id: string; picture: string; until?: number }[];
  /** The KB of those that came since somebody was asked for last, by whose they are. */
  came: Record<string, number>;
  /** The KB of all that came. */
  kb: number;
}
const readState = async (host: Host): Promise<State> => (await readJSON<State>(host.kv, STATE_KEY, (v) => v?.v === 1 && Array.isArray(v.queue))) ?? { v: 1, passedAt: 0, queue: [], came: {}, kb: 0 };
const writeState = async (host: Host, state: State): Promise<void> => void (await host.kv.put(STATE_KEY, JSON.stringify(state)));

/** One that did not come waits this long, and is tried again until it does: an outage loses nobody. Those that never come cost JAVStash four requests a day each. */
const AGAIN_MS = 6 * 3_600_000;
/** One asked for within the last minute, by an app or before the site rested. */
const JUST_ASKED_MS = 2 * 60_000;
const MOST_PUT_OFF = 500;
const isToTry = ({ until = 0 }: State["queue"][number], now: number): boolean => now >= until;

const ASKED_KEY = "javstash/people/asked";
/** Those remembered: more than are wanted at once, so that one who goes out of the first and comes back is not asked for again. */
const MOST_ASKED = 4_000;
/** Everybody asked for, by the end of their id, in the order asked: the KB fetched, 0 without a picture. */
type Asked = Record<string, number>;
const readAsked = async (host: Host): Promise<Asked> => (await readJSON<Asked>(host.kv, ASKED_KEY, isKeyed).catch(() => null)) ?? {};
const endOf = (id: string): string => javStashUuidOf(id).slice(-12).toLowerCase();

interface Person {
  id: string;
  name: string;
}

// ---- The list somebody looks at ----

/** All kinds: a Tag has no picture, but its rows are asked for ahead too. */
const LISTED: readonly NameKind[] = [...PICTURED, "tag"];
const LOOKED_KEY = "javstash/people/looked";
const LOOKED_MS = 10 * 60_000;
/** So long after a page with new pictures was opened those most looked at wait: the minute is for the pages after it. */
const WATCHED_MS = 2 * 60_000;
interface Looked {
  at: number;
  /** The pictures of its rows, from the page's first on. */
  pictures: string[];
  /** The rows of the pages after it, not looked at yet; `drawn`: with JAVStash's picture. */
  next: (Person & { drawn: boolean })[][];
  /** Names the pages after it: gone through when nothing is left of it, whoever of them has no picture. */
  of: string;
}
type LookedLists = Partial<Record<NameKind, Looked>>;
const readLooked = async (host: Host): Promise<LookedLists> => (await readJSON<LookedLists>(host.kv, LOOKED_KEY, isKeyed).catch(() => null)) ?? {};

/** Whose picture was fetched ahead, as an instance read it lately: a page of a list reads this once, not where each copy is. */
const aheadOf = instanceMemory(() => ({ at: 0, asked: {} as Asked }));
const AHEAD_READ_MS = 60_000;

/** Leaves what is after a page that is looked at to Background work, in place of that of its kind before; `page`: its rows with a picture; `next`: those of the pages after it. Nothing is written where nothing is lacking. Never throws. */
export async function noteLooked(host: Host, kind: NameKind, { page, next }: { page: { id: string; picture: string }[]; next: Looked["next"] }): Promise<void> {
  try {
    const ahead = aheadOf(host);
    if (Date.now() - ahead.at >= AHEAD_READ_MS) Object.assign(ahead, { at: Date.now(), asked: await readAsked(host) });
    const isAhead = ({ id }: { id: string }) => (ahead.asked[endOf(id)] ?? 0) > 0;
    const pictures = page.filter((row) => !isAhead(row)).map(({ picture }) => picture);
    // Of the others, up to the first that has no copy.
    while (pictures.length > 0 && (await cachedImage(host, pictures[0]!))) pictures.shift();
    const of = sha256Hex(JSON.stringify(next.map((rows) => rows.map(({ id }) => id)))).slice(0, 16);
    const lists = await readLooked(host);
    const had = lists[kind];
    const isDone = had?.of === of && had.pictures.length + had.next.length === 0 && Date.now() - had.at < LOOKED_MS;
    const after = isDone ? [] : next.flat().some((row) => row.drawn && !isAhead(row)) || !(await arePagesKept(host, kind, next)) ? next : [];
    if (pictures.length + after.length === 0) return;
    await host.kv.put(LOOKED_KEY, JSON.stringify({ ...lists, [kind]: { at: Date.now(), pictures, next: after, of } } satisfies LookedLists));
  } catch {
    // Storage full or busy: the app asks for them itself.
  }
}

/** What is left of the list of a kind, unless another page was opened meanwhile. */
async function leaveOfLooked(host: Host, kind: NameKind, at: number, left: Omit<Looked, "at" | "of">): Promise<void> {
  const lists = await readLooked(host);
  const had = lists[kind];
  if (had?.at === at) await host.kv.put(LOOKED_KEY, JSON.stringify({ ...lists, [kind]: { ...had, ...left } } satisfies LookedLists));
}

const lookedNow = async (host: Host, now: number): Promise<[NameKind, Looked][]> => {
  const lists = await readLooked(host);
  return LISTED.flatMap((kind): [NameKind, Looked][] => {
    const list = lists[kind];
    return list && now - list.at < LOOKED_MS && list.pictures.length + list.next.length > 0 ? [[kind, list]] : [];
  }).sort(([, a], [, b]) => b.at - a.at);
};

/** A step for the lists looked at; null when nothing of them is left. */
async function lookedStep(host: Host, key: string, now: number): Promise<TaskStep | null> {
  const lacking = await picturesLacking(host);
  for (const [kind, { at, pictures: ofPage, next }] of await lookedNow(host, now)) {
    const people = next.flat();
    const { rows, asked } = await keepPages(host, javStashFor(host, key), kind, next);
    const found = kind === "tag" ? [] : await picturesOf(host, kind, people, rows as (StashPerformer | StashStudio | null)[]);
    const drawn = new Set(people.filter((one) => one.drawn).map(({ id }) => id));
    const pictures = [...ofPage, ...found.flatMap(({ id, picture }) => (picture && drawn.has(id) ? [picture] : []))];
    if (asked) {
      await leaveOfLooked(host, kind, at, { pictures, next: [] });
      return { done: false, progress: "Asked for the next pages of a list that is looked at.", continueInMs: await untilJavStashTurn(host.kv) };
    }
    for (let i = 0; i < pictures.length; i++) {
      const picture = pictures[i]!;
      if (lacking.has(picture) || (await cachedImage(host, picture))) continue;
      const answer = await fetchPortraitAhead(host, key, picture);
      if (answer instanceof StashDBError && answer.failure === "paced" && !(answer instanceof AlreadyAsked)) throw answer;
      // One that did not come is the app's to ask for.
      await leaveOfLooked(host, kind, at, { pictures: pictures.slice(i + 1), next: [] });
      if (answer instanceof StashDBError && !(answer instanceof AlreadyAsked)) throw answer;
      return { done: false, progress: "Fetching the pictures of a list that is looked at.", continueInMs: await untilJavStashTurn(host.kv) };
    }
    await leaveOfLooked(host, kind, at, { pictures: [], next: [] });
  }
  return null;
}

// ---- Those most looked at ----

/** Which picture is whose of these, by the rows JAVStash answered for them. */
async function picturesOf(host: Host, kind: Pictured, people: Person[], rows: (StashPerformer | StashStudio | null)[]): Promise<{ id: string; picture?: string }[]> {
  const found = people.flatMap(({ id }, i) => {
    const row = rows[i];
    const picture = row && (row.picture ?? pictureOf(row));
    return row?.id === id ? [{ id, ...(picture ? { picture } : {}) }] : [];
  });
  if (kind === "performer") await notePortraits(host, found);
  return found;
}
/** A hundred at most: one request, as a list makes it. */
const askedOf = async (host: Host, db: StashDB, kind: Pictured, people: Person[]): Promise<{ id: string; picture?: string }[]> =>
  picturesOf(host, kind, people, kind === "performer" ? await db.performersListed(people.map(({ id }) => id)) : await db.studiosNamed(people.map(({ name }) => name)));

/** Those of a kind who are JAVStash's alone, or have no StashDB row: the Favourites, then by number of Scenes. */
async function mostLookedAt(host: Host, kind: Pictured, starred: ReadonlySet<string>): Promise<Person[]> {
  const listed = new Listed(host, kind, await rowsFor(host, kind));
  const people = new Map<string, Person>();
  const add = (row: number) => {
    const id = row === -1 ? "" : listed.idOf(row);
    // The row shown is StashDB's where StashDB has them.
    if (id === "" || sourceOfId(id) !== "javstash" || people.has(id)) return;
    people.set(id, { id, name: listed.ownName(row) });
  };
  for (const id of starred) {
    if (people.size === MOST_STARRED) break;
    add(listed.shownBy(id));
  }
  const found = listed.find("pictures ahead", { sort: "scenes" });
  const most = people.size + MOST_AHEAD[kind];
  for (let from = 0; people.size < most && from < Math.min(found.count, LOOKED_THROUGH); from += AT_ONCE) {
    for (const row of found.rows(from, AT_ONCE)) if (people.size < most) add(row);
  }
  return [...people.values()];
}

/** The next hundred nobody asked for, of the kind that is less far; and everybody wanted. */
async function nextPeople(host: Host, asked: Asked): Promise<{ next: { kind: Pictured; people: Person[] } | null; wanted: ReadonlySet<string> }> {
  const starred = await allFavourites(host.kv);
  const wanted = new Set<string>();
  let next: { kind: Pictured; people: Person[] } | null = null;
  let place = Infinity;
  for (const kind of PICTURED) {
    const people = await mostLookedAt(host, kind, starred[kind]);
    for (const { id } of people) wanted.add(endOf(id));
    const first = people.findIndex(({ id }) => !(endOf(id) in asked));
    if (first === -1 || first >= place) continue;
    place = first;
    next = { kind, people: people.filter(({ id }) => !(endOf(id) in asked)).slice(0, AT_ONCE) };
  }
  return { next, wanted };
}

/** Of too many, those asked for longest ago whom nobody wants now are forgotten. */
function remembered(asked: Asked, wanted: ReadonlySet<string>): Asked {
  let over = Object.keys(asked).length - MOST_ASKED;
  return over <= 0 ? asked : Object.fromEntries(Object.entries(asked).filter(([of]) => wanted.has(of) || over-- <= 0));
}

async function step(host: Host, now: number, kept: number): Promise<TaskStep> {
  const key = await keyWhileAsked(host, "javstash");
  if (key === null) return { done: true, progress: "JAVStash is not asked now." };
  if ((await picturesTask.wanted(host, now)) !== null) return { done: true, progress: "The covers of Scenes are fetched first." };
  const looked = await lookedStep(host, key, now);
  if (looked) return { ...looked, carry: kept };
  if (!(await isDue(host, now))) return { done: true, progress: "Fetched the pictures of the list that was looked at." };
  const watched = Math.max(0, ...Object.values(await readLooked(host)).map(({ at }) => at)) + WATCHED_MS;
  if (now < watched) return { done: false, progress: "Leaving JAVStash's minute to a list that is looked at.", continueInMs: watched - now, carry: kept };

  const state = await readState(host);
  const goesOn = async (fetched: number): Promise<TaskStep> => {
    await writeState(host, state);
    return { done: false, progress: `Fetched ${count(fetched, "picture")} of JAVStash's Performers and Studios.`, continueInMs: await untilJavStashTurn(host.kv), carry: fetched };
  };
  const isFull = state.kb >= PEOPLE_BYTES / 1024;
  const lacking = await picturesLacking(host);
  const nextOne = () => (isFull ? undefined : state.queue.find((one) => isToTry(one, now)));
  const without = (one: State["queue"][number]) => state.queue.filter((other) => other !== one);
  for (let one = nextOne(); one; one = nextOne()) {
    if (lacking.has(one.picture) || (await cachedImage(host, one.picture))) {
      state.queue = without(one);
      continue;
    }
    const answer = await fetchPortraitAhead(host, key, one.picture);
    if (answer instanceof StashDBError) {
      // One that fails each time holds up no other. While the site rests (429), or its turn has not come, it stays first.
      const isAlreadyAsked = answer instanceof AlreadyAsked;
      if (isAlreadyAsked || (answer.failure === "unreachable" && answer.status !== 429)) state.queue = [...without(one), { ...one, until: now + (isAlreadyAsked ? JUST_ASKED_MS : AGAIN_MS) }].slice(-MOST_PUT_OFF);
      if (isAlreadyAsked) return goesOn(kept);
      await writeState(host, state);
      throw answer;
    }
    state.queue = without(one);
    const kb = Math.ceil(answer / 1024);
    state.came[one.id] = kb;
    state.kb += kb;
    return goesOn(kept + Number(kb > 0));
  }

  const came = Object.entries(state.came);
  // Where their copies are, for the cards of Scenes.
  await keptPortraits(host, came.map(([id]) => id));
  const asked: Asked = { ...(await readAsked(host)), ...Object.fromEntries(came.map(([id, kb]) => [endOf(id), kb])) };
  const { next, wanted } = isFull ? { next: null, wanted: new Set<string>() } : await overTables(host, () => nextPeople(host, asked));
  if (!next) {
    if (came.length > 0) await host.kv.put(ASKED_KEY, JSON.stringify(asked));
    await writeState(host, { ...state, passedAt: now, queue: isFull ? [] : state.queue, came: {} });
    const what = kept > 0 ? `Fetched ${count(kept, "picture")}.` : "No picture to fetch.";
    return { done: true, progress: isFull ? `${what} The rest are fetched when they are looked at.` : what };
  }
  const found = await askedOf(host, javStashFor(host, key), next.kind, next.people);
  for (const { id } of next.people) asked[endOf(id)] = 0;
  const all = remembered(asked, wanted);
  state.queue = [...state.queue, ...found.flatMap(({ id, picture }) => (picture ? [{ id, picture }] : []))];
  state.came = {};
  state.kb = Object.values(all).reduce((sum, kb) => sum + kb, 0);
  // Its queue first: stopped between the two, they are asked for once more.
  const goes = await goesOn(kept);
  await host.kv.put(ASKED_KEY, JSON.stringify(all));
  return goes;
}

/** Whether those most looked at are to be gone through, or one that did not come is to be tried again: once a day, from when JAVStash's Scenes are in the index and counted. */
async function isDue(host: Host, now: number): Promise<boolean> {
  const { passedAt, queue } = await readState(host);
  if (now - passedAt < DAY && !queue.some((one) => isToTry(one, now))) return false;
  return (await javStashWalked(host)) && (await Promise.all(PICTURED.map((kind) => readTables(host, kind)))).every((tables) => tables.now?.counted !== undefined);
}

async function wanted(host: Host, now: number): Promise<Level | null> {
  if ((await keyWhileAsked(host, "javstash")) === null) return null;
  const level = (await lookedNow(host, now)).length > 0 ? FIRST : (await isDue(host, now)) ? QUEUE : null;
  if (level === null) return null;
  return (await picturesTask.wanted(host, now)) === null ? level : null;
}

export const peoplePicturesTask: Task = {
  id: "javstash-people",
  name: "Pictures of JAVStash's Performers and Studios",
  does: "Fetches ahead the pictures of those most looked at",
  periodMs: QUEUE_PERIOD_MS,
  forViewers: true,
  sources: ["javstash"],
  wanted,
  async nextDueAt(host) {
    const { passedAt, queue } = await readState(host);
    return passedAt === 0 ? null : Math.min(passedAt + DAY, ...queue.map(({ until = 0 }) => until));
  },
  step: (host, now, carried) =>
    step(host, now, (carried as number | undefined) ?? 0)
      .catch((caught: unknown) => {
        const refused = javStashRefused(caught, "Fetching the pictures of Performers and Studios");
        if (!refused) throw caught;
        return { ...refused, carry: carried };
      })
      .catch(stopped("Fetching the pictures of Performers and Studios")),
  async runNow(host, now) {
    const state = await readState(host);
    await writeState(host, { ...state, passedAt: 0, queue: state.queue.map(({ id, picture }) => ({ id, picture })) });
    return (await wanted(host, now)) !== null;
  },
};
