import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const [pkg] = process.argv.slice(2);
assert(pkg, "Pass the Marketplace .etherpkg to check.");
const run = (...args) => execFileSync("unzip", args, { encoding: "utf8", maxBuffer: 8 << 20 });
const read = (file) => run("-p", pkg, file);
const files = run("-Z1", pkg).trim().split("\n");
const removed = /tpb-adult-addon\.click|ptube\.ers\.pw|asa\.00696900\.xyz|\btpb\b|porntube|porn tube|adult stremio addon|hint providers?|hintProviders|tpbHints|porntubeHints|asaHints|hintNames|hintReleases|hintedAt|megapacks_all/i;
for (const file of ["manifest.json", "settings.schema.json", "dist/plugin.js"]) {
  const found = read(file).match(removed);
  assert(!found, `${file} contains ${found?.[0]}`);
}
assert.deepEqual(files.sort(), ["LICENSE", "assets/marketplace.svg", "dist/plugin.js", "manifest.json", "settings.schema.json"]);
const manifest = JSON.parse(read("manifest.json"));
assert.equal(manifest.id, "community.fizzwhirl.stash-apps");
assert.equal(manifest.name, "Stash apps");
assert.match(manifest.description, /^For adults only \(18\+\)\./);
assert.match(manifest.ether.summary, /^For adults only \(18\+\)\./);
assert.equal(manifest.adult, true);
assert.equal(manifest.minEther, "0.4.2");
assert.equal(manifest.ether.author.name, "FizzWhirl");
assert.equal(manifest.ether.icon, "assets/marketplace.svg");
const connect = manifest.ether.contributes.setup.steps.find(({ key }) => key === "stashflow");
assert.match(connect.body, /In Kodi's Stash add-on/);
assert.doesNotMatch(connect.body, /\/docs\/user-guide\.md/);
assert.deepEqual(manifest.ether.permissions, {
  network: ["stashdb.org"], secrets: ["stashdbApiKey"], sources: "search+check", media: "probe",
  folders: "read", ai: "complete+search", storage: "durable",
});
const keys = JSON.parse(read("settings.schema.json")).groups.flatMap((group) => group.fields.map((field) => field.key));
assert.deepEqual(keys, [
  "genderFemale", "genderMale", "genderTransFemale", "genderTransMale", "genderIntersex", "genderNonBinary",
  "importFromYear", "showUpcoming", "excludeTags", "excludeStudios", "minMinutes", "minAge", "maxAge", "stashdbApiKey",
  "skipIndexers", "awayMaxResolution", "prewarmPerDay", "packFavourites", "packFavouritesNzbPerDay",
  "listGenders", "packFavouritesPerFavourite", "packFavouritesEveryDays", "localScanMinutes", "localLossPercent",
  "localMissingDays", "localEditInApp", "localEditViewer",
]);
console.log("Marketplace package files, permissions, settings and provider exclusions passed.");
