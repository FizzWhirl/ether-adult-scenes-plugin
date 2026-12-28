// StashFlow's Performers screen with ThePornDB alone: those with most Scenes first, and its sorts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KIND } from "../src/catalogue/kind.ts";
import type { KindItemInput } from "../src/host.ts";
import type { TpdbPerformer } from "../src/theporndb/client.ts";
import { FakeThePornDB, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import { rememberThePornDBNames } from "../src/theporndb/names.ts";
import { listPage, namesIn } from "../src/testing/lists.ts";
import { indexItems, listsMade } from "../src/testing/work.ts";

const T0 = Date.parse("2026-12-23T10:00:00Z");
const idOf = (n: number) => `tpdb-${tpdbUuid(n, 2)}`;
const performer = (n: number, name: string, gender = "Female"): TpdbPerformer => ({
  id: tpdbUuid(n, 2), _id: n, name, disambiguation: null, aliases: [], image: null, extras: { gender, birthday: null },
});
const PEOPLE = Array.from({ length: 40 }, (_, i) => performer(i + 1, `Person ${String(i + 1).padStart(2, "0")}`));

/** A held Scene crediting these Performers, `featured` those the screens list. */
const scene = (n: number, people: number[], featured = people, fields: Record<string, unknown> = {}): KindItemInput => ({
  id: `tpdb-${tpdbUuid(n, 9)}`, level: "scene", title: `Scene ${n}`,
  hints: { stash: { studio: null, performers: people.map((p) => ({ id: idOf(p), name: PEOPLE[p - 1]!.name })), urls: [], director: null } },
  fields: { stashId: `tpdb-${tpdbUuid(n, 9)}`, performerIds: people.map(idOf), performers: people.map((p) => ({ name: PEOPLE[p - 1]!.name })), featured: featured.map((p) => ({ name: PEOPLE[p - 1]!.name, thumb: `https://thumb.theporndb.net/${p}.jpg` })), ...fields },
});

async function install(scenes: KindItemInput[]) {
  const w = thePornDBInstall(new FakeThePornDB(() => Date.now()));
  w.tpdb.performers = PEOPLE;
  await w.h.kinds!.upsert(KIND, scenes);
  await indexItems(w.h, scenes);
  await rememberThePornDBNames(w.h, PEOPLE.map((p) => ["performer", `tpdb-${p.id}`, p.name]));
  await listsMade(w.h);
  return w;
}
const SCENES = [scene(1, [30, 7]), scene(2, [30, 7]), scene(3, [30, 12], [30]), scene(4, [12], []), scene(5, [9], [9], { localFile: "no" })];

describe("Performers with ThePornDB alone", () => {
  it("lists those with Scenes, the most first, with their pictures", withClock(T0, async () => {
    const w = await install(SCENES);
    for (const filter of [{ sort: "scenes_count", direction: "DESC" }, {}]) {
      const { rows } = await listPage(w, "performer", filter);
      assert.deepEqual(rows.map((r) => [r.name, r.scene_count]), [["Person 30", 3], ["Person 07", 2], ["Person 12", 2]]);
      assert.equal(rows[0]!.image_path, "https://thumb.theporndb.net/30.jpg");
    }
  }));

  it("still lists them while ThePornDB refuses", withClock(T0, async () => {
    const w = await install(SCENES);
    w.tpdb.refuseAll = true;
    assert.deepEqual(namesIn(await listPage(w, "performer")), ["Person 30", "Person 07", "Person 12"]);
  }));

  it("sorts by name and at random with nothing asked, and refuses by name what it cannot sort by", withClock(T0, async () => {
    const w = await install(Array.from({ length: 20 }, (_, i) => scene(i + 1, [i + 1])));
    assert.equal(namesIn(await listPage(w, "performer", { sort: "name", direction: "ASC" }))[0], "Person 01");
    assert.equal(namesIn(await listPage(w, "performer", { sort: "name", direction: "DESC" }))[0], "Person 20");
    const page = async (sort: string) => namesIn(await listPage(w, "performer", { per_page: 10, sort }));
    assert.deepEqual(await page("random_12"), await page("random_12"));
    assert.notDeepEqual(await page("random_12"), await page("random_99"));
    await assert.rejects(listPage(w, "performer", { sort: "career_length" }), /career length/);
    await assert.rejects(listPage(w, "performer", { sort: "updated_at" }), /only StashDB and JAVStash have it/);
    assert.equal(w.tpdb.received.length, 0);
  }));
});
