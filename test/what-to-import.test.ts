// What to import (`catalogue/filters.ts`): Tags and Studios left out, a shortest length and ages, as the
// settings say them, as each Scene is judged by them, and the names picked for them (`catalogue/import-options.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { filterKey, filtersOfKey, keepsAllOf, keepScene, mayKeepMore, readFilters, type CatalogueFilters } from "../src/catalogue/filters.ts";
import { leftOutNamesNote } from "../src/catalogue/left-out-names.ts";
import { askForImport } from "../src/catalogue/job.ts";
import { catalogueStep } from "../src/testing/catalogue-step.ts";
import { API_KEY_SECRET } from "../src/stashdb/key.ts";
import { KIND } from "../src/catalogue/kind.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB, iso, T0 } from "../src/testing/fake-stashdb.ts";
import { httpOf, MemoryHost } from "../src/testing/memory-host.ts";
import { FakeThePornDB, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { THEPORNDB_KEY_SECRET } from "../src/theporndb/key.ts";
import { importOptions, ranked } from "../src/catalogue/import-options.ts";
import { handle } from "../src/plugin.ts";

const female = { as: null, performer: { id: "p1", name: "A", disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null } };

function scene(n: number, date: string, tags: string[], studio: { id: string; name: string; parent?: { id: string; name: string } }, duration = 1800): StashScene {
  const s = FakeStashDB.scene(n, T0 - n * 60_000);
  return {
    ...s,
    release_date: date,
    duration,
    performers: [female],
    tags: tags.map((t) => ({ id: `t-${t}`, name: t })),
    studio: { id: studio.id, name: studio.name, parent: studio.parent ? { ...studio.parent } : null },
  } as StashScene;
}

/** The day this many before T0. */
const day = (n: number) => iso(T0 - n * 86_400_000).slice(0, 10);
const vixen = { id: "st-v", name: "Vixen" };
const sub = { id: "st-s", name: "Sub Studio", parent: { id: "st-n", name: "Big Network" } };
const scenes = [
  scene(1, day(0), ["Blowjob"], vixen),
  scene(2, day(1), ["Blowjob"], vixen),
  scene(3, day(2), ["Virtual Reality"], vixen),
  scene(4, day(3), ["Anal"], sub),
  scene(5, day(4), ["Solo"], vixen, 120),
  scene(6, day(5), ["Solo"], { id: "st-n", name: "Big Network" }),
];

function setup(settings: Record<string, unknown>) {
  const db = new FakeStashDB();
  db.scenes = scenes;
  const host = new MemoryHost();
  host.secrets.set(API_KEY_SECRET, "key");
  (host as unknown as { settings: unknown }).settings = { get: () => settings };
  return { db, host };
}

async function run(host: MemoryHost, db: FakeStashDB) {
  let t = T0;
  for (let i = 0; i < 200; i++) {
    const step = await catalogueStep(host, { stashdb: db, now: () => iso((t += 1000)) });
    if (step.done || step.continueInMs === undefined) return step;
  }
  throw new Error("did not finish");
}

const CHOSEN = { recentDays: 365, excludeTags: ["Virtual Reality"], excludeStudios: ["Big Network"], minMinutes: 5 };

describe("What to import", () => {
  it("reads the Tags, Studios and length from the settings, and keeps them in the filter key", async () => {
    const { host } = setup(CHOSEN);
    const f = await readFilters(host);
    assert.deepEqual(f.noTags, ["Virtual Reality"]);
    assert.deepEqual(f.noStudios, ["Big Network"]);
    assert.equal(f.minMinutes, 5);
    const back = filtersOfKey(filterKey(f));
    assert.deepEqual([back.noTags, back.noStudios, back.minMinutes], [["Virtual Reality"], ["Big Network"], 5]);
    assert.deepEqual(filtersOfKey("keep=FEMALE;drop=TRANSGENDER_MALE").keep, ["FEMALE"], "a gender-only key still reads");
    assert.equal(filterKey({ keep: ["FEMALE"], drop: [], list: [] }), "keep=FEMALE;drop=");
  });

  it("knows a narrower choice may remove Scenes, and a wider one never does", () => {
    const none: CatalogueFilters = { keep: [], drop: [], list: [] };
    const less: CatalogueFilters = { ...none, noTags: ["VR"] };
    assert.equal(keepsAllOf(none, less), false);
    assert.equal(keepsAllOf(less, none), true);
    assert.equal(keepsAllOf(less, { ...none, noTags: ["VR", "Solo"] }), false, "another Tag left out does");
  });

  it("checks each Scene: its Tags, its Studio or the Studio's network, its length", () => {
    const f: CatalogueFilters = { keep: [], drop: [], list: [], noTags: ["Virtual Reality"], noStudios: ["Big Network"], minMinutes: 5 };
    assert.deepEqual(scenes.map((s) => keepScene(s, f)), [true, true, false, false, false, false]);
  });

  it("imports only the Scenes it keeps", async () => {
    const { db, host } = setup(CHOSEN);
    await askForImport(host);
    await run(host, db);
    assert.deepEqual(host.storedItems(KIND).map((i) => i.id), [scenes[0]!.id, scenes[1]!.id], "the network's own, its sub-studio's and the 2-minute Scene are left out too");
  });

  it("reads the gender dropdowns: Required ones are needed, Left out ones are not wanted", async () => {
    const { host } = setup({ genderFemale: "required", genderTransFemale: "excluded", genderMale: "allowed" });
    const f = await readFilters(host);
    assert.deepEqual(f.keep, ["FEMALE"]);
    assert.deepEqual(f.drop, ["TRANSGENDER_FEMALE"]);
  });

  it("reads Tags and Studios typed as one comma-separated list", async () => {
    const { host } = setup({ excludeTags: "Virtual Reality,  JAV ,", excludeStudios: ["Big Network"] });
    const f = await readFilters(host);
    assert.deepEqual(f.noTags, ["JAV", "Virtual Reality"]);
    assert.deepEqual(f.noStudios, ["Big Network"]);
  });

  it("leaves out a Scene with a Performer of a Required gender younger or older than the ages set; no birth date, no judgement", () => {
    const born = (birth: string | null, gender = "FEMALE") => ({ as: null, performer: { ...female.performer, birth_date: birth, gender } });
    const at = (birth: string | null, gender?: string) => ({ ...scenes[0]!, release_date: "2020-06-01", performers: [...(gender ? [born(null)] : []), born(birth, gender)] }) as StashScene;
    const f: CatalogueFilters = { keep: ["FEMALE"], drop: [], list: [], minAge: 21, maxAge: 40 };
    assert.equal(keepScene(at("2000-01-01"), f), false, "20 on the day");
    assert.equal(keepScene(at("1998-01-01"), f), true, "22");
    assert.equal(keepScene(at("1975-01-01"), f), false, "45");
    assert.equal(keepScene(at(null), f), true, "no birth date");
    assert.equal(keepScene(at("2000-01-01", "MALE"), f), true, "not of a Required gender");
    assert.equal(keepScene(at("2000-01-01", "MALE"), { ...f, keep: [] }), false, "with no gender Required, everyone counts");
    assert.equal(keepsAllOf({ ...f }, { ...f, maxAge: 0 }), true, "no upper limit is wider");
    assert.equal(keepsAllOf({ ...f }, { ...f, minAge: 25 }), false);
    // Whose ages count: everyone's with no gender Required, else theirs alone.
    const [all, women, both] = [[], ["FEMALE"], ["FEMALE", "MALE"]].map((keep) => ({ keep, drop: [], list: [], maxAge: 39 }) as CatalogueFilters);
    assert.equal(mayKeepMore(all!, women!), true, "a Scene left out for a man's age");
    assert.deepEqual([keepsAllOf(women!, all!), keepsAllOf(women!, both!)], [false, false], "his age now counts");
    assert.deepEqual([keepsAllOf({ ...women!, maxAge: 0 }, { ...both!, maxAge: 0 }), keepsAllOf(women!, women!)], [true, true]);
  });

  it("names Tags and Studios StashDB does not know, for the Test button", async () => {
    const { db, host } = setup({ excludeTags: ["Virtual Reality", "Virtul Realty"], excludeStudios: ["Vixen"] });
    assert.equal(await leftOutNamesNote(host, db), "What to import: Tags StashDB does not know: Virtul Realty. Check the spelling.");
    const fine = setup({ excludeTags: ["Virtual Reality"] });
    assert.equal(await leftOutNamesNote(fine.host, fine.db), null);
  });

  // #19: with both keys the pickers offer ThePornDB's names too, so one only ThePornDB holds is no misspelling.
  it("with a ThePornDB token too, names only what neither source knows", async () => {
    const { db, host } = setup({ excludeTags: ["Virtul Realty", "Pegging Pov"], excludeStudios: ["Vixen", "Harbour Studio", "Nowhere Films"] });
    const tpdb = new FakeThePornDB(() => T0);
    tpdb.tags = [{ id: 1, uuid: tpdbUuid(1, 9), name: "Pegging POV" }];
    tpdb.sites = [{ uuid: tpdbUuid(11, 1), id: 11, parent_id: null, network_id: null, name: "Harbour Studio", url: null }];
    host.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
    (host as unknown as { http: unknown }).http = httpOf((request) => tpdb.fetch(request));
    assert.equal(await leftOutNamesNote(host, db), "What to import: Tags neither StashDB nor ThePornDB knows: Virtul Realty. Studios neither StashDB nor ThePornDB knows: Nowhere Films. Check the spelling.");
  });

  // #40: on a ThePornDB-only install the pickers offer ThePornDB's names alone, so they are asked of it alone.
  it("with a ThePornDB token alone, names what ThePornDB does not know, asking at most 4 names and skipping one it could not be asked about", async () => {
    const tpdb = new FakeThePornDB(() => T0);
    tpdb.tags = [{ id: 1, uuid: tpdbUuid(1, 9), name: "Pegging POV" }];
    tpdb.sites = [{ uuid: tpdbUuid(11, 1), id: 11, parent_id: null, network_id: null, name: "Harbour Studio", url: null }];
    const only = (settings: Record<string, unknown>) => {
      const host = new MemoryHost({ sources: {} });
      host.secrets.set(THEPORNDB_KEY_SECRET, FakeThePornDB.TOKEN);
      (host as unknown as { settings: unknown }).settings = { get: () => settings };
      (host as unknown as { http: unknown }).http = httpOf((request) => tpdb.fetch(request));
      return host;
    };
    assert.equal(await leftOutNamesNote(only({ excludeTags: ["Virtul Realty", "Pegging Pov"], excludeStudios: ["Harbour Studio", "Nowhere Films"] })), "What to import: Tags ThePornDB does not know: Virtul Realty. Studios ThePornDB does not know: Nowhere Films. Check the spelling.");
    assert.equal(await leftOutNamesNote(only({ excludeTags: ["Pegging POV"] })), null);

    const asked = tpdb.received.length;
    assert.equal(await leftOutNamesNote(only({ excludeTags: ["A1", "A2", "A3", "A4", "A5", "A6"] })), "What to import: Tags ThePornDB does not know: A1, A2, A3, A4. Check the spelling.");
    assert.equal(tpdb.received.length - asked, 4, "at most 4 names asked");

    tpdb.down = "no answer";
    assert.equal(await leftOutNamesNote(only({ excludeTags: ["Virtul Realty"] })), null, "a name ThePornDB could not be asked about is not named");
  });
});

describe("the Tag and Studio pickers in settings (ether#771)", () => {
  it("offer StashDB's Tags and Studios matching what is typed, by name, each naming StashDB", async () => {
    const { db, host } = setup({});
    const tags = await importOptions(host, "excludeTags", "virt", db);
    assert.deepEqual(tags?.map((o) => o.value), ["Virtual Reality"]);
    const studios = await importOptions(host, "excludeStudios", "network", db);
    // StashDB's `names` search reads the parent's name too, so the sub-studio comes with it.
    assert.deepEqual(studios?.map((o) => [o.value, o.hint]), [["Big Network", "StashDB · Its sub-studios are left out too"], ["Sub Studio", "StashDB · Part of Big Network"]]);
    const sub = await importOptions(host, "excludeStudios", "sub", db);
    assert.deepEqual(sub?.map((o) => o.hint), ["StashDB · Part of Big Network"]);
  });

  it("offer nothing before anything is typed, and no choices for other settings", async () => {
    const { db, host } = setup({});
    assert.deepEqual(await importOptions(host, "excludeTags", "  ", db), []);
    assert.equal(await importOptions(host, "minAge", "1", db), null);
  });

  it("answer Ether's options route as a list, which Ether wraps itself", async () => {
    const { host } = setup({});
    const r = await handle({ method: "GET", path: "/ether/options/excludeTags?q=virt" }, host);
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body), "a list, not a JSON string");
    assert.equal((await handle({ method: "GET", path: "/ether/options/genderFemale?q=x" }, host)).status, 404);
  });
});

describe("ranking the picker's choices", () => {
  it("puts the name typed first, then names starting with it, then those holding it, then alias matches", () => {
    const o = (v: string) => ({ value: v, label: v });
    assert.deepEqual(ranked("brazzers", ["Asses In Public", "Big Wet Butts", "Brazzers", "Brazzers Exxtra", "Real Brazzers"].map(o)).map((x) => x.value), ["Brazzers", "Brazzers Exxtra", "Real Brazzers", "Asses In Public", "Big Wet Butts"]);
  });
});
