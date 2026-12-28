// ThePornDB asked for each thing once (#242): its days to import paged through once on a new install, and
// its changes read by one task from then on, which gives the Scene index, the Scenes held and the days to
// import theirs from one answer. Driven through Background work as Ether drives it, the Scene index begun
// from nothing, ThePornDB's fake answering at its pace and the clock mocked.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { sceneIndex } from "../src/index/scene-index.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, isThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf } from "../src/testing/memory-host.ts";
import { runBackgroundWork, thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbPerformer, TpdbScene, TpdbSite } from "../src/theporndb/client.ts";

const T0 = Date.parse("2026-12-18T10:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const dayOf = (daysAgo: number) => new Date(T0 - daysAgo * DAY).toISOString().slice(0, 10);

const site = (id: number, name: string, parent: TpdbSite | null = null): TpdbSite => ({ uuid: tpdbUuid(id, 1), id, name, url: null, parent_id: parent?.id ?? null, network_id: parent?.id ?? null, parent, network: parent });
const harbour = site(10, "Harbour Network");
const north = site(11, "North Pier", harbour);
const meadow = site(12, "Meadow Films");
const clips = site(20, "ClipHub");
const creators = Array.from({ length: 12 }, (_, i) => site(21 + i, `ClipHub: creator ${i}`, clips));
/** A studio with a few series named after it, and one that is not. */
const lantern = site(40, "Lantern");
const series = [1, 2, 3, 4].map((i) => site(40 + i, `Lantern: Part ${i}`, lantern));
const lamps = [5, 6, 7, 8, 9].map((i) => site(40 + i, `Lamp ${i}`, lantern));
/** Studios with nothing new: the walk is long at them. */
const quiet = Array.from({ length: 80 }, (_, i) => site(200 + i, `Quiet ${i}`));
const everySite = [harbour, north, meadow, clips, ...creators, lantern, ...series, ...lamps];

const people = [1, 2, 3, 4, 5, 6].map((id): TpdbPerformer => ({ id: tpdbUuid(id, 2), _id: id, name: `Person ${"ABCDEF"[id - 1]}`, disambiguation: null, aliases: [], extras: { gender: "Female", birthday: "1990-01-01" } }));
let made = 0;
/** A Scene of `on` dated so many days before T0, long unchanged. */
function scene(on: TpdbSite, daysAgo: number, by = people[made % people.length]!): TpdbScene {
  const n = ++made;
  return { ...tpdbScene(n, dayOf(daysAgo), T0 - 40 * DAY), created: new Date(T0 - 40 * DAY).toISOString(), site: on, duration: 1200, performers: [{ id: tpdbUuid(n, 3), _id: 100_000 + n, name: by.name, parent: by }] };
}
const stamp = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, ".000000Z");
/** Added to ThePornDB, or changed there, now. */
const now = (s: TpdbScene, more: Partial<TpdbScene> = {}): TpdbScene => Object.assign(s, { last_updated: stamp(Date.now()) }, more);
const idOf = (s: TpdbScene) => `tpdb-${s.id}`;

/** A new install with ThePornDB's token, nothing read yet. */
function world(scenes: TpdbScene[], settings: Record<string, unknown> = {}, sites = everySite) {
  const tpdb = new FakeThePornDB(() => Date.now());
  Object.assign(tpdb, { scenes, sites: [...sites], performers: people });
  const w = thePornDBInstall(tpdb, { newIndex: true });
  const saved: Record<string, unknown> = { hintProviders: false, recentDays: 0, theporndbRecentDays: 3, ...settings };
  (w.h as unknown as { settings: unknown }).settings = { get: () => saved };
  const urls = () => tpdb.received.map((r) => new URL(r.url));
  return {
    ...w, saved, urls,
    set: (more: Record<string, unknown>) => void Object.assign(saved, more),
    /** So much later, Background work until it has nothing to do. */
    later: async (ms: number) => {
      mock.timers.setTime(Date.now() + ms);
      await runBackgroundWork(w);
    },
    ids: () => w.kept().map((i) => i.id).sort(),
    title: (s: TpdbScene) => w.kept().find((i) => i.id === idOf(s))?.title,
    listed: async () => (await (await sceneIndex(w.h).at()).page({ query: { sort: "released:desc" }, offset: 0, limit: 10_000 })).ids.sort(),
    /** The days paged through, as asked. */
    days: () => urls().filter((u) => u.pathname === "/scenes" && u.searchParams.has("date") && !u.searchParams.has("site_id")).map((u) => `${u.searchParams.get("date_operation") ?? ""}${u.searchParams.get("date")}`),
    changes: () => urls().filter((u) => u.pathname === "/changes/scenes"),
    byId: () => urls().filter((u) => /^\/scenes\/[0-9a-f-]{36}$/.test(u.pathname)),
    /** The Scenes asked for by GraphQL, a list a request. */
    graphs: () => tpdb.received.filter((r) => new URL(r.url).pathname === "/graphql").map((r) => [...String(r.body).matchAll(/findScene\(id: \\?"([0-9a-f-]+)/g)].map((m) => `tpdb-${m[1]}`)),
  };
}
type World = ReturnType<typeof world>;
const ids = (...scenes: TpdbScene[]) => scenes.map(idOf).sort();

/** StashDB's key saved too, answered by this fake. */
function addStashDB(w: World, db: FakeStashDB): void {
  const stashdb = stashdbFetch(db);
  (w.h as unknown as { http: unknown }).http = httpOf((r: HostFetchRequest) => (isThePornDB(r.url) ? w.tpdb.fetch(r) : stashdb(r)));
  w.h.secrets.set(API_KEY_SECRET, "key");
}

describe("ThePornDB's changed Scenes", () => {
  it("are read by one task each hour, and the held ones written again from the same answer", withClock(T0, async () => {
    const [held, other] = [scene(north, 1), scene(meadow, 200)];
    const w = world([held, other]);
    await runBackgroundWork(w);
    assert.deepEqual(w.ids(), ids(held));
    const asked = w.changes().length;
    now(held, { title: "Renamed" });
    now(other, { title: "Renamed too" });
    await w.later(HOUR);
    assert.equal(w.title(held), "Renamed");
    assert.equal(w.changes().length - asked, 1, "one page, once");
    assert.deepEqual(w.graphs().at(-1)?.sort(), ids(held, other), "both in one request");
    assert.deepEqual(w.byId(), [], "no Scene by itself");
    assert.deepEqual(w.ids(), ids(held), "the other goes to the Scene index alone");
    assert.deepEqual(await w.listed(), ids(held, other));
  }));

  it("leave a held Scene the item the days' page gave it, but for what changed", withClock(T0, async () => {
    const held = scene(north, 1);
    Object.assign(held, { background: { full: "https://cdn.example/background/9.webp", large: "https://cdn.example/background/c/9-large.jpg" }, image: "https://cdn.example/image/9.jpg" });
    const w = world([held]);
    await runBackgroundWork(w);
    const before = structuredClone(w.kept()[0]!);
    assert.ok(before.art?.some((a) => a.role === "backdrop"), JSON.stringify(before.art));
    now(held);
    await w.later(HOUR);
    assert.ok(w.graphs().length > 0);
    assert.deepEqual({ ...w.kept()[0]!, etag: before.etag }, before, "all but ThePornDB's time of the change");
  }));

  it("bring a new Scene of the days to import into Ether from the same answer, one dated days ago too", withClock(T0, async () => {
    const w = world([scene(north, 1)]);
    await runBackgroundWork(w);
    const [today, late, old, theirs] = [scene(meadow, 0), scene(north, 2), scene(north, 90), scene(creators[0]!, 0)].map((s) => now(s)) as [TpdbScene, TpdbScene, TpdbScene, TpdbScene];
    w.tpdb.scenes.push(today, late, old, theirs);
    const [days, graphs] = [w.days().length, w.graphs().length];
    await w.later(HOUR);
    assert.deepEqual(w.ids(), ids(w.tpdb.scenes[0]!, today, late), "not the old one, nor a creator's");
    assert.equal(w.days().length, days, "no day is paged through");
    assert.equal(w.graphs().length, graphs + 1);
  }));
});

describe("ThePornDB's days to import on a new install", () => {
  /** Two pages each day, a creator's Scene among them. */
  const busy = () => [0, 1, 2, 3].flatMap((d) => [...Array.from({ length: 30 }, () => scene(d % 2 ? north : meadow, d)), scene(creators[d]!, d)]);

  it("are paged through once, the newest first, and nothing imported is fetched again", withClock(T0, async () => {
    const scenes = busy();
    const w = world(scenes, {}, [...everySite, ...quiet]);
    await runBackgroundWork(w);
    assert.deepEqual(w.days(), [`>=${dayOf(0)}`, `>=${dayOf(0)}`, dayOf(1), dayOf(1), dayOf(2), dayOf(2), dayOf(3), dayOf(3)]);
    assert.deepEqual(w.ids(), ids(...scenes.filter((s) => !creators.includes(s.site!))));
    for (let h = 0; h < 30; h++) await w.later(HOUR);
    assert.equal(w.days().length, 8, "nor the day that ended meanwhile");
    assert.deepEqual(w.graphs(), []);
    assert.deepEqual(w.byId(), []);
    const from = w.changes().map((u) => Date.parse(u.searchParams.get("from")!));
    assert.ok(from[0]! >= T0 - 10 * 60_000, "what changed is read from the moment the import began");
    assert.ok(w.changes().length <= 32, `once an hour: ${w.changes().length}`);
  }));

  it("take a Scene ThePornDB listed ahead of its date as its day begins", withClock(T0, async () => {
    const [today, soon] = [scene(north, 0), scene(meadow, -1)];
    const w = world([today, soon]);
    await runBackgroundWork(w);
    assert.deepEqual(w.ids(), ids(today));
    await w.later(DAY);
    await w.later(HOUR);
    assert.deepEqual(w.ids(), ids(today, soon));
    assert.deepEqual(w.graphs(), [[idOf(soon)]]);
  }));

  it("raised later, are chosen from the Scene index, 100 a request, once it has every Scene", withClock(T0, async () => {
    const [shown, hers] = [Array.from({ length: 130 }, (_, i) => scene(i % 2 ? north : meadow, 5)), scene(creators[1]!, 5)];
    const w = world([scene(north, 1), ...shown, hers]);
    await runBackgroundWork(w);
    const days = w.days().length;
    w.set({ theporndbRecentDays: 7 });
    await w.later(HOUR);
    assert.equal(w.ids().length, 131);
    assert.equal(w.days().length, days);
    assert.deepEqual(w.graphs().map((g) => g.length), [100, 30]);
  }));

  it("raised later, come but for one ThePornDB fails on, which is asked for again a day later", withClock(T0, async () => {
    const shown = Array.from({ length: 12 }, () => scene(meadow, 5));
    const w = world([scene(north, 1), ...shown]);
    await runBackgroundWork(w);
    const [before, days] = [w.ids(), w.days().length];
    const bad = shown[4]!;
    w.tpdb.graphqlFailsOn.add(bad.id);
    w.set({ theporndbRecentDays: 7 });
    await w.later(HOUR);
    assert.deepEqual(w.ids(), [...before, ...ids(...shown.filter((s) => s !== bad))].sort());
    w.tpdb.graphqlFailsOn.clear();
    for (let h = 0; h < 26; h++) await w.later(HOUR);
    assert.ok(w.ids().includes(idOf(bad)));
    assert.equal(w.days().length, days);
  }));

  it("raised while the walk is under way, are paged through too, only those added", withClock(T0, async () => {
    const scenes = [1, 5, 6].map((d) => scene(north, d));
    const w = world(scenes, {}, [...everySite, ...quiet]);
    while (w.days().length < 4) await runBackgroundWork(w, 1);
    w.set({ theporndbRecentDays: 6 });
    await runBackgroundWork(w);
    assert.deepEqual(w.days(), [`>=${dayOf(0)}`, ...[1, 2, 3, 4, 5, 6].map(dayOf)]);
    assert.deepEqual(w.ids(), ids(...scenes));
  }));

  it("with creator sites On, are paged through though the walk is over: the Scene index has no creator's Scene", withClock(T0, async () => {
    const theirs = [1, 3, 5, 0].map((d) => scene(creators[d]!, d));
    const w = world(theirs.slice(0, 3), { creatorSites: "true" });
    await runBackgroundWork(w);
    assert.deepEqual(w.ids(), ids(...theirs.slice(0, 2)));
    w.tpdb.scenes.push(now(theirs[3]!));
    await w.later(HOUR);
    assert.deepEqual(w.ids(), ids(theirs[0]!, theirs[1]!, theirs[3]!), "a new one, from what ThePornDB changed");
    w.set({ theporndbRecentDays: 5 });
    await w.later(HOUR);
    assert.deepEqual(w.ids(), ids(...theirs));
    assert.deepEqual(w.days(), [`>=${dayOf(0)}`, ...[1, 2, 3, 4, 5].map(dayOf)]);
  }));

  it("with StashDB's key too, are the Scenes StashDB lacks, a late one's twin left to StashDB", withClock(T0, async () => {
    const [ours, both] = [scene(meadow, 1), scene(meadow, 2)];
    const w = world([ours, both]);
    const db = new FakeStashDB();
    const twinOf = (s: TpdbScene, k: number) => ({
      ...FakeStashDB.scene(k, T0 - 50 * DAY), title: s.title, release_date: s.date, studio: { id: "5b0c2b1e-0000-4000-8000-0000000000bb", name: "Meadow Films", parent: null },
      performers: [{ as: null, performer: { id: `sp-${k}`, name: s.performers[0]!.name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [] } }],
    });
    db.scenes = [twinOf(both, 1)];
    addStashDB(w, db);
    await runBackgroundWork(w);
    const theirs = () => w.ids().filter((id) => id.startsWith("tpdb-"));
    assert.deepEqual(theirs(), ids(ours));
    const [late, lateToo] = [scene(meadow, 2), scene(meadow, 2)].map((s) => now(s)) as [TpdbScene, TpdbScene];
    w.tpdb.scenes.push(late, lateToo);
    db.scenes = [...db.scenes, twinOf(lateToo, 2)];
    await w.later(HOUR);
    assert.deepEqual(theirs(), ids(ours, late));
    const graphs = w.graphs().length;
    for (let h = 0; h < 26; h++) await w.later(HOUR);
    assert.equal(w.graphs().length, graphs, "one StashDB holds is not asked for again");
  }));

  it("choose from the index what a wider What to import lets in, no day paged through again", withClock(T0, async () => {
    const [short, long] = [Object.assign(scene(north, 2), { duration: 300 }), scene(meadow, 2)];
    const w = world([short, long], { minMinutes: 10 });
    await runBackgroundWork(w);
    const [days, before] = [w.days().length, w.ids().length];
    w.set({ minMinutes: 0 });
    await w.later(HOUR);
    assert.deepEqual([before, w.ids()], [1, ids(short, long)]);
    assert.equal(w.days().length, days);
  }));
});

describe("Whether a ThePornDB Studio is a creator's", () => {
  it("is asked of the list of sites once that is read: a studio with a few series named after it is none", withClock(T0, async () => {
    const w = world([scene(north, 60)]);
    await runBackgroundWork(w);
    const theirs = [scene(series[0]!, 1), scene(series[1]!, 1), scene(lamps[0]!, 1)].map((s) => now(s));
    w.tpdb.scenes.push(...theirs, now(scene(creators[2]!, 1)));
    const before = w.urls().length;
    await w.later(HOUR);
    assert.deepEqual(w.ids(), ids(...theirs));
    assert.deepEqual(w.urls().slice(before).map((u) => u.pathname).filter((p) => !p.startsWith("/changes/")), ["/graphql"]);
    assert.equal(w.kept().find((i) => i.id === idOf(theirs[0]!))?.fields?.network, "Lantern");
  }));
});

describe("A changed Scene with a Performer who has no birth date", () => {
  it("is asked of REST before it goes in, once, and a creator's not at all", withClock(T0, async () => {
    const undated: TpdbPerformer = { ...people[0]!, id: tpdbUuid(7, 2), _id: 7, name: "Person G", extras: { gender: "Female", birthday: null } };
    const w = world([scene(north, 60)]);
    await runBackgroundWork(w);
    const [late, old] = [now(scene(meadow, 1, undated)), now(scene(meadow, 300, undated))];
    w.tpdb.scenes.push(late, old, now(scene(creators[2]!, 1, undated)));
    await w.later(HOUR);
    assert.deepEqual(w.byId().map((u) => `tpdb-${u.pathname.slice(8)}`).sort(), ids(late, old));
    assert.deepEqual(w.ids(), ids(late));
    for (const s of [late, old]) now(s, { title: "Renamed" });
    await w.later(HOUR);
    assert.deepEqual([w.byId().length, w.title(late)], [2, "Renamed"], "listed since, with the same day and Performers");
    now(late, { date: dayOf(2) });
    await w.later(HOUR);
    assert.equal(w.byId().length, 3, "of another day now");
  }));

  it("is asked again while ThePornDB fails on it, and does not hold the others up", withClock(T0, async () => {
    const undated: TpdbPerformer = { ...people[0]!, id: tpdbUuid(7, 2), _id: 7, name: "Person G", extras: { gender: "Female", birthday: null } };
    const w = world([scene(north, 60)]);
    await runBackgroundWork(w);
    const [late, other] = [now(scene(meadow, 1, undated)), now(scene(meadow, 1))];
    w.tpdb.scenes.push(late, other);
    w.tpdb.broken = (url) => (url.pathname === `/scenes/${late.id}` ? 500 : null);
    await w.later(HOUR);
    await w.later(HOUR);
    assert.deepEqual(w.ids(), ids(other));
    w.tpdb.broken = null;
    for (let h = 0; h < 30; h++) await w.later(HOUR);
    assert.deepEqual(w.ids(), ids(late, other));
  }));
});

describe("A gap in ThePornDB's changes", () => {
  it("has the days that ended in it paged through, and the held Scenes of the days fetched again", withClock(T0, async () => {
    const held = scene(north, 0);
    const w = world([held], { theporndbRecentDays: 30, keepUntouchedDays: 60 });
    await runBackgroundWork(w);
    const [days, graphs] = [w.days().length, w.graphs().length];
    // Off for 20 days: ThePornDB lists the changes of the last 14.
    mock.timers.setTime(T0 + 2 * DAY);
    now(held, { title: "Renamed in the gap" });
    const missed = now(scene(meadow, -3));
    w.tpdb.scenes.push(missed);
    await w.later(18 * DAY);
    assert.deepEqual(w.ids(), ids(held, missed));
    assert.equal(w.title(held), "Renamed in the gap");
    const asked = w.days().slice(days);
    assert.equal(asked[0], `>=${dayOf(-20)}`);
    assert.ok(asked.length <= 21, `each day once: ${asked.length}`);
    assert.ok(!asked.includes(dayOf(1)), "none walked before");
    assert.ok(w.graphs().length > graphs);
  }));
});

describe("JAV titles, which the Scene index has not", () => {
  it("are read a day at a time as before, the day's Scenes not", withClock(T0, async () => {
    const w = world([scene(north, 1)], { jav: true });
    const titles = [1, 0].map((d) => ({ ...scene(meadow, d), type: "JAV" }));
    w.tpdb.jav = titles;
    await runBackgroundWork(w);
    const days = w.days().length;
    await w.later(DAY);
    await w.later(HOUR);
    assert.equal(w.days().length, days);
    const jav = w.urls().filter((u) => u.pathname === "/jav").map((u) => u.searchParams.get("date"));
    assert.deepEqual(jav, [1, 2, 3, 0].map(dayOf));
    assert.ok(titles.every((t) => w.ids().includes(idOf(t))));
  }));
});

describe("ThePornDB's turns while the days are imported", () => {
  it("go to the import and to the walk one after the other, and to the hour's changes as they are due", withClock(T0, async () => {
    // Over an hour of days, and 900 sites to ask for besides the list of them.
    const scenes = Array.from({ length: 24 * 750 }, (_, i) => scene(meadow, 1 + (i % 24)));
    const w = world(scenes, { theporndbRecentDays: 24 }, [...everySite, ...Array.from({ length: 900 }, (_, i) => site(1_000 + i, `Studio ${i}`))]);
    const kinds = () => w.urls().map((u) => (u.pathname === "/sites" || u.searchParams.has("site_id") ? "walk" : u.searchParams.has("date") ? "days" : u.pathname.startsWith("/changes") || u.pathname === "/graphql" ? "changes" : "other"));
    while (Date.now() < T0 + 20 * 60_000) await runBackgroundWork(w, 1);
    const early = kinds();
    const share = (of: string[], kind: string) => of.filter((k) => k === kind).length / of.length;
    for (const kind of ["days", "walk"]) assert.ok(share(early, kind) > 0.4, `${kind}: ${share(early, kind)}`);
    while (Date.now() < T0 + 65 * 60_000) await runBackgroundWork(w, 1);
    const hour = kinds().slice(early.length);
    assert.ok(share(hour, "changes") > 0, "beside a long import");
    for (const kind of ["days", "walk"]) assert.ok(share(hour, kind) > 0.35, `${kind}: ${share(hour, kind)}`);
    assert.ok(w.ids().length > 0);
  }));
});
