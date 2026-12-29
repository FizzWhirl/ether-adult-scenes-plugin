// The settings an Owner sees: six tabs in the order an Owner decides (#92), and the keys v1.0.0 saved.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { addressSetting, MOST_ADDONS } from "../src/hints/providers.ts";
import { nothingYet, setupProgress, type SetupFacts } from "../src/status/setup.ts";

interface Field {
  key: string;
  kind: string;
  label: string;
  description?: string;
  placeholder?: string;
  default?: unknown;
  options?: { value: string; label: string }[];
}
interface Group {
  id: string;
  title: string;
  description?: string;
  advanced?: boolean;
  fields: Field[];
}

const schema = JSON.parse(await readFile(new URL("../settings.schema.json", import.meta.url), "utf8")) as { groups: Group[] };
const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8")) as {
  ether: { permissions: { network: string[] }; strings: { en: Record<string, string> }; contributes: { setup: { intro: string; closing: string; steps: { key: string; body: string; fieldHelp?: Record<string, string> }[] } } };
};
const { network } = manifest.ether.permissions;
const group = (title: string) => schema.groups.find((g) => g.title === title)!;
const fields = schema.groups.flatMap((g) => g.fields);
const field = (key: string) => fields.find((f) => f.key === key)!;
const labels = (title: string) => group(title).fields.map((f) => f.label);
/** Every piece of text Ether draws: titles, labels, descriptions, placeholders and option labels. */
const shown = [
  ...schema.groups.flatMap((g) => [g.title, g.description ?? ""]),
  ...fields.flatMap((f) => [f.label, f.description ?? "", f.placeholder ?? "", ...(f.options ?? []).map((o) => o.label)]),
];

/**
 * Every setting as v1.0.0 declared it (`git show v1.0.0:settings.schema.json`), then those added
 * since, without those a later version took out: key, kind, default (absent: none declared), option values, bounds. An install keeps each
 * saved value only while these hold (#92: the layout moves fields, never these).
 */
const ALLOWED = ["required", "allowed", "excluded"];
const V1_SETTINGS: Record<string, Record<string, unknown>> = {
  genderFemale: { kind: "select", default: "allowed", options: ALLOWED },
  genderMale: { kind: "select", default: "allowed", options: ALLOWED },
  genderTransFemale: { kind: "select", default: "allowed", options: ALLOWED },
  genderTransMale: { kind: "select", default: "allowed", options: ALLOWED },
  genderIntersex: { kind: "select", default: "allowed", options: ALLOWED },
  genderNonBinary: { kind: "select", default: "allowed", options: ALLOWED },
  showUpcoming: { kind: "bool", default: false },
  excludeTags: { kind: "multiSelect", default: [] },
  excludeStudios: { kind: "multiSelect", default: [] },
  minMinutes: { kind: "number", default: 0 },
  minAge: { kind: "number", default: 0 },
  maxAge: { kind: "number", default: 0 },
  stashdbApiKey: { kind: "secret" },
  skipIndexers: { kind: "multiSelect", default: [] },
  awayMaxResolution: { kind: "select", default: "1080", options: ["1080", "720", "0"] },
  prepareAhead: { kind: "bool", default: true },
  packFavourites: { kind: "bool", default: true },
  packFavouritesNzbPerDay: { kind: "number", default: 40 },
  listGenders: { kind: "multiSelect", default: [], options: ["FEMALE", "MALE", "TRANSGENDER_FEMALE", "TRANSGENDER_MALE", "INTERSEX", "NON_BINARY"] },
  localScanMinutes: { kind: "number", default: 60 },
  localLossPercent: { kind: "number", default: 10 },
  localMissingDays: { kind: "number", default: 7 },
  localEditInApp: { kind: "bool", default: false },
  localEditViewer: { kind: "viewer" },
};
const ADDED_SINCE_V1: Record<string, Record<string, unknown>> = {
  addonCount: { kind: "select", default: "0", options: ["0", "1", "2", "3", "4", "5"] },
  addonAddress1: { kind: "text", default: "" },
  addonAddress2: { kind: "text", default: "" },
  addonAddress3: { kind: "text", default: "" },
  addonAddress4: { kind: "text", default: "" },
  addonAddress5: { kind: "text", default: "" },
  recentDays: { kind: "number", default: 30, min: 0, max: 365 },
  theporndbRecentDays: { kind: "number", default: 30, min: 0, max: 365 },
  keepUntouchedDays: { kind: "number", default: 30, min: 1, max: 365 },
  creatorSites: { kind: "select", default: "lookups", options: ["lookups", "false", "true"] },
  jav: { kind: "bool", default: false },
  movies: { kind: "bool", default: false },
  theporndbApiKey: { kind: "secret" },
  javstashNotConnected: { kind: "readonly", default: "No API key" },
  javstashApiKey: { kind: "secret" },
  javstashRecentDays: { kind: "number", default: 30, min: 0, max: 365 },
  javstashLanguage: { kind: "select", default: "latin", options: ["latin", "javstash"] },
  javstashStartImport: { kind: "readonly", default: "Started in setup" },
  stashdbNotConnected: { kind: "readonly", default: "No API key" },
  stashdbStartImport: { kind: "readonly", default: "Started in setup" },
  theporndbNotConnected: { kind: "readonly", default: "No API token" },
  vrOnly: { kind: "bool", default: true },
  vrName: { kind: "text", default: "" },
  vrPassword: { kind: "secret" },
};

describe("the settings' keys", () => {
  it("keep every kind, default, option value and bound of the keys v1.0.0 had and of those added since", () => {
    const declared = Object.fromEntries(
      fields.map((f) => {
        const { kind, options, min, max } = f as Field & { min?: number; max?: number };
        return [
          f.key,
          {
            kind,
            ...(Object.hasOwn(f, "default") ? { default: f.default } : {}),
            ...(options ? { options: options.map((o) => o.value) } : {}),
            ...(min !== undefined ? { min } : {}),
            ...(max !== undefined ? { max } : {}),
          },
        ];
      }),
    );
    assert.equal(fields.length, Object.keys(declared).length, "each key once");
    assert.deepEqual(declared, { ...V1_SETTINGS, ...ADDED_SINCE_V1 });
  });
});

describe("the settings an Owner sees", () => {
  // Each Catalogue source has its own tab; nothing folded under every tab (Ether draws an
  // `advanced` group at the foot of each one).
  it("are seven tabs in the order an Owner decides, none folded", () => {
    assert.deepEqual(
      schema.groups.map((g) => [g.id, g.title, g.advanced === true]),
      [
        ["stashdb", "StashDB", false],
        ["theporndb", "ThePornDB", false],
        ["javstash", "JAVStash", false],
        ["import", "What to import", false],
        ["playing", "Playing Scenes", false],
        ["local", "Local files", false],
        ["vr", "VR players", false],
      ],
    );
  });

  it("hold each tab's fields in order", () => {
    assert.deepEqual(labels("StashDB"), [
      // Shown only while no key is saved (#136): a tab cannot be hidden.
      "StashDB is not connected",
      "StashDB's days to import",
      // Where the import is started (#145): settings have no button of their own.
      "StashDB's import",
      // Shown only on StashDB's card on Ether's Integrations page: Ether prunes it from the drawer.
      "StashDB API key",
    ]);
    assert.deepEqual(labels("What to import"), [
      "Women",
      "Men",
      "Trans women",
      "Trans men",
      "Intersex people",
      "Non-binary people",
      // The ages read "Required genders, if any": beside the genders.
      "Youngest age",
      "Oldest age",
      "Leave out these Tags",
      "Leave out these Studios",
      "Shortest length (minutes)",
      "List Scenes before their release date",
      // Who is listed, beside the genders it follows when left empty.
      "Performers screens list",
      // The Rolling window (#67), shared by both sources.
      "Keep untouched Scenes for (days)",
    ]);
    assert.deepEqual(labels("ThePornDB"), [
      "ThePornDB is not connected",
      "ThePornDB's days to import",
      "ThePornDB's creator sites",
      "ThePornDB's JAV titles",
      "ThePornDB's movies",
      // Shown only on ThePornDB's card on Ether's Integrations page.
      "ThePornDB API token",
    ]);
    assert.deepEqual(labels("Playing Scenes"), [
      "Stremio addons",
      "Addon 1",
      "Addon 2",
      "Addon 3",
      "Addon 4",
      "Addon 5",
      "Leave out these indexers",
      "Away from home, play first",
      "Prepare new Scenes ahead",
      "Read Favourites' Packs ahead of Play",
      "Usenet Packs read a day",
    ]);
    assert.deepEqual(labels("Local files"), [
      "Scan every (minutes)",
      "Largest loss without asking (%)",
      "Keep Missing files (days)",
      "Edit a Local Scene in StashFlow",
      "Viewer who may edit",
    ]);
  });

  // #208: off as installed, and Ether's own Viewer picker (saved as the Viewer's number) under it.
  it("offer editing Local Scenes from StashFlow as a switch, off, with Ether's Viewer picker shown under it", () => {
    const on = field("localEditInApp");
    assert.deepEqual([on.kind, on.default], ["bool", false]);
    assert.match(on.description!, /Local library page/);
    const who = field("localEditViewer") as Field & { visibleWhen?: unknown };
    assert.deepEqual([who.kind, who.default, who.visibleWhen], ["viewer", undefined, { key: "localEditInApp", equals: true }]);
    assert.match(who.description!, /rate/);
  });

  // A phone's control has room for about 34 characters, and cuts the rest off.
  it("say in a control only what a phone shows whole", () => {
    for (const f of fields) assert.ok((f.placeholder ?? "").length <= 34, `${f.key}: ${f.placeholder}`);
  });

  // Ether cuts a page's title and its description together where they do not fit beside its buttons, about 1,200 px wide.
  it("have pages whose descriptions leave room for the title", () => {
    const { en } = manifest.ether.strings;
    for (const key of ["statusDescription", "diagnosticsDescription", "localDescription"]) assert.ok(en[key]!.length <= 36, `${key}: ${en[key]}`);
  });

  // It shows before the first import and after it alike.
  it("say how StashDB's and JAVStash's import starts in words true before it and after", () => {
    for (const key of ["stashdbStartImport", "javstashStartImport"]) assert.equal(field(key).description, "It starts once you press Start importing in the plugin's setup, on its Overview tab.");
  });

  it("offer one Performers screens list, automatic when left empty, in place of six switches", () => {
    const list = field("listGenders");
    assert.deepEqual([list.kind, list.default, list.placeholder], ["multiSelect", [], "Automatic"]);
    assert.deepEqual(list.options, [
      { value: "FEMALE", label: "Women" },
      { value: "MALE", label: "Men" },
      { value: "TRANSGENDER_FEMALE", label: "Trans women" },
      { value: "TRANSGENDER_MALE", label: "Trans men" },
      { value: "INTERSEX", label: "Intersex people" },
      { value: "NON_BINARY", label: "Non-binary people" },
    ]);
    assert.deepEqual(fields.filter((f) => /^list(?!Genders$)/.test(f.key)), []);
  });

  it("offer no Stremio addon as installed, and name or reach none of their own", () => {
    assert.equal(field("addonCount").options!.length, MOST_ADDONS + 1);
    for (let nth = 1; nth <= MOST_ADDONS; nth++) assert.deepEqual([field(addressSetting(nth)).kind, field(addressSetting(nth)).default], ["text", ""]);
    assert.match(field(addressSetting(1)).description!, /approve its site/);
    // Ether then has the Owner approve each host the plugin asks (`internal/plugins/operator_hosts.go`).
    assert.ok(network.includes("operator"));
    assert.deepEqual(network.filter((host) => !/^(operator|stashdb\.org|javstash\.org|([a-z]+\.)?theporndb\.net)$/.test(host)), []);
  });

  it("say what each source's days to import brings in", () => {
    assert.equal(field("recentDays").description, "StashDB imports Scenes from that many recent days, then each new day. 0: none.");
    assert.match(field("recentDays").description!, /StashDB/);
    assert.doesNotMatch(field("recentDays").description!, /ThePornDB/);
    assert.equal(field("theporndbRecentDays").description, "ThePornDB imports Scenes from that many recent days, then each new day. 0: none.");
    assert.match(field("theporndbRecentDays").description!, /ThePornDB/);
    assert.equal(field("javstashRecentDays").description, "JAVStash imports Scenes from that many recent days, then each new day. 0: none.");
    assert.doesNotMatch(field("theporndbRecentDays").description!, /StashDB/);
  });

  it("say on each source's tab, while its key is not saved, where the key goes, and name no source on the settings both use", () => {
    for (const key of ["stashdbNotConnected", "theporndbNotConnected", "javstashNotConnected"]) assert.match(field(key).description!, /on its card on Ether's Integrations page\. Its settings then show here\.$/, key);
    for (const key of ["theporndbRecentDays", "creatorSites", "jav", "movies"]) assert.doesNotMatch(field(key).description!, /API token/, key);
    for (const key of ["showUpcoming", "excludeTags", "excludeStudios", "minMinutes"]) assert.doesNotMatch(field(key).description!, /StashDB/, key);
    for (const key of ["prepareAhead", "packFavourites"]) assert.match(field(key).description!, /StashDB/, `${key} works on StashDB's Scenes or Favourites alone`);
  });

  // #83: a third choice, the default; a switch saved before it (true, false) shows and reads as On or Off.
  it("offer ThePornDB's creator sites as Only when looked up, Off or On, Only when looked up as installed, saying why", () => {
    const creator = field("creatorSites");
    assert.deepEqual([creator.kind, creator.default], ["select", "lookups"]);
    assert.deepEqual(creator.options, [
      { value: "lookups", label: "Only when looked up" },
      { value: "false", label: "Off" },
      { value: "true", label: "On" },
    ]);
    assert.match(creator.description!, /indexers find few of them/);
  });

  it("keep each age description to one short sentence", () => {
    for (const key of ["minAge", "maxAge"]) {
      const text = field(key).description!.replace(/ 0: no limit\.$/, "");
      assert.equal(text.match(/[.!?](\s|$)/g)?.length, 1, text);
      assert.ok(text.length <= 90, `${key}: ${text.length} characters`);
    }
  });

  it("explain what a pack is where the Owner first meets the word, and use one word for each thing", () => {
    const first = fields.find((f) => /\bpacks?\b/i.test(`${f.label} ${f.description ?? ""}`))!;
    assert.match(first.description!, /A Pack is a Release that holds many Scenes/);
    for (const text of shown) assert.doesNotMatch(text, /prewarm|site rip|megapack|the owner\b/i);
    assert.match(field("prepareAhead").description!, /Prepared ahead/);
  });
});

// #88, the Owner testing as a new user: "All the set up descriptions are ridiculously long and
// verbose. They should be kept very simple and easy to follow." The user guide keeps the full account.
describe("the settings' and set-up's texts", () => {
  const setup = manifest.ether.contributes.setup;
  /** What the Owner reads: a Markdown link as its words. */
  const read = (text: string) => text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  const within = (text: string, most: number, what: string) => assert.ok(read(text).length <= most, `${what}: ${read(text).length} characters, at most ${most}: ${text}`);

  it("are short: a field's help at most 160 characters, a group's description and a set-up step's body at most 200", () => {
    for (const f of fields) if (f.description) within(f.description, 160, f.key);
    for (const g of schema.groups) if (g.description) within(g.description, 200, g.id);
    for (const s of setup.steps) {
      within(s.body, 200, s.key);
      for (const [key, help] of Object.entries(s.fieldHelp ?? {})) within(help, 160, `${s.key}: ${key}`);
    }
    within(setup.intro, 200, "intro");
    within(setup.closing, 200, "closing");
  });

  // Ether v0.4.2-beta.10 refuses the package past it, links' addresses counted: a longer plugin id was enough (#213).
  it("keep a set-up step's body within the 300 characters Ether takes", () => {
    for (const s of setup.steps) assert.ok(s.body.length <= 300, `${s.key}: ${s.body.length} characters`);
  });

  it("are short on the Status page's set-up checklist too: each step's instruction at most 200 characters", () => {
    const sets: SetupFacts[] = [
      { keySaved: false, thePornDBKeySaved: false, record: { v: 1 } },
      { keySaved: true, thePornDBKeySaved: true, record: { v: 1, key: "rejected", thePornDB: "rejected" } },
      { keySaved: true, record: { v: 1 } },
      { keySaved: true, record: { v: 1, importStarted: 1 }, importing: "1,234 of 6,000 Scenes" },
      { keySaved: false, thePornDBKeySaved: true, record: { v: 1 } },
      { keySaved: false, thePornDBKeySaved: true, record: { v: 1, newScenesAsked: 1 }, newScenes: "3 of 30 days, 1,234 Scenes kept" },
    ];
    for (const facts of sets) {
      for (const step of setupProgress(facts).steps) within(step.instruction, 200, `step ${step.number}`);
      const empty = nothingYet(facts);
      within(`${empty.fact} ${empty.next}`, 200, "nothing yet");
    }
  });

  it("give every number field a default the plugin uses, and no help says what an empty field means", () => {
    for (const f of fields.filter((f) => f.kind === "number")) {
      assert.equal(typeof f.default, "number", f.key);
      assert.doesNotMatch(f.description ?? "", /empty/i, f.key);
    }
    // 0 turns a limit off, which its number does not say.
    for (const key of ["minAge", "maxAge", "minMinutes"]) assert.match(field(key).description!, / 0: no limit\.$/, key);
    assert.match(field("packFavouritesNzbPerDay").description!, / 0: /);
    assert.deepEqual([field("recentDays").default, field("theporndbRecentDays").default, field("keepUntouchedDays").default], [30, 30, 30]);
  });

  it("keep each warning, in one short sentence", () => {
    assert.match(field("keepUntouchedDays").description!, /^[^.]*Local file[^.]*Ether's own apps[^.]*\.$/);
  });

  it("say that What to import decides what lists show", () => {
    assert.match(group("What to import").description!, /^Which Scenes lists show/);
  });
});
