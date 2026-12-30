// ThePornDB's card turned off on Ether's Integrations page: nothing an Owner or a Viewer does sends ThePornDB a request, its
// kept Scenes stay, and what was asked meanwhile goes on once the card is on again. Each case first shows, with the card
// on, that the same act does ask.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { handle } from "../src/plugin.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { runBackgroundWork, stashGraphQL, thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbPerformer, TpdbScene, TpdbSite } from "../src/theporndb/client.ts";
import { THEPORNDB_ENABLED_SETTING } from "../src/theporndb/key.ts";

const T0 = Date.parse("2026-12-18T10:00:00Z");
const DAY = 86_400_000;
const OFF = "ThePornDB is turned off on ThePornDB's card on Ether's Integrations page: the Catalogue does not sync until it is turned on again.";

const harbour: TpdbSite = { uuid: tpdbUuid(11, 1), id: 11, parent_id: null, network_id: null, name: "Harbour Studio", url: null };
/** Without a birth date, so opening a Scene of hers asks ThePornDB for it. */
const ada: TpdbPerformer = { id: tpdbUuid(1, 2), _id: 1, name: "Ada Lane", disambiguation: null, aliases: [], extras: { gender: "Female", birthday: null } };

function scene(n: number): TpdbScene {
  return {
    ...tpdbScene(n, new Date(T0 - n * DAY).toISOString().slice(0, 10), T0 - DAY),
    created: new Date(T0 - (n - 1) * DAY).toISOString(),
    site: harbour,
    performers: [{ id: tpdbUuid(1000 + n, 3), _id: 1000 + n, name: ada.name, parent: ada }],
    tags: [{ id: 1, uuid: tpdbUuid(1, 4), name: "Outdoors" }],
  };
}

/** An install of ThePornDB alone, its card on until `turn(false)`. */
function world(settings: Record<string, unknown> = {}) {
  const tpdb = new FakeThePornDB(() => Date.now());
  tpdb.scenes = Array.from({ length: 5 }, (_, i) => scene(i + 1));
  tpdb.sites = [harbour];
  tpdb.performers = [ada];
  const w = thePornDBInstall(tpdb);
  const all: Record<string, unknown> = { recentDays: 0, theporndbRecentDays: 0, packFavourites: false, ...settings };
  (w.h as unknown as { settings: unknown }).settings = { get: () => all };
  return {
    ...w,
    turn: (on: boolean) => void (all[THEPORNDB_ENABLED_SETTING] = on),
    /** The requests ThePornDB gets while `act` runs. */
    async asks(act: () => Promise<unknown>): Promise<number> {
      const before = tpdb.received.length;
      await act();
      return tpdb.received.length - before;
    },
  };
}
type World = ReturnType<typeof world>;

const STUDIO = `tpdb-${harbour.uuid}`;
const PERFORMER = `tpdb-${ada.id}`;
const SCENE = `tpdb-${tpdbUuid(1)}`;

const open = {
  Studio: (w: World) => stashGraphQL(w, "FindStudio", "query FindStudio($id: ID!) { findStudio(id: $id) { id name } }", { id: STUDIO }),
  Performer: (w: World) => stashGraphQL(w, "FindPerformer", "query FindPerformer($id: ID!) { findPerformer(id: $id) { id name birthdate } }", { id: PERFORMER }),
  Tag: (w: World) => stashGraphQL(w, "FindTag", "query FindTag($id: ID!) { findTag(id: $id) { id name } }", { id: `tpdb-${tpdbUuid(1, 4)}` }),
  Scene: (w: World) => stashGraphQL(w, "FindScene", "query FindScene($id: ID!) { findScene(id: $id) { id title performers { id name birthdate } } }", { id: SCENE }),
};
const search = (w: World, q: string) => stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { count scenes { id } } }", { filter: { q, page: 1, per_page: 25 } });
const ofStudio = (w: World) => stashGraphQL(w, "FindScenes", "query FindScenes($scene_filter: SceneFilterType) { findScenes(scene_filter: $scene_filter) { count scenes { id } } }", { scene_filter: { studios: { value: [STUDIO], modifier: "INCLUDES" } } });
const favourite = (w: World) => stashGraphQL(w, "UpdateStudioFavorite", "mutation UpdateStudioFavorite($id: ID!, $favorite: Boolean!) { studioUpdate(input: { id: $id, favorite: $favorite }) { id favorite } }", { id: STUDIO, favorite: true });
const kept = (w: World) => w.kept().length;

describe("while ThePornDB's card is off", () => {
  for (const [what, act] of [
    ["a Studio a Viewer opens", open.Studio],
    ["a Performer a Viewer opens", open.Performer],
    ["a search", (w: World) => search(w, "Harbour")],
    ["the settings' search for Studios", (w: World) => handle({ method: "GET", path: "/ether/options/excludeStudios?q=harb" }, w.h)],
    ["the settings' search for Tags", (w: World) => handle({ method: "GET", path: "/ether/options/excludeTags?q=out" }, w.h)],
  ] as const) {
    it(`asks nothing for ${what}`, withClock(T0, async () => {
      const on = world();
      assert.ok((await on.asks(() => act(on))) > 0, "asked while it is on");
      const off = world();
      off.turn(false);
      assert.equal(await off.asks(() => act(off)), 0);
    }));
  }

  it("asks nothing for a Tag a Viewer opens", withClock(T0, async () => {
    const w = world();
    w.turn(false);
    assert.equal(await w.asks(() => open.Tag(w)), 0);
  }));

  it("asks for no missing birth date as a kept Scene is opened, and still shows the Scene", withClock(T0, async () => {
    const opened = async (on: boolean) => {
      const w = world();
      await favourite(w);
      await runBackgroundWork(w);
      assert.equal(kept(w), 5);
      w.turn(on);
      let title: unknown;
      const asked = await w.asks(async () => (title = ((await open.Scene(w)).findScene as { title: string } | null)?.title));
      return { asked, title };
    };
    const on = await opened(true);
    const off = await opened(false);
    assert.ok(on.asked > 0, "asked while it is on");
    assert.deepEqual(off, { asked: 0, title: on.title });
  }));

  it("Test asks nothing about the names left out, and calls none unknown", withClock(T0, async () => {
    const w = world({ excludeTags: ["Outdors"] });
    const test = async () => ((await handle({ method: "POST", path: "/ether/test" }, w.h)).body as unknown as { message: string }).message;
    assert.match(await test(), /Tags ThePornDB does not know: Outdors/);
    w.turn(false);
    const names = () => w.tpdb.received.filter((r) => new URL(r.url).pathname === "/tags").length;
    const before = names();
    assert.doesNotMatch(await test(), /Outdors/);
    assert.equal(names(), before);
  }));

  it("walks no Favourite's history, and walks it once the card is on", withClock(T0, async () => {
    const w = world();
    await favourite(w);
    w.turn(false);
    assert.equal(await w.asks(() => runBackgroundWork(w)), 0);
    assert.equal(kept(w), 0);
    w.turn(true);
    await runBackgroundWork(w);
    assert.equal(kept(w), 5);
  }));

  it("fetches nothing for a look-up left to Background work, and shows the Scenes held", withClock(T0, async () => {
    const w = world();
    await favourite(w);
    await runBackgroundWork(w);
    assert.equal(kept(w), 5);
    w.turn(false);
    let listed = 0;
    assert.equal(await w.asks(async () => {
      listed = ((await ofStudio(w)).findScenes as { count: number }).count;
      await runBackgroundWork(w);
    }), 0);
    assert.equal(listed, 5);
  }));

  it("Start importing says the card is off, and set-up's step waits until it is on", withClock(T0, async () => {
    const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
    const step = manifest.ether.contributes.setup.steps.find((s: { key: string }) => s.key === "start") as { action: string; test: string };
    const w = world({ theporndbRecentDays: 7 });
    const post = async (path: string) => {
      const { ok, detail } = (await handle({ method: "POST", path, body: JSON.stringify({ step: "start", fields: {} }) }, w.h)).body as unknown as { ok: boolean; detail: string };
      return { ok, detail };
    };
    w.turn(false);
    assert.deepEqual(await post(step.action), { ok: false, detail: OFF });
    assert.deepEqual(await post(step.test), { ok: false, detail: OFF });
    w.turn(true);
    assert.deepEqual(await post(step.test), { ok: false, detail: "Press Start importing." });
    assert.equal((await post(step.action)).ok, true);
    assert.equal((await post(step.test)).ok, true);
  }));
});
