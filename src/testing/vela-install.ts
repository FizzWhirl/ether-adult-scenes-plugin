// An install for the tests of the plugin's screen in Vela (`src/vela/`): its sources asked as Ether asks them, a POST for a Viewer with 4 s to answer, of an
// install whose Scene index has every Scene and Ether none.

import assert from "node:assert/strict";
import { mock } from "node:test";

import { INDEX_FILLING_KEY } from "../catalogue/index-filling.ts";
import { KIND } from "../catalogue/kind.ts";
import type { HostFetchRequest, KindBrowseQuery, KindItemInput } from "../host.ts";
import { sceneIndex } from "../index/scene-index.ts";
import { JAVSTASH_KEY_SECRET } from "../javstash/key.ts";
import { handle } from "../plugin.ts";
import type { StashScene } from "../stashdb/client.ts";
import { API_KEY_SECRET } from "../stashdb/key.ts";
import { etherBrowse } from "./ether-browse.ts";
import { FakeJavStash } from "./fake-javstash.ts";
import { FakeStashDB, stashdbFetch } from "./fake-stashdb.ts";
import { sentTogether } from "./javstash-install.ts";
import { httpOf, MemoryHost } from "./memory-host.ts";
import { javStashIndexFilled, thePornDBIndexFilled } from "./work.ts";

export const T0 = Date.parse("2026-12-26T10:00:00Z");
export const DAY = 86_400_000;
export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Told apart by their ends, as StashDB's are. */
export const uuid = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const n3 = (n: number) => String(n).padStart(3, "0");
export const many = <T>(count: number, make: (n: number) => T, from = 1): T[] => Array.from({ length: count }, (_, i) => make(from + i));
export const titles = (count: number, from = 1) => many(count, (n) => `Harbour ${n3(n)}`, from);

export const tag = (n: number, name: string) => ({ id: uuid(n), name });
export const credit = (n: number, name: string, birth_date = "1990-01-01") => ({ as: null, performer: { id: uuid(n), name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date } }) as unknown as StashScene["performers"][number];
export const HARBOUR = { id: uuid(9001), name: "Harbour Pictures", parent: null } as unknown as StashScene["studio"];
export const QUAY = { id: uuid(9002), name: "Quay Films", parent: null } as unknown as StashScene["studio"];
/** StashDB's Scene `n`, released 100 + n days ago. */
export const scene = (n: number, over: Partial<StashScene> = {}): StashScene => ({
  ...FakeStashDB.scene(n, T0 - (100 + n) * DAY), id: uuid(n), title: `Harbour ${n3(n)}`, release_date: dayOf(T0 - (100 + n) * DAY), duration: 600 + n, tags: [], performers: [], studio: HARBOUR, ...over,
});

export interface Value {
  items: { $item: { kind: string; id: string } }[];
  shows?: { $item: { kind: string; id: string } }[];
  count?: string;
  next?: string;
}
/** `filled`: how many of the Scenes StashDB's walk has put in the index, when it goes on. `javstash`: Scenes of JAVStash's, in the index too. */
export async function install(scenes: StashScene[], settings: Record<string, unknown> = {}, { filled, javstash }: { filled?: number; javstash?: StashScene[] } = {}) {
  const db = new FakeStashDB();
  db.scenes = scenes;
  const h = new MemoryHost({ sources: {} });
  h.secrets.set(API_KEY_SECRET, "key");
  (h as unknown as { settings: unknown }).settings = { get: () => ({ hintProviders: false, recentDays: 0, theporndbRecentDays: 0, ...settings }) };
  const w = {
    h, db, down: false, sent: 0,
    jav: new FakeJavStash(javstash),
    /** StashDB answers no request that asks for this Scene. */
    failing: undefined as string | undefined,
    /** Milliseconds each Scene of an answer takes to come. */
    slow: 0,
    /** The Viewer's Rules, or their having no access to the library: what Ether leaves them. */
    rule: undefined as ((item: KindItemInput) => boolean) | undefined,
    held: () => h.storedItems(KIND).map((i) => i.title).sort(),
  };
  h.kinds.browse = (kind, q) => Object.assign(etherBrowse(h.storedItems(kind)), { rule: w.rule }).browse(kind, q as KindBrowseQuery);
  const wire = stashdbFetch(db);
  (h as unknown as { http: unknown }).http = sentTogether(httpOf(async (request: HostFetchRequest) => {
    w.sent += 1;
    if (w.jav.owns(request)) return w.jav.fetch(request);
    if (w.down || (w.failing && String(request.body).includes(w.failing))) throw new Error("connection refused");
    const reply = await wire(request);
    const ms = w.slow * Object.keys((JSON.parse(reply.body) as { data?: object }).data ?? {}).length;
    mock.timers.setTime(Date.now() + Math.min(ms, request.timeoutMs ?? Infinity));
    if (ms > (request.timeoutMs ?? Infinity)) throw new Error("context deadline exceeded");
    return reply;
  }));
  await sceneIndex(h).put("stashdb", scenes.slice(0, filled));
  const walk = filled === undefined ? { cursor: null, walked: 1, total: 1, caughtUp: true } : { cursor: "c", walked: filled, total: scenes.length };
  await h.kv.put(INDEX_FILLING_KEY, JSON.stringify({ v: 1, held: "in", stashdb: { since: new Date(T0).toISOString(), tail: [], ...walk } }));
  await thePornDBIndexFilled(h);
  if (javstash) {
    h.secrets.set(JAVSTASH_KEY_SECRET, FakeJavStash.KEY);
    await sceneIndex(h).put("javstash", javstash.map((s) => ({ ...s, id: `javs-${s.id}` })));
    await javStashIndexFilled(h);
  }
  return w;
}
export type Install = Awaited<ReturnType<typeof install>>;

/** A source asked as Ether does (`CallScreen`, internal/app/plugin_screens.go, v0.4.2). */
export async function ask<T>(w: Pick<Install, "h">, route: string, args: Record<string, string> = {}, headers: Record<string, string> = { "X-Ether-Viewer": "12" }) {
  const began = Date.now();
  const reply = await handle({ method: "POST", path: `/ether/v1/screens/scenes/sources/${route}`, headers: { ...headers, "X-Ether-Deadline": new Date(began + 4_000).toISOString() }, body: JSON.stringify({ args }) }, w.h);
  const body = reply.body as unknown as { value: T; maxAgeSec: number; error?: { code: string } };
  return { status: reply.status, body, value: body.value, took: Date.now() - began };
}
export const titlesOf = (w: Install, value: Value) => value.items.map(({ $item }) => w.h.storedItems(KIND).find((i) => i.id === $item.id)?.title ?? `${$item.id}, not held`);
export const first = async (w: Install, args: Record<string, string> = {}) => {
  const { value, status } = await ask<Value>(w, "scenes", args);
  assert.equal(status, 200);
  return { value, titles: titlesOf(w, value) };
};
