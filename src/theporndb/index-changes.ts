// What ThePornDB changes, the one reader of its list of changed Scenes (docs/scene-index/spec.md, "Filling
// it"): new Scenes, edits, deletions. Each hour `/changes/scenes` lists the ids, 100 a page, and GraphQL gives
// those 100 Scenes whole in one request (measured 2026-12-26: about 5,000 a day, so some two or three pages an hour and
// as many Scene requests). From that one answer they go into the Scene index, and those held in Ether or of the days to
// import are kept there (`changed-scenes.ts`).
//
// - **From the moment the days to import or the walk began on** (`begin`), and from each run's start for the
//   next, a little before (`OVERLAP_MS`): what changes while a run reads the list is read again.
// - **A Scene's Studio** has a name here and never a parent, so what it is under is read from the directory
//   made of the list of sites (`index-studios.ts`); nothing is read before that is. A site not in it is asked for by itself, and
//   its Scenes fetched after; one under nobody has its first page read too, which says whether it is a single creator's own.
// - **A Scene with a Performer whose birth date GraphQL has not** is asked of REST by itself before it goes in, as the site's own
//   record of them may show that they were under 18 in it (`scenes-by-id.ts`, ADR-0013): a request each (`births`). Not one that is
//   listed already with the same day and Performers, as REST was asked then (`readBefore`); a creator's only when it would be written to Ether.
// - **A creator's Scene** is dropped, and one of a site that became a creator's: by the directory, and by
//   `namedAfterItsPerformer`. One held is kept again as any other.
// - **A request that fails** is asked again for half as many Scenes, down to one, which is left out and tried
//   again a day later (`graph-asked.ts`); so is a page of the walk left out before.
// - **A gap** ThePornDB no longer lists (it goes back two weeks, and lists 10,000 changes at most) is
//   caught up by the walk (`ThePornDBIndex.owed`): its sites and rounds again, each list only until its
//   Scenes were released before the gap. An older Scene edited or deleted in the gap stays as it was. The Scenes held of the days
//   to import are fetched again (`chooseAgain`), and the days that ended in the gap are paged through (`widening.ts`).

import { leftOutByAge } from "../catalogue/adults-only.ts";
import { indexDropped } from "../catalogue/index-writes.ts";
import { releasedAt } from "../catalogue/item.ts";
import { leaveByAge } from "../catalogue/leave-by-age.ts";
import { thePornDbId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import { isoDay } from "../catalogue/upcoming.ts";
import type { Host } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import type { StashScene } from "../stashdb/client.ts";
import { creatorsWritten, keepChanged } from "./changed-scenes.ts";
import { CHANGES_PER_PAGE, type ThePornDB } from "./client.ts";
import { askScenes, type GraphAsked } from "./graph-asked.ts";
import { directoryRead, type ChangesRun, type ThePornDBIndex } from "./index-state.ts";
import { learnSite, siteDirectory, type SiteKnown, type Walked } from "./index-studios.ts";
import { indexThePornDBScenes, noteIfCreatorsOwn, pageAgain } from "./index-walk.ts";
import { answersAnother, besides, dueAgain, leaveOut, leftOut, noLongerLeftOut, type LeftOut } from "./left-out.ts";
import { leavesAgeOpen, sceneFromGraph, type ScenesById } from "./scenes-by-id.ts";
import { namedAfterItsPerformer } from "./single-creator.ts";
import { thePornDBSceneIn } from "./source.ts";
import type { TaskStep } from "../work/task.ts";
import { chooseAgain } from "./widening.ts";

const DAY_MS = 86_400_000;
export const CHANGES_EVERY_MS = 60 * 60_000;
const OVERLAP_MS = 10 * 60_000;
/** How far back ThePornDB is asked: it refuses more than two weeks. */
const FURTHEST_MS = 13 * DAY_MS;
/** After a gap, Scenes released up to this long before it are walked too: many are added some days after their date. */
const RELEASED_BEFORE_MS = 14 * DAY_MS;

const earlier = (a: string | undefined, b: string): string => (a !== undefined && a < b ? a : b);

/** What is still to be asked before some Scenes can go in: their sites and then the Scenes again; and REST for those of `births`. */
interface Unknown {
  sites: string[];
  ids: string[];
  births: string[];
}

const UNDER_NOBODY: SiteKnown = { creators: false, above: null };

/** Puts these in the index, but those that left ThePornDB or are a creator's, which leave it, and keeps in Ether what is Ether's of them. Answers those whose site the directory has not. */
async function bringIn(host: Host, { found, gone }: ScenesById, now: number): Promise<Unknown> {
  const directory = siteDirectory(host);
  const [studios, creators]: [StashScene[], StashScene[]] = [[], []];
  const unknown: Unknown = { sites: [], ids: [], births: [] };
  for (const s of found) {
    const site = s.studio ? await directory(s.studio) : UNDER_NOBODY;
    if (site === undefined) {
      unknown.ids.push(s.id);
      if (!unknown.sites.includes(s.studio!.id)) unknown.sites.push(s.studio!.id);
      continue;
    }
    const scene = sceneFromGraph(s, site.above);
    (site.creators || namedAfterItsPerformer(scene) ? creators : studios).push(scene);
  }
  const open = creators.filter(leavesAgeOpen);
  const said = await (await sceneIndex(host).at()).leftOutByAge(open.map((s) => s.id));
  const written = await creatorsWritten(host, open, now);
  const asked = [...studios.filter(leavesAgeOpen), ...open.filter((s) => written.has(s.id) || said.get(s.id)?.own)];
  const before = await readBefore(host, asked);
  const toAsk = new Set(asked.filter((s) => !before.has(s.id)));
  unknown.births = [...toAsk].map((s) => thePornDBUuidOf(s.id));
  await indexDropped(host, "theporndb", gone.map(thePornDbId));
  await putChanged(host, { studios: studios.filter((s) => !toAsk.has(s)), creators: creators.filter((s) => !toAsk.has(s)) }, now);
  return unknown;
}

/** Those of these Scenes that the index has, listed or hidden behind their twin, with the day and the undated Performers they have now: REST said then that none was under 18. */
async function readBefore(host: Host, scenes: StashScene[]): Promise<Set<string>> {
  const view = await sceneIndex(host).at();
  const out = new Set<string>();
  for (const s of scenes) {
    const undated = s.performers.flatMap(({ performer: p }) => (p.birth_date ? [] : [p.id]));
    const { count } = await view.page({ query: { facets: { stashId: [s.id], released: [String(releasedAt(s.release_date))] }, allFacets: { performerIds: undated } }, everyRow: true, offset: 0, limit: 1 });
    if (count > 0) out.add(s.id);
  }
  return out;
}

async function putChanged(host: Host, { studios, creators }: { studios: StashScene[]; creators: StashScene[] }, now: number, options?: { whole: boolean }): Promise<void> {
  // One left out for a Performer's age has a row, as it keeps the same title of another source out.
  await leaveByAge(host, creators);
  await indexDropped(host, "theporndb", creators.filter((s) => !leftOutByAge(s)).map((s) => s.id));
  await indexThePornDBScenes(host, studios, now);
  // Of those left out for a Performer's age none is written: a creator's held one leaves by the keep.
  await keepChanged(host, [...studios, ...creators], now, options);
}

/** Brings in one Scene by REST, whose Performers' birthdays GraphQL does not have; answers the step while ThePornDB fails on it. */
async function bringInByRest(host: Host, tpdb: ThePornDB, uuid: string, now: number): Promise<TaskStep | null> {
  let scene: StashScene | null;
  try {
    scene = await thePornDBSceneIn(tpdb, "scenes", uuid);
  } catch (caught) {
    // Until ThePornDB answers it is not brought in: `triedAgain` begins with GraphQL once more.
    const left = await leaveOut(host, "index", { id: `scene/${uuid}`, what: `the Scene ${uuid}`, again: { scene: uuid } }, caught, now, () => answersAnother(tpdb, "scenes", uuid, now));
    if (left === null) throw caught;
    return left === "out" ? null : left;
  }
  if (!scene) {
    await indexDropped(host, "theporndb", [thePornDbId(uuid)]);
    return null;
  }
  const site = scene.studio ? await siteDirectory(host)(scene.studio) : UNDER_NOBODY;
  const isCreators = site?.creators === true || namedAfterItsPerformer(scene);
  await putChanged(host, { studios: isCreators ? [] : [scene], creators: isCreators ? [scene] : [] }, now, { whole: true });
  return null;
}

export const changesDue = (state: ThePornDBIndex, now: number): boolean =>
  // Not before the sites are known: every creator's changed Scene would be let in.
  state.changedFrom !== undefined && directoryRead(state) && (state.changes !== undefined || state.asked === true || now - state.changedFrom >= CHANGES_EVERY_MS);

/** The state with a run of changes begun. */
function begun(state: ThePornDBIndex, now: number): ThePornDBIndex & { changes: ChangesRun } {
  const since = state.changedFrom! - OVERLAP_MS;
  const from = Math.max(since, now - FURTHEST_MS);
  const { asked: _, ...rest } = state;
  const changes: ChangesRun = { startedAt: now, from: new Date(from).toISOString(), page: 1, ids: [], size: CHANGES_PER_PAGE, sites: [], failed: [] };
  return { ...rest, changes, ...(from > since ? missed(state, changes, since) : {}) };
}

/** Changes since then were missed: the walk is owed what was released from a while before, and the index no longer has every Scene from a day on. */
const missed = (state: ThePornDBIndex, run: ChangesRun, since: number) => ({ owed: earlier(state.owed, isoDay(since - RELEASED_BEFORE_MS)), from: undefined, changes: { ...run, gap: true as const } });

/** One request of the changes. */
export async function changesStep(host: Host, tpdb: ThePornDB, given: ThePornDBIndex, now: number): Promise<Walked> {
  const state = given.changes ? { ...given, changes: given.changes } : begun(given, now);
  const run = state.changes;
  const keep = (changes: ChangesRun): Walked => ({ state: { ...state, changes } });

  const due = dueAgain(await leftOut(host.kv, "index"), now).find((e) => e.again);
  if (due) return triedAgain(host, tpdb, state, due, now);

  if (run.alone !== undefined) {
    await noteIfCreatorsOwn(host, tpdb, run.alone);
    const { alone: _, ...rest } = run;
    return keep(rest);
  }
  const site = run.sites[0];
  if (site !== undefined) {
    const learnt = await learnSite(host, tpdb, site, state.platforms, now);
    if (learnt !== null && typeof learnt !== "number") return { step: learnt };
    return keep({ ...run, sites: run.sites.slice(1), ...(learnt === null ? {} : { alone: learnt }) });
  }
  const [birth, ...births] = run.births ?? [];
  if (birth !== undefined) {
    const step = await bringInByRest(host, tpdb, birth, now);
    return step ? { step } : keep({ ...run, births });
  }
  if (run.ids.length === 0 && run.page !== null) {
    let got: Awaited<ReturnType<ThePornDB["changes"]>>;
    try {
      got = await tpdb.changes("scenes", run.from, run.page);
    } catch (caught) {
      const page = run.page;
      const id = `changes/${run.from}/${page}`;
      const left = await leaveOut(host, "index", { id, what: `page ${page} of the changed Scenes` }, caught, now, async () => Array.isArray((await tpdb.getNow<{ data?: unknown }>("/changes/scenes", { from: run.from, page: page + 1 }))?.data));
      if (left === null) throw caught;
      if (left !== "out") return { step: left };
      // What it lists is caught up as a gap is.
      await noLongerLeftOut(host.kv, "index", id);
      return { state: { ...state, ...missed(state, { ...run, page: page + 1 }, Date.parse(run.from)) } };
    }
    const read: ChangesRun = { ...run, ids: got.ids, page: got.more ? run.page + 1 : null };
    return got.capped ? { state: { ...state, ...missed(state, read, Date.parse(run.from)) } } : keep(read);
  }
  if (run.ids.length === 0 && run.failed.length > 0) return keep({ ...run, ids: run.failed, failed: [], size: 1 });
  if (run.ids.length === 0) {
    if (run.gap) await chooseAgain(host);
    const { changes: _, ...rest } = state;
    return { state: { ...rest, changedFrom: run.startedAt } };
  }

  const asked = run.ids.slice(0, run.size);
  const rest = run.ids.slice(asked.length);
  const got = await askScenes(host, tpdb, asked, now);
  if (got === "out") return keep({ ...run, ids: rest });
  if ("step" in got) return got;
  if ("most" in got) return keep({ ...run, size: got.most });
  const unknown = await bringIn(host, got, now);
  return keep({ ...run, ids: [...unknown.ids, ...rest], sites: unknown.sites, births: unknown.births, failed: [...run.failed, ...got.failed], size: Math.min(CHANGES_PER_PAGE, run.size * 2) });
}

/** What was left out a day ago or longer, asked for once more. */
async function triedAgain(host: Host, tpdb: ThePornDB, state: ThePornDBIndex & { changes: ChangesRun }, { id, what, again }: LeftOut, now: number): Promise<Walked> {
  const { scene, list, page } = again as { scene?: string; list?: string; page?: number };
  if (scene !== undefined) {
    const got: GraphAsked = await askScenes(host, tpdb, [scene], now);
    if (got === "out" || "most" in got) return { state };
    if ("step" in got) return got;
    const unknown = await bringIn(host, got, now);
    await noLongerLeftOut(host.kv, "index", id);
    return { state: { ...state, changes: { ...state.changes, ids: [...unknown.ids, ...state.changes.ids], sites: [...state.changes.sites, ...unknown.sites], births: [...(state.changes.births ?? []), ...unknown.births] } } };
  }
  try {
    await pageAgain(host, tpdb, { list: list!, page: page! }, now);
  } catch (caught) {
    const left = await leaveOut(host, "index", { id, what, again: again! }, caught, now, async () => Array.isArray((await besides(tpdb).get<{ data?: unknown }>("/scenes", { page: 1 }))?.data));
    if (left === null) throw caught;
    return left === "out" ? { state } : { step: left };
  }
  await noLongerLeftOut(host.kv, "index", id);
  return { state };
}
