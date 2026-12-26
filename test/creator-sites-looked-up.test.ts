// Creator-site Scenes only when looked up (#83, docs/stashdb-scopes): ThePornDB's creator sites
// setting (`creatorSites`) has a third choice, "Only when looked up", the default. A creator site's
// Scene then comes in only through a Viewer's search or page, a Favourite's history or a Release
// the feed Matched; the days to import leave it out. A creator site is told
// apart by structure: a Studio named after its platform with a colon (spaces aside), one named after
// a Performer of the Scene (rule A), and a site with no parent or network whose newest 25 Scenes
// have one Performer in 80% of them (rule B, as the walk into the Scene index reads its first page). The
// sites and Performers are real ThePornDB ones as read on 2026-12-20 (their ids, names and who
// is in their newest Scenes). Driven as Ether drives it, through `handle`, the clock mocked.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { handle } from "../src/plugin.ts";
import { FakeThePornDB, tpdbScene, tpdbUuid } from "../src/testing/fake-theporndb.ts";
import { runBackgroundWork, stashGraphQL, thePornDBInstall, withClock } from "../src/testing/theporndb-install.ts";
import type { TpdbPerformer, TpdbScene, TpdbSite } from "../src/theporndb/client.ts";

const T0 = Date.parse("2026-12-18T10:00:00Z");
const DAY = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const YESTERDAY = dayOf(T0 - DAY);
const DAY_BEFORE = dayOf(T0 - 2 * DAY);

const site = (n: number, name: string, parent?: TpdbSite, network = parent): TpdbSite => ({
  uuid: tpdbUuid(n, 1), id: n, parent_id: parent?.id ?? null, network_id: network?.id ?? null, name, url: null,
  ...(parent ? { parent } : {}), ...(network ? { network } : {}),
});
const performer = (n: number, name: string, aliases: string[] = []): TpdbPerformer => ({ id: tpdbUuid(n, 2), _id: n, name, disambiguation: null, aliases, extras: { gender: "Female", birthday: null } });

// A clip platform and a creator's page on it.
const manyvids = site(500, "ManyVids");
const sisisPage = site(501, "ManyVids: sisirose", manyvids);
const sisi = performer(7, "SiSi Rose", ["Sisi"]);
// A studio.
const adultPrime = site(6744, "Adult Prime");
/** A POV studio whose producer is in every Scene: B would catch it, but it has a parent. */
const hardcoreHoliday = site(38132, "Hardcore Holiday", adultPrime);
const jasonLove = performer(201, "Jason Love");
/** No parent, many Performers: a studio (its top Performer in 14 of 25). */
const reflectiveDesire = site(6117, "Reflective Desire");
const vespa = performer(202, "Vespa");
const chuck = performer(203, "Chuck Faerie");
// Rule A: named after its Performer.
const leluLove = site(119078, "Lelu Love");
const lelu = performer(117201, "Lelu Love");
const vna = site(3283, "VNA");
const vnaGirls = site(9200, "Vna Girls Network", vna, vna);
const saraJaySite = site(3166, "Sara Jay", vnaGirls, vna);
const saraJay = performer(204, "Sara Jay");
// Rule B: no parent, one Performer in 80% or more of the newest 25.
const grandeRicardo = site(110148, "Grande Ricardo");
const ricardo = performer(205, "Ricardo Grande");
const princessNikki = site(46993, "Princess Nikki Cruel");
const nikky = performer(206, "Nikky Thorne");
// The colon test with spaces aside.
const mdh = site(800, "MyDirtyHobby");
const schnuggiesPage = site(801, "My Dirty Hobby: Schnuggie91", mdh);
/** The other pages of creators that make ThePornDB's list of sites show each as a platform. */
const otherPages = [manyvids, mdh].flatMap((on) => Array.from({ length: 10 }, (_, i) => site(on.id * 100 + i, `${on.name}: Creator ${i}`, on)));
const schnuggie = performer(207, "Schnuggie91");
const partners = Array.from({ length: 30 }, (_, i) => performer(300 + i, `Partner ${i}`));

let next = 1;
/** A Scene on `on` dated `date` with these Performers (the first credited as `as`, when given). */
function scene(on: TpdbSite, date: string, cast: TpdbPerformer[], title = `${on.name} ${next}`, as?: string): TpdbScene {
  const n = next++;
  return {
    ...tpdbScene(n, date, T0 - 40 * DAY),
    title,
    created: `${date}T12:00:00.000000Z`,
    site: on,
    performers: cast.map((p, i) => ({ id: tpdbUuid(5000 + n * 10 + i, 3), _id: 5000 + n * 10 + i, name: i === 0 && as ? as : p.name, parent: p })),
    duration: 1500,
  };
}

/** A site's older Scenes (a month back), `lead` in `share` of 23 of them: with the two in the window, its newest 25. */
function history(on: TpdbSite, lead: TpdbPerformer, share: number, as?: string): TpdbScene[] {
  return Array.from({ length: 23 }, (_, i) => scene(on, dayOf(T0 - (30 + i) * DAY), i < share ? [lead, partners[i]!] : [partners[i]!, partners[(i + 7) % 30]!], undefined, i < share ? as : undefined));
}

function world(settings: Record<string, unknown> = {}) {
  const tpdb = new FakeThePornDB(() => Date.now());
  tpdb.sites = [manyvids, sisisPage, adultPrime, hardcoreHoliday, reflectiveDesire, leluLove, vna, vnaGirls, saraJaySite, grandeRicardo, princessNikki, mdh, schnuggiesPage, ...otherPages];
  tpdb.performers = [sisi, jasonLove, vespa, chuck, lelu, saraJay, ricardo, nikky, schnuggie, ...partners];
  const w = thePornDBInstall(tpdb, settings.theporndbRecentDays ? { newIndex: true } : { platforms: [manyvids, mdh] });
  let saved: Record<string, unknown> = { hintProviders: false, theporndbRecentDays: 0, ...settings };
  (w.h as unknown as { settings: unknown }).settings = { get: () => saved };
  return { w, tpdb, set: (s: Record<string, unknown>) => void (saved = { ...saved, ...s }) };
}

type World = ReturnType<typeof world>;
const keptTitles = (w: World["w"]) => w.kept().map((i) => i.title).sort();
const build = (w: World["w"]) => handle({ method: "POST", path: "/ether/action/catalogue", body: "{}" }, w.h);
const search = async (w: World["w"], q: string) =>
  ((await stashGraphQL(w, "FindScenes", "query FindScenes($filter: FindFilterType) { findScenes(filter: $filter) { count scenes { id title } } }", { filter: { q } })).findScenes as { scenes: { id: string; title: string }[] }).scenes;
const findScene = async (w: World["w"], id: string) => {
  const found = (await stashGraphQL(w, "FindScene", "query FindScene($id: ID!) { findScene(id: $id) { id title } }", { id })).findScene as { id: string; title: string } | null;
  return found && { id: found.id, title: found.title };
};
/** How often one site's first page was read. */
const siteReads = (tpdb: FakeThePornDB, s: TpdbSite) =>
  tpdb.received.map((r) => new URL(r.url)).filter((u) => u.pathname === "/scenes" && u.searchParams.get("site_id") === String(s.id) && u.searchParams.get("page") === "1").length;

describe("creator-site Scenes only when looked up", () => {
  it("is the default: a search keeps a creator site's Scene and it opens, while the Recent days walk of the same day keeps none", withClock(T0, async () => {
    const { w, tpdb } = world({ theporndbRecentDays: 1 });
    const clip = scene(sisisPage, YESTERDAY, [sisi], "Sisi Custom Clip");
    const studio = scene(hardcoreHoliday, YESTERDAY, [jasonLove, partners[0]!], "Holiday Romance");
    tpdb.scenes = [clip, studio];
    await build(w);
    await runBackgroundWork(w);
    assert.deepEqual(keptTitles(w), ["Holiday Romance"], "the walk leaves the creator site's Scene out");

    const found = await search(w, "Sisi Custom");
    assert.deepEqual(found.map((s) => s.title), ["Sisi Custom Clip"], "the search finds and keeps it");
    assert.deepEqual(await findScene(w, `tpdb-${clip.id}`), { id: `tpdb-${clip.id}`, title: "Sisi Custom Clip" });
    assert.deepEqual(keptTitles(w), ["Holiday Romance", "Sisi Custom Clip"]);
  }));

  it("tells single-creator sites apart by rules A and B (parentless), asking nothing for it but the walk's own pages", withClock(T0, async () => {
    const { w, tpdb } = world({ theporndbRecentDays: 2 });
    const twoDays = (date: string) => [
      scene(leluLove, date, [lelu], `Lelu ${date}`),
      scene(saraJaySite, date, [saraJay, partners[1]!], `Sara ${date}`),
      scene(schnuggiesPage, date, [schnuggie], `Schnuggie ${date}`),
      scene(grandeRicardo, date, [ricardo, partners[2]!], `Ricardo ${date}`),
      scene(princessNikki, date, [nikky, partners[3]!], `Nikki ${date}`, "Princess Nikki"),
      scene(reflectiveDesire, date, [vespa, chuck], `Reflective ${date}`),
      scene(hardcoreHoliday, date, [jasonLove, partners[4]!], `Holiday ${date}`),
    ];
    tpdb.scenes = [
      ...twoDays(YESTERDAY),
      ...twoDays(DAY_BEFORE),
      ...history(grandeRicardo, ricardo, 23),
      ...history(princessNikki, nikky, 18, "Princess Nikki"),
      ...history(reflectiveDesire, vespa, 12),
      ...history(hardcoreHoliday, jasonLove, 23),
    ];
    await build(w);
    await runBackgroundWork(w);
    // Until the walk has read its first page, a site under nobody counts as a studio.
    const early = keptTitles(w).filter((t) => /^(?:Nikki|Ricardo) /.test(t));
    assert.deepEqual(keptTitles(w).filter((t) => !early.includes(t)), [`Holiday ${DAY_BEFORE}`, `Holiday ${YESTERDAY}`, `Reflective ${DAY_BEFORE}`, `Reflective ${YESTERDAY}`]);
    const read = [grandeRicardo, princessNikki].map((s) => siteReads(tpdb, s));
    assert.deepEqual(read, [1, 1]);
    assert.equal(tpdb.tooMany, 0);

    // A day on, a new Scene is judged by what was read.
    mock.timers.setTime(T0 + DAY);
    const fresh = [scene(grandeRicardo, dayOf(T0), [ricardo], "Ricardo Again"), scene(reflectiveDesire, dayOf(T0), [vespa], "Reflective Again")];
    tpdb.scenes.push(...fresh.map((s) => ({ ...s, last_updated: new Date(T0 + DAY - 60_000).toISOString() })));
    await runBackgroundWork(w);
    const kept = keptTitles(w);
    assert.ok(kept.includes("Reflective Again") && !kept.includes("Ricardo Again"), kept.join(", "));
    assert.deepEqual([grandeRicardo, princessNikki].map((s) => siteReads(tpdb, s)), read, "not read again");
  }));

  it("keeps a Favourite Performer's creator-site Scenes through the Favourite's history", withClock(T0, async () => {
    const { w, tpdb } = world();
    tpdb.scenes = [scene(sisisPage, "2026-10-01", [sisi], "Sisi Older Clip"), scene(sisisPage, "2026-11-01", [sisi], "Sisi Newer Clip")];
    await stashGraphQL(w, "UpdatePerformerFavorite", "mutation UpdatePerformerFavorite($id: ID!, $favorite: Boolean!) { performerUpdate(input: { id: $id, favorite: $favorite }) { id favorite } }", { id: `tpdb-${sisi.id}`, favorite: true });
    await runBackgroundWork(w);
    assert.deepEqual(keptTitles(w), ["Sisi Newer Clip", "Sisi Older Clip"]);
  }));

  it("keeps none on Off, and every one on On", withClock(T0, async () => {
    {
      const { w, tpdb } = world({ creatorSites: "false" });
      tpdb.scenes = [scene(sisisPage, YESTERDAY, [sisi], "Sisi Custom Clip"), scene(leluLove, YESTERDAY, [lelu], "Lelu Custom Clip")];
      assert.deepEqual(await search(w, "Custom Clip"), [], "Off: a search keeps no creator site's Scene");
    }
    {
      const { w, tpdb } = world({ creatorSites: "true", theporndbRecentDays: 1 });
      tpdb.scenes = [scene(sisisPage, YESTERDAY, [sisi], "Sisi Custom Clip"), scene(leluLove, YESTERDAY, [lelu], "Lelu Custom Clip"), scene(grandeRicardo, YESTERDAY, [ricardo], "Ricardo Clip"), ...history(grandeRicardo, ricardo, 23)];
      await build(w);
      await runBackgroundWork(w);
      assert.deepEqual(keptTitles(w), ["Lelu Custom Clip", "Ricardo Clip", "Sisi Custom Clip"], "On: the walk keeps them");
    }
  }));
});
