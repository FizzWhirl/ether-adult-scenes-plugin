// The Hint providers (`src/hints/providers.ts`, `catalogues.ts`): the Stremio addons whose addresses the
// Owner enters, asked by what their manifests say they have, each set aside for a while after
// failing, and their lists walked by the feed job. The answers
// below are shaped as the addons answered on 2026-11-24.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneToItem } from "../src/catalogue/item.ts";
import { fromBase64, jstrmRelease, pollHintCatalogues, releaseLine, slugName, DEEPER_BY } from "../src/hints/catalogues.ts";
import { addressErrors, BACKOFF_MS, baseOf, MOST_ADDONS, noteOutcome, providerOf, readyProviders } from "../src/hints/providers.ts";
import { sceneHints } from "../src/hints/scene-hints.ts";
import type { HostFetchRequest } from "../src/host.ts";
import { feedStep } from "../src/playback/feed.ts";
import { ReleaseStore } from "../src/playback/store.ts";
import type { StashDB, StashScene } from "../src/stashdb/client.ts";
import { handle } from "../src/plugin.ts";
import { MemoryHost, notApproved } from "../src/testing/memory-host.ts";
import { ADDONS, addressesOf, manifestAt, NAMES_ADDON, NUMBERS_ADDON, providerOfAddon, SCENES_ADDON } from "../src/testing/stremio-addons.ts";

const NOW = Date.parse("2026-11-24T12:00:00Z");
const H1 = "99b5c52463200e0e70e06e74553cbd3e5ec63537";
const H2 = "eb54574f24cf5cd687ecfd78ad824425143c2bc6";
const H3 = "a43f0f01d159f10867b136bf6a671f926c008837";
const H4 = "4ad54948a21b56e514aaa32b06a79b1c5edd3378";
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const jstrm = `jstrm:${b64(JSON.stringify({ h: H3, t: "MilfsLikeItBig 16 04 09 India Summer The Cougar And The Virgin", w: "piratebay" }))}`;

/** The three addons, by URL; `down` names those whose every request fails. */
function addons(down: string[] = []) {
  const asked: string[] = [];
  const waits: (number | undefined)[] = [];
  const bodies: Record<string, string> = {
    // A raw newline inside a string, as one addon sends.
    [`${SCENES_ADDON.base}/catalog/Porn/stashdb_cat.json`]: `{"metas":[{"id":"stash:s-1","name":"One\nline"},{"id":"stash:s-2","name":"Two"}]}`,
    [`${SCENES_ADDON.base}/catalog/Porn/stashdb_cat/skip=${DEEPER_BY}.json`]: `{"metas":[{"id":"stash:s-3","name":"Three"}]}`,
    [`${SCENES_ADDON.base}/catalog/Porn/stashdb_cat/skip=${DEEPER_BY * 2}.json`]: `{"metas":[]}`,
    [`${SCENES_ADDON.base}/catalog/Porn/xxx_recent.json`]: JSON.stringify({ metas: [{ id: jstrm }, { id: "jstrm:bm90IGpzb24=" }] }),
    [`${SCENES_ADDON.base}/catalog/Porn/xxx_fhd_recent.json`]: `{"metas":[]}`,
    [`${NUMBERS_ADDON.base}/catalog/movie/tpdb_catalog.json`]: `{"metas":[{"id":"porndb:11876860","name":"Hairy 2"}]}`,
    [`${NUMBERS_ADDON.base}/stream/movie/porndb%3A11876860.json`]: JSON.stringify({
      streams: [{ name: "Torrent", title: "📁  117 MB  🖥️  720p \r\nTheLifeErotic.26.11.22.Hitomi.Hairy.2.XXX.720p.HEVC.x265.PRT", infoHash: H2 }],
    }),
    [`${NAMES_ADDON.base}/catalog/porn/recent.json`]: JSON.stringify({
      metas: [{ id: "knaben:c853417bbe0d1ab98af4fbf7a4b798f49f2b8646" }, { id: "pornrips:evilangel-26-11-23-lacey-jayne-xxx-1080p-hevc-x265-prt" }],
    }),
    [`${NAMES_ADDON.base}/stream/movie/pornrips%3Aevilangel-26-11-23-lacey-jayne-xxx-1080p-hevc-x265-prt.json`]: JSON.stringify({
      streams: [{ name: "Torrent · 1080P", title: "1080P · 1080 MB\nDirect torrent (P2P)", infoHash: H1 }],
    }),
    [`${SCENES_ADDON.base}/stream/Porn/stash:s-1.json`]: JSON.stringify({
      streams: [{ name: "🧲 Torrent 1080p", title: "SalsaXXX 26 11 23 Becky California German XXX 1080p", infoHash: H4 }],
    }),
  };
  const fetch = (r: HostFetchRequest) => {
    asked.push(r.url);
    waits.push(r.timeoutMs);
    if (down.some((d) => r.url.startsWith(d))) throw new Error(`${r.url.split("/")[2]} did not answer in time`);
    const body = bodies[r.url] ?? manifestAt(r.url);
    return { status: body === undefined ? 404 : 200, headers: {}, body: body ?? "" };
  };
  return { fetch, asked, waits };
}

function hostWith(down: string[] = [], settings: Record<string, unknown> = addressesOf(...ADDONS)) {
  const host = new MemoryHost();
  const a = addons(down);
  const h = host as unknown as Record<string, unknown>;
  h.http = { fetch: a.fetch };
  h.settings = { get: () => settings };
  return { host, asked: a.asked, waits: a.waits };
}

const basesOf = async (host: MemoryHost, now = NOW) => (await readyProviders(host, now)).map((p) => p.base);
const facts = { title: "x", studio: "x", date: "2026-11-23", performers: [] } as never;

describe("a Stremio addon's address", () => {
  it("is taken as an Owner may copy it", () => {
    for (const [entered, base] of [
      ["https://a.example/manifest.json", "https://a.example"],
      [" stremio://a.example/manifest.json ", "https://a.example"],
      ["https://A.example/x/Y=1|2/manifest.json", "https://a.example/x/Y=1|2"],
      ["https://a.example/configure", "https://a.example"],
      ["https://a.example/", "https://a.example"],
      ["a.example", "https://a.example"],
      ["http://192.168.1.5:7000/manifest.json", "http://192.168.1.5:7000"],
      ["http://addon:7000", "http://addon:7000"],
    ]) assert.equal(baseOf(entered!), base, entered);
    for (const wrong of ["", "addon", "ftp://a.example", "https://user:pass@a.example", "https://a example", "two.example, three.example", "https://a.example/x", "https://a.example/manifest.jso", "https://a.example/x/manifest"]) assert.equal(baseOf(wrong), null, wrong);
  });

  it("is refused when it is none, and more than a few are, before Ether saves them", async () => {
    assert.deepEqual(await addressErrors(new MemoryHost(), addressesOf(...ADDONS)), {});
    assert.deepEqual(await addressErrors(new MemoryHost(), {}), {});
    const { host, asked } = hostWith();
    const save = async (addresses: string[]) => (await handle({ method: "POST", path: "/ether/configure", body: { addonAddresses: addresses.map((address) => ({ address })) } }, host)).body;
    assert.deepEqual(await save(["https://a.example", "", "https//a.example/debrid=SECRET/manifest.json", "two.example, three.example"]), {
      errors: { "addonAddresses.2.address": "This is not a link to a manifest, such as https://example.com/manifest.json", "addonAddresses.3.address": "This is not a link to a manifest, such as https://example.com/manifest.json" },
    });
    assert.deepEqual(await save(Array.from({ length: MOST_ADDONS + 1 }, (_, i) => `https://a${i}.example`)), { errors: { addonAddresses: `Enter at most ${MOST_ADDONS} addons` } });
    assert.deepEqual(asked, []);
    assert.deepEqual(await save([SCENES_ADDON.base, ""]), { errors: {} });
  });

  it("is asked as it is saved, so that Ether offers its host for approval at once, and not again once known", async () => {
    const { host, asked } = hostWith([], {});
    const save = () => handle({ method: "POST", path: "/ether/configure", body: addressesOf(SCENES_ADDON) }, host);
    await save();
    assert.deepEqual(asked, [`${SCENES_ADDON.base}/manifest.json`]);
    const known = hostWith();
    await readyProviders(known.host, NOW);
    known.asked.length = 0;
    await handle({ method: "POST", path: "/ether/configure", body: addressesOf(...ADDONS) }, known.host);
    assert.deepEqual(known.asked, []);
  });

  describe("changed to a wrong one", () => {
    const save = async (host: MemoryHost, ...addresses: string[]) => ((await handle({ method: "POST", path: "/ether/configure", body: { addonAddresses: addresses.map((address) => ({ address })) } }, host)).body as unknown as { errors: Record<string, string> }).errors;
    const healthOf = async (host: MemoryHost) => (await handle({ method: "GET", path: "/ether/health" }, host)).body as unknown as { status: string; reason: string };
    const good = `${SCENES_ADDON.base}/manifest.json`;

    it("is refused at its own input when no addon is there, or one with nothing to read", async () => {
      const { host } = hostWith([], addressesOf(SCENES_ADDON));
      const http = (host as unknown as { http: { fetch: (r: HostFetchRequest) => unknown } }).http;
      const { fetch } = http;
      http.fetch = (r) => (r.url === "https://tv.example/manifest.json" ? { status: 200, headers: {}, body: '{"id":"tv","name":"TV"}' } : r.url === "https://page.example/manifest.json" ? { status: 200, headers: {}, body: "<html>" } : fetch(r));
      assert.deepEqual(await save(host, good, "", `${SCENES_ADDON.base}/mistyped/manifest.json`, "https://page.example", "https://tv.example"), {
        "addonAddresses.2.address": "No Stremio addon was found at this link",
        "addonAddresses.3.address": "No Stremio addon was found at this link",
        "addonAddresses.4.address": "This addon has nothing this plugin can read",
      });
      assert.deepEqual(await save(host, good, `${NAMES_ADDON.base}/manifest.json`), {});
    });

    it("is saved when its site did not answer or waits for approval", async () => {
      const { host } = hostWith(["https://down.example"], addressesOf(SCENES_ADDON));
      assert.deepEqual(await save(host, "https://down.example"), {});
      (host as unknown as { http: unknown }).http = { fetch: (r: HostFetchRequest) => { throw notApproved(r.url); } };
      assert.deepEqual(await save(host, "https://new.example"), {});
    });

    it("is never refused once stored, as Ether hands the stored settings to each new instance", async () => {
      const wrong = `${SCENES_ADDON.base}/mistyped/manifest.json`;
      const { host } = hostWith([], { addonAddresses: [{ address: wrong }] });
      assert.deepEqual(await save(host, wrong), {});
      (host as unknown as { settings: unknown }).settings = { get: () => { throw new Error("unread"); } };
      assert.deepEqual(await save(host, wrong), {}, "nor when they cannot be read");
    });

    it("is let be when it was stored while the plugin was off, however wrong, and needs attention", async () => {
      const stored = [...Array.from({ length: MOST_ADDONS }, () => good), "https://scenes.example/cut-short"];
      const { host } = hostWith([], { addonAddresses: stored.map((address) => ({ address })) });
      assert.deepEqual(await save(host, ...stored), {});
      assert.deepEqual(await save(host, ...stored, good), { addonAddresses: `Enter at most ${MOST_ADDONS} addons` });
      assert.match((await healthOf(host)).reason, /One of the links is not a link to a manifest\./);
    });

    it("needs attention when it did not answer twice, not after one failure, and is given 3 s", async () => {
      const { host, waits } = hostWith([SCENES_ADDON.base], addressesOf(SCENES_ADDON));
      assert.doesNotMatch((await healthOf(host)).reason, /Stremio/);
      assert.deepEqual(waits, [3000]);
      await noteOutcome(host, SCENES_ADDON.base, false, Date.now(), "down");
      assert.match((await healthOf(host)).reason, /The Stremio addon on scenes\.example has not answered: check its link\./);
    });

    it("needs attention once its site is approved and has no addon, until it is changed", async () => {
      const { host } = hostWith([], { addonAddresses: [{ address: "https://wrong.example/manifest.json" }] });
      const http = (host as unknown as { http: { fetch: (r: HostFetchRequest) => unknown } }).http;
      const { fetch } = http;
      http.fetch = (r) => { throw notApproved(r.url); };
      assert.doesNotMatch((await healthOf(host)).reason, /Stremio/, "waiting for approval, which Ether says");
      http.fetch = fetch;
      assert.match((await healthOf(host)).reason, /No Stremio manifest was found at the link on wrong\.example\. Change or remove it on this plugin's Settings tab, under Stremio addons\./);
      (host as unknown as { settings: unknown }).settings = { get: () => addressesOf(SCENES_ADDON) };
      assert.doesNotMatch((await healthOf(host)).reason, /Stremio/);
    });
  });
});

describe("what an addon is asked", () => {
  it("goes by its manifest", () => {
    const of = (addon: (typeof ADDONS)[number]) => {
      const { label, streams, byScene, packs, lists } = providerOfAddon(addon);
      return [label, streams, byScene, packs, lists.map((l) => `${l.type}/${l.name}`)];
    };
    assert.deepEqual(of(SCENES_ADDON), ["Scenes Addon", "Porn", true, "Porn", ["Porn/stashdb_cat", "Porn/xxx_recent", "Porn/xxx_fhd_recent"]]);
    assert.deepEqual(of(NUMBERS_ADDON), ["Numbers Addon", "movie", false, undefined, ["movie/tpdb_catalog"]]);
    assert.deepEqual(of(NAMES_ADDON), ["Names Addon", "movie", false, undefined, ["porn/recent"]]);
    for (const odd of [null, [], "x", {}, { id: 1 }]) assert.equal(providerOf("https://a.example", odd), null);
    assert.deepEqual(providerOf("https://a.example/secret", { id: "a", types: 3, catalogs: "x", resources: [null] }), { base: "https://a.example/secret", label: "a.example", streams: "movie", byScene: false, lists: [] });
  });

  it("is read from it once a day, and nothing is asked while no address is entered", async () => {
    const none = hostWith([], {});
    assert.deepEqual(await readyProviders(none.host, NOW, { refresh: true }), []);
    assert.deepEqual(none.asked, []);

    const { host, asked, waits } = hostWith();
    assert.deepEqual(await basesOf(host), ADDONS.map((a) => a.base));
    assert.deepEqual(waits, [1500, 1500, 1500], "a Play may wait for it");
    await readyProviders(host, NOW + 23 * 3600_000, { refresh: true });
    await readyProviders(host, NOW + 25 * 3600_000);
    assert.equal(asked.length, 3, "a Play waits for no manifest it has");
    await readyProviders(host, NOW + 25 * 3600_000, { refresh: true });
    assert.deepEqual(waits.slice(3), [4000, 4000, 4000], "no Play waits for the daily read");
  });
});

describe("a Hint provider's health", () => {
  it("sets it aside after failing: 5, 15, then 60 minutes; one answer clears it", async () => {
    const { host } = hostWith();
    const { base } = NUMBERS_ADDON;
    const isReady = async (now: number) => (await basesOf(host, now)).includes(base);
    assert.equal(await isReady(NOW), true);
    for (const wait of [...BACKOFF_MS, BACKOFF_MS.at(-1)!]) {
      await noteOutcome(host, base, false, NOW, "down");
      assert.equal(await isReady(NOW + wait - 1), false);
      assert.equal(await isReady(NOW + wait), true);
    }
    assert.equal((await basesOf(host)).length, 2, "one provider's failures leave the others alone");
    await noteOutcome(host, base, true, NOW);
    assert.equal(await isReady(NOW), true);
  });

  it("keeps Play from asking one set aside, and a 404 is not a failure", async () => {
    const { host } = hostWith([SCENES_ADDON.base]);
    assert.deepEqual(await sceneHints(host, [providerOfAddon(SCENES_ADDON)], "s-9", facts, NOW), { releases: [], names: [] });
    assert.equal((await basesOf(host)).includes(SCENES_ADDON.base), false, "Play skips it until the wait is over");

    const fine = hostWith();
    await sceneHints(fine.host, [providerOfAddon(SCENES_ADDON)], "unknown", facts, NOW);
    assert.equal((await basesOf(fine.host)).includes(SCENES_ADDON.base), true);
  });

  it("asks one the Owner has just approved at once: waiting for approval is no failure", async () => {
    const { host, asked } = hostWith();
    const http = (host as unknown as { http: { fetch: (r: HostFetchRequest) => unknown } }).http;
    const { fetch } = http;
    http.fetch = (r) => {
      throw notApproved(r.url);
    };
    assert.deepEqual(await basesOf(host), []);
    http.fetch = fetch;
    assert.equal((await basesOf(host)).length, 3);
    assert.equal(asked.length, 3);
  });

  it("never says an addon's whole address, which may hold the Owner's own details", async () => {
    const { host } = hostWith([], { addonAddresses: [{ address: "https://scenes.example/debrid=SECRET/manifest.json" }] });
    (host as unknown as { http: unknown }).http = {
      fetch: (r: HostFetchRequest) => {
        if (r.url.endsWith("/manifest.json")) return { status: 200, headers: {}, body: JSON.stringify(SCENES_ADDON.manifest) };
        throw new Error(`Get "${r.url}": connection refused`);
      },
    };
    const poll = await pollHintCatalogues(host, NOW, new Set());
    assert.deepEqual(poll.errors, ['Scenes Addon: Get "scenes.example": connection refused']);
  });
});

describe("reading the providers' lists", () => {
  it("reads the names they carry", () => {
    assert.equal(fromBase64(b64("Café ✓")), "Café ✓");
    assert.deepEqual(jstrmRelease(jstrm, "An Addon"), { infoHash: H3, title: "MilfsLikeItBig 16 04 09 India Summer The Cougar And The Virgin", indexer: "An Addon" });
    assert.equal(jstrmRelease("jstrm:bm90IGpzb24=", "An Addon"), null);
    assert.equal(slugName("evilangel-26-11-23-lacey-jayne-xxx-1080p-hevc-x265-prt"), "evilangel 26 11 23 lacey jayne xxx 1080p hevc x265 prt");
    assert.equal(releaseLine({ title: "📁  117 MB  🖥️  720p \r\nTheLifeErotic.26.11.22.Hitomi.Hairy.2.XXX.720p" }), "TheLifeErotic.26.11.22.Hitomi.Hairy.2.XXX.720p");
  });

  it("gathers StashDB ids and releases from every provider, once each", async () => {
    const { host } = hostWith();
    const poll = await pollHintCatalogues(host, NOW, new Set());
    assert.deepEqual(poll.stashIds, ["s-1", "s-2"]);
    assert.deepEqual(
      poll.candidates.map((c) => [c.indexer, c.infoHash, c.title]),
      [
        ["Scenes Addon", H3, "MilfsLikeItBig 16 04 09 India Summer The Cougar And The Virgin"],
        ["Numbers Addon", H2, "TheLifeErotic.26.11.22.Hitomi.Hairy.2.XXX.720p.HEVC.x265.PRT"],
        ["Names Addon", H1, "evilangel 26 11 23 lacey jayne xxx 1080p hevc x265 prt"],
      ],
    );
    assert.deepEqual(poll.skips, { "scenes.example": DEEPER_BY }, "the next poll reads one page deeper too");
    assert.deepEqual(poll.errors, []);

    const again = await pollHintCatalogues(host, NOW, new Set(poll.seen), poll.skips);
    assert.deepEqual(again.stashIds, ["s-3"], "only the deeper page is new");
    assert.deepEqual(again.candidates, []);
    assert.deepEqual(again.skips, { "scenes.example": DEEPER_BY * 2 });
    const end = await pollHintCatalogues(host, NOW, new Set([...poll.seen, ...again.seen]), again.skips);
    assert.deepEqual(end.skips, { "scenes.example": 0 }, "after the last page the deep walk starts again from the top");
  });

  it("carries on without a provider that is down, and sets it aside", async () => {
    const { host, asked } = hostWith([`${NUMBERS_ADDON.base}/catalog`]);
    const poll = await pollHintCatalogues(host, NOW, new Set());
    assert.deepEqual(poll.candidates.map((c) => c.indexer), ["Scenes Addon", "Names Addon"]);
    assert.match(poll.errors.join(), /Numbers Addon: numbers\.example did not answer in time/);
    const before = asked.length;
    await pollHintCatalogues(host, NOW + 60_000, new Set(poll.seen), poll.skips);
    assert.equal(asked.slice(before).some((u) => u.startsWith(NUMBERS_ADDON.base)), false, "not asked while set aside");
  });

  it("goes on where it was in a list once an addon set aside is asked again", async () => {
    const { host } = hostWith();
    const { skips } = await pollHintCatalogues(host, NOW, new Set());
    await noteOutcome(host, SCENES_ADDON.base, false, NOW, "down");
    assert.deepEqual((await pollHintCatalogues(host, NOW + 60_000, new Set(), skips)).skips, skips);
    assert.deepEqual((await pollHintCatalogues(host, NOW + BACKOFF_MS[0]!, new Set(), skips)).skips, { "scenes.example": DEEPER_BY * 2 });
  });

  it("asks only the addons entered", async () => {
    const { host, asked } = hostWith([], addressesOf(SCENES_ADDON, NAMES_ADDON));
    const poll = await pollHintCatalogues(host, NOW, new Set());
    assert.deepEqual([...new Set(poll.candidates.map((c) => c.indexer))], ["Scenes Addon", "Names Addon"]);
    assert.equal(asked.some((u) => u.startsWith(NUMBERS_ADDON.base)), false);
    const none = hostWith([], {});
    const nothing = await pollHintCatalogues(none.host, NOW, new Set());
    assert.deepEqual([nothing.candidates, nothing.stashIds, none.asked], [[], [], []]);
  });
});

describe("the feed job with the providers' lists", () => {
  const scene = (id: string, date: string, performer: string, studio: string): StashScene =>
    ({
      id,
      title: "T",
      release_date: date,
      production_date: null,
      duration: 1800,
      code: null,
      director: null,
      details: null,
      deleted: false,
      created: "2026-11-01T00:00:00Z",
      updated: "2026-11-01T00:00:00Z",
      urls: [],
      studio: { id: `st-${studio}`, name: studio, parent: null },
      performers: [{ as: null, performer: { id: `p-${performer}`, name: performer, disambiguation: null, gender: "FEMALE", deleted: false, merged_into_id: null } }],
      tags: [],
      images: [],
    }) as unknown as StashScene;

  it("stores a hinted release for the Scene it names, and asks about the Scenes listed by StashDB id", async () => {
    const scenes = [scene("s-1", "2026-11-23", "Becky California", "SalsaXXX"), scene("lj", "2026-11-23", "Lacey Jayne", "Evil Angel")];
    const { host } = hostWith();
    host.kinds!.upsert("scene", scenes.map((s) => sceneToItem(s, false)));
    host.secrets.set("stashdbApiKey", "k");
    (host as unknown as { sources: unknown }).sources = {
      resolve: (q: { kind: string; infoHashes?: string[] }) =>
        q.kind === "debrid_check" ? (q.infoHashes ?? []).map((h) => ({ infoHash: h, cached: true })) : { candidates: [] },
    };
    const db = {
      performers: async (input: { name: string }) => {
        const ps = scenes.flatMap((s) => s.performers.map((p) => p.performer)).filter((p) => p.name.toLowerCase() === input.name.toLowerCase());
        return { count: ps.length, performers: ps.map((p) => ({ ...p, aliases: [] })) };
      },
      scenesOn: async (date: string, ids: string[]) => scenes.filter((s) => s.release_date === date && s.performers.some((p) => ids.includes(p.performer.id))),
      scene: async (id: string) => scenes.find((s) => s.id === id) ?? null,
    } as unknown as StashDB;
    let step;
    for (let i = 0; i < 20; i++) {
      step = await feedStep(host, NOW, () => 0, db);
      if (step.done) break;
    }
    assert.equal(step!.done, true);
    const store = new ReleaseStore(host);
    assert.equal((await store.get("lj"))!.releases[0]!.infoHash, H1, "one addon's release, matched by name");
    assert.equal((await store.get("s-1"))!.releases[0]!.infoHash, H4, "another's torrent for a Scene its list has");
    assert.match(host.logs.at(-1)!, /from Stremio addons/);
  });
});

describe("a Stremio addon for films and TV", () => {
  it("is asked nothing about Scenes, and nothing on its lists is taken for a Release", async () => {
    const base = "https://tv.example";
    const manifest = { id: "example.tv", name: "TV Addon", types: ["movie", "series"], resources: ["catalog", "meta", { name: "stream", types: ["movie", "series"], idPrefixes: ["tt"] }], idPrefixes: ["tt"], catalogs: [{ type: "series", id: "recent" }, { type: "movie", id: "top" }] };
    const { host } = hostWith([], { addonAddresses: [{ address: `${base}/manifest.json` }] });
    const asked: string[] = [];
    (host as unknown as Record<string, unknown>).http = {
      fetch: ({ url }: HostFetchRequest) => {
        asked.push(url);
        return { status: 200, headers: {}, body: JSON.stringify(url.endsWith("/manifest.json") ? manifest : { metas: [{ id: "tt0903747", name: "A series" }], streams: [{ infoHash: H1, title: "A.Series.S01E01.1080p" }] }) };
      },
    };
    const poll = await pollHintCatalogues(host, NOW, new Set());
    assert.deepEqual([poll.candidates, poll.stashIds, poll.errors], [[], [], []]);
    assert.deepEqual(await sceneHints(host, await readyProviders(host, NOW), "s-1", facts, NOW), { releases: [], names: [] });
    assert.deepEqual(asked, [`${base}/manifest.json`, `${base}/catalog/series/recent.json`]);
  });
});
