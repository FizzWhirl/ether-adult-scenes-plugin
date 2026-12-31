// The Catalogue source interface's cases (`src/testing/catalogue-source-cases.ts`), run against
// each adapter: StashDB's over the StashDB fake, ThePornDB's over the ThePornDB fake, JAVStash's over its own.

import assert from "node:assert/strict";
import { it } from "node:test";

import { javStashId, THEPORNDB_PREFIX, thePornDbId } from "../src/catalogue/scene-id.ts";
import { createJavStash, JAVSTASH_GAP_MS } from "../src/javstash/client.ts";
import { javStashSource, withJavStashIds } from "../src/javstash/source.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { stashdbSource } from "../src/stashdb/source.ts";
import { catalogueSourceCases, WORLD_T0, type WorldScene } from "../src/testing/catalogue-source-cases.ts";
import { FakeJavStash } from "../src/testing/fake-javstash.ts";
import { FakeStashDB } from "../src/testing/fake-stashdb.ts";
import { FakeThePornDB, tpdbScene } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { createThePornDB, REQUEST_GAP_MS, type TpdbPerformer, type TpdbSite } from "../src/theporndb/client.ts";
import { memoryIds, thePornDBSource, TPDB_QUERY } from "../src/theporndb/source.ts";

const iso = (minutes: number) => new Date(WORLD_T0 + minutes * 60_000).toISOString();

function stashdbScene(w: WorldScene): StashScene {
  return {
    ...FakeStashDB.scene(0, WORLD_T0),
    id: w.id,
    title: w.title,
    release_date: w.date,
    created: iso(w.created),
    updated: iso(w.updated),
    studio: { id: w.studio.id, name: w.studio.name, parent: w.studio.parent ? { id: w.studio.parent.id, name: w.studio.parent.name } : null },
    performers: w.performers.map((p) => ({ as: null, performer: { id: p.id, name: p.name, disambiguation: null, gender: "FEMALE", aliases: p.aliases ?? [] } })),
    fingerprints: w.phash ? [{ hash: w.phash, algorithm: "PHASH", duration: 600, submissions: 1, reports: 0 }] : [],
  } as StashScene;
}

catalogueSourceCases("StashDB", (world) => {
  const fake = new FakeStashDB();
  fake.scenes = world.map(stashdbScene);
  const asked: string[] = [];
  const scene = fake.scene.bind(fake);
  fake.scene = async (id: string) => (asked.push(id), scene(id));
  return { source: stashdbSource(fake), id: (w) => w, foreignId: `${THEPORNDB_PREFIX}${world[0]!.id}`, askedById: () => asked };
});

// ThePornDB's adapter over the ThePornDB fake: the world's Studios as sites (a child site's
// `parent` the network), each Scene's Performer as the site's own with the shared one as `parent`.
function thePornDBWorld(world: WorldScene[]): FakeThePornDB {
  const fake = new FakeThePornDB(() => WORLD_T0);
  const numbers = new Map<string, number>();
  const number = (uuid: string) => numbers.get(uuid) ?? (numbers.set(uuid, numbers.size + 1), numbers.size);
  const site = (s: { id: string; name: string }, parent?: { id: string; name: string }): TpdbSite => ({
    uuid: s.id, id: number(s.id), parent_id: parent ? number(parent.id) : null, network_id: parent ? number(parent.id) : null, name: s.name, url: null,
    ...(parent ? { parent: site(parent), network: site(parent) } : {}),
  });
  const performer = (p: { id: string; name: string; aliases?: string[] }): TpdbPerformer => ({ id: p.id, _id: number(p.id), name: p.name, disambiguation: null, aliases: p.aliases ?? [] });
  for (const w of world) {
    for (const p of w.performers) if (!fake.performers.some((x) => x.id === p.id)) fake.performers.push(performer(p));
    for (const s of [w.studio, ...(w.studio.parent ? [w.studio.parent] : [])]) if (!fake.sites.some((x) => x.uuid === s.id)) fake.sites.push(site(s, (s as { parent?: { id: string; name: string } }).parent));
  }
  fake.scenes = world.map((w, i) => ({
    ...tpdbScene(i + 1, w.date, WORLD_T0 + w.updated * 60_000),
    id: w.id,
    title: w.title,
    created: new Date(WORLD_T0 + w.created * 60_000).toISOString(),
    site: site(w.studio, w.studio.parent),
    // The site's own Performer, the shared one its parent (as ThePornDB lists a Scene's).
    performers: w.performers.map((p, j) => ({ id: `site-${i}-${j}`, _id: 9000 + i * 10 + j, name: p.name, parent: performer(p) })),
    hashes: w.phash ? [{ hash: w.phash, type: "PHASH", duration: 600 }] : [],
  }));
  return fake;
}

catalogueSourceCases("ThePornDB", (world) => {
  const fake = thePornDBWorld(world);
  const host = new MemoryHost();
  const clock = { t: WORLD_T0 };
  // Each request a turn apart: the cases test what is asked, not the pace (`theporndb-client.test.ts`).
  const tpdb = createThePornDB({ fetch: (r) => fake.fetch(r), kv: host.kv, apiKey: FakeThePornDB.TOKEN, now: () => (clock.t += REQUEST_GAP_MS) });
  const askedById = () => fake.received.flatMap((r) => /\/scenes\/([^/?]+)$/.exec(new URL(r.url).pathname)?.[1] ?? []).map((id) => thePornDbId(id));
  return { source: thePornDBSource(tpdb, memoryIds()), id: (w) => thePornDbId(w), foreignId: world[0]!.id, askedById };
});

// JAVStash's adapter over its client, as an install has it: ids bare on the wire, `javs-` in the plugin.
catalogueSourceCases("JAVStash", (world) => {
  const fake = new FakeJavStash(world.map(stashdbScene));
  const clock = { t: WORLD_T0 };
  const db = withJavStashIds(createJavStash({ http: httpOf(fake.fetch), kv: new MemoryHost().kv, apiKey: FakeJavStash.KEY, now: () => (clock.t += JAVSTASH_GAP_MS) }));
  const askedById = () => fake.asked.flatMap(({ query, variables }) => (/findScene\(/.test(query) ? [javStashId(String(variables.id))] : []));
  return { source: javStashSource(db), id: (w) => javStashId(w), foreignId: world[0]!.id, askedById, noSearch: true };
});

it("gives every id of a JAVStash record its prefix, and asks for none of its searches", async () => {
  const [studio, parent, performer, merged, tag] = [1, 2, 3, 4, 5].map((n) => `7a000000-0000-4000-8000-00000000000${n}`) as [string, string, string, string, string];
  const own = "7a000000-0000-4000-8000-0000000000ff";
  const fake = new FakeJavStash([{
    ...FakeStashDB.scene(1, WORLD_T0), id: own, studio: { id: studio, name: "A Label", parent: { id: parent, name: "A Maker" } },
    performers: [{ as: null, performer: { id: performer, merged_into_id: merged, name: "A Name", disambiguation: null, gender: "FEMALE" } }], tags: [{ id: tag, name: "A Tag" }],
  } as unknown as StashScene]);
  const clock = { t: WORLD_T0 };
  const source = javStashSource(withJavStashIds(createJavStash({ http: httpOf(fake.fetch), kv: new MemoryHost().kv, apiKey: FakeJavStash.KEY, now: () => (clock.t += JAVSTASH_GAP_MS) })));
  const scene = (await source.scene(javStashId(own)))!;
  assert.deepEqual([scene.id, scene.studio!.id, scene.studio!.parent!.id, scene.performers[0]!.performer.id, scene.performers[0]!.performer.merged_into_id, scene.tags[0]!.id], [own, studio, parent, performer, merged, tag].map((id) => `javs-${id}`));
  assert.equal(source.performersByName, undefined, "StashDB's is a search");
});

it("has a Performer of several Scenes of one answer once, and each Scene's credit its own", async () => {
  const [one, other, person] = ["7a000000-0000-4000-8000-0000000000e1", "7a000000-0000-4000-8000-0000000000e2", "7a000000-0000-4000-8000-0000000000e3"] as const;
  const performer = { id: person, name: "A Name", disambiguation: null, gender: "FEMALE", aliases: ["Another Name"], images: [{ url: "https://javstash.org/images/1" }] };
  const fake = new FakeJavStash([one, other].map((id, i) => ({ ...FakeStashDB.scene(i, WORLD_T0), id, performers: [{ as: i === 0 ? "Credited So" : null, performer }] }) as unknown as StashScene));
  const clock = { t: WORLD_T0 };
  const db = withJavStashIds(createJavStash({ http: httpOf(fake.fetch), kv: new MemoryHost().kv, apiKey: FakeJavStash.KEY, now: () => (clock.t += JAVSTASH_GAP_MS) }));
  const [a, b] = (await db.scenesById!([one, other].map(javStashId))).map((s) => s!.performers[0]!) as [StashScene["performers"][number], StashScene["performers"][number]];
  assert.deepEqual([a.as, b.as], ["Credited So", null]);
  assert.deepEqual(a.performer, { ...performer, id: javStashId(person) });
  assert.equal(a.performer, b.performer, "what is found out of them is found out once");
});

it("asks ThePornDB for a gender only by a word it is known to take, and for none when one of those wanted has none", () => {
  assert.deepEqual(TPDB_QUERY.genders(["FEMALE", "MALE"]), { "performer_genders[Female]": 1, "performer_genders[Male]": 1 });
  assert.deepEqual(TPDB_QUERY.genders(["FEMALE", "NON_BINARY"]), {});
  assert.deepEqual(TPDB_QUERY.genders([]), {});
});
