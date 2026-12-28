// Performer search across sources (live StashDB directory + ThePornDB extras).
// - While StashDB's walk into the Scene index goes on, StashDB Performers with a Scene on StashDB are
//   shown and searchable; only those with none are hidden (unless scene_count is asked explicitly).
// - Once it is finished, those with a Scene in the index are.
// - With both StashDB and ThePornDB keys saved, a name search returns StashDB Performers first,
//   then deduplicated ThePornDB-only Performers within the viewer request deadline, and opening
//   one via FindPerformer resolves their details and remembers their name and numeric id.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { handle } from "../src/plugin.ts";
import { indexHeld } from "../src/catalogue/index-writes.ts";
import { answer } from "../src/stash/graphql.ts";
import { StashDBError, type DirectoryQuery, type StashDB, type StashPerformer, type StashStudio, type StashTag } from "../src/stashdb/client.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { PACE_KEY, type TpdbPerformer } from "../src/theporndb/client.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";
import { thePornDBNames } from "../src/theporndb/names.ts";
import { kvIds } from "../src/theporndb/source.ts";
import { FakeThePornDB, tpdbUuid, isThePornDB } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { STASH_GRAPHQL, withClock } from "../src/testing/theporndb-install.ts";
import { indexFilled } from "../src/testing/work.ts";

const T0 = Date.parse("2026-12-20T12:00:00Z");

const stashUuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

function stashPerformer(n: number, over: Partial<StashPerformer> = {}): StashPerformer {
  return {
    id: stashUuid(n),
    name: `Stash Performer ${n}`,
    disambiguation: null,
    aliases: [],
    gender: "FEMALE",
    urls: [],
    birth_date: null,
    death_date: null,
    ethnicity: null,
    country: null,
    eye_color: null,
    hair_color: null,
    height: null,
    cup_size: null,
    band_size: null,
    waist_size: null,
    hip_size: null,
    breast_type: null,
    career_start_year: null,
    career_end_year: null,
    tattoos: null,
    piercings: null,
    images: [],
    scene_count: 10,
    created: new Date(T0 - 1e9 + n * 1000).toISOString(),
    updated: new Date(T0 - 1e9 + n * 1000).toISOString(),
    ...over,
  };
}

function tpdbPerformer(n: number, name: string, extra: Partial<TpdbPerformer> = {}): TpdbPerformer {
  return {
    id: tpdbUuid(n, 2),
    _id: 500 + n,
    name,
    disambiguation: null,
    aliases: [],
    image: `https://thumb.theporndb.net/performers/${n}.jpg`,
    extras: { gender: "Female", birthday: null },
    ...extra,
  };
}

function fakeStashDB(
  all: StashPerformer[],
  opts: { studios?: StashStudio[]; tags?: StashTag[]; failPerformers?: StashDBError } = {},
): StashDB & { asked: DirectoryQuery[]; performersList: StashPerformer[] } {
  const asked: DirectoryQuery[] = [];
  const performersList = [...all];
  return {
    asked,
    performersList,
    performers: async (input: DirectoryQuery) => {
      asked.push(input);
      if (opts.failPerformers) throw opts.failPerformers;
      const byNames = typeof input.names === "string" ? input.names.toLowerCase() : "";
      const byName = typeof input.name === "string" ? input.name.toLowerCase() : "";
      let list = performersList.filter(
        (p) =>
          (!input.gender || p.gender === input.gender) &&
          (!byNames || [p.name, ...p.aliases].some((n) => n.toLowerCase().includes(byNames))) &&
          (!byName || p.name.toLowerCase().includes(byName)),
      );
      if (input.sort === "NAME") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
      if (input.direction === "DESC") list.reverse();
      const start = (input.page - 1) * input.per_page;
      return { count: list.length, performers: list.slice(start, start + input.per_page) };
    },
    performer: async (id: string) => performersList.find((p) => p.id === id) ?? null,
    performersListed: async (ids: string[]) => ids.map((id) => performersList.find((p) => p.id === id) ?? null),
    tagsNamed: async (names: string[]) => names.map((name) => (opts.tags ?? []).find((t) => t.name === name) ?? null),
    studio: async (id: string) => (opts.studios ?? []).find((s) => s.id === id) ?? null,
    tags: async (input: DirectoryQuery) => {
      const tags = opts.tags ?? [];
      const start = (input.page - 1) * input.per_page;
      return { count: tags.length, tags: tags.slice(start, start + input.per_page) };
    },
    names: async () => [],
  } as unknown as StashDB & { asked: DirectoryQuery[]; performersList: StashPerformer[] };
}

async function setupHost(opts: {
  settings: Record<string, unknown>;
  stashPerformers: StashPerformer[];
  tpdb?: FakeThePornDB;
}) {
  const host = new MemoryHost();
  host.secrets.set(API_KEY_SECRET, "stashdb-key");
  if (opts.tpdb) {
    host.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
    (host as unknown as { http: unknown }).http = httpOf((req) => {
      if (isThePornDB(req.url)) return opts.tpdb!.fetch(req);
      return { status: 404, headers: {}, body: "" };
    });
  }
  (host as unknown as { settings: unknown }).settings = { get: () => opts.settings };
  const db = fakeStashDB(opts.stashPerformers);
  return { host, db };
}

const FIND_PERFORMERS_Q = `query FindPerformers($filter: FindFilterType, $performer_filter: PerformerFilterType) {
  findPerformers(filter: $filter, performer_filter: $performer_filter) {
    count
    performers { id name alias_list gender birthdate image_path favorite scene_count created_at }
  }
}`;

const FIND_PERFORMER_Q = `query FindPerformer($id: ID!) {
  findPerformer(id: $id) { id name alias_list gender birthdate image_path favorite scene_count created_at }
}`;

const FIND_STUDIO_Q = `query FindStudio($id: ID!) {
  findStudio(id: $id) { id name scene_count }
}`;

const FIND_TAGS_Q = `query FindTags($filter: FindFilterType) {
  findTags(filter: $filter) { count tags { id name scene_count } }
}`;

function stashStudio(n: number, name: string): StashStudio {
  return {
    id: stashUuid(1000 + n),
    name,
    urls: [],
    images: [],
    performers: { count: 0 },
    parent: null,
    sub_studios: { studios: [] },
    created: new Date(T0 - 1e9).toISOString(),
    updated: new Date(T0 - 1e9).toISOString(),
  };
}

function stashTag(n: number, name: string): StashTag {
  return {
    id: stashUuid(2000 + n),
    name,
    description: null,
    aliases: [],
    created: new Date(T0 - 1e9).toISOString(),
    updated: new Date(T0 - 1e9).toISOString(),
  };
}

/** Five Scenes in the index with this Tag, each of these Performers in one. */
const seedScenes = (host: MemoryHost, tag: string, performers: StashPerformer[] = []) =>
  indexHeld(host, Array.from({ length: 5 }, (_, i) => ({
    id: stashUuid(3000 + i), level: "scene", playable: true, title: `Scene ${i}`,
    hints: { stash: { studio: null, performers: performers[i] ? [{ id: performers[i].id, name: performers[i].name }] : [], urls: [], director: null } },
    fields: { stashId: stashUuid(3000 + i), tags: [tag], ...(performers[i] ? { performerIds: [performers[i].id], performers: [{ name: performers[i].name }] } : {}) },
  })));

async function find(host: MemoryHost, db: StashDB, variables: Record<string, unknown>, answerBy?: number) {
  const res = (await answer(host, { operationName: "FindPerformers", query: FIND_PERFORMERS_Q, variables }, { stashdb: db, names: async () => [], ...(answerBy !== undefined ? { answerBy } : {}) })) as {
    data?: { findPerformers: { count: number; performers: Record<string, unknown>[] } };
    errors?: { message: string }[];
  };
  assert.equal(res.errors, undefined, JSON.stringify(res.errors));
  return res.data!.findPerformers;
}

describe("StashDB's Performers and Tags before any of its Scenes is read, and after", () => {
  it("are its own list at first, without those of no Scene", async () => {
    const held = stashPerformer(1, { name: "Alpha Held", scene_count: 5 });
    const unheld = stashPerformer(2, { name: "Beta Unheld", scene_count: 42, aliases: ["Betsey"] });
    const empty = stashPerformer(3, { name: "Gamma Empty", scene_count: 0 });
    const { host, db } = await setupHost({
      settings: { listGenders: ["FEMALE"] },
      stashPerformers: [held, unheld, empty],
    });

    const browsed = await find(host, db, { filter: { page: 1, per_page: 25, sort: "name" } });
    assert.deepEqual(browsed.performers.map((p) => p.name), ["Alpha Held", "Beta Unheld"]);
    assert.equal(browsed.count, 2);
    assert.equal(db.asked.length, 1, "queries StashDB live");

    const byQ = await find(host, db, { filter: { q: "beta", page: 1, per_page: 25 } });
    assert.deepEqual(byQ.performers.map((p) => p.name), ["Beta Unheld"]);
    assert.equal(db.asked.length, 2);

    const byName = await find(host, db, { filter: { page: 1, per_page: 25 }, performer_filter: { name: { value: "beta", modifier: "INCLUDES" } } });
    assert.deepEqual(byName.performers.map((p) => p.name), ["Beta Unheld"]);
    assert.equal(db.asked.length, 3);

    const byAlias = await find(host, db, { filter: { page: 1, per_page: 25 }, performer_filter: { aliases: { value: "betsey", modifier: "INCLUDES" } } });
    assert.deepEqual(byAlias.performers.map((p) => p.name), ["Beta Unheld"]);
    assert.equal(db.asked.length, 4);
  });

  it("refuse at first a filter StashDB ignores, and one nobody has with a word of Favourites", async () => {
    const blonde = stashPerformer(1, { name: "Alpha Blonde", hair_color: "BLONDE", height: 165, scene_count: 5 });
    const { host, db } = await setupHost({
      settings: { listGenders: ["FEMALE"] },
      stashPerformers: [blonde],
    });

    for (const [performer_filter, says] of [[{ hair_color: { value: "Blonde", modifier: "EQUALS" } }, /hair colour until the first of StashDB's Scenes are read/], [{ height_cm: { value: 160, modifier: "GREATER_THAN" } }, /available on your favourites/]] as const) {
      const res = await answer(host, { operationName: "FindPerformers", variables: { filter: { q: "alpha", page: 1, per_page: 25 }, performer_filter } }, { stashdb: db, names: async () => [] }) as { errors?: { message: string }[] };
      assert.match(res.errors?.[0]?.message ?? "", says);
    }
  });

  it("FindPerformer and FindStudio leave StashDB lookup asks", async () => {
    const p = stashPerformer(10, { name: "Asked Performer" });
    const s = stashStudio(1, "Asked Studio");
    const { host } = await setupHost({
      settings: { listGenders: ["FEMALE"] },
      stashPerformers: [p],
    });
    const db = fakeStashDB([p], { studios: [s] });

    const perfRes = (await answer(host, { operationName: "FindPerformer", query: FIND_PERFORMER_Q, variables: { id: p.id } }, { stashdb: db, names: async () => [] })) as {
      data: { findPerformer: { id: string; name: string } };
    };
    assert.equal(perfRes.data.findPerformer.id, p.id);

    const missingId = stashUuid(9999);
    await answer(host, { operationName: "FindPerformer", query: FIND_PERFORMER_Q, variables: { id: missingId } }, { stashdb: db, names: async () => [] });

    const studioRes = (await answer(host, { operationName: "FindStudio", query: FIND_STUDIO_Q, variables: { id: s.id } }, { stashdb: db, names: async () => [] })) as {
      data: { findStudio: { id: string; name: string } };
    };
    assert.equal(studioRes.data.findStudio.id, s.id);

    const asks = await host.kv.list("lookups/ask/stashdb/");
    assert.ok(asks.includes(`lookups/ask/stashdb/performer/${p.id.toLowerCase()}`), `expected performer ask, got ${asks.join(", ")}`);
    assert.ok(asks.includes(`lookups/ask/stashdb/studio/${s.id.toLowerCase()}`), `expected studio ask, got ${asks.join(", ")}`);
    assert.ok(!asks.includes(`lookups/ask/stashdb/performer/${missingId.toLowerCase()}`), "missing Performer must not queue ask");
  });

  it("are the lists' own once Scenes are read: those with one, no lookup asks, and no empty Tags", async () => {
    const held = stashPerformer(1, { name: "Alpha Held", scene_count: 5 });
    const unheld = stashPerformer(2, { name: "Beta Unheld", scene_count: 42 });
    const studio = stashStudio(1, "A Studio");
    const heldTag = stashTag(1, "Held Tag");
    const emptyTag = stashTag(2, "Empty Tag");
    const { host } = await setupHost({
      settings: { listGenders: ["FEMALE"] },
      stashPerformers: [held, unheld],
    });
    const wholeDb = fakeStashDB([held, unheld], { studios: [studio], tags: [heldTag, emptyTag] });
    await indexFilled(host);
    await seedScenes(host, "Held Tag", [held, unheld]);

    const browsed = await find(host, wholeDb, { filter: { page: 1, per_page: 25, sort: "name" } });
    assert.deepEqual(browsed.performers.map((p) => p.name), ["Alpha Held", "Beta Unheld"]);

    const searched = await find(host, wholeDb, { filter: { q: "alpha", page: 1, per_page: 25 } });
    assert.deepEqual(searched.performers.map((p) => p.name), ["Alpha Held"]);
    assert.equal(wholeDb.asked.length, 0, "StashDB is asked for no list");

    await answer(host, { operationName: "FindPerformer", query: FIND_PERFORMER_Q, variables: { id: held.id } }, { stashdb: wholeDb, names: async () => [] });
    await answer(host, { operationName: "FindStudio", query: FIND_STUDIO_Q, variables: { id: studio.id } }, { stashdb: wholeDb, names: async () => [] });
    assert.deepEqual(await host.kv.list("lookups/ask/stashdb/"), [], "nothing to look up");

    const tagsRes = (await answer(host, { operationName: "FindTags", query: FIND_TAGS_Q, variables: { filter: { page: 1, per_page: 25 } } }, { stashdb: wholeDb, names: async () => [] })) as {
      data: { findTags: { count: number; tags: { name: string }[] } };
    };
    assert.deepEqual(tagsRes.data.findTags.tags.map((t) => t.name), ["Held Tag"]);
  });
});

describe("Performer search with both StashDB and ThePornDB keys saved", () => {
  it("never errors when ThePornDB is paced, cooling down, unreachable, or past deadline", withClock(T0, async () => {
    const tpdb = new FakeThePornDB(() => Date.now());
    tpdb.performers = [tpdbPerformer(1, "Nova Extra")];
    const s = stashPerformer(1, { name: "Nova Stash" });
    const { host, db } = await setupHost({
      settings: { listGenders: ["FEMALE"] },
      stashPerformers: [s],
      tpdb,
    });

    // Past deadline: ThePornDB not even called.
    const pastDeadline = await find(host, db, { filter: { q: "nova", page: 1, per_page: 25 } }, Date.now() - 100);
    assert.deepEqual(pastDeadline.performers.map((p) => p.name), ["Nova Stash"]);
    assert.equal(tpdb.received.length, 0);

    // Paced / cooling down: returns StashDB alone.
    await host.kv.put(PACE_KEY, JSON.stringify({ v: 1, next: Date.now() + 60_000, until: Date.now() + 60_000, cooldownMs: 60_000 }));
    const cooled = await find(host, db, { filter: { q: "nova", page: 1, per_page: 25 } });
    assert.deepEqual(cooled.performers.map((p) => p.name), ["Nova Stash"]);

    // Unreachable: returns StashDB alone.
    await host.kv.delete(PACE_KEY);
    tpdb.down = "network down";
    const down = await find(host, db, { filter: { q: "nova", page: 1, per_page: 25 } });
    assert.deepEqual(down.performers.map((p) => p.name), ["Nova Stash"]);
  }));

  it("FindPerformer resolves a ThePornDB-only Performer even with both keys saved, and remembers name and numeric _id", withClock(T0, async () => {
    const tpdb = new FakeThePornDB(() => Date.now());
    const p = tpdbPerformer(7, "Solo Tpdb", { _id: 777, aliases: ["SoloT"], extras: { gender: "Female", birthday: "1996-02-03" } });
    tpdb.performers = [p];
    const { host } = await setupHost({
      settings: { listGenders: ["FEMALE"] },
      stashPerformers: [],
      tpdb,
    });

    const id = `tpdb-${p.id}`;
    const reply = await handle({ method: "POST", path: STASH_GRAPHQL, headers: { "X-Ether-Viewer": "12" }, body: JSON.stringify({ operationName: "FindPerformer", query: FIND_PERFORMER_Q, variables: { id } }) }, host);
    const body = (typeof reply.body === "string" ? JSON.parse(reply.body) : reply.body) as { data: { findPerformer: Record<string, unknown> }; errors?: unknown };
    assert.equal(body.errors, undefined);
    assert.equal(body.data.findPerformer.id, id);
    assert.equal(body.data.findPerformer.name, "Solo Tpdb");
    assert.equal(body.data.findPerformer.gender, "FEMALE");
    assert.equal(body.data.findPerformer.birthdate, "1996-02-03");
    assert.equal(body.data.findPerformer.image_path, p.image);
    assert.deepEqual(body.data.findPerformer.alias_list, ["SoloT"]);
    assert.equal((await thePornDBNames(host, "performer", [id])).get(id), "Solo Tpdb");
    assert.equal(await kvIds(host.kv).get(`performers/${p.id.toLowerCase()}`), 777);
  }));
});
