// An install with a JAVStash key for the tests, driven as Ether drives it: JAVStash's fake answering over the host's HTTP, beside
// StashDB's and ThePornDB's when they are given, a list as StashFlow asks for it, and Background work a call at a time on
// `node:test`'s mocked clock (`withClock`).

import assert from "node:assert/strict";
import { mock } from "node:test";

import { KIND } from "../catalogue/kind.ts";
import type { HostFetchRequest } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { JAVSTASH_KEY_SECRET } from "../javstash/key.ts";
import { handle } from "../plugin.ts";
import type { StashScene } from "../stashdb/client.ts";
import { API_KEY_SECRET } from "../stashdb/key.ts";
import { statusPage } from "../status/page.ts";
import { THEPORNDB_KEY_SECRET } from "../theporndb/key.ts";
import { RUN_NOW_JOB } from "../work/routes.ts";
import { WORK_JOB } from "../work/job.ts";
import { FakeJavStash } from "./fake-javstash.ts";
import { FakeStashDB, iso, stashdbFetch, type EditKind } from "./fake-stashdb.ts";
import { FakeThePornDB, isThePornDB } from "./fake-theporndb.ts";
import { httpOf, MemoryHost } from "./memory-host.ts";
import { runBackgroundWork, stashGraphQL } from "./theporndb-install.ts";

export const T0 = Date.parse("2026-12-28T10:00:00Z");
export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const uuid = (n: number) => `7a7a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const javs = (n: number) => `javs-${uuid(n)}`;

type Credit = StashScene["performers"][number];
export const maker = (n: number, name: string, parent: object | null = null) => ({ id: uuid(n), name, aliases: [], parent }) as unknown as StashScene["studio"];
export const credit = (n: number, name: string, over: object = {}) => ({ as: null, performer: { id: uuid(n), name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: "1996-02-03", ...over } }) as unknown as Credit;
export const tag = (n: number, name: string) => ({ id: uuid(n), name });

/** Scene `n` as JAVStash has it, released `n` days before T0. */
export const theirs = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 4000 * DAY - n * 60_000), id: uuid(n), code: `PIER-${String(n).padStart(3, "0")}`, release_date: new Date(T0 - n * DAY).toISOString().slice(0, 10), duration: 7200, ...over,
});
export const many = (n: number, from = 1) => Array.from({ length: n }, (_, i) => theirs(from + i));
/** The plugin's ids of Scenes `from` to `n`. */
export const upTo = (n: number, from = 1) => Array.from({ length: n }, (_, i) => javs(from + i));

/** This HTTP on the mocked clock, where the requests of one call are on their way together: it takes as long as the slowest. */
export function sentTogether(http: ReturnType<typeof httpOf>): ReturnType<typeof httpOf> {
  const fetchMany: typeof http.fetchMany = async (requests) => {
    const began = Date.now();
    let last = began;
    const answers: Awaited<ReturnType<typeof http.fetchMany>> = [];
    for (const request of requests) {
      if (Date.now() !== began) mock.timers.setTime(began);
      answers.push(...(await http.fetchMany([request])));
      last = Math.max(last, Date.now());
    }
    if (last !== began) mock.timers.setTime(last);
    return answers;
  };
  return { ...http, fetchMany };
}

/** An install with a JAVStash key, and StashDB's or ThePornDB's with the fake given. `settings`: over no days to import from any. */
export function javStashInstall(scenes: StashScene[], { stashdb, theporndb, settings: given = {} }: { stashdb?: FakeStashDB; theporndb?: FakeThePornDB; settings?: Record<string, unknown> } = {}) {
  const site = new FakeJavStash(scenes);
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
  if (stashdb) h.secrets.set(API_KEY_SECRET, "key");
  if (theporndb) h.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
  const settings: Record<string, unknown> = { hintProviders: false, recentDays: 0, javstashRecentDays: 0, theporndbRecentDays: 0, ...given };
  (h as unknown as { settings: unknown }).settings = { get: () => settings };
  /** When each request reached JAVStash. */
  const at: number[] = [];
  /** What JAVStash answers in place of itself, while set; nothing: as itself. */
  const instead: { answer?: (request: HostFetchRequest) => void | { status: number; headers: Record<string, string>; body: string } } = {};
  const http = httpOf(async (request: HostFetchRequest) => {
    if (theporndb && isThePornDB(request.url)) return theporndb.fetch(request);
    if (stashdb && !site.owns(request)) return stashdbFetch(stashdb)(request);
    assert.ok(site.owns(request), request.url);
    at.push(Date.now());
    return instead.answer?.(request) ?? site.fetch(request);
  });
  (h as unknown as { http: unknown }).http = sentTogether(http);
  const status = async () => (await statusPage(h, Date.now())).data;
  const w = {
    h, site, at, settings, instead,
    db: site.db,
    /** As the schedule runs it; twice with StashDB, whose walk waits for JAVStash's and may begin by the next call. */
    async work(calls?: number) {
      const ran = await runBackgroundWork(w, calls);
      return stashdb && calls === undefined ? runBackgroundWork(w) : ran;
    },
    /** Background work until `until`, the clock moving as it asks. */
    async workUntil(until: () => boolean | Promise<boolean>) {
      let continuation: unknown;
      for (let i = 0; i < 3_000; i++) {
        if (await until()) return;
        const reply = (await handle({ method: "POST", path: WORK_JOB, body: continuation === undefined ? {} : { continuation } }, h)).body as unknown as Record<string, unknown>;
        continuation = reply.done === true ? undefined : reply.continuation;
        mock.timers.setTime(Date.now() + Math.max(100, Number(reply.continueInMs ?? 60_000)));
      }
      throw new Error("it never came to that");
    },
    rows: async () => (await sceneIndex(h).status()).rows,
    status,
    statusSays: async (key = "index") => (await status()).catalogue.find((r) => r.key === key)?.value,
    held: () => h.storedItems(KIND).filter((i) => !i.hidden).map((i) => i.id),
    item: (id: string) => h.storedItems(KIND).find((i) => i.id === id),
    /** JAVStash closes this edit now. */
    edit: (kind: EditKind, id: string, details: unknown = null, from: string[] = []) =>
      void site.db.editsBy[kind].unshift({ id: `e${Date.now()}`, closed: iso(Date.now()), target: { id }, merge_sources: from.map((source) => ({ id: source })), details } as never),
    post: async (path: string, body: unknown = {}) => (await handle({ method: "POST", path, body }, h)).body as unknown as Record<string, unknown>,
    /** The job a button answered, as Ether runs it. */
    async runNow() {
      let continuation: unknown;
      for (let i = 0; i < 2_000; i++) {
        const reply = (await handle({ method: "POST", path: RUN_NOW_JOB, body: continuation === undefined ? {} : { continuation } }, h)).body as unknown as Record<string, unknown>;
        if (reply.done === true) return;
        continuation = reply.continuation;
        mock.timers.setTime(Date.now() + Math.max(100, Number(reply.continueInMs ?? 0)));
      }
      throw new Error("Run now never ended");
    },
  };
  return w;
}
export type JavStashInstall = ReturnType<typeof javStashInstall>;

const FOUND = "query FindScenes($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { count scenes { id title code } } }";
interface List {
  count: number;
  scenes: { id: string; title: string; code: string }[];
}
export const list = async (w: Pick<JavStashInstall, "h">, filter: Record<string, unknown> = {}, scene_filter: Record<string, unknown> = {}) =>
  (await stashGraphQL(w, "FindScenes", FOUND, { filter: { page: 1, per_page: 40, sort: "date", direction: "DESC", ...filter }, scene_filter })).findScenes as List;
export const ids = ({ scenes }: List) => scenes.map((s) => s.id);
