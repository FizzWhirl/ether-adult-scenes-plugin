import assert from "node:assert/strict";
import { test } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { itemAllowed, marketplaceHost, minorText, reviewScene, reviewTask, sceneAllowed, underageOn } from "../src/editions/marketplace.ts";
import { findScene } from "../src/stash/scenes.ts";
import { etherBrowse } from "../src/testing/ether-browse.ts";
import { FakeStashDB, T0 } from "../src/testing/fake-stashdb.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

function scene() {
  const fixture = FakeStashDB.scene(1, T0);
  return { ...fixture, title: "A Day in the Garden", release_date: "2020-06-15", production_date: null, tags: fixture.tags, urls: fixture.urls };
}

test("fixed age rule uses both dates, including exact birthdays and partial dates", () => {
  assert.equal(underageOn("2002-06-16", ["2020-06-15"]), true);
  assert.equal(underageOn("2002-06-15", ["2020-06-15"]), false);
  assert.equal(underageOn("2002-06", ["2020-06-15"]), true);
  assert.equal(underageOn("2002-05", ["2020-06"]), false);
  assert.equal(underageOn(null, ["2020-06"]), false);
  const fixture = scene();
  fixture.performers.push({ as: null, performer: {
    id: "fixture-performer", name: "Robin Example", disambiguation: null, gender: null,
    deleted: false, merged_into_id: null, birth_date: "2002-06-15",
  } });
  assert.equal(sceneAllowed(fixture), true);
  assert.equal(sceneAllowed({ ...fixture, production_date: "2020-06-14" }), false);
});

test("minor references in text and tag aliases are blocked, and teen alone passes", () => {
  const fixture = scene();
  assert.equal(minorText("Teen"), false);
  assert.equal(minorText("label%20under%2018"), true);
  assert.equal(minorText("17-year-old"), true);
  assert.equal(minorText("18-year-old"), false);
  assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: "Teen" }] }), true);
  assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: "Example", aliases: ["Underage"] }] }), false);
  assert.equal(sceneAllowed({ ...fixture, details: "A description labelled under 18" }), false);
});

test("explicit minor terms and spelled-out ages are excluded in scene text and tag labels", () => {
  const fixture = scene();
  const terms = ["loli", "lolicon", "shota", "shotacon", "jailbait", "A minor was credited", "Involving minors", "Two minors"];
  const ages = ["thirteen", "fourteen", "fifteen", "sixteen", "seventeen"];
  for (const age of ages) {
    terms.push(`${age} year old`, `${age}-year-old`, `${age} years old`, `${age}-years-old`);
  }
  for (const term of terms) {
    assert.equal(sceneAllowed({ ...fixture, title: term }), false, `Title: ${term}`);
    assert.equal(sceneAllowed({ ...fixture, details: `Fixture label: ${term}.` }), false, `Details: ${term}`);
    assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: term }] }), false, `Tag: ${term}`);
    assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: "Example", aliases: [term] }] }), false, `Alias: ${term}`);
  }
  assert.equal(sceneAllowed({ ...fixture, details: "A minor adjustment to the caption." }), true);
});

test("performer names and credits leave the birth date to decide", () => {
  const fixture = scene();
  const performer = {
    id: "fixture-performer", name: "Lolita", aliases: ["Loli"], disambiguation: "Minor",
    gender: null, deleted: false, merged_into_id: null, birth_date: "2000-06-15",
  };
  const credited = { ...fixture, performers: [{ as: "Loli", performer }] };
  assert.equal(sceneAllowed(credited), true);
  const item = sceneToItem(credited);
  reviewScene(item, credited);
  assert.equal(itemAllowed(item), true);
  const aliasScene = { ...credited, performers: [{ as: null, performer: { ...performer, name: "Loli" } }] };
  const aliasItem = sceneToItem(aliasScene);
  reviewScene(aliasItem, aliasScene);
  assert.equal(itemAllowed(aliasItem), true);
  performer.birth_date = "2004-06-15";
  assert.equal(sceneAllowed(credited), false);
});

test("tag descriptions can describe their child tags and minor edits", () => {
  const fixture = scene();
  for (const description of ["Has one child tag.", "Parent tags list their children.", "A minor edit to a tag."]) {
    assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: "Example", description }] }), true, description);
  }
  assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: "Example", category: { name: "Children" } }] }), false);
});

test("tag descriptions still exclude explicit references to minors", () => {
  const fixture = scene();
  for (const description of ["Includes minors.", "A child performer is credited.", "A performer who is a minor. See the note.", "A performer was fifteen-years-old."]) {
    assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: "Example", description }] }), false, description);
  }
});

test("underaged and minor girl, boy or teen are explicit labels, while a minor role passes", () => {
  const fixture = scene();
  const terms = ["underaged", "minor girl", "minor girls", "minor boy", "minor boys", "minor teen", "minor teens", "a minor role"];
  for (const term of terms) {
    const allowed = term === "a minor role";
    assert.equal(sceneAllowed({ ...fixture, title: term }), allowed, `Title: ${term}`);
    assert.equal(sceneAllowed({ ...fixture, details: `Fixture label: ${term}.` }), allowed, `Details: ${term}`);
    assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: term }] }), allowed, `Tag: ${term}`);
    assert.equal(sceneAllowed({ ...fixture, tags: [{ id: "tag", name: "Example", description: `Fixture label: ${term}.` }] }), allowed, `Tag description: ${term}`);
  }
});

test("unreviewed scenes cannot be browsed or found by ID and are removed by the sweep", async () => {
  const legacy = sceneToItem(scene());
  const confirmed = { ...sceneToItem(scene()), id: "fixture-confirmed", fields: { stashId: "fixture-confirmed" } };
  reviewScene(confirmed, scene());
  const memory = new MemoryHost();
  await memory.kinds.upsert("scene", [legacy, confirmed]);
  const browse: ReturnType<typeof etherBrowse>["browse"] = (kind, query) => {
    const { marketplaceReview, ...facets } = query.facets ?? {};
    assert.deepEqual(marketplaceReview, ["yes"]);
    return etherBrowse(memory.storedItems(kind).filter(itemAllowed)).browse(kind, { ...query, facets });
  };
  const raw = { ...memory.kinds, browse };
  const host = marketplaceHost({ ...memory, kinds: raw });
  assert.equal(await findScene(host, legacy.id), null);
  assert.equal((await findScene(host, confirmed.id))?.id, confirmed.id);
  assert.deepEqual((await host.kinds!.browse!("scene", { total: "exact" })).items.map(({ id }) => id), [confirmed.id]);
  assert.equal((await reviewTask.step(host, T0, undefined)).done, true);
  assert.deepEqual(memory.storedItems("scene").map(({ id }) => id), [confirmed.id]);
});

test("rejected rewrites remove the stored scene and legacy playback caches are ignored", async () => {
  const memory = new MemoryHost();
  const fixture = scene();
  const allowed = sceneToItem(fixture);
  reviewScene(allowed, fixture);
  await memory.kinds.upsert("scene", [allowed]);
  await memory.kv.put("releases/old", "full edition result");
  await memory.kv.put("watch/1", "viewer state");
  const host = marketplaceHost(memory);
  assert.equal(await host.kv.get("releases/old"), null);
  assert.equal(await host.kv.get("watch/1"), "viewer state");
  const disallowed = sceneToItem({ ...fixture, title: "Under 18" });
  assert.equal(itemAllowed(disallowed), false);
  await host.kinds!.upsert("scene", [disallowed]);
  assert.equal(memory.storedItems("scene").length, 0);
});
