// Asks ThePornDB for the days whose Scenes are counted by the people who have a file of them (`popular.ts`), as a task of Background work:
// the pages of one day a day, about 145 requests of the 28,800 there are turns for.
//
// - **Its turns:** a long queue's, so a Viewer's requests, the hour's sync and changes go before it. It takes turns with the days
//   to import; the walk into the Scene index stands back while others ask (`index-task.ts`), so a day is read in one go, some 7 minutes.
//   While that walk is not over, the days before are read one an hour (`BESIDE_WALK_MS`): the walk keeps most of its time, and the first
//   day's list is there early.
// - **A day the import is still to page through** is left to it (`daysLeftToPage`): it is counted in passing.
// - **Kept after each page,** so a day goes on where it was after a restart. A page or day ThePornDB fails on every time is left out
//   while the others go on, and tried again a day later (`left-out.ts`).
// - **Off while ThePornDB's card is off or its token gone:** the list is not shown then, and is there again with them.

import { sourceAsked } from "../catalogue/source-asked.ts";
import type { Host } from "../host.ts";
import { n } from "../numbers.ts";
import { QUEUE } from "../work/chooser.ts";
import { stopped, wantedAs, type Task, type TaskStep } from "../work/task.ts";
import { PER_PAGE, untilNextTurn, type ThePornDB, type TpdbScene } from "./client.ts";
import { hasEvery, readThePornDBIndex } from "./index-state.ts";
import { indexThePornDBScenes } from "./index-walk.ts";
import { creatorSiteLeftOut } from "./keep.ts";
import { readThePornDBKey, thePornDBFor } from "./key.ts";
import { answersList, dueAgain, leaveOut, leaveOutPage, leftOut, noLongerLeftOut, resting, type LeftOut } from "./left-out.ts";
import { changePopular, countLate, countPage, listPopular, passOver, peopleWith, popularDays, readPopular, type Popular } from "./popular.ts";
import { refused } from "./refusals.ts";
import { scenesAnswered } from "./source.ts";
import { daysLeftToPage } from "./widening.ts";

const DAY_MS = 86_400_000;
/** While the walk into the Scene index is not over: how long after a day the next is begun. */
const BESIDE_WALK_MS = 60 * 60_000;

const restId = (day: string) => `day/${day}`;
/** The day of what was left out: a day's id, or a page's. */
const dayIn = (id: string) => id.split("/")[1]!;

interface ToDo {
  state: Popular;
  /** The list is to be made of what was counted since. */
  toList: boolean;
  /** The days to ask for now, the one under way first, then the newest first. */
  days: string[];
  /** Pages left out a day ago or more. */
  again: LeftOut[];
  left: LeftOut[];
}

async function toDo(host: Host, now: number): Promise<ToDo> {
  const state = await readPopular(host);
  const left = await leftOut(host.kv, "popular");
  const [rests, imported] = [resting(left, now), await daysLeftToPage(host, now)];
  const unread = popularDays(now).filter((d) => !state.days[d] && !imported.has(d) && !rests.has(restId(d)));
  const under = unread.filter((d) => state.reading[d]);
  const waits = under.length === 0 && state.readAt !== undefined && now - state.readAt < BESIDE_WALK_MS && !hasEvery(await readThePornDBIndex(host));
  return { state, toList: state.changed !== state.listed, days: waits ? [] : [...under, ...unread.filter((d) => !state.reading[d])], again: dueAgain(left, now).filter((e) => e.again && dayIn(e.id) >= popularDays(now).at(-1)!), left };
}

const asksThePornDB = async (host: Host): Promise<boolean> => host.kinds !== undefined && (await sourceAsked(host, "theporndb"));

async function wanted(host: Host, now: number): Promise<boolean> {
  if (!(await asksThePornDB(host))) return false;
  const { toList, days, again } = await toDo(host, now);
  return toList || days.length + again.length > 0;
}

/** Puts those of these Scenes that somebody has a file of in the Scene index, but creators': the walk may not have come to them. */
async function intoIndex(host: Host, tpdb: ThePornDB, rows: TpdbScene[], now: number): Promise<void> {
  const scenes = await scenesAnswered(tpdb, rows);
  const theirs = await creatorSiteLeftOut(host, scenes, { choice: "off" });
  const studios = scenes.filter((s, i) => peopleWith(rows[i]!) > 0 && !theirs(s));
  if (studios.length > 0) await indexThePornDBScenes(host, studios, now);
}

async function popularStep(host: Host, now: number): Promise<TaskStep> {
  if (!(await asksThePornDB(host))) return { done: true, progress: "ThePornDB is not asked for Scenes." };
  const { state, toList, days, again: [late], left } = await toDo(host, now);
  if (toList) {
    await listPopular(host, now);
    const over = days.length === 0 && !late;
    return { done: over, progress: "ThePornDB's popular Scenes are listed.", ...(over ? {} : { continueInMs: 0 }) };
  }
  const oldest = popularDays(now).at(-1)!;
  if (left.some((e) => dayIn(e.id) < oldest)) await noLongerLeftOut(host.kv, "popular", (id) => dayIn(id) < oldest);
  const [first] = days;
  if (!late && first === undefined) return { done: true, progress: "ThePornDB's popular Scenes are up to date." };

  const { day, page } = late ? (late.again as { day: string; page: number }) : { day: first!, page: state.reading[first!]?.page ?? 1 };
  const what = `page ${n(page)} of ThePornDB's releases of ${day}`;
  const doing = `Counting who has a file: ${what}`;
  const tpdb = thePornDBFor(host, (await readThePornDBKey(host))!);
  const goOn = async (): Promise<TaskStep> => ({ done: false, progress: `${doing}.`, continueInMs: await untilNextTurn(host.kv) });
  const anyList = () => answersList(tpdb, "/scenes");
  try {
    const got = await tpdb.scenesOn("scenes", day, page);
    await intoIndex(host, tpdb, got.items, now);
    if (late) {
      await countLate(host, day, got.items);
      await noLongerLeftOut(host.kv, "popular", late.id);
    } else {
      await countPage(host, day, page, got, now);
      if (!got.more) await noLongerLeftOut(host.kv, "popular", restId(day));
    }
    return goOn();
  } catch (caught) {
    const later = refused(caught, doing);
    if (later) return later;
    const at = { id: `page/${day}/${page}`, what, again: { day, page } };
    const out = late
      ? await leaveOut(host, "popular", at, caught, now, anyList)
      : await leaveOutPage(host, "popular", { page: at, whole: { id: restId(day), what: `ThePornDB's releases of ${day}` } }, caught, now, () => answersList(tpdb, "/scenes", { date: day, page: page + 1, per_page: PER_PAGE }), anyList);
    if (out === null) throw caught;
    if (typeof out !== "string") return out;
    if (out === "page") await passOver(host, day, page);
    return goOn();
  }
}

export const thePornDBPopularTask: Task = {
  id: "theporndb-popular",
  name: "Popular on ThePornDB",
  does: "Counts who has a file of ThePornDB's Scenes, for the Trending Group",
  periodMs: DAY_MS,
  sources: ["theporndb"],
  wanted: wantedAs(QUEUE, wanted),
  step: (host, now) => popularStep(host, now).catch(stopped("Counting ThePornDB's popular Scenes")),
  runNow: async (host, now) => {
    if (!(await asksThePornDB(host))) return false;
    // The next day before its hour.
    await changePopular(host, ({ readAt, ...had }) => (readAt === undefined ? null : had));
    return wanted(host, now);
  },
};
