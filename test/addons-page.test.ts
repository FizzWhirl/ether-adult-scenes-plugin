// The Stremio addons page: an Owner adds an addon by its address, sees how it stands, and removes it,
// through the page's own routes.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { ADDON_ADD_ACTION, ADDON_REMOVE_ACTION, ADDONS_PAGE, type AddonsPage } from "../src/hints/page.ts";
import { MOST_ADDONS } from "../src/hints/entered.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { handle } from "../src/plugin.ts";
import { MemoryHost, notApproved } from "../src/testing/memory-host.ts";
import { ADDONS, enter, manifestAt, NUMBERS_ADDON, SCENES_ADDON } from "../src/testing/stremio-addons.ts";
import { checkSpecStrings, validatePluginSpec } from "./viewspec.ts";

const en: Record<string, string> = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8")).ether.strings.en;

/** An install whose Owner has approved every site but `waiting`; `down` does not answer. */
function setUp({ waiting = [], down = [] }: { waiting?: string[]; down?: string[] } = {}) {
  const host = new MemoryHost();
  const world = { waiting, down, asked: [] as string[] };
  (host as unknown as { http: unknown }).http = {
    fetch: ({ url }: HostFetchRequest) => {
      world.asked.push(url);
      if (world.waiting.some((part) => url.includes(part))) throw notApproved(url);
      if (world.down.some((part) => url.includes(part))) throw new Error("did not answer in time");
      const body = manifestAt(url) ?? (url.includes("plain.example") ? '{"id":"a.plain","name":"Plain Addon"}' : undefined);
      return { status: body ? 200 : 404, headers: {}, body: body ?? "" };
    },
  };
  const post = async (action: string, params: unknown) => (await handle({ method: "POST", path: `/ether/action/${action}`, body: { params } }, host)).body as { toast: { text: string; kind: string }; refresh?: boolean };
  return {
    host,
    world,
    page: async () => (await handle({ method: "GET", path: ADDONS_PAGE }, host)).body as unknown as AddonsPage,
    add: (address: string) => post(ADDON_ADD_ACTION, { values: { address } }),
    remove: (address: string) => post(ADDON_REMOVE_ACTION, { address }),
  };
}
const rowsOf = ({ data }: AddonsPage) => data.addons.map((r) => [r.label, r.value, r.link]);

describe("the Stremio addons page", () => {
  it("is one Ether accepts, empty as installed", async () => {
    const { host, page, world } = setUp();
    const titles = async () => {
      const { spec } = await page();
      assert.deepEqual(validatePluginSpec(JSON.parse(JSON.stringify(spec))), []);
      assert.deepEqual(checkSpecStrings(spec, en), []);
      return spec.body.map((panel) => en[panel.title.slice(3)]);
    };
    assert.deepEqual(await titles(), ["Add an addon", "Other pages"]);
    assert.deepEqual(world.asked, []);
    enter(host, SCENES_ADDON);
    assert.deepEqual(await titles(), ["Add an addon", "Added", "Other pages"]);
  });

  it("adds an addon by the address Stremio installs it from, and empties the box", async () => {
    const { add, page } = setUp();
    const before = (await page()).data.form;
    assert.deepEqual(await add(" stremio://scenes.example/manifest.json "), { toast: { text: "Scenes Addon is added.", kind: "success" }, refresh: true });
    const { data } = await page();
    assert.deepEqual(rowsOf({ data } as AddonsPage), [["Scenes Addon (scenes.example)", "Working: has Scenes, Packs, new releases", ""]]);
    assert.notEqual(data.form[0]!.key, before[0]!.key);
    assert.equal(data.form[0]!.values.address, "");
  });

  it("says where to approve a new site, until the Owner has", async () => {
    const { add, page, world } = setUp({ waiting: ["numbers"] });
    assert.deepEqual(await add(NUMBERS_ADDON.base), { toast: { text: "Added. Now approve numbers.example on the Overview tab.", kind: "info" }, refresh: true });
    assert.deepEqual(rowsOf(await page()), [["numbers.example", "Waiting for you to approve its site on the Overview tab", "Plugin setup"]]);
    world.waiting = [];
    assert.deepEqual(rowsOf(await page()), [["Numbers Addon (numbers.example)", "Working: has new releases", ""]]);
    // Ether has no button for an address of the home network.
    world.waiting = ["192.168"];
    assert.equal((await add("http://192.168.1.5:7000/manifest.json")).toast.text, "Added. Now approve 192.168.1.5:7000 under Approved addresses on the Settings tab.");
  });

  it("keeps out what it cannot use, says why, and never repeats an address, which may hold debrid details", async () => {
    const { add, page } = setUp();
    for (const [address, why] of [
      ["https//scenes.example/debrid=SECRET", "That is not a web address. Copy the one Stremio installs the addon from."],
      ["https://nothing.example/debrid=SECRET", "No Stremio addon is at that address on nothing.example."],
      ["https://plain.example/debrid=SECRET", "Plain Addon has nothing this plugin can read."],
    ]) assert.deepEqual(await add(address!), { toast: { text: why, kind: "error" } });
    assert.deepEqual((await page()).data.addons, []);
    await add(SCENES_ADDON.base);
    assert.equal((await add(`${SCENES_ADDON.base}/manifest.json`)).toast.text, "That addon is already added.");
  });

  it("holds a few at most, as each is asked on Play", async () => {
    const { host, add } = setUp();
    enter(host, ...Array.from({ length: MOST_ADDONS }, (_, i) => ({ base: `https://a${i}.example` })));
    assert.equal((await add(SCENES_ADDON.base)).toast.text, "At most 5 addons can be added. Remove one first.");
  });

  it("adds one that is not answering, and shows that", async () => {
    const { add, page } = setUp({ down: ["scenes"] });
    assert.equal((await add(SCENES_ADDON.base)).toast.text, "Added, but scenes.example is not answering now.");
    assert.deepEqual(rowsOf(await page()), [["scenes.example", "Not answering; it is asked again later", ""]]);
  });

  it("removes one, and leaves the others", async () => {
    const { host, page, remove } = setUp();
    enter(host, ...ADDONS);
    const row = (await page()).data.addons[0]!;
    assert.deepEqual(await remove(row.key), { toast: { text: "scenes.example is removed.", kind: "success" }, refresh: true });
    assert.deepEqual((await page()).data.addons.map((r) => r.label), ["Numbers Addon (numbers.example)", "Names Addon (names.example)"]);
  });

  it("asks one not known yet as Ether opens the plugin, so that its site is offered for approval after a restart", async () => {
    const { host, world } = setUp({ waiting: ["numbers"] });
    enter(host, SCENES_ADDON, NUMBERS_ADDON);
    const open = () => handle({ method: "POST", path: "/ether/configure", body: {} }, host);
    await open();
    world.asked.length = 0;
    await open();
    assert.deepEqual(world.asked, [`${NUMBERS_ADDON.base}/manifest.json`]);
  });
});
