// #90, #126: settings shown only when they apply (`visibleWhen`), read as Ether reads them.
//
// Ether draws each field from the settings it serves (read at v0.4.2-beta.10 `0e9887a2e`): each
// non-secret field's declared `default` overlaid with the stored settings (`NonSecretSettings`,
// `internal/plugins/settings_public.go`), and beside them whether each field an integration card owns
// is saved (`IntegrationSettingPresence`, `internal/plugins/content_integrations.go`), in the drawer
// and in guided set-up alike. A field with `visibleWhen` is drawn only while the named value is
// present and equals the condition (`SchemaField`, `web/src/pages/settings/SchemaForm.tsx`): absent
// hides it, whatever `equals` or `in` says.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { SETUP_PLACE } from "../src/catalogue/settings.ts";

interface Field {
  key: string;
  kind: string;
  description?: string;
  default?: unknown;
  visibleWhen?: { key: string; equals?: unknown; in?: unknown[] };
}
const schema = JSON.parse(await readFile(new URL("../settings.schema.json", import.meta.url), "utf8")) as { groups: { fields: Field[] }[] };
const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8")) as {
  ether: { contributes: { integrations: { key: string; requiredFields: string[] }[] } };
};
const fields = schema.groups.flatMap((g) => g.fields);
const integrationOwned = manifest.ether.contributes.integrations.flatMap((i) => [`integration.${i.key}.enabled`, ...i.requiredFields]);

/** The values Ether draws the form from, for stored settings and saved keys. */
function servedValues(stored: Record<string, unknown>, savedKeys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (f.kind !== "secret" && Object.hasOwn(f, "default")) out[f.key] = f.default;
  Object.assign(out, stored);
  for (const key of integrationOwned) out[key] = savedKeys.includes(key);
  return out;
}

/** Whether Ether draws the field (its `===` match: these conditions name no lists or objects). */
function drawn(f: Field, values: Record<string, unknown>): boolean {
  const c = f.visibleWhen;
  if (!c) return true;
  if (!Object.hasOwn(values, c.key)) return false;
  return c.in ? c.in.some((v) => v === values[c.key]) : values[c.key] === c.equals;
}

/** The fields hidden, in schema order, without the lines that say a source is not connected (their own test, below). */
const hidden = (stored: Record<string, unknown>, keys: string[]) => {
  const values = servedValues(stored, keys);
  return fields.filter((f) => !drawn(f, values) && f.kind !== "readonly").map((f) => f.key);
};

const STASHDB = "stashdbApiKey";
const THEPORNDB = "theporndbApiKey";
const JAVSTASH = "javstashApiKey";
const JAVSTASHS = ["javstashRecentDays", "javstashLanguage"];
const THEPORNDBS = ["theporndbRecentDays", "creatorSites", "jav", "movies"];
const ADDON_BOXES = [1, 2, 3, 4, 5].map((nth) => `addonAddress${nth}`);
/** The Stremio addons' boxes, while there are none, and the Local editor's Viewer, while its switch is off. */
const OFF_AS_INSTALLED = [...ADDON_BOXES, "localEditViewer"];
/** What every install needs to read or change, whatever its keys. */
const ALWAYS = ["keepUntouchedDays", "genderFemale", "showUpcoming", "excludeTags", "excludeStudios", "minMinutes", "minAge", "maxAge", "addonCount", "packFavourites"];

const KEYS: [string, string[], string[]][] = [
  ["no key", [], ["recentDays", ...THEPORNDBS, ...JAVSTASHS]],
  ["StashDB alone", [STASHDB], [...THEPORNDBS, ...JAVSTASHS]],
  ["ThePornDB alone", [THEPORNDB], ["recentDays", ...JAVSTASHS]],
  ["JAVStash alone", [JAVSTASH], ["recentDays", ...THEPORNDBS]],
  ["StashDB and ThePornDB", [STASHDB, THEPORNDB], JAVSTASHS],
  ["all three", [STASHDB, THEPORNDB, JAVSTASH], []],
];

describe("settings shown only when they apply", () => {
  for (const [what, keys, shut] of KEYS) it(`${what}: its sources' settings alone`, () => assert.deepEqual(hidden({}, keys), [...shut, ...OFF_AS_INSTALLED]));

  // Ether draws a tab whatever its fields do, so without this a source's tab is empty (#136).
  it("says a source is not connected while its key is not saved, and only then", () => {
    const said = (keys: string[]) => fields.filter((f) => f.key.endsWith("NotConnected") && drawn(f, servedValues({}, keys))).map((f) => f.key);
    assert.deepEqual(said([]), ["stashdbNotConnected", "theporndbNotConnected", "javstashNotConnected"]);
    assert.deepEqual(said([THEPORNDB]), ["stashdbNotConnected", "javstashNotConnected"]);
    assert.deepEqual(said([STASHDB]), ["theporndbNotConnected", "javstashNotConnected"]);
    assert.deepEqual(said([STASHDB, THEPORNDB]), ["javstashNotConnected"]);
    assert.deepEqual(said([STASHDB, THEPORNDB, JAVSTASH]), []);
  });

  // The import waits for the Owner's press, which no setting can be (#145).
  it("says where StashDB's and JAVStash's import is started once its key is saved", () => {
    for (const [field, key] of [["stashdbStartImport", STASHDB], ["javstashStartImport", JAVSTASH]] as const) {
      const start = fields.find((f) => f.key === field)!;
      assert.equal(drawn(start, servedValues({}, [])), false);
      assert.ok(drawn(start, servedValues({}, [key])));
      assert.ok(start.description!.includes(SETUP_PLACE), "the place Test names");
    }
  });

  it("never hides what an install needs, for any keys", () => {
    for (const [, keys] of KEYS) for (const key of ALWAYS) assert.equal(hidden({}, keys).includes(key), false, key);
  });

  it("hide the Packs' child while its switch is off", () => {
    const off = hidden({ packFavourites: false }, [STASHDB]);
    assert.ok(off.includes("packFavouritesNzbPerDay"));
  });

  it("show a box for each Stremio addon, as many as chosen", () => {
    for (let count = 0; count <= 5; count++) assert.deepEqual(hidden({ addonCount: `${count}` }, []).filter((key) => key.startsWith("addon")), ADDON_BOXES.slice(count), `${count}`);
  });

  it("use a single condition per field, and test a key only for being saved", () => {
    for (const f of fields) {
      if (!f.visibleWhen) continue;
      if (integrationOwned.includes(f.visibleWhen.key)) assert.equal(f.visibleWhen.equals, !f.key.endsWith("NotConnected"), f.key);
      assert.deepEqual(Object.keys(f.visibleWhen).sort(), [Object.hasOwn(f.visibleWhen, "equals") ? "equals" : "in", "key"], f.key);
    }
  });
});
