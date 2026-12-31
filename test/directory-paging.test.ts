// The lists of Performers and Tags before the index has told of anybody: the source's own, each page full though rows of it are left out.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DirectoryQuery, StashDB, StashPerformer, StashTag } from "../src/stashdb/client.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";
import type { TpdbPerformer } from "../src/theporndb/client.ts";
import { rowsListed } from "../src/testing/lists.ts";
import { FakeThePornDB, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { withClock } from "../src/testing/theporndb-install.ts";

const T0 = Date.parse("2026-12-22T12:00:00Z");
const stashUuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function performer(n: number, over: Partial<StashPerformer> = {}): StashPerformer {
  return {
    id: stashUuid(n),
    name: `Performer ${String(n).padStart(3, "0")}`,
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
    scene_count: 5,
    created: new Date(T0 - 1e9 + n * 1000).toISOString(),
    updated: new Date(T0 - 1e9 + n * 1000).toISOString(),
    ...over,
  };
}

function tag(n: number, name: string): StashTag {
  return {
    id: stashUuid(5000 + n),
    name,
    description: null,
    aliases: [],
    created: new Date(T0 - 1e9).toISOString(),
    updated: new Date(T0 - 1e9).toISOString(),
  };
}

function fakeDb(performers: StashPerformer[], tags: StashTag[] = []): StashDB {
  return {
    performers: async (input: DirectoryQuery) => {
      const list = performers.filter((p) => !input.gender || p.gender === input.gender);
      const start = (input.page - 1) * input.per_page;
      return { count: list.length, performers: list.slice(start, start + input.per_page) };
    },
    performer: async (id: string) => performers.find((p) => p.id === id) ?? null,
    tags: async (input: DirectoryQuery) => {
      const start = (input.page - 1) * input.per_page;
      return { count: tags.length, tags: tags.slice(start, start + input.per_page) };
    },
    names: async () => [],
  } as unknown as StashDB;
}

const WOMEN = ["FEMALE", "TRANSGENDER_FEMALE"];

describe("a list before anybody is known", () => {
  it("fills StashDB's pages when only some genders are shown", async () => {
    const genders = ["MALE", "FEMALE", "TRANSGENDER_FEMALE", "NON_BINARY"];
    const db = fakeDb(Array.from({ length: 16 }, (_, i) => performer(i + 1, { gender: genders[i % genders.length]! })));
    const host = new MemoryHost();
    const pages = [];
    for (const n of [1, 2, 3]) pages.push(await rowsListed(host, db, "performer", { page: n, per_page: 3 }, { shown: WOMEN }));
    assert.deepEqual(pages.map((p) => p.rows.length), [3, 3, 2]);
    assert.equal(pages[0]!.count, 8);
    assert.equal(new Set(pages.flatMap((p) => p.rows.map((r) => r.id))).size, 8);
  });

  it("reads only the StashDB pages a deep page shows, and answers a jump far down the list", async () => {
    const db = fakeDb(Array.from({ length: 20_000 }, (_, i) => performer(i + 1, { gender: i % 2 ? "MALE" : "FEMALE" })));
    const host = new MemoryHost();
    let asked = 0;
    const real = db.performers.bind(db);
    db.performers = (input) => (asked++, real(input));
    const jump = await rowsListed(host, db, "performer", { page: 300, per_page: 25 }, { shown: WOMEN });
    assert.equal(jump.rows.length, 25);
    assert.ok(asked <= 3, `the jump asked ${asked}`);
    asked = 0;
    const next = await rowsListed(host, db, "performer", { page: 301, per_page: 25 }, { shown: WOMEN });
    assert.equal(next.rows.length, 25);
    assert.ok(asked <= 2, `the page after it asked ${asked}`);
    assert.equal(next.rows.filter((r) => jump.rows.some((j) => j.id === r.id)).length, 0);
  });

  it("has StashDB's Tags", async () => {
    const db = fakeDb([], Array.from({ length: 10 }, (_, i) => tag(i + 1, `Tag ${i + 1}`)));
    const { count, rows } = await rowsListed(new MemoryHost(), db, "tag", { page: 2, per_page: 4 });
    assert.deepEqual([count, rows.map((r) => r.name)], [10, ["Tag 5", "Tag 6", "Tag 7", "Tag 8"]]);
  });

  it("fills ThePornDB's pages when only some genders are shown", withClock(T0, async () => {
    const tpdb = new FakeThePornDB(() => Date.now());
    tpdb.performers = Array.from({ length: 35 }, (_, i): TpdbPerformer => ({
      id: tpdbUuid(i + 1, 2), _id: 101 + i, name: `Tpdb ${String(i + 1).padStart(2, "0")}`, disambiguation: null, aliases: [], image: null, extras: { gender: i % 2 ? "Female" : "Male", birthday: null },
    }));
    const host = new MemoryHost();
    host.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
    (host as unknown as { http: unknown }).http = httpOf((req) => tpdb.fetch(req));
    const p1 = await rowsListed(host, undefined, "performer", { page: 1, per_page: 10 }, { shown: ["FEMALE"] });
    const p2 = await rowsListed(host, undefined, "performer", { page: 2, per_page: 10 }, { shown: ["FEMALE"] });
    assert.deepEqual([p1.rows.length, p2.rows.length], [10, 7]);
    assert.ok(p1.count >= 17, "an estimate until it is read to its end");
    assert.equal(p2.count, 17);
    assert.equal(new Set([...p1.rows, ...p2.rows].map((r) => r.id)).size, 17);
  }));
});
