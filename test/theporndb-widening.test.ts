// ThePornDB's Recent days on a ThePornDB-only install (#10): a window of the last N days of new
// releases imports every Scene of those days and today's but creator sites', rolling forward daily without
// dropping what it kept. Driven through `handle`, ThePornDB's fake answering over the host's HTTP, the clock mocked.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { handle } from "../src/plugin.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { runBackgroundWork, thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbScene, TpdbSite } from "../src/theporndb/client.ts";

const T0 = Date.parse("2026-12-18T10:00:00Z");
const DAY = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const site = (n: number, name: string, network?: TpdbSite): TpdbSite => ({
  uuid: tpdbUuid(n, 1), id: n, parent_id: network?.id ?? null, network_id: network?.id ?? null, name, url: null,
  ...(network ? { network, parent: network } : {}),
});
const network = site(10, "Blue Network");
const harbour = site(11, "Harbour Studio", network);
const meadow = site(12, "Meadow Films");
const clips = site(20, "ClipHub");
const creatorA = site(21, "ClipHub: anna", clips);
const creatorB = site(22, "ClipHub: bella", clips);
/** Enough pages of creators' for ThePornDB's list of sites to show a platform. */
const others = Array.from({ length: 8 }, (_, i) => site(23 + i, `ClipHub: creator ${i}`, clips));

let next = 1;
/** A Scene of `on`, dated `daysAgo` days before T0. */
function scene(on: TpdbSite, daysAgo: number): TpdbScene {
  const n = next++;
  return { ...tpdbScene(n, dayOf(T0 - daysAgo * DAY), T0 - 30 * DAY), created: new Date(T0 - 30 * DAY).toISOString(), site: on };
}

/** Harbour's 80 Scenes over 160 days (four pages), Meadow's one a day for 10 days, two creators' one a day. */
function world(settings: Record<string, unknown> = {}) {
  const tpdb = new FakeThePornDB(() => Date.now());
  const harbours = Array.from({ length: 80 }, (_, i) => scene(harbour, 2 * i + 1));
  const meadows = Array.from({ length: 10 }, (_, i) => scene(meadow, i));
  const creators = Array.from({ length: 10 }, (_, i) => [scene(creatorA, i), scene(creatorB, i)]).flat();
  tpdb.scenes = [...harbours, ...meadows, ...creators];
  tpdb.sites = [network, harbour, meadow, clips, creatorA, creatorB, ...others];
  const w = thePornDBInstall(tpdb, { newIndex: true });
  let saved: Record<string, unknown> = { theporndbRecentDays: 0, ...settings };
  (w.h as unknown as { settings: unknown }).settings = { get: () => saved };
  const set = (more: Record<string, unknown>) => void (saved = { ...saved, ...more });
  return { w, set, harbours, meadows, creators };
}

const keptIds = (w: ReturnType<typeof thePornDBInstall>) => new Set(w.kept().map((i) => i.id));
const idOf = (s: TpdbScene) => `tpdb-${s.id}`;
/** A picked Studio as Ether saves it: the picker's value, JSON `{id, name}`. */
const picked = (s: TpdbSite) => JSON.stringify({ id: `tpdb-${s.uuid}`, name: s.name });

async function options(w: ReturnType<typeof thePornDBInstall>, key: string, q: string) {
  const r = await handle({ method: "GET", path: `/ether/options/${key}`, query: { q } }, w.h);
  assert.equal(r.status, 200);
  return (typeof r.body === "string" ? JSON.parse(r.body) : r.body) as { value: string; label: string; hint?: string }[];
}

describe("A window of new releases", () => {
  it("imports the last N days but creator sites', and nothing older", withClock(T0, async () => {
    const { w, harbours, meadows, creators } = world({ theporndbRecentDays: 3 });
    await runBackgroundWork(w);
    const kept = keptIds(w);
    const inWindow = (s: TpdbScene) => s.date! >= dayOf(T0 - 3 * DAY) && s.date! <= dayOf(T0);
    const want = [...harbours, ...meadows].filter(inWindow).map(idOf).sort();
    assert.ok(want.length >= 4);
    assert.deepEqual([...kept].sort(), want);
    assert.ok(!creators.some((s) => kept.has(idOf(s))), "creator sites left out");
    assert.equal(w.tpdb.tooMany, 0);
  }));

  it("rolls forward a day, the day that left the Recent days kept while the Rolling window keeps it", withClock(T0, async () => {
    const { w, meadows } = world({ theporndbRecentDays: 2, keepUntouchedDays: 10 });
    await runBackgroundWork(w);
    const before = keptIds(w);
    const asked = w.tpdb.received.length;

    // Added after the days were read.
    const today = tpdbScene(9000, dayOf(T0), Date.now());
    w.tpdb.scenes.push({ ...today, site: meadow });
    mock.timers.setTime(T0 + DAY);
    await runBackgroundWork(w);
    const after = keptIds(w);
    assert.ok([...before].every((id) => after.has(id)), "the day that left the Recent days stays within the Rolling window");
    assert.ok(after.has(`tpdb-${today.id}`), "the new day is imported");
    assert.ok(after.has(idOf(meadows[1]!)));
    const days = w.tpdb.received.slice(asked).map((r) => new URL(r.url).searchParams.get("date")).filter(Boolean);
    assert.deepEqual(days, [], "no day is read again, nor the new one");
  }));

  it("asks nothing while ThePornDB's card is off, and imports the days once it is on", withClock(T0, async () => {
    const { w, set } = world({ theporndbRecentDays: 3, "integration.theporndb.enabled": false });
    await runBackgroundWork(w);
    assert.equal(keptIds(w).size, 0);
    assert.equal(w.tpdb.received.length, 0);
    set({ "integration.theporndb.enabled": true });
    await runBackgroundWork(w);
    assert.ok(keptIds(w).size >= 4);
  }));

  it("does nothing while both are off", withClock(T0, async () => {
    const { w } = world();
    await runBackgroundWork(w);
    assert.equal(keptIds(w).size, 0);
    assert.equal(w.tpdb.received.filter((r) => new URL(r.url).searchParams.has("date")).length, 0);
  }));
});
