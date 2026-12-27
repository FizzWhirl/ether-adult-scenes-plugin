# JAVStash as a third Catalogue source: research for planning

Read 2026-12-25. Code: worktree `feature-theporndb-catalogue` at `0052f21`. Nothing was built, no
account made, no key used.

**How far the site itself was read.** Five anonymous requests (`/`, `/login`, `/register`,
`/robots.txt`, a bare GET of `/graphql`). `robots.txt` disallows `Claude-User` and other AI agents by
name, so I stopped there. Its app is drawn by JavaScript, so those pages gave no text. **No rule, limit
or guideline below comes from JAVStash's own words.** The Owner has to read them, signed in.

Marks: **[P]** primary (JAVStash's repositories, stash-box's source, Stash's or StashDB's docs, our
code or live's database); **[S]** another tool's code or a user's report; **[?]** not confirmed;
**[I]** my inference or arithmetic.

## 1. What it is

- A stash-box of JAV "and their original metadata in Japanese. Primarily driven by automated
  scrapers." [P] [Stash docs][docs]. Not run by the Stash team: the GitHub account
  [`javstash`][org] holds its stash-box fork and scrapers. Who that is: [?].
- **Size.** 401,185 Scenes, from `queryScenes.count` with a user's own key, 2026-12-21 [S]
  [stashboard#182][sb182]. About 21,700 Performers, one image each on average, measured January 2026
  [S] [stash-sense][sense]. Studios: [?].
- **Account.** "Join" in Stash's docs links to a channel of JAVStash's private Discord server [P]
  [docs]. So access starts on Discord, and the invite code is there (the Owner, 2026-12-28).
  stash-box's own default is `require_invite: true` [P] [fork README][fork].
- **Key.** stash-box gives each user one, on their user page, sent as the `ApiKey` header [P] [fork].
- **Rules on use:** now known, see `docs/javstash/spec.md` (2026-12-28). Before that: Our earlier note (`docs/research/theporndb-plugin.md`) says personal,
  non-commercial, one install a key "under JAVStash's own terms". It took that from the ThePornDB
  plugin; I found no public copy of the terms.
- **Rate limit: 60 a minute, JAVStash's own rule** (2026-12-28, `docs/javstash/spec.md`). Before that, sources disagreed:

  | Source | Figure |
  |---|---|
  | [stashboard][sbrate] [S] | "JAVStash allows 60 a minute" |
  | Top-Shelf, `database_http.py` [S] | one request each 1.05 s |
  | StashBoxSubmit [S] | 1.05 s, but only because it gives every stash-box StashDB's 60 a minute |
  | ThePornDB plugin (our note) [S] | 50 a minute a key |
  | [stash-sense][sense], January 2026 [S] | 300 a minute "no issues (slower response)" |

  Plan on 60 a minute at most, 50 to be safe [I]. The January figure may predate a limit.
- **Past the limit: [?].** The ThePornDB plugin says throttled clients are redirected, and costs a
  redirect at ten requests. Others handle a 429. Nobody documents a response.
- **Cloudflare refuses a request with no User-Agent** (403, error 1010); an app's own name is enough
  [S] [cove#1227][cove]. That report found JAVStash alone of five stash-boxes does this. Our StashDB
  client sets no User-Agent. Whether Ether's default one passes is [?].

## 2. Its API

- **stash-box, but its own fork** [P] [javstash/stash-box][fork]. `master` merged upstream v0.10.3 on
  2026-08-23 (the version StashDB ran when we measured it), then 19 commits of its own, the last on
  2026-10-04. That the live server runs this `master` is [?]; the reported behaviour fits it.
- **Our schema file mostly fits.** `stashbox-schema.graphql` is upstream of 2026-11-29. The fork's
  differences that matter:

  | Fork | Consequence |
  |---|---|
  | `searchScenes` with a `-` anywhere in the term becomes an exact, case-blind match on `code` alone | A bare code is an exact lookup. Any other term with a hyphen finds nothing: take hyphens out first |
  | Code match does not pad zeros | `SAVR-242` and `SAVR-00242` are two lookups |
  | `searchPerformers` ending in `"` is an exact name or alias match | A cheap way to pair by name |
  | `hidevr`, `hidecomp` on `SceneQueryInput`; `CODE` sort | Compilations and VR can be left out at the source |
  | No `findScenes(ids)`, no `sceneChangelog` | Same as StashDB v0.10.3: our edit-stream sync applies |
  | No `MaxPerPage` in its `helpers.go` | Large pages may work; upstream now caps at 100 |

- **Codes.** `Scene.code` is a plain string, and `queryScenes` filters by it (`code:
  StringCriterionInput`) [P]. Several codes should fit one request by GraphQL aliases, as
  `studioScenesOn` already does [I]. `queryScenes(text:)` found nothing for `DBIF-001`;
  `searchScene` found it [S] [sb182].
- **Titles.** One `title` field; no field for a second language [P, schema]. JAVStash's is Japanese by
  its scraper's default (`LANG='JA'`, [R18dev_SQL.py][r18]) [P]. The romanised or English title has no
  place of its own. How often one is there anyway is [?].
- **Performers.** Name in Japanese; the scraper puts the romanised name in `aliases` [P] [r18]. Users
  report the same [S] [JavStashLinker][linker]. StashDB does the reverse: Western-order Latin name,
  Japanese as alias [P] [StashDB JAV names][javnames].
- **Studios.** The scraper files the **maker** as the Studio (`use_label_as_studio = False`), so
  Moodyz, not Moodyz Acid [P] [r18]. StashDB's mode of the same script uses the **label**. ThePornDB's
  is the label too (`jav-movies.ts`). So Studios will often not pair one to one [I].
- **Dates.** R18.dev's `release_date` for one edition; the scraper picks digital, then disc [P] [r18].
  Digital and disc dates can differ, so a same-day rule is weak here [I].
- **Series** is scraped as a group, which stash-box has no field for [P].
- **Fingerprints** are stash-box's (oshash, phash, duration) [P]. Coverage: [?]. One tool says a
  fingerprint lookup answers "not authorized" when details, images, tags or URLs are asked too [S]
  (icezxf/rust-em-cf). The fork's schema shows no such rule, so test it with a key.
- **Images.** Scene covers come from DMM's jacket scans; Performers have about one 705x705 image [S]
  [sense].
- **Cross links.** Performers carry `stashdb.org/performers/<uuid>` and `theporndb.net/performers/…`
  among their URLs [S] [linker], [stash-sense#27][sense27]. How many: [?]. ThePornDB's may be a name
  slug, not a UUID. Stashboard looks for a StashDB link on Scenes too; how many have one is [?].

## 3. How others use it

- **Stash** takes it as an ordinary stash-box endpoint: Tagger, Identify, `stash_ids` with
  `https://javstash.org/graphql` [P] [docs].
- **The ThePornDB plugin** (our note; I did not have its source): 50 requests a minute per key in KV,
  reserved before sending; a redirect costs ten; a User-Agent naming the add-on; one key, one install.
  It runs `poolSize: 1` because KV has no atomic update. We run 4.
- **Stashboard** added it in a few days as "works like FansDB". It links a Scene to StashDB by a
  StashDB URL or by fingerprint, only when one Scene fits. Its lesson: search by code first, then by
  JAVStash's own search [S] [sb182].
- **Javinizer** asks `searchScene` for five and takes only an equal code. A later release rejects
  ambiguous matches [S].
- **JavStashLinker** pairs Performers by StashDB UUID, by two shared URLs, or by name with birthday. It
  warns that JAV birthdays are often a year out and short romanised names collide [S]. Our rule refuses
  two differing birthdays, so it would leave some true pairs apart, which is the safe side [I].

## 4. Overlap and gap

| | Scenes |
|---|---|
| JAVStash | 401,185 [S], 2026-12-21 |
| StashDB's JAV | about 2% of 1,130,426, so roughly 22,000 [I, from our notes] |
| ThePornDB `/jav` | total [?]; 59 dated 2026-12-01 (ADR-0008); lists stop at 10,000 |

**What live holds now** [P, read-only query 2026-12-25]: 8,328 StashDB and 8,045 ThePornDB items.

- StashDB items tagged JAV: 76. With a code: 70, all of the usual `ABC-123` shape, all different.
- ThePornDB items of type JAV: 0.
- So filling in titles already held would touch **fewer than 100 Scenes on live today**.

**Playability is the larger gap.** In our own harvest, 35 of 40 JAV Scenes found no Release and
NZBGeek had none (`docs/research/release-matching.md`, lines 711 to 734). More JAV titles add little to
Play until the Owner has an indexer that carries JAV.

**Only a key can tell:** how much of StashDB's and ThePornDB's JAV JAVStash holds by code; how many
rows share a code; share of Scenes with fingerprints, length, Performers and cross links; share of
Latin titles and aliases; Studios; the real limit; largest page; whether `-` search behaves as the
fork's source says.

## 5. In our code

### Tied to exactly two sources

- `catalogue/source.ts`: `CatalogueSourceName` is `"stashdb" | "theporndb"`.
- `catalogue/scene-id.ts`: `sourceOfId` calls **anything unprefixed StashDB's**. JAVStash's ids are
  bare UUIDs too, so they need a prefix (say `javs-`), as do its Studios, Performers and Tags.
- `catalogue/sources.ts`: named `stashdb` and `theporndb` slots; `installSources` reads two keys.
- `stash/stash-ids.ts`: two endpoints. `catalogue/item.ts` `stashImageId` and `stash/routes.ts`:
  images only from `stashdb.org`. ThePornDB's go through Ether's `art` reply, which JAVStash could copy.
- `playback/feed.ts`: branches on `source.name === "theporndb"`; the code lookup is ThePornDB's alone.
- `theporndb/merge.ts`, `gap-fill.ts`, `studio-pairs.ts`, `performer-pairs.ts`: written as "ThePornDB
  into StashDB", with their own keys, log, redirects and task. Not a general A-into-B.
- `stash/theporndb-directory.ts` (759 lines) and "one source or both" tests such as `thePornDBAlone`.
- `SceneType` "JAV" is documented as ThePornDB only. Settings, manifest hosts, Integrations card,
  set-up steps, Status page and texts name two sources.
- 63 files outside `src/theporndb/` name a `theporndb/` path. Most are small; it shows the spread.

### Already general

- `CatalogueSource` (an adapter answers `StashScene`), `lookups/lookups.ts` (`LookupAdapter`, "one
  module, two adapters"), the Scope and Rolling window, `matching/facts.ts`, Local files, Releases,
  the `sceneType` field, and `product-code.ts`.

### What JAVStash could reuse of the StashDB client

- `createStashDB` already takes a `url`. Queries, edit streams, fingerprints, Studio and Performer
  searches should run unchanged [I].
- Needed: a prefix on every id in and out (the client drops ids that are not bare UUIDs), a
  User-Agent, a pace and cooldown shared by the pool (ThePornDB's `takeTurn` is the model), errors that
  do not say "StashDB", hyphens taken out of searches, a lookup by code, redirects refused or counted.

### Matching: only the code will work

- `words()` in `rule-f.ts` keeps `[a-z0-9]` alone. **A Japanese title or name gives no words**, so
  rule (f)'s title and Performer steps cannot pass on them. Romanised aliases may help.
- `codeMatches` works, but needs the same separators (`FC2PPV-1234567` against `FC2-PPV-1234567` is
  missed) and accepts a compilation that lists the code.

### Where the product code pairs exactly, and where not

Exact in the ordinary case: same label letters, same number, leading zeros aside. Not enough alone for:

| Case | Why |
|---|---|
| Codes our regex does not read | `product-code.ts` wants 2 to 6 letters and 3 to 6 digits. `T28-123`, `3DSVR-0123`, `FC2-PPV-1234567` and 1Pondo-style `123120_001` all fail; `HEYZO-1234` passes [P, regex run; JAVStash's own scraper lists odd shapes such as T28 and 3DSVR] |
| Western codes that look alike | `BARE_CODE` lets the dash be missing: on live it reads `SWA0434` (Swallowed) and `AH315` (Giorgio Grandi) as product codes. **300 of the 370 code-shaped StashDB items are not tagged JAV.** Pair only a Scene known to be JAV |
| Re-releases, digital and disc editions | One work, several content ids and dates; sometimes one code, sometimes a new one |
| Compilations | Own code, scenes of many; must never pair by Performer. A Release naming two codes is not either |
| Uncensored leaks | Often carry the censored title's code: same code, another file and length [I] |
| Label letters reused or shared by makers | The same letters can mean two makers over time [I] |
| Amateur prefixes | `259LUXU-…` against `LUXU-…` [I] |

A safe rule [I]: codes equal, both known as JAV, exactly one row on each side, and one more fact that
agrees (length within a few minutes, a Performer by alias or link, or a fingerprint). Anything less
shows twice, as ADR-0008 already prefers.

## 6. Options

Sizes are against work already in the repo [I]: small is a few tickets, large is ThePornDB's kind of
feature (`src/theporndb/` is about 7,100 lines).

**(a) Details only, by product code.** Small to medium.
- Gets: cover, Performers, length, details, fingerprints where a held JAV title lacks them. No new
  Scenes.
- Duplicates: none made, none removed.
- Risks: Japanese text beside English titles, so fill empty fields only. A wrong pairing shows wrong
  details but can be undone. Little to fill on live today (under 100 Scenes) unless ThePornDB's JAV
  switch is on.

**(b) On demand: searches, opened Studios and Performers, a release's code.** Medium to large.
- Gets: any of 401,000 titles findable by code or Japanese name, kept while touched; feed Releases and
  Local files named by code recognised.
- Duplicates: needs the pairing rule in every keep (StashDB, then ThePornDB, then JAVStash). Ones it
  misses show twice.
- Risks: ids, images, Studio and Performer pairing are needed from the first day. 50 to 60 requests a
  minute is ample for this.

**(c) A full third source: imports, Favourites' histories, Merges.** Large.
- Gets: (b), plus recent days ahead, JAV shelves offline, JAVStash as an install's only source.
- Cost: all 401,185 Scenes are about 4,000 requests at 100 a page, 67 to 80 minutes at 60 to 50 a minute, and
  about 11 GB at ADR-0009's 28 KB an item. Beside the whole of StashDB (1.13M) it fits Ether's
  2,000,000 items.
- Duplicates: three-way. Merges cannot be undone and are written for one direction, so they must be
  made general first.
- Risks: the largest change to the riskiest code. Whether a bulk walk is allowed is [?].

**Recommendation.** Settle access and terms, measure with a key for an hour, then build (b) in an
order that delivers (a) on the way: ids and client, code pairing, details, then lookups. Leave (c)
until (b) shows JAV is watched. It needs an ADR, since ADR-0008 fixes two sources.

## 7. Decisions only the Owner can take, in order

1. **Is JAV wanted enough, given that few JAV Releases are found?** If not, or not without a JAV
   indexer, stop here.
2. **Get an account** (Discord) and read the terms: may an add-on that others install use it, each
   Owner with their own key? Ask JAVStash, or build without asking as with ThePornDB?
3. **May I measure with that key** on a throwaway Ether? Section 4's list decides the rest.
4. **Which option:** (a), (b) or (c)?
5. **Who owns a JAV title held by several?** StashDB, then ThePornDB, then JAVStash keeps today's rule.
   JAVStash first would be fuller but Japanese.
6. **Which language shows:** Japanese titles and names as they are, or the romanised alias first?
7. **Studio: maker or label** when the sources differ?
8. **How sure must a pairing be:** the code alone, or the code and one more fact?
9. **One JAV switch for both sources, or one each?** Off by default, as now?
10. **Leave out compilations and VR** at the source?

[docs]: https://github.com/stashapp/Stash-Docs/blob/main/docs/metadata-sources/stash-box-instances.md
[org]: https://github.com/javstash
[fork]: https://github.com/javstash/stash-box
[r18]: https://github.com/javstash/JAVStash-CommunityScrapers/blob/main/scrapers/R18dev_SQL/R18dev_SQL.py
[sb182]: https://github.com/mrnogood356/stashboard/issues/182
[sbrate]: https://github.com/mrnogood356/stashboard/blob/main/apps/sp-api/src/providers/stashdb/catalog-rate-limit.ts
[sense]: https://github.com/carrotwaxr/stash-sense/blob/main/docs/stash-box-endpoints.md
[sense27]: https://github.com/carrotwaxr/stash-sense/issues/27
[cove]: https://github.com/yourcove/cove/issues/1227
[linker]: https://github.com/k6cc/stash-jav-tools/blob/main/JavStashLinker/README.md
[javnames]: https://github.com/stashapp/StashDB-Docs/blob/main/docs/performers/edit/performer-name/jav-names.md

## 8. Measured with a key (2026-12-28)

119 requests from a throwaway Ether, at most 50 a minute, every one answered. "Sample" is 5,000 Scenes: 50 pages of
100, spread over the whole list by when each was added, so neighbours are often one Studio's. Nothing was refused.

**Size.** 402,203 Scenes, 26,222 Performers, 2,656 Studios, 2,913 Tags.

**A page.** Up to 1,000 Scenes: 1.1 s for 1,000 of id, title, code, date and Studio (153 kB). 100 with Studio, parent,
Performers with aliases and Tags took 1.1 s (0.8 to 1.5) however deep in the list. No deleted Scene in the sample.

**What a Scene has.**

| | In the sample |
|---|---|
| Code, date, Studio, a Tag | Every one; some dates are ahead, to 2027-02 |
| Length | 89% |
| A Performer | 93% |
| Studio with a parent | 64%: the label is the Studio, its maker the parent (`Hunter`, of `HHH Group`) |
| Title in Japanese | 98.6%; no second title in Latin letters |
| Details, one cover | All 300 read whole; a file hash on 193 of them, a director on 134 |

**Names.** Of 3,307 Performers in the sample, 2,990 have a Japanese name and an alias in Latin letters, 31 a Latin name, 286
neither. By appearance 96% have a Latin form. Tags hardly ever do: 61 of 500 have a Latin name, 4 more a Latin alias.

**Codes.** `ABC-123` on 96% of the sample. The rest: `021415_01-10mu`, `010213_798-mura` (a date and number, then the
site), `n0995`, digits before the letters. A code was never shared: 2,000 Scenes read in order of code had 2,000 codes.

**Compilations and VR.** Tags say both: `ベスト・総集編`, `女優ベスト・総集編` or `※ Compilation` on 248 of the sample, `VR専用` on 245
(2 more by Studio or code alone). JAVStash's own `hidevr` and `hidecomp` leave them out.

**Beside StashDB.** Of 273 JAV codes from StashDB, JAVStash has 229 written the same. At least 14 of the 44 others are the same
code in a shop's spelling (`sone00718`, `1nhdtc209`) or without its dash; some are not JAV.
Of the 229:

- Dates: 207 the same day, 223 within a week, 228 within two months.
- Length: nine in ten within 11 s.
- A Performer in common by name or alias: 224 of the 228 with Performers on both sides.
- Studio by the same name: 63. The others are spelled otherwise (`S1`, `S1 No.1 Style`) or are the label for the maker.

**Keeping in step.** The edit stream does not name new Scenes: none of the 100 newest was in the last 100 edits, which
went back 3.5 days. They are in `queryScenes` by `UPDATED_AT`; about 100 were added in 16 hours.

**Pictures** are on `javstash.org/images`, JAVStash's own host, so fetching one is a request to JAVStash.

**Not measured:** how often `updated` moves when a Scene is edited, and birth dates on a Scene's Performers (24 of 100 Performers from
the middle of its list have one).
