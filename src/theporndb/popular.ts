// How many people have a file of each of ThePornDB's Scenes, and the list made of it for the Trending Group
// (`catalogue/trending.ts`). ThePornDB has no order by what is popular, and rates nothing; but a Scene in its lists names, with each
// fingerprint, who submitted it (`hashes[].users`, measured 2026-12-28), so its people can be counted.
//
// - **A day is read once, `READ_AT` days after it:** 1 to 3 days after their release Scenes have no file yet, and after 7 some have.
//   Read at one age, the days compare. On first use, and after Ether was off, the days before are read late, and so count a little high until they leave.
// - **The list** is of the last `DAYS_KEPT` days read: most people first, then most files, then the newest.
// - **Who reads them:** the days to import page through whole days on a new install (`widening.ts`), and those pages are counted as they
//   pass (`countPage`). The rest, a day each day once an install is some weeks old, is asked for by a task of its own (`popular-task.ts`):
//   by then nothing else reads a day whole. Its new Scenes come by id, by GraphQL, which is not known to say who has a file.
// - **What is listed** is the Scene index's to say, as the list is made: of a day's Scenes it holds no creator's or clip, and none taken off
//   ThePornDB. One Merged into StashDB's, or surely the same (`index/twins.ts`), stands as StashDB's. What to import is asked by whoever lists them.

import { keepTrending } from "../catalogue/trending.ts";
import { thePornDbId } from "../catalogue/scene-id.ts";
import { isoDay } from "../catalogue/upcoming.ts";
import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import type { TpdbScene } from "./client.ts";
import { mergedInto } from "./merged.ts";

export const POPULAR_DAYS_KEY = "theporndb/popular/days";
const DAY_MS = 86_400_000;
/** A day's age in days as it is read. */
const READ_AT = 8;
/** How many days' Scenes the list is of. */
const DAYS_KEPT = 14;
/** Scenes kept of a day: some 50 of its 3,500 have a file by then. */
const A_DAY = 150;

/** A Scene somebody has a file of. */
type Counted = [id: string, people: number, files: number];

export interface Popular {
  v: 1;
  /** The days read to their end. */
  days: Record<string, Counted[]>;
  /** Those under way: the next page, and the Scenes so far. */
  reading: Record<string, { page: number; scenes: Counted[] }>;
  /** When a day was last read to its end (ms). */
  readAt?: number;
  /** How often what is counted changed, and what of that the list has. */
  changed: number;
  listed: number;
}

const popularKept = kvRecords<Popular>((v) => v.v === 1 && isKeyed(v.days) && isKeyed(v.reading), () => ({ v: 1, days: {}, reading: {}, changed: 0, listed: 0 }));
export const readPopular = (host: Host): Promise<Popular> => popularKept.read(host.kv, POPULAR_DAYS_KEY);
export const changePopular = (host: Host, to: (had: Popular) => Popular | null): Promise<void> => popularKept.change(host.kv, POPULAR_DAYS_KEY, to);

/** The days the list is of, the newest first. */
export const popularDays = (now: number): string[] => Array.from({ length: DAYS_KEPT }, (_, i) => isoDay(now - (READ_AT + i) * DAY_MS));

/** How many people have a file of it. */
export const peopleWith = ({ hashes }: TpdbScene): number => new Set((hashes ?? []).flatMap((h) => h.users ?? [])).size;

/** How many files it is known by: each has one fingerprint of a type. */
function filesOf({ hashes }: TpdbScene): number {
  const types = new Map<string, number>();
  for (const { type } of hashes ?? []) types.set(type, (types.get(type) ?? 0) + 1);
  return Math.max(0, ...types.values());
}

const byPeople = (a: Counted, b: Counted): number => b[1] - a[1] || b[2] - a[2];

/** These Scenes counted among those had, a Scene listed twice once. */
function withCounted(had: Counted[], scenes: TpdbScene[]): Counted[] {
  const all = new Map(had.map((c) => [c[0], c]));
  for (const s of scenes) {
    const people = peopleWith(s);
    if (people > 0) all.set(thePornDbId(s.id), [thePornDbId(s.id), people, filesOf(s)]);
  }
  return [...all.values()].sort(byPeople).slice(0, A_DAY);
}

const sinceDay = <T>(days: Record<string, T>, oldest: string): Record<string, T> => Object.fromEntries(Object.entries(days).filter(([d]) => d >= oldest));

/** A page of a day's Scenes, whoever asked for it. Nothing for a day the list is not of or has, a page counted already, and a day whose first page was not. */
export async function countPage(host: Host, day: string, page: number, got: { items: TpdbScene[]; more: boolean }, now: number): Promise<void> {
  const days = popularDays(now);
  if (!days.includes(day)) return;
  await changePopular(host, (had) => {
    const { [day]: at = { page: 1, scenes: [] }, ...reading } = sinceDay(had.reading, days.at(-1)!);
    if (had.days[day] || page < at.page || (page > 1 && !had.reading[day])) return null;
    const scenes = withCounted(at.scenes, got.items);
    const kept = sinceDay(had.days, days.at(-1)!);
    if (got.more) return { ...had, days: kept, reading: { ...reading, [day]: { page: page + 1, scenes } } };
    return { ...had, days: { ...kept, [day]: scenes }, reading, readAt: now, changed: had.changed + 1 };
  });
}

/** The day goes on after this page, which ThePornDB fails on. */
export const passOver = (host: Host, day: string, page: number): Promise<void> =>
  changePopular(host, (had) => ({ ...had, reading: { ...had.reading, [day]: { page: page + 1, scenes: had.reading[day]?.scenes ?? [] } } }));

/** A page passed over before, read now: its Scenes counted among their day's. */
export const countLate = (host: Host, day: string, scenes: TpdbScene[]): Promise<void> =>
  changePopular(host, (had) => {
    const [read, under] = [had.days[day], had.reading[day]];
    if (read) return { ...had, days: { ...had.days, [day]: withCounted(read, scenes) }, changed: had.changed + 1 };
    return under ? { ...had, reading: { ...had.reading, [day]: { ...under, scenes: withCounted(under.scenes, scenes) } } } : null;
  });

/** Makes the list of the days read. */
export async function listPopular(host: Host, now: number): Promise<void> {
  const { days, changed } = await readPopular(host);
  const newest = Object.entries(days).sort(([a], [b]) => b.localeCompare(a));
  const ids = newest.flatMap(([, scenes]) => scenes).sort(byPeople).map(([id]) => id);
  const index = await sceneIndex(host).at();
  const known = await index.known(ids);
  // One only held is a creator's that a Viewer looked up.
  const inIndex = ids.filter((id) => known.get(id)?.source === "theporndb");
  const merged = await mergedInto(host.kv, ids.filter((id) => !known.has(id)));
  const shown = new Set(inIndex);
  await keepTrending(host, "theporndb", ids.flatMap((id) => (shown.has(id) ? id : (merged.get(id) ?? []))), Object.fromEntries(await index.stashDbTwins(inIndex)), now);
  await changePopular(host, (had) => ({ ...had, listed: changed }));
}
