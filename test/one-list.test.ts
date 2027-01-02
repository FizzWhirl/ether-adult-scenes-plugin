// The Performers, Studios and Tags of every Catalogue source as one list (docs/scene-index/spec.md, "The lists"), as StashFlow and Kodi ask for it.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import type { NameKind } from "../src/catalogue/kind.ts";
import { JAV_TAG } from "../src/catalogue/type-tags.ts";
import { readTables } from "../src/directory/state.ts";
import { blobsOf } from "../src/directory/table.ts";
import { restartInstanceForTest } from "../src/instance-memory.ts";
import { JAVSTASH_KEY_SECRET } from "../src/javstash/key.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { credit, DAY, HOUR, javs, type JavStashInstall, javStashInstall, maker, T0, tag, theirs } from "../src/testing/javstash-install.ts";
import { listPage, namesIn } from "../src/testing/lists.ts";
import { stashGraphQL, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbPerformer, TpdbSite } from "../src/theporndb/client.ts";

const id = (n: number) => `5b0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const KINDS: NameKind[] = ["performer", "studio", "tag"];

/** StashDB's Scene `n`, of these Performers. */
const onStashDb = (n: number, performers: StashScene["performers"], studio: string, tags: string[]): StashScene => ({
  ...FakeStashDB.scene(n, T0 - 5 * DAY), title: `Pier ${n}`, release_date: `2026-12-1${n}`, studio: { id: id(studio.length + 100), name: studio, parent: null }, performers,
  tags: tags.map((name) => ({ id: id(name.length + 200), name })),
});
const by = (n: number, name: string, over: object = {}): StashScene["performers"][number] =>
  ({ as: null, performer: { id: id(n), name, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null, aliases: [], birth_date: "1996-02-03", ...over } }) as never;
const theirPerson = (n: number, name: string, birthday: string, gender = "Female"): TpdbPerformer => ({ id: tpdbUuid(n, 2), _id: n, name, disambiguation: null, aliases: [], extras: { gender, birthday, birthday_type: null, links: {} } });
const site = (n: number, name: string): TpdbSite => ({ uuid: tpdbUuid(n, 1), id: n, parent_id: null, network_id: null, name, url: null });
const from = (n: number, of: TpdbPerformer[], at: TpdbSite, tags: string[]) =>
  ({ ...tpdbScene(n, "2026-12-10"), site: at, performers: of.map((p) => ({ id: tpdbUuid(p._id + 1000, 3), _id: p._id + 1000, name: p.name, parent: p })), tags: tags.map((name) => ({ id: name.length, uuid: tpdbUuid(name.length, 4), name })) });

type Name = "stashdb" | "javstash" | "theporndb";
const SAKURA = theirPerson(1, "Sakura Pier", "1996-02-03");
/** Each source has Sakura Pier, Studio Harbour and Tag Quay, and one of each that is its alone. */
async function installed(sources: readonly Name[], settings: Record<string, unknown> = {}): Promise<JavStashInstall & { stashdb: FakeStashDB; theporndb: FakeThePornDB }> {
  const stashdb = new FakeStashDB();
  stashdb.scenes = [onStashDb(1, [by(1, "Sakura Pier")], "Harbour", ["Quay"]), onStashDb(2, [by(1, "Sakura Pier"), by(2, "Anna Dock", { birth_date: "1990-05-05" })], "Dock Works", ["Quay", "Sunset"])];
  const theporndb = new FakeThePornDB(() => Date.now());
  const theo = theirPerson(3, "Theo Mole", "1985-01-01", "Male");
  theporndb.performers = [SAKURA, theo];
  theporndb.sites = [site(30, "Harbour"), site(31, "Mole Films")];
  theporndb.scenes = [from(1, [SAKURA], theporndb.sites[0]!, ["Quay"]), from(2, [theo], theporndb.sites[1]!, ["Pontoon"])];
  const sakura = credit(1, "桜", { aliases: ["Sakura Pier", "旧港"] });
  const w = javStashInstall([
    theirs(1, { performers: [sakura], studio: maker(61, "Harbour"), tags: [tag(71, "Quay")] }),
    theirs(2, { performers: [credit(2, "空", { aliases: ["Minato Sora", "古川"], birth_date: "1999-09-09" })], studio: maker(62, "波止場"), tags: [tag(72, "夕日")] }),
  ], { ...(sources.includes("stashdb") ? { stashdb } : {}), ...(sources.includes("theporndb") ? { theporndb } : {}), settings });
  if (!sources.includes("javstash")) w.h.secrets.delete(JAVSTASH_KEY_SECRET);
  await w.work();
  mock.timers.setTime(Date.now() + 2 * 60_000);
  restartInstanceForTest(w.h);
  return Object.assign(w, { stashdb, theporndb });
}
const WITH: readonly (readonly Name[])[] = [["stashdb"], ["javstash"], ["theporndb"], ["stashdb", "javstash"], ["stashdb", "theporndb"], ["javstash", "theporndb"], ["stashdb", "javstash", "theporndb"]];
/** Whose Sakura is shown. */
const SHOWN: Record<Name, string> = { stashdb: id(1), javstash: javs(1), theporndb: `tpdb-${SAKURA.id}` };
const OWN: Record<Name, Record<NameKind, string>> = {
  stashdb: { performer: "Anna Dock", studio: "Dock Works", tag: "Sunset" },
  javstash: { performer: "Minato Sora", studio: "波止場", tag: "夕日" },
  theporndb: { performer: "Theo Mole", studio: "Mole Films", tag: "Pontoon" },
};
const SHARED: Record<NameKind, string> = { performer: "Sakura Pier", studio: "Harbour", tag: "Quay" };
const star = (w: JavStashInstall, id: string, favorite: boolean) =>
  stashGraphQL(w, "UpdatePerformerFavorite", "mutation UpdatePerformerFavorite($id: ID!, $favorite: Boolean!) { performerUpdate(input: { id: $id, favorite: $favorite }) { id favorite } }", { id, favorite });

/** The Tags of the plugin's own a list begins with: JAVStash's titles are JAV. */
const ownOf = (kind: NameKind): number => (kind === "tag" ? 1 : 0);

/** Kodi's own question for a list: no operation to go by, everything at once, those with Scenes. */
async function inKodi(w: JavStashInstall, kind: NameKind): Promise<{ count: number; names: string[] }> {
  const [field, criterion, type] = { performer: ["performers", "performer_filter", "PerformerFilterType"], studio: ["studios", "studio_filter", "StudioFilterType"], tag: ["tags", "tag_filter", "TagFilterType"] }[kind];
  const name = `find${field![0]!.toUpperCase()}${field!.slice(1)}`;
  const query = `query ${name}($filter: FindFilterType, $${criterion}: ${type}) { ${name}(filter: $filter, ${criterion}: $${criterion}) { count ${field} { id name scene_count } } }`;
  const got = (await stashGraphQL(w, name, query, { filter: { per_page: -1, sort: "name" }, [criterion!]: { scene_count: { modifier: "GREATER_THAN", value: 0 } } }))[name] as { count: number } & Record<string, { name: string }[]>;
  return { count: got.count, names: got[field!]!.map((r) => r.name) };
}

describe("the lists of Performers, Studios and Tags", () => {
  for (const sources of WITH) {
    it(`have everybody of ${sources.join(", ")} once, in StashFlow and Kodi`, withClock(T0, async () => {
      const w = await installed(sources);
      for (const kind of KINDS) {
        const names = [SHARED[kind], ...sources.map((s) => OWN[s][kind]), ...(kind === "tag" && sources.includes("javstash") ? [JAV_TAG] : [])];
        const byName = await listPage(w, kind, { sort: "name" });
        assert.deepEqual([byName.count, [...namesIn(byName)].sort()], [names.length, [...names].sort()], kind);
        assert.deepEqual(await inKodi(w, kind), { count: names.length, names: namesIn(byName) }, kind);
        const byScenes = await listPage(w, kind, { sort: "scenes_count", direction: "DESC" });
        // One a source, and in StashDB a second for two of them.
        assert.equal(byScenes.rows.find((r) => r.name === SHARED[kind])!.scene_count, sources.length + (sources.includes("stashdb") && kind !== "studio" ? 1 : 0), kind);
        if (sources.length > 1) assert.equal(byScenes.rows.find((r) => r.name !== JAV_TAG)!.name, SHARED[kind], kind);
        const paged = [];
        for (let page = 1; page <= names.length; page++) paged.push(...(await listPage(w, kind, { sort: "name", per_page: 1, page })).rows);
        assert.deepEqual(paged, byName.rows, `${kind}, a page a row`);
      }
      const [sakura] = (await listPage(w, "performer", { q: "Sakura" })).rows;
      assert.equal(sakura!.id, SHOWN[sources[0]!]);
    }));
  }

  it("are searched by every source's names, Latin or not, an old one too, the whole name first", withClock(T0, async () => {
    const w = await installed(WITH.at(-1)!);
    for (const [q, found] of [["桜", "Sakura Pier"], ["旧港", "Sakura Pier"], ["sakura", "Sakura Pier"], ["古川", "Minato Sora"], ["空", "Minato Sora"], ["sora minato", "Minato Sora"], ["mole", "Theo Mole"], ["dock", "Anna Dock"]] as const) assert.deepEqual(namesIn(await listPage(w, "performer", { q })), [found], q);
    assert.deepEqual(namesIn(await listPage(w, "studio", { q: "波止" })), ["波止場"]);
    w.stashdb.scenes.push(onStashDb(3, [by(11, "Dockery", { birth_date: null }), by(12, "Dock", { birth_date: null }), by(13, "Lee Dock", { birth_date: null })], "Harbour", []), onStashDb(4, [by(13, "Lee Dock", { birth_date: null })], "Harbour", []));
    for (let day = 0; day < 2; day++) {
      mock.timers.setTime(Date.now() + DAY);
      await w.work();
    }
    assert.deepEqual(namesIn(await listPage(w, "performer", { q: "dock" })), ["Dock", "Dockery", "Lee Dock", "Anna Dock"]);
  }));

  it("are sorted and filtered over the whole, what nobody knows last or left out", withClock(T0, async () => {
    const w = await installed(WITH.at(-1)!);
    const names = async (filter: Record<string, unknown>, criteria = {}) => namesIn(await listPage(w, "performer", filter, criteria));
    assert.deepEqual(await names({ sort: "birthdate", direction: "ASC" }), ["Theo Mole", "Anna Dock", "Sakura Pier", "Minato Sora"]);
    assert.deepEqual(await names({ sort: "birthdate", direction: "DESC" }), ["Minato Sora", "Sakura Pier", "Anna Dock", "Theo Mole"]);
    assert.deepEqual(await names({ sort: "name" }, { gender: { value_list: ["MALE"], modifier: "INCLUDES" } }), ["Theo Mole"]);
    assert.deepEqual(await names({ sort: "name" }, { scene_count: { value: 1, modifier: "GREATER_THAN" } }), ["Sakura Pier"]);
    assert.deepEqual(await names({ sort: "name" }, { birthdate: { value: "1995-01-01", modifier: "GREATER_THAN" } }), ["Minato Sora", "Sakura Pier"]);
    assert.deepEqual(await names({ sort: "name" }, { aliases: { value: "古川", modifier: "INCLUDES" } }), ["Minato Sora"]);
    const random = await names({ sort: "random_7" });
    assert.deepEqual([[...random].sort(), await names({ sort: "random_7" })], [["Anna Dock", "Minato Sora", "Sakura Pier", "Theo Mole"], random]);
  }));

  it("show the genders the Owner shows, of every source", withClock(T0, async () => {
    const w = await installed(WITH.at(-1)!, { listGenders: ["FEMALE"] });
    const { count, rows } = await listPage(w, "performer");
    assert.deepEqual([count, rows.some((r) => r.name === "Theo Mole")], [3, false]);
  }));

  it("have one star for one person, set and taken by any source's id", withClock(T0, async () => {
    const w = await installed(WITH.at(-1)!);
    const ids = Object.values(SHOWN);
    for (const [on, off] of [[ids[2]!, ids[0]!], [ids[0]!, ids[1]!], [ids[1]!, ids[2]!]] as const) {
      await star(w, on, true);
      assert.deepEqual((await listPage(w, "performer", {}, { filter_favorites: true })).rows.map((r) => [r.id, r.favorite]), [[SHOWN.stashdb, true]]);
      await star(w, off, false);
      assert.equal((await listPage(w, "performer", {}, { filter_favorites: true })).count, 0);
      assert.equal((await listPage(w, "performer", { q: "Sakura" })).rows[0]!.favorite, false);
    }
  }));

  it("bring the history of every source for a star, without a search before", withClock(T0, async () => {
    const w = await installed(WITH.at(-1)!, { javstashRecentDays: 0 });
    await star(w, SHOWN.stashdb, true);
    await w.post("/ether/action/start-import");
    await w.runNow();
    await w.work();
    const held = w.held();
    for (const one of [w.stashdb.scenes[0]!.id, javs(1), `tpdb-${tpdbUuid(1)}`]) assert.ok(held.includes(one), one);
  }));

  it("sort by the other names once the Owner chooses them, with no walk and nothing asked", withClock(T0, async () => {
    const w = await installed(["javstash"]);
    assert.deepEqual(namesIn(await listPage(w, "performer", { sort: "name" })), ["Minato Sora", "Sakura Pier"]);
    w.settings.javstashLanguage = "javstash";
    const before = w.at.length;
    await w.work(20);
    assert.deepEqual(namesIn(await listPage(w, "performer", { sort: "name" })), ["桜", "空"]);
    assert.equal(w.at.length - before, 1, "the page's rows alone");
  }));
});

describe("what a list asks and needs", () => {
  it("is one request a source at most for a page, and none for the next look or the total", withClock(T0, async () => {
    const w = await installed(WITH.at(-1)!);
    let stashdb = 0;
    for (const name of ["performers", "performersById", "studios", "studiosNamed", "tags", "tagsNamed", "names"] as const) {
      const real = (w.stashdb as unknown as Record<string, (...of: unknown[]) => unknown>)[name]?.bind(w.stashdb);
      if (real) (w.stashdb as unknown as Record<string, unknown>)[name] = (...of: unknown[]) => (stashdb++, real(...of));
    }
    for (const kind of KINDS) {
      const before = [stashdb, w.at.length, w.theporndb.received.length];
      const first = await listPage(w, kind, { sort: "name" });
      const asked = [stashdb, w.at.length, w.theporndb.received.length].map((n, i) => n - before[i]!);
      assert.ok(asked.every((n) => n <= 1), `${kind}: ${asked.join()}`);
      restartInstanceForTest(w.h);
      const { length } = w.at;
      assert.deepEqual(await listPage(w, kind, { sort: "name" }), first);
      assert.equal(w.at.length, length, kind);
    }
  }));

  it("is the one before when Ether lost a file of it, with nobody gone, and is made again when both are lost", withClock(T0, async () => {
    const w = await installed(WITH.at(-1)!);
    const lose = async (kind: NameKind, all: boolean) => {
      const { now, before } = await readTables(w.h, kind);
      const kept = all || !before ? [] : blobsOf(before.head);
      for (const ref of blobsOf(now!.head)) if (!kept.includes(ref)) await w.h.cache.delete(ref);
      restartInstanceForTest(w.h);
    };
    for (const kind of KINDS) {
      assert.ok((await readTables(w.h, kind)).before, kind);
      await lose(kind, false);
      assert.equal((await listPage(w, kind)).count, 4 + ownOf(kind), kind);
    }
    for (const kind of KINDS) await lose(kind, true);
    for (const kind of KINDS) await listPage(w, kind);
    for (let i = 0; i < 3; i++) {
      await w.work();
      mock.timers.setTime(Date.now() + HOUR);
    }
    for (const kind of KINDS) {
      const { count, rows } = await listPage(w, kind);
      assert.deepEqual([count, rows.every((r) => r.name !== "" && r.scene_count > 0)], [4 + ownOf(kind), true], kind);
    }
  }));

  it("grows with a walk, of whom is known so far", withClock(T0, async () => {
    const scenes = Array.from({ length: 5_000 }, (_, i) => theirs(i + 1, { performers: [credit(1000 + i, `人物${i}`, { birth_date: null })] }));
    const w = javStashInstall(scenes);
    const counts: number[] = [];
    for (let i = 0; i < 400 && counts.at(-1) !== 5_000; i++) {
      await w.work(1);
      const { count, rows } = await listPage(w, "performer", { page: 1 });
      assert.equal(rows.length, Math.min(40, count));
      if (count !== counts.at(-1)) counts.push(count);
    }
    assert.equal(counts.at(-1), 5_000);
    assert.ok(counts.length > 2 && counts.every((n, i) => i === 0 || n > counts[i - 1]!), counts.join());
  }));
});

describe("who is new to the lists", () => {
  const fresh = () => onStashDb(5, [by(50, "Nell Buoy", { birth_date: null })], "Buoy Films", ["Fog"]);

  it("is found as soon as their Scene is read, and through every table made after", withClock(T0, async () => {
    const w = await installed(["stashdb", "javstash"]);
    w.stashdb.scenes.push(fresh());
    mock.timers.setTime(Date.now() + 2 * HOUR);
    let seen = false;
    const tables = new Set<number>();
    for (let step = 0; step < 60; step++) {
      await w.work(1);
      const found = (await listPage(w, "performer", { q: "Buoy" })).count === 1;
      assert.ok(found || !seen, `gone at step ${step}`);
      seen ||= found;
      assert.equal((await listPage(w, "performer", { q: "Sakura" })).count, 1);
      tables.add((await readTables(w.h, "performer")).now?.head.at ?? 0);
      if (step % 10 === 9) mock.timers.setTime(Date.now() + 13 * HOUR);
    }
    assert.ok(seen && tables.size > 1, `${tables.size} tables`);
    assert.deepEqual([(await listPage(w, "studio", { q: "Buoy" })).count, (await listPage(w, "tag", { q: "Fog" })).count], [1, 1]);
  }));

  it("leaves a list being scrolled as it began", withClock(T0, async () => {
    const w = await installed(["stashdb", "javstash"]);
    const first = await listPage(w, "performer", { sort: "name", per_page: 2, page: 1 });
    w.stashdb.scenes.push(onStashDb(5, [by(50, "Aaron Buoy", { birth_date: null })], "Buoy Films", []));
    mock.timers.setTime(Date.now() + 5 * 60_000);
    await w.h.kv.put("catalogue/sync-asked", "1");
    await w.work();
    const second = await listPage(w, "performer", { sort: "name", per_page: 2, page: 2 });
    assert.deepEqual([...namesIn(first), ...namesIn(second)], ["Anna Dock", "Minato Sora", "Sakura Pier"]);
  }));

  it("leaves the table there is when the storage is full, and is found beside it", withClock(T0, async () => {
    const w = await installed(["stashdb", "javstash"]);
    const before = (await readTables(w.h, "performer")).now!.head;
    w.stashdb.scenes.push(fresh());
    mock.timers.setTime(Date.now() + 2 * HOUR);
    await w.work();
    w.h.durableQuotaBytes = 0;
    mock.timers.setTime(Date.now() + 2 * DAY);
    await w.work(300).catch(() => undefined);
    restartInstanceForTest(w.h);
    assert.ok((await readTables(w.h, "performer")).now!.head.at >= before.at);
    assert.deepEqual([...namesIn(await listPage(w, "performer", { sort: "name" }))], ["Anna Dock", "Minato Sora", "Nell Buoy", "Sakura Pier"]);
    w.h.durableQuotaBytes = 1 << 30;
    mock.timers.setTime(Date.now() + DAY);
    await w.work(300);
    assert.equal((await listPage(w, "performer")).count, 4);
  }));
});

describe("whom no Scene is listed of any more", () => {
  it("is in no list from the next look on, a page full without them, and back with the card", withClock(T0, async () => {
    const w = await installed(["stashdb", "javstash", "theporndb"]);
    w.settings["integration.theporndb.enabled"] = false;
    for (const kind of KINDS) {
      const { rows } = await listPage(w, kind, { sort: "name", per_page: 2 });
      assert.deepEqual([rows.length, rows.some((r) => r.scene_count === 0)], [2 + ownOf(kind), false], kind);
    }
    const at = Date.now();
    await w.work(12);
    assert.ok(Date.now() - at < HOUR);
    for (const kind of KINDS) {
      const { count, rows } = await listPage(w, kind);
      assert.deepEqual([count, rows.some((r) => r.name === OWN.theporndb[kind] || r.scene_count === 0)], [3 + ownOf(kind), false], kind);
    }
    w.settings["integration.theporndb.enabled"] = true;
    await w.work(40);
    for (const kind of KINDS) assert.equal((await listPage(w, kind)).count, 4 + ownOf(kind), kind);
  }));

  it("stays known while a source does not answer, with what is known here", withClock(T0, async () => {
    const w = await installed(WITH.at(-1)!);
    w.site.down = true;
    w.stashdb.scenes = [];
    w.theporndb.down = "context deadline exceeded";
    for (const kind of KINDS) assert.equal((await listPage(w, kind)).count, 4 + ownOf(kind), kind);
    assert.deepEqual(namesIn(await listPage(w, "performer", { q: "桜" })), ["Sakura Pier"]);
  }));
});
