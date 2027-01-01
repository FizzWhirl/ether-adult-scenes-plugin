// Background work: one job runs the plugin's background tasks, so the plugin holds one of Ether's
// two job places and never meets its refusal (background-work spec; docs/research/job-scheduling.md).
//
// - **One schedule** (`WORK_SCHEDULE`, every 15 minutes) answers the job while any task is wanted.
//   Ether hands back the running job when it already runs (`startResolverJob`,
//   `internal/plugins/action_jobs.go:479-481`, v0.3.29), so answering it is never a second copy.
// - **Each call steps one task**, the one `chooseNext` picks (`chooser.ts`), and answers the wait
//   until the next pick: a task's own wait (60 s between Favourites searches) is time the others use.
// - **It makes way for an app in use** (`viewer-asking.ts`): a step waits, but one for a Viewer (`forViewers`), and that too while a Play is waited for (`longestStretch`).
// - **Wants are read** on a run's first call (no `continuation` yet: Ether sends one only after an
//   answer carried it, `runActionJobWithHook`), then at most once a minute, and when a task's step
//   answers done (what its want reads has just changed). A want may queue work, so not every call.
//   A task whose step has not answered done stays wanted until it does: its run ends with its line.
// - **The job's state** (`WORK_STATE_KEY`: each task's want, `wantedSince`, `lastRanAt`,
//   `notBefore`, its last step, the Owner's Run now, whether its run is under way, the task in hand) is one KV record written each call, so it
//   outlives a dropped run. Run now does not write it: a press lands while a call is stepping a
//   task, and that call's write would lose it. A press goes to the task's own key
//   (`runNowKey`), which only Run now writes and the job reads at each call, taking a press newer
//   than the last it took. One key per task, so two presses at once do not overwrite each other. The `continuation` holds only each task's per-run tally under its id, and the run's own times and last line;
//   a dropped run loses the tallies, never the work, which each task keeps in its own keys.
// - **A step ThePornDB's pace refused** (`TaskStep.refused`) does not make or keep its task the one in hand, and marks
//   it `refusedSince` until a step ends without a refusal, so the tasks asking ThePornDB take turns
//   of its one pace (`chooser.ts`, rule 3).
// - **Closing lines**: a task's step writes its own when it answers done.
// - **After a run of a task ends** it is not stepped again for `RAN_PAUSE_MS`, or
//   `FAILED_PAUSE_MS` when its step failed: a task still wanted after its step ended (its work
//   still in KV) is otherwise called again at once, without end.

import { utf8Length } from "../catalogue/item.ts";
import type { Host } from "../host.ts";
import { clipBytes, JOB_TEXT_MAX_BYTES } from "../job-reply.ts";
import { readJSON } from "../storage.ts";
import { chooseNext, FIRST, QUEUE, queueOrder, restAfter, SLICE_MS, STEPS_TOLD, usualMs, type Choice, type InHand, type Level, type Rest, type TaskView } from "./chooser.ts";
import type { Task } from "./task.ts";
import { TASKS } from "./tasks.ts";
import { ASK_AGAIN_MS, playsWaitedFor, viewerAsking } from "./viewer-asking.ts";
import { claimedBy, clearStepping, markStepping, readRunNowState, RUN_NOW_GRACE_MS, runNowAlive, type RunNowState } from "./claim.ts";
import { pressRunNow, readPress, WORK_JOB } from "./routes.ts";

export { WORK_JOB, WORK_SCHEDULE } from "./routes.ts";
export const WORK_STATE_KEY = "work/state";
/** Wants are read again after this long. */
export const WANTS_READ_EVERY_MS = 60_000;
/** A task's run ended: not stepped again before this long. */
export const RAN_PAUSE_MS = 60_000;
/** A task's step failed: not stepped again before the schedule's next call would have tried it. */
export const FAILED_PAUSE_MS = 15 * 60_000;
/** End a Background work run cleanly before Ether's 12 h ActionJobTotal limit so the schedule starts a fresh run. */
export const WORK_MAX_RUN_MS = 10 * 60 * 60_000;

/**
 * The longest the job stands back at a stretch for an app in use (`viewer-asking.ts`), by the longest of the task's last steps, and the last step of any (ms):
 * then it makes a step, so that work goes on, slower, while somebody browses. A step holds one of the three places an app's requests go
 * through, some for 40 s, so it is about a tenth of the time. What a Viewer opened or looks at (`forViewers`) stands back only while a Play is
 * waited for.
 */
const longestStretch = (stepMs: number) => Math.min(Math.max(LEAST_STRETCH_MS, 8 * stepMs), MOST_STRETCH_MS);
const LEAST_STRETCH_MS = 30_000;
const MOST_STRETCH_MS = 10 * 60_000;
/** The same while a Play is waited for. */
const LONGEST_FOR_A_PLAY_MS = 3 * 60_000;

/** What the job keeps of one task. */
export interface TaskRecord {
  /** Its level when its want was last read; absent: not wanted. */
  level?: Level;
  /** Not wanted: when it next falls due, as read with its want (`Task.nextDueAt`). */
  dueAt?: number;
  /** Its period as read with its want, for a task whose period the Owner sets (`Task.ownerPeriodMs`). */
  periodMs?: number;
  wantedSince?: number;
  /** When its step last answered done. */
  lastRanAt?: number;
  /** When it was last stepped. */
  steppedAt?: number;
  /** How long each of its last `STEPS_TOLD` steps took, the last first (ms). */
  took?: number[];
  /** The last Run now press the job took (`runNowKey`). */
  pressedAt?: number;
  notBefore?: number;
  /** Since when it has waited for ThePornDB's pace: its first refusal since a request of its was answered. */
  refusedSince?: number;
  /** Run now pressed, and its step has not answered done since. */
  ownerRun?: true;
  /** When the job took the press: a level-3 want's Owner's run lasts one slice from then. */
  ownerSince?: number;
  /** Stepped, and its step has not answered done since: it stays wanted until it does. */
  underWay?: true;
}

export interface WorkState {
  v: 1;
  tasks: Record<string, TaskRecord>;
  inHand?: InHand;
  /** The time a long step left to short ones (`chooser.ts`, rule 6). */
  rest?: Rest;
  wantsReadAt?: number;
}

/** A run's continuation: each task's tally, the last closing line, when this run started, and since when it has stood back for an app in use, and for a Play. */
export interface Carried {
  tallies: Record<string, unknown>;
  last?: string;
  startedAt?: number;
  stoodBackSince?: number;
  forAPlaySince?: number;
  /** How long the last step took, whichever task's (ms). */
  took?: number;
}

export interface WorkStep {
  done: boolean;
  progress: string;
  continueInMs?: number;
  continuation?: Carried;
}

export async function readWorkState(host: Host): Promise<WorkState> {
  return (await readJSON<WorkState>(host.kv, WORK_STATE_KEY, (r) => r?.v === 1 && typeof r.tasks === "object" && r.tasks !== null)) ?? { v: 1, tasks: {} };
}

const writeWorkState = (host: Host, s: WorkState) => host.kv.put(WORK_STATE_KEY, JSON.stringify(s));

/** A task's want; a failure to read it is no want (it is read again within a minute). The Owner reads a lasting one's reason under Needs attention (`readUnread`, `status/attention.ts`). */
export const wantOf = (host: Host, task: Task, now: number): Promise<Level | null> => task.wanted(host, now).catch(() => null);

/** The schedule: the job while any task is wanted, else nothing. */
export async function workSchedule(host: Host, now = Date.now(), tasks: readonly Task[] = TASKS): Promise<{ job?: string }> {
  for (const task of tasks) if ((await wantOf(host, task, now)) !== null) return { job: WORK_JOB };
  return {};
}

/** How often a task is meant to run: as the Owner set it when its want was last read, else its own. */
export const periodOf = (task: Task, rec: TaskRecord | undefined): number => rec?.periodMs ?? task.periodMs;

async function readWants(host: Host, s: WorkState, tasks: readonly Task[], now: number): Promise<void> {
  for (const task of tasks) {
    const rec = (s.tasks[task.id] ??= {});
    if (task.ownerPeriodMs) rec.periodMs = await task.ownerPeriodMs(host).catch(() => task.periodMs);
    const level = await wantOf(host, task, now);
    // A task under way finishes its run, so its closing line is written, though its want went (the
    // Favourites searches' queue empties at the last search, before the step that ends the run).
    if (level === null && rec.underWay && rec.level !== undefined) continue;
    delete rec.dueAt;
    if (level === null) {
      delete rec.level;
      delete rec.wantedSince;
      delete rec.notBefore;
      delete rec.refusedSince;
      const due = task.nextDueAt ? await task.nextDueAt(host, now).catch(() => null) : null;
      if (due !== null && due > now) rec.dueAt = due;
    } else {
      rec.level = level;
      rec.wantedSince ??= now;
    }
  }
  s.wantsReadAt = now;
}

const viewsOf = (s: WorkState, tasks: readonly Task[]): TaskView[] =>
  tasks.map((t) => {
    const rec = s.tasks[t.id] ?? {};
    return {
      id: t.id,
      level: rec.level ?? null,
      periodMs: periodOf(t, rec),
      ...(rec.wantedSince !== undefined ? { wantedSince: rec.wantedSince } : {}),
      ...(rec.notBefore !== undefined ? { notBefore: rec.notBefore } : {}),
      ...(rec.refusedSince !== undefined ? { refusedSince: rec.refusedSince } : {}),
      ...(rec.ownerRun ? { ownerRun: true } : {}),
      ...(rec.dueAt !== undefined ? { dueAt: rec.dueAt } : {}),
      ...(rec.took ? { tookMs: usualMs(rec.took) } : {}),
    };
  });

/** The task not wanted that falls due first, for a run waiting for it (rule 5). */
function fallsDueFirst(s: WorkState): string | undefined {
  const due = Object.entries(s.tasks).filter(([, r]) => r.dueAt !== undefined);
  return due.sort(([, a], [, b]) => a.dueAt! - b.dueAt!)[0]?.[0];
}

/** A task's own words without its name at their start, which the line gives already: "Stopped: disk full". */
function withoutName(task: string, own: string): string {
  if (!own.startsWith(task)) return own;
  const rest = /^(?:: | (?=stopped))(.+)$/s.exec(own.slice(task.length))?.[1];
  return rest ? rest[0]!.toUpperCase() + rest.slice(1) : own;
}

/** "<task>: <its progress> · next: <task>", the task's own words cut first so both names fit in Ether's 1,024 bytes. */
export function progressLine(task: string, own: string, next?: string): string {
  const head = `${task}: `;
  const tail = next ? ` · next: ${next}` : "";
  return clipBytes(`${head}${clipBytes(withoutName(task, own), Math.max(16, JOB_TEXT_MAX_BYTES - utf8Length(head) - utf8Length(tail)))}${tail}`);
}

/** One call of the job. `clock` is read again after the step, which takes time. */
export async function workStep(host: Host, body: unknown, clock: () => number = Date.now, tasks: readonly Task[] = TASKS): Promise<WorkStep> {
  const now = clock();
  const carried = carriedOf(body);
  const startedAt = carried?.startedAt ?? now;
  const run: Carried = carried ?? { tallies: {}, startedAt };
  run.startedAt = startedAt;
  const [s, rn] = await Promise.all([readWorkState(host), readRunNowState(host)]);
  // What the Run now job did since: its tallies here are void, and what its want reads has changed.
  const absorbed = absorbRunNow(s, rn);
  for (const id of absorbed) delete run.tallies[id];
  if (s.inHand && absorbed.includes(s.inHand.task)) delete s.inHand;
  const stale = s.wantsReadAt === undefined || now - s.wantsReadAt >= WANTS_READ_EVERY_MS || now < s.wantsReadAt;
  const fellDue = Object.values(s.tasks).some((r) => r.dueAt !== undefined && r.dueAt <= now);
  if (carried === null || stale || fellDue || absorbed.length > 0) await readWants(host, s, tasks, now);
  await takePresses(host, s, tasks, now, rn);
  // The tasks the Run now job holds are not this job's to step.
  const held = claimedBy(rn, now);
  const views = () => viewsOf(s, tasks).map((v) => (held.has(v.id) ? { ...v, level: null } : v));
  const nameOf = (id: string) => tasks.find((t) => t.id === id)?.name ?? id;

  endOwnersSlice(s, now);
  const choice = chooseNext(views(), s.inHand, now, s.rest);
  // Rule 4: the task in hand passed over waits again from now.
  if ("step" in choice && choice.yielded) {
    s.tasks[choice.yielded]!.wantedSince = now;
    delete s.inHand;
  }
  if (!("step" in choice)) {
    await writeWorkState(host, s);
    if (!("end" in choice) && now - startedAt >= WORK_MAX_RUN_MS) {
      return { done: true, progress: run.last ?? "Paused to start a fresh run." };
    }
    return answer(choice, run, () => {
      // In a rest (rule 6) a task is ready, and another is waited for.
      const next = queueOrder(views().filter((v) => (v.notBefore ?? now) > now), now)[0] ?? fallsDueFirst(s);
      return next ? `Waiting ${Math.ceil(("waitMs" in choice ? choice.waitMs : 0) / 1000)} s · next: ${nameOf(next)}` : (run.last ?? "Nothing to do now.");
    });
  }

  // Rule 6: the choice after the rest was made.
  if (s.rest && now >= s.rest.until) delete s.rest;
  const task = tasks.find((t) => t.id === choice.step)!;
  const wantedNow = s.tasks[task.id]!;
  if (!wantedNow.ownerRun) {
    const forViewers = task.forViewers && wantedNow.level === FIRST;
    if ((await playsWaitedFor(host, now)).size === 0) delete run.forAPlaySince;
    else run.forAPlaySince ??= now;
    const standsBack =
      run.forAPlaySince !== undefined
        ? now - run.forAPlaySince < LONGEST_FOR_A_PLAY_MS
        : !forViewers && now - (run.stoodBackSince ?? now) < longestStretch(Math.max(run.took ?? 0, ...(wantedNow.took ?? []))) && (await viewerAsking(host, now));
    if (standsBack) {
      if (!forViewers) run.stoodBackSince ??= now;
      // The short steps' time after a long one (rule 6) is not spent standing back.
      if (s.rest) s.rest.until += ASK_AGAIN_MS;
      await writeWorkState(host, s);
      return answer({ waitMs: ASK_AGAIN_MS }, run, () => `Waiting while an app is in use · next: ${task.name}`);
    }
    delete run.forAPlaySince;
    // What is for Viewers takes no turn from the work that stands back.
    if (!forViewers) delete run.stoodBackSince;
  }
  // The claim: the mark first, then the Run now job's queue again (`claim.ts`).
  await markStepping(host, task.id, now);
  if (claimedBy(await readRunNowState(host), now).has(task.id)) {
    await clearStepping(host);
    await writeWorkState(host, s);
    if (now - startedAt >= WORK_MAX_RUN_MS) {
      return { done: true, progress: progressLine(task.name, "taken by Run now") };
    }
    return answer({ waitMs: 0 }, run, () => progressLine(task.name, "taken by Run now"));
  }
  const rec = (s.tasks[task.id] ??= {});
  const step = await task.step(host, now, run.tallies[task.id]).finally(() => clearStepping(host));
  const later = clock();
  rec.steppedAt = later;
  run.took = later - now;
  rec.took = [later - now, ...(rec.took ?? []).slice(0, STEPS_TOLD - 1)];
  s.rest = restAfter(task.id, rec.took, later) ?? s.rest;
  if (!step.done && step.refused) {
    // Refused after an answer (a step of several requests): it had its turn, and waits afresh.
    if (step.refused.hadTurn) rec.refusedSince = later;
    else rec.refusedSince ??= now;
    if (s.inHand?.task === task.id) delete s.inHand;
  } else {
    delete rec.refusedSince;
    if (s.inHand?.task !== task.id) s.inHand = { task: task.id, since: now };
  }
  if (step.done) {
    rec.lastRanAt = later;
    rec.notBefore = later + (step.failed ? FAILED_PAUSE_MS : RAN_PAUSE_MS);
    delete rec.ownerRun;
    delete rec.ownerSince;
    delete rec.underWay;
    delete rec.wantedSince;
    delete run.tallies[task.id];
    delete s.inHand;
    run.last = progressLine(task.name, step.progress);
    await readWants(host, s, tasks, later);
  } else {
    rec.notBefore = later + Math.max(0, step.continueInMs ?? 0);
    rec.underWay = true;
    if (step.carry !== undefined) run.tallies[task.id] = step.carry;
    else delete run.tallies[task.id];
  }
  endOwnersSlice(s, later);
  const after = chooseNext(views(), s.inHand, later, s.rest);
  await writeWorkState(host, s);
  if (!("end" in after) && later - startedAt >= WORK_MAX_RUN_MS) {
    return { done: true, progress: progressLine(task.name, step.progress) };
  }
  const next = "step" in after && after.step !== task.id ? after.step : queueOrder(views(), later, task.id)[0];
  return answer(after, run, () => progressLine(task.name, step.progress, next === undefined ? undefined : nameOf(next)));
}

/**
 * The Owner's run of a long queue (a level-3 want: Favourites' histories, a queue of searches) goes
 * first for one slice from the press, its pauses included, then back at its level: else a press would put hours of work ahead of
 * everything. A level-1 or 2 want stays first until its step answers done.
 */
function endOwnersSlice(s: WorkState, now: number): void {
  for (const rec of Object.values(s.tasks)) {
    if (rec.ownerRun && rec.level === QUEUE && now - (rec.ownerSince ?? now) >= SLICE_MS) {
      delete rec.ownerRun;
      delete rec.ownerSince;
    }
  }
}

/** The job's answer for what comes next: another call at once, a wait, or the run's end. */
function answer(next: Choice, run: Carried, line: () => string): WorkStep {
  if ("end" in next) return { done: true, progress: line() };
  return { done: false, progress: line(), continueInMs: "waitMs" in next ? next.waitMs : 0, continuation: run };
}

export function carriedOf(body: unknown): Carried | null {
  const c = (body as { continuation?: unknown } | null)?.continuation;
  if (!c || typeof c !== "object") return null;
  const tallies = (c as { tallies?: unknown }).tallies;
  const last = (c as { last?: unknown }).last;
  const startedAt = (c as { startedAt?: unknown }).startedAt;
  const stoodBackSince = (c as { stoodBackSince?: unknown }).stoodBackSince;
  const forAPlaySince = (c as { forAPlaySince?: unknown }).forAPlaySince;
  const took = (c as { took?: unknown }).took;
  return {
    tallies: tallies && typeof tallies === "object" ? { ...(tallies as Record<string, unknown>) } : {},
    ...(typeof last === "string" ? { last } : {}),
    ...(typeof startedAt === "number" && Number.isFinite(startedAt) ? { startedAt } : {}),
    ...(typeof stoodBackSince === "number" && Number.isFinite(stoodBackSince) ? { stoodBackSince } : {}),
    ...(typeof forAPlaySince === "number" && Number.isFinite(forAPlaySince) ? { forAPlaySince } : {}),
    ...(typeof took === "number" && Number.isFinite(took) ? { took } : {}),
  };
}

/**
 * What the Run now job did to each task since this job last stepped it (the later step tells): its
 * run under way there, or ended there, with the pause after it. The ids taken in. Pure: the Status
 * page reads the two jobs' records merged by it too.
 */
export function absorbRunNow(s: WorkState, rn: RunNowState): string[] {
  const absorbed: string[] = [];
  for (const [id, r] of Object.entries(rn.tasks)) {
    const rec = (s.tasks[id] ??= {});
    if (r.steppedAt <= (rec.steppedAt ?? -Infinity)) continue;
    absorbed.push(id);
    rec.steppedAt = r.steppedAt;
    delete rec.refusedSince;
    // The Owner's press is the Run now job's.
    delete rec.ownerRun;
    delete rec.ownerSince;
    if (r.underWay) {
      rec.underWay = true;
      continue;
    }
    delete rec.underWay;
    delete rec.wantedSince;
    if (r.lastRanAt !== undefined) {
      rec.lastRanAt = r.lastRanAt;
      rec.notBefore = r.lastRanAt + (r.failed ? FAILED_PAUSE_MS : RAN_PAUSE_MS);
    }
  }
  return absorbed;
}

/** Background work's state with the Run now job's steps taken in: each task's last run and step, whichever job ran it. */
export async function readWorkFacts(host: Host): Promise<WorkState> {
  const [s, rn] = await Promise.all([readWorkState(host), readRunNowState(host)]);
  absorbRunNow(s, rn);
  return s;
}

/**
 * Run now (spec, "Run now"): the task made wanted through its own state, and its press noted for
 * the Run now job (`run-now.ts`), which steps it at its next call until its step answers done. False
 * when it has nothing to do (or no task has this id). Starting the job is the caller's.
 */
export async function runTaskNow(host: Host, id: string, now = Date.now(), tasks: readonly Task[] = TASKS): Promise<boolean> {
  const task = tasks.find((t) => t.id === id);
  if (!task || !(await task.runNow(host, now))) return false;
  await pressRunNow(host, task.id, now);
  return true;
}

/**
 * The presses the Run now job left (Ether dropped it, or never started it): each task the Owner's,
 * at once, its want read. A press is the Run now job's while it is alive, and for
 * `RUN_NOW_GRACE_MS` after it, so that job can start and take it. A press of a task with no want
 * then is taken and dropped: an Owner's run waiting would put the task ahead of everything whenever
 * it is next wanted, unasked.
 */
async function takePresses(host: Host, s: WorkState, tasks: readonly Task[], now: number, rn: RunNowState): Promise<void> {
  if (runNowAlive(rn, now)) return;
  for (const task of tasks) {
    const at = await readPress(host, task.id);
    const rec = (s.tasks[task.id] ??= {});
    if (at === undefined || at <= Math.max(rec.pressedAt ?? -Infinity, rn.handled[task.id] ?? -Infinity) || now - at < RUN_NOW_GRACE_MS) continue;
    rec.pressedAt = at;
    const level = await wantOf(host, task, now);
    if (level === null) continue;
    rec.ownerRun = true;
    rec.ownerSince = now;
    delete rec.notBefore;
    // Its slice starts with the press, though it was in hand already.
    if (s.inHand?.task === task.id) s.inHand.since = now;
    rec.level = level;
    rec.wantedSince ??= now;
  }
}
