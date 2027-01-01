# Tickets log

What each ticket built, the seams to reuse, decisions, and anything left for later
(`docs/agents/implementer.md`). The log of the work before v1.0.0 is in the private history.

## #45 ThePornDB: Build the Catalogue on a ThePornDB-only install (2026-12-19)

- **Built (rolling, the Owner's decision of 2026-12-19, not the issue's one-off):**
  `readNewReleaseDays` reads an empty `newReleaseDays` as 7 with ThePornDB alone (`thePornDBAlone`:
  no StashDB key, no StashDB Scenes held) and 0 otherwise; the schema's `default: 0` is gone (Ether
  stores declared defaults). `newScenesAction` (`catalogue/sync-now.ts`) is Build the Catalogue on a
  ThePornDB-only install: Run now on `theporndb-new-releases`, or "is 0" (`NO_NEW_DAYS`).
  `walkDayPage`/`resumeAt` (`widening.ts`) are one page of a day's walk; the window keeps `total`.
  `windowProgress` feeds the Status row `new-scenes`, set-up step 3 and the wizard test. Setup
  events `newScenesAsked`, `newScenesKept`; `canBuild` on a ThePornDB-only install until either;
  the ThePornDB-only steps are no longer held back for the later ones. `FIRST_BUILD_STARTS` is the
  first build's answer and its waiting wizard test, so Ether shows it once.
- **Tests:** `test/theporndb-new-scenes-build.test.ts`; ThePornDB test installs set
  `newReleaseDays: 0` (`thePornDBInstall`), so only what a test drives is fetched.
- **Creator sites in the request:** no exclude parameter found (`site_operation` only includes);
  filtered after the fetch as before.
- No kind item field, `ITEM_SHAPE`, manifest permission or new KV key; Matching unchanged.

## #10 ThePornDB 06: optional widening, Studios to always import and a window of new releases (2026-12-19)

- **Built:** `src/theporndb/widening.ts`: settings `alwaysImportStudios` (multiSelect, search,
  values JSON `{id, name}` of `tpdb-` site ids) and `newReleaseDays` (number, 0 = off, capped at
  365), both in What to import after `creatorSites`. `followAlwaysImport` wants #8's walk for
  `"always"` (`ALWAYS_REASON`) and unwants a Studio taken off (`theporndb/always`); it runs in the
  want of the task `thePornDBWideningTask` (id `theporndb-new-releases`, "New releases from
  ThePornDB", level 3, in `TASKS` just before the history task, so the walk is seen in the same
  read). The window walks the N days up to yesterday by `scenesOn("scenes", day, page)`, newest
  day first, a request a step, state in `theporndb/window`. `alwaysImportOptions` answers the
  picker from `/sites?q=`. Client: `ThePornDB.getNow` (an Owner's request takes the pool's next
  turn at once; `MOST_BORROWED_MS`). Tests: `test/theporndb-widening.test.ts`, one in
  `test/theporndb-client.test.ts`.
- **Seams to reuse:** `getNow` for any request an Owner waits on; `readNewReleaseDays`. #14
  widens the gate (`thePornDBOnlyKey` in the window's want and step).
- **Decisions:** a day is walked once, after it ends (no second read of today); an always-imported
  creator site still follows the `creatorSites` switch; both settings are in the guided set-up's
  import step too (it holds the What to import tab entire).
- **Left for later:** the Status page does not list the always-imported Studios or the window's
  progress (Background work's line does). No kind item field or manifest permission added.
## #18 ThePornDB 14: set up for either Catalogue source (2026-12-19)

- **Built:** `status/setup.ts`: step 1 "Connect a Catalogue source" (`sourceKeys`, `sourceConnected`,
  `sourceInstruction`; `SetupFacts.thePornDBKeySaved`); `SetupRecord.thePornDB` (ThePornDB's last
  answer, `noteKeyAnswer(host, accepted, now, "theporndb")`) and the event `studioImported`;
  `finished` by either source's path. ThePornDB-only steps 2 and 3 are done at the first Studio
  imported and are passed over as `next` while a later step is open. `theporndb/key.ts`
  `thePornDBFor` notes every 401 / 2xx for step 1. `history.ts` `wantHistory` notes `studioImported`
  for a Studio. Attention: `keys: SourceKeys` replaces `key`; reasons `key-missing` (no source at
  all, label "Catalogue source"), `key-rejected` (StashDB), `theporndb-key-rejected`. Test reads
  ThePornDB before the record; the rejection is said once. Wizard: `sourceTest` at
  `SETUP_SOURCE_TEST` (`/ether/v1/setup/catalogue`, `{ok, detail, fields}`); `setupBuildAction` /
  `buildTest` pass at once on a ThePornDB-only install. `availableAndSynced` takes ThePornDB's last
  sync when StashDB has none. Manifest: step `stashdb` retitled, collects both keys, new test
  route; intro, closing, import and build bodies name both sources. Test: `test/setup-either-source.test.ts`.
- **Seams to reuse:** `sourceKeys(facts)` / `sourceConnected` for anything asking "is a Catalogue
  source usable"; `noteSetup(host, "studioImported")` comes free with `wantHistory`.
- **Decisions:** the wizard step keeps the key `stashdb` (Ether's `plugins_setup` is keyed by step:
  a new key would hide installed add-ons' Scenes). Both keys: step 1 needs every saved key accepted
  (both counted); a rejected one is named in `fields`. "First Studio imported" is a Studio's whole
  history wanted (Favourite or automatic), not an on-demand keep. The Status page reads two more
  small values (the token secret, `theporndb/sync`).
- **Left for later:** #12 should add the JAV and movies switches to the wizard's import step
  `fields` (the test keeps it equal to the What to import tab) and to step 2's ThePornDB wording;
  with both keys the steps mean StashDB's (ThePornDB's widening, #14, adds nothing to set-up).
  No kind item field or manifest permission added.
## #12 ThePornDB 08: JAV titles and movies, each behind a switch (2026-12-19)

- **Built:** `src/theporndb/jav-movies.ts`: settings `jav` / `movies` (bool, off, What to import
  and the set-up's import step), `listsKept(host)` (`["scenes", "jav"?, "movies"?]`), `keptKind`,
  `sceneTypeOf`, `LIST_OF_TYPE` / `listOfScene`, `releaseProductCode`, `codeSearches`. Product codes:
  `src/matching/product-code.ts` (`normalCode`, `titleCode`, `productCode`, `releaseCodeParts`,
  `sameProductCode`), now also rule (f)'s, Play's search's and the Pack check's title code (3–6
  digits where they read 3–5).
  `StashScene.sceneType?: "JAV" | "Movie"` (ThePornDB only) from the adapter; a JAV title's `code`.
  `thePornDBLists.scenes(…, list)` reads `/jav` or `/movies`; `thePornDBSource(tpdb, ids, {list,
  listOf})` is a source over one list, reading a Scene by id from `listOf(id)`'s list. The keep leaves out a kind switched
  off. On demand: `AskRecord.lists` (lists still to fetch, the first under way). History walks:
  `Walk.list` / `Walk.walked`; an open walk is one with a kept list not walked (a finished walk
  reopens when a list is switched on). #10's window: `Window.list`, a day's lists in turn. Sync:
  each wanted history's newest page per kept list.
  Feed: a release starting with a product code is queued while JAV is on and looked up by
  `javTitleOfRelease` (`QueuedRelease.codeFormsTried`), a row taken only when its code is the release's. Test: `test/theporndb-jav-movies.test.ts`.
- **Kind item field (permanent):** `sceneType`, `enum` ["JAV", "Movie"], indexed, label "Scene
  type". Written only on a JAV title or movie (no value on a Scene, so no `ITEM_SHAPE` rewrite);
  "Scene" can be added to the enum later if a Rule needs it (adding a value is allowed, removing
  one is not). A changed kind shape: installing it re-indexes the whole scene kind (prod's ~1M
  items, about an hour; `test/fixtures/kind-shape-v1.json` updated), a rewrite night the Owner
  schedules. No manifest permission added.
- **Review:** the feed's code path is a new way a release finds a Scene: reviewed before landing
  (the first review found it took a row on rule (f)'s other steps; now on the code alone).
- **By id:** ThePornDB answers a JAV title only at `/jav/<uuid>` (measured): the install's sources
  read a kept item's Scene type (`keptListOf`, `keptThePornDBItem`, a keyset read) for the list
  to ask; no KV key. The sync reads `/changes/jav` and `/changes/movies` while switched on
  (`thePornDBSceneIn`).
- **Left for later:** a renamed Performer's
  JAV titles and movies are not kept again (the rename reads `/scenes`); the pHash lookup asks
  `/scenes/hash` only; the feed's progress counts a code-named release under "named after a Scene's date".

## #13 ThePornDB 09: Local files looked up on ThePornDB by pHash (2026-12-18)

- **Built:** `lookUpFingerprintInTurn(sources, file)` and `lookUpOnThePornDB` (`local/fingerprint.ts`,
  `thePornDBQuery`: the pHash alone): StashDB first, ThePornDB when StashDB answers nothing. The
  claim (`local/claim.ts`) and the scan carry `sources: CatalogueSources` (`installSources`); step 5
  is now `needsCatalogueSource`; name Match and auto fill's phrase lookup only with StashDB
  (`autoFill(null, path)` gives the date alone). Local files' lifecycle takes `CatalogueSources`
  instead of a StashDB client: `LeaveOptions.sources`, `MissingOptions.sources`, `movedRecord` /
  `undoPairing(…, sources)`, `pairMoves(…, canFetch(sceneId))`, Ignored's restore. The relook adds
  `ScanRun.relookOnThePornDB` (ids StashDB had nothing for, one request a call, paused on `paced`).
  `writeSceneWithFile` remembers a `tpdb-` Scene's names (`rememberNames`, now exported from
  `theporndb/keep.ts`). `notEditable` (`local/edit.ts`) refuses a `tpdb-` id by name.
- **Decisions:** `paced` pauses the scan for `retryInMs`; `cooling_down` or any ThePornDB failure
  leaves the file for the next scan (no hour-long pause of a scan). `installSources(host,
  { stashdb: null })` now means no StashDB (undefined still reads the key).
- **Left for later:** splitting numbered parts (`splitEarlierParts`, `splitParts`) still asks
  StashDB only; `deletedScenesLeave` is StashDB's sync's. No kind item field or manifest permission added.

## #11 ThePornDB 07: sync through /changes, and a removed key freezes its source (2026-12-18)

- **Built:** `src/theporndb/sync.ts`: the task `thePornDBSyncTask` (id `theporndb-sync`, "ThePornDB
  sync", level 1, hourly, in `TASKS` after the catalogue), one request a step, state in
  `theporndb/sync` (`readThePornDBSync`). Reads `/changes/scenes` then `/changes/performers` from
  the last finished run's start less 10 min (first run: a day back); a held Scene is fetched again
  and kept (`keepThePornDBScenes`); a held Performer is fetched, and when renamed the held Scenes of
  their list are kept again. Writes ThePornDB's card status `integration.theporndb.status`.
  Status page: a `theporndb` row in the Catalogue panel (`thePornDBSyncRow`), and the panel drawn
  while ThePornDB Scenes are held. Test: `test/theporndb-sync.test.ts`.
- **Seams to reuse:** `heldThePornDBScenes(host, uuids)` (which UUIDs Ether holds, a keyset read
  each); `holdsThePornDBScenes(host)` / `HELD_KEY` in `keep.ts` (set by every keep, never
  cleared: a ticket that deletes ThePornDB Scenes, e.g. the Merge into StashDB, should clear it when
  none are left); `thePornDBOn(host)` reads `integration.theporndb.enabled` (on-demand does not read
  it yet). Wanted (rebased on #8): each run ends by reading the newest page of every wanted history
  (`wantedHistories` in `history.ts`: wanted, and read from its newest page on), a request each,
  only while ThePornDB is the one source; #9's automatic Studios get this through `wantHistory`.
- **Decisions:** a Scene ThePornDB answers 404 for stays; a held Scene the What to import now
  leaves out is not rewritten (nothing deleted); Performer changes other than the name are ignored.
  No kind item field or manifest permission added.

## #8 ThePornDB 04: Favourites import a Studio's or Performer's whole history (2026-12-18)

- **Built:** the history walk `src/theporndb/history.ts`: `wantHistory(host, {kind, id}, reason)`
  / `unwantHistory(host, of, reason)` (one KV key a walk, `theporndb/history/<studio|performer>/<uuid>`,
  holding its reasons; none left, the key is deleted and the walk stops, kept Scenes stay; a
  finished walk stays finished while wanted), `historyStep`, and the task `thePornDBHistoryTask`
  (id `theporndb-history`, "Whole histories from ThePornDB", level 3, in `TASKS` before Learned
  words). One request a step, newest release date first (`TPDB_QUERY.newestReleased`), the longest
  wanted walk first; a list ThePornDB cuts at 10,000 is walked again from its oldest day reached
  (`TPDB_QUERY.releasedUpTo`, `<=`, or `<` when a pass stayed on one day). Favourites:
  `src/theporndb/favourites.ts` (`favouriteHistoryChanged`, reason `"favourite"`, wanted while any
  Viewer favours the id), called from `graphql.ts` after `UpdateStudioFavorite` /
  `UpdatePerformerFavorite`. Performer, Studio and Tag personal mutations (favourites, ratings)
  now take `tpdb-` ids. `thePornDBLists(tpdb, ids)` in `source.ts` (`numberOf`, `scenes`) is the
  adapter's list reader, shared with the walk. The fake answers `recently_released` and
  `date_operation` (=, >, >=, <, <=; others 422). Test helpers for a ThePornDB-only install:
  `src/testing/theporndb-install.ts`. Test: `test/theporndb-favourites.test.ts`.
- **Seams to reuse:** #9's automatic Studios call `wantHistory(host, {kind: "studio", id}, "automatic")`
  (and `unwantHistory` when a Studio stops qualifying); the same task walks them. #14 widens the
  gate (`thePornDBOnlyKey` in `historyStep` / the task's want): walks wanted meanwhile wait.
- **Decisions:** Favourites' Packs look only at StashDB Favourites (`favouriteKeys`): a `tpdb-`
  Favourite made that task wanted forever in a ThePornDB-only install ("StashDB is not set up").
  Newest first by release date rather than #7's oldest-created-from-the-last-page, so a list past
  the cap still starts at its newest.
- **Left for later:** `recently_released` (newest release date first) and `date` with
  `date_operation` are taken from the enums as reported, not timed or checked for order on a
  throwaway Ether yet; Scenes with no date are reached only in the first pass of a capped list;
  new Scenes after a walk come through `/changes` (#11); the Status page does not count walks yet.
## #9 ThePornDB 05: automatic Studios (2026-12-18)

- **Built:** the feed (`playback/feed.ts`) reads on a ThePornDB-only install: its source is StashDB
  with a key, else ThePornDB (`thePornDBOnlyKey`); a paced ThePornDB request puts the release back
  at the queue's head and answers `continueInMs`; Performer names are cached per source
  (`theporndb:<name>`); TPB's StashDB ids are collected only with a StashDB key. A Porn Tube entry's
  number rides on its releases (`HintCandidate.tpdbNumber`, `hints/catalogues.ts`) and is read with
  the new optional `CatalogueSource.sceneByNumber`, tried with the day's Scenes of its Performers
  under rule (f) (the rule is unchanged: a new way to find the Scenes it is tried on), the read
  Scene kept on the queued release so a paced retry does not read it again. `theporndb/automatic.ts`:
  `countMatchedRelease` (3 distinct Scenes in 30 days, `theporndb/automatic/counts`),
  `importStudioAutomatically` (`theporndb/automatic/imported`, `readAutomaticStudios` for Status).
  The import wants #8's walk (`wantHistory(host, {kind: "studio", id}, "automatic")`). Creator sites:
  `isCreatorSite(studio, platforms)` reads `network` too (new optional `StashStudioRef.network`,
  ThePornDB only), platforms learnt in `theporndb/platforms` (`learnPlatforms`: two colon-named sites
  make one; `creatorSiteLeftOut`; `Kept.creatorSites`), setting `creatorSites`. Status: a Catalogue row "Studios imported
  automatically", the panel drawn when there are any. Test: `test/theporndb-automatic.test.ts`.
- **Seams to reuse:** `creatorSiteLeftOut(host, scenes)` for any keep. `countMatchedRelease` for #14 when the feed asks ThePornDB with both keys.
- **Decisions:** ThePornDB-only, as #7; Scenes, not Releases, are counted; an automatic Studio is
  never unwanted (its new days come with #11's sync).
- **Manifest/settings:** setting `creatorSites` (bool, What to import, in the guided set-up's
  import step); no kind item field or permission added.

## #7 ThePornDB 03: a ThePornDB-only install, filled on demand (2026-12-18)

- **Built:** ThePornDB's adapter `thePornDBSource(tpdb, ids)` (`src/theporndb/source.ts`;
  `sceneFromThePornDB` maps a `TpdbScene` to `StashScene`, the shared Performer as the Performer,
  the site's name as `as`, the parent-or-network as the Studio's parent, the background / site
  picture / poster as images), passing `catalogueSourceCases`. `src/catalogue/sources.ts`:
  `catalogueSources({stashdb, theporndb, ids})` (`forId`, `scene(id)`, `list`) and
  `installSources(host, given)` from the saved keys; every `stashdbSource(db)` call site but the
  StashDB sync now goes through `catalogueSources({ stashdb: db })` (same behaviour: those jobs
  still hold their StashDB-key gates). On demand: `src/theporndb/on-demand.ts` (`askThePornDB`,
  `askForFoundScenes`, `thePornDBOnlyKey`, the task `thePornDBTask`, id `theporndb-on-demand`,
  "Scenes from ThePornDB", level 1, in `TASKS` after the catalogue). Keeping:
  `keepThePornDBScenes(host, scenes, now)` (`src/theporndb/keep.ts`) with `isCreatorSite` and the
  ThePornDB names by id (`thePornDBNames`, KV `theporndb/names/<kind>/<2 hex>`). StashFlow:
  `stash/theporndb-directory.ts` (FindStudio / FindPerformer of a `tpdb-` id), `nameLookup`
  names `tpdb-` ids from kept Scenes, `artLink` + the screenshot route's `art` reply
  (`Response.art`, passed through `plugin.ts` like `media`). Test: `test/theporndb-only.test.ts`.
- **Seams to reuse:** `keepThePornDBScenes` for anything that keeps ThePornDB Scenes (Favourites
  #8, automatic Studios #9, widening #10, JAV/movies #12); `isCreatorSite` for #9 to widen and put
  behind its switch; `thePornDBOnlyKey` is the gate #14 replaces (both keys: fill gaps); asks are
  `theporndb/ask/<kind>/<id | search hash>`; `kvIds` keeps a site's or Performer's ThePornDB number
  (`theporndb/n/<sites|performers>/<uuid>`), looked up once by UUID; `installSources` for jobs that
  should reach ThePornDB too.
- **Decisions:** the Viewer never waits on ThePornDB (no inline fetch, even when the pace allows);
  a Studio/Performer brings its newest 250; asked again after a day, forgotten after a week;
  Scenes dated after today left out unless `showUpcoming` (no kept list for ThePornDB yet);
  FindStudio/FindPerformer of a `tpdb-` id answer `{id, name}` only, `created_at`/`updated_at` a
  fixed 2000-01-01.
- **Left for later:** `TPDB_QUERY`'s list filters and order are unmeasured (check on a throwaway
  Ether before #8 relies on the order); `stash_id_endpoint` IS_NULL/NOT_NULL at ThePornDB's endpoint
  still answer as before (EQUALS/NOT_EQUALS work); no Performer photos or Studio logos for
  ThePornDB rows; Performer/Studio Favourites and ratings still take StashDB ids only (#8);
  `wouldAsk`/`notEditable` unchanged; Set up still asks for the StashDB key and Ether hides the
  Scenes until it is done (#18); jobs gated on a StashDB key (Recheck, Prepared ahead's trending,
  Pack matching, the feed) do nothing in a ThePornDB-only install; the Scene counts (`counts.ts`)
  do not tally kept ThePornDB Scenes. No kind item field or manifest permission added.

## #6 ThePornDB 02: ThePornDB key and a paced ThePornDB client (2026-12-18)

- **Built:** `src/theporndb/client.ts` (`createThePornDB`: REST, Bearer, `User-Agent` "Ether add-on
  (stash-apps)", `check` (`/auth/user`), `scenesOn(kind, date, page)` 25 a page and never past page
  400, `changes(type, from, page)`, `get(path, query)` with null for a 404; `Tpdb*` record types);
  `src/theporndb/key.ts` (secret `theporndbApiKey`, `readThePornDBKey`, `thePornDBFor(host, key)`,
  the card's Test connection, the Test button's note); `src/testing/fake-theporndb.ts`
  (`FakeThePornDB`, an HTTP-level fake on an injected clock: 422 past 25 a page, empty past 10,000,
  429 past 25 requests a minute or with `refuseAll`, `/changes`, hash and by-id lookups).
- **Seams to reuse:** `thePornDBFor(host, key)` for every caller; catch `ThePornDBError` with
  failure `paced` / `cooling_down` and return `continueInMs: error.retryInMs` (no timers in the guest).
  The fake's `received` / `receivedAt` show what was asked and when.
- **Decisions:** pace and cooldown share one KV value (`theporndb/pace`): one request every 3 s from
  the whole pool; a 429 cools down 60 s, doubling to an hour, reset by a success. No compare-and-set
  in KV, so two instances can share a slot. 401 is a rejected token; 403 and 5xx unreachable.
- **Manifest (permanent):** network `api.theporndb.net`, `cdn.theporndb.net`, `thumb.theporndb.net`;
  secret `theporndbApiKey`; integration card `theporndb` (catalog, scene, no logo, no status key
  written yet, `integration.theporndb.enabled` not read yet: the sync tickets should honour it).
## #5 ThePornDB 01: a Catalogue source seam (2026-12-18)

Built: `CatalogueSource` (`src/catalogue/source.ts`) with StashDB's adapter `stashdbSource`
(`src/stashdb/source.ts`). The feed (`sceneOfRelease`, TPB's ids), the day's other Scenes, Favourites'
Pack matching (`studioScenes`/`performerScenes`), Recheck and prepared-ahead reads, Local files
(identify, fingerprints, restore, moves, leaving, Ignored, deleted, parts) and a sync's changed
Scenes (`changesSince`) ask the interface; directory lists, names, phrases, edits, trending and the
import scope stay on the StashDB client. Ids: `sourceOfId`, `isThePornDbId`, `thePornDbId`,
`THEPORNDB_PREFIX` (`scene-id.ts`); `isSceneId` takes `tpdb-`; `stash_ids` and the StashDB ID
filter read the source from the id (`src/stash/stash-ids.ts`, `THEPORNDB_URL`); FindPerformer,
FindStudio and FindTag answer null for a `tpdb-` id without asking StashDB; the Tag id map keeps
StashDB ids only; a ThePornDB Scene's watch history is grouped by its UUID's first digit.

Seams to reuse: `catalogueSourceCases` (the ThePornDB adapter's test calls it with its fake built
from `SOURCE_WORLD`); call sites wrap their StashDB client with `stashdbSource(db)`, so #7 replaces
that with a choice by id or by install. Left for later: `performersNamed`'s per-run cache in the feed
is keyed by name alone (one source); `stash_id_endpoint` IS_NULL/NOT_NULL at ThePornDB's endpoint and
the Local-Scene facet do not tell ThePornDB Scenes apart yet; `wouldAsk` (`asked.ts`) and
`notEditable` (`local/edit.ts`) treat only StashDB ids as Catalogue Scenes; personal mutations on a
Performer, Studio or Tag take StashDB ids only. No kind item field or manifest permission added.

## #14 ThePornDB 10: both keys, ThePornDB fills only what StashDB lacks (2026-12-19)

- **Built:** `src/theporndb/gap-fill.ts`: `sameStudioAcrossSources` (name or alias plus the site's
  host), `stashDbStudiosOf` (a ThePornDB Studio's StashDB twin, KV `theporndb/pair/studio/<uuid>`,
  a week), `stashDbSceneMatches` (paired Studio, same date, a Performer in common; the title when
  either lists none), `stashDbHolds(host, scenes, now)` (the Scenes and Studios StashDB holds; empty
  without a StashDB key), `thePornDBStudioOf` (a StashDB Studio's ThePornDB twin), `stashDbBeside`.
  `keepThePornDBScenes` leaves out what StashDB holds and answers `Kept.notAutomatic`. The gate
  `thePornDBOnlyKey` is gone: on demand, the walks, the sync's wanted read, the feed and #10's
  widening run on the ThePornDB token alone. The feed asks StashDB then ThePornDB (`QueuedRelease.notOnStashDB`), and
  counts no paired Studio toward automatic import. A StashDB Studio Favourite wants a walk
  (`history.ts`, key `…/studio/stashdb-<uuid>`) whose one step wants its ThePornDB twin's walk for
  `stashdb:<id>`. Settings pickers search both (`scope-options.ts`, hints name the sources), with
  kept ThePornDB names (`keptThePornDBNamesHolding`) while paced. Test: `test/theporndb-both-keys.test.ts`.
- **Seams to reuse:** #15 Tags and #16 Performers: `sameStudioAcrossSources` is the Studio rule;
  `stashDbSceneMatches` / `stashDbHolds` say which ThePornDB Scenes StashDB holds (a Scene both
  hold is #16's "Scene both sources hold"). #17 Merge: `stashDbHolds` on the held ThePornDB Scenes
  names those to Merge, and `stashDbStudiosOf` the Studio pairs; the keep no longer rewrites a held
  Scene StashDB now holds (it is left as it is for the Merge).
- **Decisions:** a StashDB failure throws from the keep (keeping risks a Scene twice); every
  step that keeps comes back in 5 minutes when StashDB was unreachable and fails, naming the
  reason, when the failure lasts (`stashDbRefused`); a ThePornDB Studio with no address pairs on
  the name alone with every StashDB Studio of the name, only to leave Scenes out (never to walk a
  twin), and is never imported automatically with both keys (`notAutomatic`, the Owner's call); a StashDB Studio's twin is looked up once while wanted.
  StashDB's Scenes are paged by `studioScenesFrom` (new optional on the StashDB client and the
  source seam). After review: #10's widening and #12's JAV titles and movies (the
  feed's product-code lookup after StashDB, the walks' and sync's lists) opened too.
- **Manifest/settings:** the two pickers' placeholders say "Search Tags" / "Search Studios"; the
  optional `StashStudioRef.url` (ThePornDB only, not on any item). No kind item field or permission added.

## #15 ThePornDB 11: both keys, ThePornDB Tags shown as the matching StashDB Tags (2026-12-19)

- **Built:** `src/theporndb/tags.ts`: `sameTagAcrossSources(name, stashTag)` (name or alias,
  `plain` from `gap-fill.ts`, now exported) and `withStashDbTags(host, scenes, now)`, called first
  in `keepThePornDBScenes`, so excluded Tags, the item's `tags` and `rememberNames` see StashDB's
  names. StashDB's whole Tag list (`db.tags`, 100 a page, by name) read once a week into KV
  `theporndb/pair/tags` (`{at}`) and `theporndb/pair/tags/<0-f>` (plain name or alias → [id, name],
  FNV-1a buckets), held 5 minutes an instance. Test: `test/theporndb-tags.test.ts`.
- **Seams to reuse:** `withStashDbTags` for anything else that writes ThePornDB Scenes; `plain` is
  the one "case and punctuation aside" rule (#16's Performer names).
- **Decisions:** a plain name wins over another Tag's alias; never read and StashDB down → the
  keep throws (a Scene kept then would keep ThePornDB's names for good: nothing re-pairs kept
  items); a stale list serves while StashDB is down. Already kept items are not re-paired when the
  list changes (the next sync or walk of the Scene rewrites it).
- **Left for later:** the match rate on a real sample (spec, "Both keys") needs the real APIs.
  No kind item field or manifest permission added.
## #17 ThePornDB 13: a StashDB key added later, ThePornDB Scenes StashDB holds are Merged (2026-12-19)

- **Built:** `src/theporndb/merge.ts` and `src/theporndb/merged.ts`. Only a strict twin is Merged
  (`strictTwin`: one StashDB Scene in `StashDbHolds.matches`, Performers on both sides, `sameTitle`, and no other held
  ThePornDB Scene proposed for it, `theporndb/merge/twins/<n>`). Task `thePornDBMergeTask` (id
  `theporndb-merge`, "ThePornDB Scenes into StashDB", level 2): propose (every held Scene fetched
  again), Merge (each StashDB Scene proposed once), held (clears `theporndb/held` when none is
  shown); runs once per StashDB key saved; the 30-day expiry of log keys. `mergeIntoStashDB(host,
  fromId, to, now)` moves Local files (`LocalFileStore.inLibraryFor`) and Releases, writes the
  StashDB item, logs, notes the redirect (`noteMergedInto`), hides last (`hiddenFromLists`, now
  shared with the fold and StashDB deletions); a rerun finishes what a failure left. `redirected` /
  `mergedInto` (`merged.ts`): StashFlow's GraphQL (`toMergedTwins`), the stream route and Play
  (`onMergedTwin`) act on the twin; `keepThePornDBScenes` never writes a Merged Scene; a pHash hit
  on one is its twin's (`lookUpOnThePornDB(…, kv)`). ThePornDB's sync calls `noteStrictTwin`, which only notes a candidate
  (`theporndb/merge/candidate/<id>`) for the task; the sync and the task take turns (`turns.ts`).
  `mergeThePornDBFor(host, viewer)` before each StashFlow request: 100 Merges, a KV claim per Viewer
  (`theporndb/merge/moving/<viewer>`), each Merge once (`Watched.mergedFrom`), `ViewerState.amend` (each record changed as
  read just before the write), Ether favourite (off on the ThePornDB Scene only after on on the
  StashDB one) and playlists added to only (no remove: Ether removes by position alone); a failed
  playlist call leaves the Viewer's position. `thePornDBOn` moved to `key.ts` (no import cycle).
  Host: optional `kinds.favorite`, `playlists`, `playlist`, `playlistUpdate`; `EtherStores` models
  playlists with entries from elsewhere; the StashDB fake answers `findScene` and fingerprints over
  HTTP. Test: `test/theporndb-merge.test.ts`.
- **Seams to reuse:** `redirected` for any new route taking a Scene id; `mergedInto` before writing
  a `tpdb-` item; `strictTwin` / `StashDbHolds.matches` for anything that must not be wrong.
- **Decisions (the coordinator's):** strict twins only (shown twice beats Merged wrongly); a Merged
  item is never deleted, its id redirected; the log in keys of 200 with a position per Viewer;
  a playlist gets the StashDB Scene at its end (Ether has no insert), its ThePornDB entry left;
  one writer per shared key (the task); Ether-native state written on the hidden item after a
  Viewer's move stays there (known limit); a held Scene is Merged only
  with a ThePornDB token; the add-on's `tpdb-` Performer/Studio/Tag Favourites are #15's and #16's.
- **Manifest/settings:** none; no kind item field added (`mergedFrom` is in the add-on's own KV).
## #16 ThePornDB 12: both keys, Performers joined only when surely the same person (2026-12-19)

- **Built:** `src/theporndb/performer-pairs.ts`: the rule `samePerformerAcrossSources` (generic
  over its candidates; `personName` keeps word breaks, folds `Ł`/`ø`/`æ`-style letters and drops
  an apostrophe or dot inside a word; `sameLink` compares host, path and query and refuses a bare
  site); `stashDbPerformersOf` (called by `keepThePornDBScenes` with a StashDB key: a StashDB link
  pairs alone via `aliveStashDbPerformer`, following `merged_into_id`; Scenes StashDB holds pair
  with no request; else StashDB's `searchPerformer`, again a week later); `withStashDbPerformers`.
  `src/theporndb/performer-pair-store.ts` (256 keys each by FNV-1a; no ThePornDB code imported,
  so `viewer-state.ts` reads it): `readPair`, `writePair`, `ensureTwin`, `performerTwins`,
  `idsOfStashDbPerformer`, `stashDbPerformerOf`, `asPairedPerformers`, `repointPairs`,
  `pairedStashDbPerformersIn`, `PAIR_BUCKETS`. Favourites: read-time resolution in `ViewerState`
  (`personal`, no write on a read; `setFavourite`/`setRating` read strictly and keep the fold) and
  `allFavourites`; `favouriteHistoryChanged` for a Performer covers every id of them;
  `upkeepFavouritePerformerWalks` (each sync run) wants a Favourite StashDB Performer's twins'
  walks and stops a walk whose Favourite is gone (`walksWantedFor`, `history.ts`). The sync's
  weekly `pairs` stream re-points pairings of a merged StashDB Performer, its place a bucket index.
  New: StashDB client `performersByName` (`searchPerformer`, 25) and `performersById` (50 a
  request, `merged_into_id`), on the source seam and in the fake (`searchPerformers`,
  `mergedPerformers`, `performerFound`; the fake's `queryPerformers` `name` is a substring and
  `alias` ignored, as stash-box); `StashDbHolds.matched`; `StashPerformerRef.identity`
  (`performerIdentity`, `theporndb/source.ts`). Test: `test/theporndb-performers.test.ts`.
- **Measured (2026-12-19, by the coordinator):** a Scene's `performers[].parent.extras` carries
  `birthday`, `birthday_type` (null in every sample) and `links` (a site label to one address,
  often a `StashDB` one); Scenes and Studios carry no StashDB link. stash-box (read by the
  coordinator): `queryPerformers` `name` is `ILIKE '%'||value||'%'`, `alias` unread;
  `findPerformer` is a plain read.
- **Seams to reuse:** #17 Merge: the pairings (`performer-pair-store.ts`); Performer Favourites
  and ratings already follow a pairing at read time.
- **Decisions:** buckets, not a key a pairing, against Ether's 10,000-key limit (losses heal, see
  the store's header); no job and no read writes a Viewer's key; a star or unstar fails when its
  pairing cannot be read. All-of (`INCLUDES_ALL`) is asked of the ids as given.
- **Left for later:** a StashDB Favourite with no pairing yet is not looked for on ThePornDB; a
  StashDB Performer deleted without a merge keeps the pairing; `searchPerformer` is deprecated in
  stash-box for `searchPerformers`. No kind item field or manifest permission added.

## #19 ThePornDB 15: final review of the settings and set-up pages for both sources (2026-12-19)

- **Built:** What to import reads for StashDB-only, ThePornDB-only and both keys: the group's
  description says what a change does to each source; the five ThePornDB settings sit at its foot,
  each ending "Only with a ThePornDB API token." (Ether cannot `visibleWhen` on a secret or on
  `integration.<key>.enabled`: `publicPluginSettings` removes integration-owned keys from the
  drawer's values, so such a field would never show). The wizard's import step lists the tab's
  fields in the same order (`test/guided-setup.test.ts` keeps them equal). `newReleaseDays` is
  labelled "Days of new ThePornDB Scenes". StashDB-only settings say so (`prewarmPerDay`,
  `packFavourites`, `tpbHints`). Task names: "What Viewers look up on ThePornDB"
  (`theporndb-on-demand`), "New Scenes from ThePornDB" (`theporndb-new-releases`); ids unchanged.
- **Behaviour:** `fromHint` (`playback/resolve.ts`) asks TPB 4K Porn about StashDB ids only;
  `scopeNamesNote` asks ThePornDB (`getNow`, at most 4 names) for a left-out name StashDB lacks
  when a token is saved; the Status page drops StashDB's sync rows on an install that never had a
  StashDB key or build, and labels them "Last/Next StashDB sync" beside ThePornDB's row; Needs
  attention's sync reason is labelled "StashDB sync failed"; Local library's panel is "Files
  matched to Catalogue Scenes".
- **Seams to reuse:** none new. No kind item field, settings key or manifest permission added.

## ThePornDB: the integration branch's final review fixes (2026-12-19)

- **Built:** the review's sixteen items on `feature/theporndb-catalogue`. Keys: ThePornDB's
  numeric ids (`theporndb/n/<hh>`) and Studio pairings (`theporndb/pair/studio/<hh>`) in 256
  buckets each; `wantHistory` writes nothing without a token; the budget table in `storage.ts`
  lists every `theporndb/` family (2,143 fixed keys), and `test/storage-budget.test.ts` checks it.
  Studio pairing asks StashDB's `queryStudios` (`studiosLike`: name and names as `LIKE` patterns,
  letters apart, root addresses), the fake answering as stash-box does. A Local file's ThePornDB
  hit goes through the keep, and with both keys a strict StashDB twin takes the file. StashDB's
  key removed (`key-removed.ts`): on-demand only, of Studios remembered unpaired; Needs attention
  says so. The sync runs whenever anything needs it (`syncNeeded`), reads at most 40 wanted
  histories a run in turn, and its upkeep wants Favourite Studios' walks. A lasting on-demand
  failure fails its ask alone. No Merge into a StashDB twin What to import leaves out. Status: the
  ThePornDB Studios by reason, Scenes held and the cooldown (`catalogue-counts.ts`).
- **Refactors:** `stashdb/key.ts`, `theporndb/names.ts`, `local/file-marks.ts`,
  `local/scene-with-file.ts`, `matching/fold-name.ts`, `theporndb/studio-pairs.ts`,
  `theporndb/refusals.ts`, `catalogue/state-key.ts`; `thePornDBUuidOf` (lower-case ids) and
  `thePornDBSourceFor`. No `theporndb/` module is in an import cycle any more.
- **Not measured:** StashDB's Studio list size (no StashDB key here; stash-box's
  `internal/service/studio/query.go` was read instead), so it is searched, not kept.
- **Left for later:** checking an on-demand Scene against the StashDB items in the Catalogue
  needs `kinds.browse`, which Ether answers only inside a Viewer's request.

## ThePornDB: sync failures in Needs attention, StashDB sync named, Test on ThePornDB only (#40)

- **Built:** `attentionFacts` takes ThePornDB's sync state (`thePornDBSync`, already read by the
  Status page and Test; health reads it only with a token saved), and gives
  `theporndb-sync-failed` ("ThePornDB sync failed") when its `lastError` is set, the token saved
  and not rejected, and the error is not the rejected-token sentence. The sync writes `failedAt`
  beside `lastError`, always with it. `catalogueTask` is named "StashDB
  sync"; its id `catalogue` stays (nothing keys on a task's name). `scopeNamesNote` without a
  StashDB key asks ThePornDB about every left-out name, at most 4, and names those it lacks.
- **Seams to reuse:** none new. No kind item field, settings key or manifest permission added.
## #39 ThePornDB Favourites and birthdays: ages, Prepared ahead, Favourites' Packs (2026-12-19)

- **Built:** `birthDateOf` (`theporndb/source.ts`): `extras.birthday` becomes the Performer's
  `birth_date` (`YYYY-MM-DD`; the year alone when `birthday_type` is set; none before 1900), so
  `ages`, the `youngest*`/`oldest*` fields, `unknownAgeGenders` and Youngest/Oldest age read it;
  `withStashDbPerformers` keeps StashDB's for a paired Performer. `keepThePornDBScenes(…, {
  newScenes: true })` (the sync's wanted pages, the window, the feed) queues a Favourite's Scene
  ThePornDB added within `NEW_SCENE_WITHIN_MS` (2 days) through `queueForPrewarm`. Favourites'
  Packs: keys of both sources; `CatalogueSources` replaces the StashDB client in
  `holdScenesPage`, `writeAssigned`, `withdrawAssigned`, `checkNextPackFile`; `catalogueScene`
  (`pack-checks.ts`) reads a Scene from its own source, a ThePornDB one only when kept
  (`keptThePornDBItem`), throwing ThePornDB's pace, which `packFavouritesStep` turns into a wait
  with the queues put back. A ThePornDB Favourite's name: `thePornDBNames`, else ThePornDB's record.
  Tests: `test/theporndb-birthdays.test.ts`, `theporndb-prepared-ahead.test.ts`,
  `theporndb-favourites-packs.test.ts`.
- **Rewrite nights:** none added. No kind item field, `ITEM_SHAPE` or manifest change: only the
  values of ThePornDB Scene items' age fields change, and no released install holds one; the
  `sceneType` re-index stays the one rewrite night.
- **Matching:** unchanged (what is searched and prepared changes, not how a Release Matches).
- **The Scene page's ages** (`stash/births.ts`, `birthDates(host, db, sceneId, ids)`): StashDB's
  ids asked of StashDB as before (a `tpdb-` id no longer is); ThePornDB's read from the Scene's
  ThePornDB record, one `getNow` request, each remembered a week.

## Review fixes on #39 and #40 (2026-12-19)

- **Built:** `writeAssigned` and `withdrawAssigned` (`pack-matching.ts`) no longer throw ThePornDB's
  pace: they hand it back (`waiting`) with the counts of the Scenes written before it, the rest of
  the slice back at the front of the queue; `writeScenes`/`withdrawFiles` keep the counts, then
  throw it for `packFavouritesStep`. `withdrawAssigned` answers `{ unmarked, waiting? }`.
  `thePornDBSyncFailure` (`theporndb/sync.ts`) is ThePornDB's sync failure only while the sync
  would run (`syncKey`: token saved, card on); `attentionFacts` takes it as `thePornDBFailure`
  (Status page, health, Test). Tidy-ups: `favouriteKey`, `callable`, `sourceWord` in
  `pack-favourites.ts`; `askThePornDBName` (`theporndb/names.ts`). Tests:
  `test/pack-matching-pace.test.ts`, a card-off case in `theporndb-sync.test.ts`.
- **Matching:** unchanged. No kind item field, settings key or manifest permission added.

## #46 Console: Background work lists what can run, a fresh install's summary, Check the keys (2026-12-19)

- **Built:** `Task.sources` (`work/task.ts`): the Catalogue sources whose keys a task needs (StashDB
  sync and Performers update `stashdb`; ThePornDB sync, on-demand, widening and history `theporndb`;
  ThePornDB Scenes into StashDB both). `workRows(state, now, saved)` (`work/status.ts`) leaves out a
  task needing a key not saved unless it has a `lastRanAt`; the Status page passes the two keys it
  reads already (no new read). `nothingYet(facts)` (`status/setup.ts`) is what the summary and Test's
  verdict say while nothing is counted and no sync has finished (`workingLine`'s and
  `setupVerdict`'s `empty`); the Catalogue panel carries Build the Catalogue once set-up is
  finished while `canBuild`.
- **Check the keys:** nothing to build. Ether's wizard shows a passing test's `detail` under the step
  (`stepDetail`, `SetupWizard.tsx`), and `sourceTest` already names each source that accepted
  ("StashDB accepted the key. ThePornDB accepted the API token. Continue to the next step.").
## ThePornDB-only live bugs (2026-12-19)

- **Built:** `etherHost` (`host.ts`, `withEtherNullsFixed`) reads `kinds.items`' `items: null`
  (Ether's nil slice past the last item) as `[]`, as it already did `kv.list`'s; one wrapper per
  Ether `kinds` object (`kindsFixed`), the instance memory's anchor. A test that should see Ether's
  null sets `globalThis.ether` and calls `handle` without a host (`theporndb-sync.test.ts`).
  With ThePornDB alone (no StashDB Scenes imported), `countThePornDBCatalogue` records Ether's
  own count (`inEther`) each run and counts Scenes Available over every Scene from the first id
  at each run's end; `thePornDBOnlyCounts` gives them to the Status page and Test
  (`availableAndSynced`'s new `thePornDBAvailable`). The Scene counts (`stash/counts.ts`) are
  untouched: Scene lists trust them, and keeps between recounts would make them wrong.
- **Not a bug:** the MYLF Labs walk "stopped at 100": ThePornDB lists exactly 100 Scenes for
  that site (`site_id=5070`, measured 2026-12-19); 5070 is its number, not a count.
- **Matching:** unchanged. No kind item field, settings key or manifest permission added.

## #45 follow-up: the quick start at level 1 (2026-12-19)

- **Measured** on a ThePornDB-only throwaway: Scenes 9 → 171 in 2 minutes, then still for 16, a day
  at about 20 minutes, then still for 18+ ("waiting for ThePornDB's pace · next: New releases").
  Cause: "New Scenes from ThePornDB" was always level 3, so Run now dropped it after its slice
  (`run-now.ts`) and Background work put New releases (level 2, asking ThePornDB too) ahead of it
  at every turn of the pace, after waiting for the schedule's tick.
- **Built:** `windowLevel` (`theporndb/widening.ts`): level 1 while the window's oldest day is not
  walked (the first week, or days the Owner added), level 3 for a day added as it ends. Read from
  the window's `walked`; no new key or field. While it is level 1 and under way, the Status page
  names no task overdue (`overdueTasks`), as during the first StashDB build.
- **Matching:** unchanged. No kind item field, settings key or manifest permission added.

## Both keys: the daily check and Days of new ThePornDB Scenes at 7 (2026-12-19)

- **Built:** "ThePornDB Scenes into StashDB" (`merge.ts`) checks, once a day after its run, the held
  ThePornDB Scenes released within `CATCH_UP_DAYS` (30) days: read back from the Catalogue
  (`kinds.items`, `heldSceneOf` from the item's hints), asked of StashDB with `stashDbHolds(…, {
  freshPairingsOnly: true, countsAsMatch: mayMatch })` (`FromCatalogue`: a Studio paired within the
  week only, `freshStashDbStudios`, never paired again without the Studio's address; any other StashDB Scene of the paired Studio that day naming Performers counts as
  a Match, as items keep only names of two words or more), each strict twin noted under
  `CANDIDATE_PREFIX` and Merged by `noticedStep`, which now proposes every note (`proposeEvery`)
  before Merging any, so two noted for one twin gives neither (the sync's notes too). Second review:
  a note (`{to, at, day}`) is Merged only once covered (`coveredTo`: the run's start, or a finished
  daily check's start, which also proposes every held Scene on a noted day, `proposedFor`) and
  re-checked against StashDB (`twinNow`); `resetPass` drops every note with the pass. State: `Pass.checkedAt` / `Pass.checking`; no new
  key family. No check sooner on StashDB's sync (see the spec). `readNewReleaseDays`: empty is
  `DEFAULT_NEW_RELEASE_DAYS` (7) whatever the keys; `windowLevel` is level 1 only with ThePornDB alone.
- **Seams to reuse:** `stashDbHolds`' `FromCatalogue`; `heldSceneOf`; `standInTitle` (`item.ts`).
- **Matching:** when a Scene is Merged changes (not how): reviewed before landing. No kind item
  field, settings key or manifest permission added.

## Days of new ThePornDB Scenes walked again (2026-12-19)

- **Built:** `windowStep` (`theporndb/widening.ts`) walks each day it walked again at 7 and 30 days
  old (`AGAIN_AT`), after the window's own days, newest first, at level 3 (`windowLevel`). The window
  state gains `again` (day → `{next?, times?}`, kept to 37 days old) and `rewalk` (the re-walk's own
  place, so a day ending meanwhile does not restart it); `walked`, `day/list/page`, `kept` and `total`
  (now counting re-walks' Scenes) as before. Same key, a few KB at most.
- **Held Scenes are skipped** by `walkDayPage(…, skipHeld)`: the keep rewrote every Scene given, so a
  re-walk checks each with `keptThePornDBItem` (an Ether keyset read, no ThePornDB request) first.
- **Seams to reuse:** `walkDayPage`'s `skipHeld`; `AGAIN_AT`.
- **Matching:** unchanged. No kind item field, settings key or manifest permission added.
## No automatic Studios (2026-12-19, the Owner's decision)

- **Built:** automatic Studios removed: `theporndb/automatic.ts`, the feed's counting
  (`playback/feed.ts` keeps each Matched ThePornDB Scene and nothing more), the Status page's
  "Studios imported automatically" row and the "automatic" figure in "ThePornDB Studios imported"
  (now "N Favourite, N always"), `StashDbHolds.notAutomatic` / `Kept.notAutomatic`, and every
  Owner-facing text (wizard, set-up steps, settings help, user guide, README, CHANGELOG). A
  Studio's whole history now comes only from a Favourite or Studios to always import.
- **Earlier builds' data:** none read or cleared (`RETIRED_REASONS` and `forgetAutomaticStudios`
  were built here, then removed: see "No compatibility for this feature's unreleased builds").
- **Seams:** none new. Tests: `test/theporndb-feed.test.ts` (was `theporndb-automatic.test.ts`).
- **Matching:** what the feed Matches is unchanged; only what follows a Match. No kind item field,
  settings key or manifest permission added.

## No compatibility for this feature's unreleased builds (2026-12-19, the Owner's decision)

- **Removed:** data written only by unreleased builds of this feature gets no cleanup, migration or
  old-format reading. Gone: `history.ts` `RETIRED_REASONS`, `RETIRED_KEYS` and
  `forgetAutomaticStudios` (and its call in the sync's upkeep, its storage-table row and its test);
  `merge.ts` reading a candidate note that is not `{to, at, day}` (an earlier build's bare twin id)
  as covered and deleting it: `readNotes` now reads only the new shape; and the sync state's
  `failedAt` read as optional beside `lastError` (`thePornDBSyncFailure` answers both or nothing,
  and Needs attention always gives the time).
- **Kept:** compatibility for what released v1.0.0 writes (bare StashDB ids, `scene-id.ts`).
- **Seams:** none new. No kind item field, settings key or manifest permission added or changed.

## StashFlow's lists with ThePornDB alone (2026-12-19, branch 3-theporndb-only-lists)

- **Built:** `stash/theporndb-directory.ts` answers FindStudios, FindPerformers, FindTags and
  FindStudio / FindPerformer / FindTag of a `tpdb-` id from ThePornDB's `/sites`, `/performers`,
  `/tags` within the Viewer's request when a token is saved and no StashDB key
  (`thePornDBAnswersDirectory`; `graphql.ts` `alone()`, skipped when a StashDB client is handed in).
  A Stash page reads the ThePornDB pages of 25 that hold it; budget 4 s; a refused request stops
  the answer's further asks. Answers cut to rows and kept 10 min (`theporndb/lists/<n>`, 16 keys,
  6 answers each). Favourites only: kept answers and kept names, the page's rows read live.
  Performers limited to the listed genders per page (no gender kept). Single reads remember the
  name (`names.ts` `rememberThePornDBNames`).
- **Pace helper (to reconcile with branch 3-theporndb-search-inline):** `client.ts` `getNow(path,
  query, {aheadMs, timeoutMs})`, `Waiting` and `VIEWER_AHEAD_MS` as that branch first wrote them,
  without its later `deadline` / `pause`; the 4 s budget is `VIEWER_WAIT_MS` here, kept apart from
  `on-demand.ts`'s.
- **Decisions:** ThePornDB's order for every sort (its list `orderBy` values unmeasured; a guessed
  one would be a 422); `scene_count` 0 (no counts in its list answers); images straight from
  `*.theporndb.net` (Ether's `art` reply needs a kept item); non-name criteria refused.
- **Seams to reuse:** `source.ts` `genderOf`; `names.ts` `rememberThePornDBNames`.
- **GetStats** with ThePornDB alone: Ether's Scene count and the kept first pages' totals, else 0
  (`thePornDBSizes`; `directory.ts` `stats(host, sizes)`, `stashDbSizes`).
- **The Studios tab's error seen on a throwaway (2026-12-19)** was not the reply: the same reply
  parsed through StashFlow's own repository (VM and Chrome), and the web build listed it after a
  fresh load; the running app held the error from before the install (StudioList is keepAlive).
- No kind item field, settings key or manifest permission added.

## #3 ThePornDB within the Viewer's request (2026-12-19)

- **Built:** `answerInRequest` (`theporndb/on-demand.ts`), called by `askForFoundScenes` on every
  FindScenes page: the ThePornDB pages of 25 the page reaches (`ceil(page × per_page / 25)`) not
  kept yet, a search's on `/scenes`, a Studio's or Performer's newest first
  (`TPDB_QUERY.newestReleased`), asked through `waitedOn(tpdb, until)` (every `get` a `getNow` with
  `aheadMs: VIEWER_AHEAD_MS`, `timeoutMs` the time left), kept by `keepInRequest` (one keep with
  ThePornDB alone; with StashDB's key Studio by Studio until `VIEWER_KEEP_UNTIL_MS`), via
  `keepFetched` (shared with the step: the key-removed rule). `AskRecord` gains `triedAt`,
  `triedNeed`, `fetched`, `total`, `covered`, `heldOnly` (optional, no new key family). `askForFoundScenes` answers
  `{grew, total}`: FindScenes counts a sole ThePornDB Studio's or Performer's list as max(held,
  ThePornDB's total), and `listsGrew(host, grew)` (`stash/paging.ts`, a WeakSet of the request's
  host) has `pageOf` read again a page that ended the list. Client: `getNow(path, query, {aheadMs,
  timeoutMs})`, `Waiting`, `VIEWER_AHEAD_MS`. Fake: `FakeThePornDB.slowMs`. Test:
  `test/theporndb-viewer-wait.test.ts` (incl. a scroll right after opening).
- **Seams to reuse:** `waitedOn` for any other ThePornDB read a Viewer waits on; `listsGrew` for
  anything else that adds to a list within the request that reads it.
- **Decisions:** the answer is the Catalogue's own list after the keep (filters, Rules, paging and
  the next look agree), not ThePornDB's order; nothing is shown unkept, so ids, pictures and Play
  work with no keep-on-open. FindStudio / FindPerformer still only ask (the page's FindScenes does
  the fetch). StashFlow pages by page length (a full page asks the next), 30 a page on a Studio's
  page, 40 on the Scenes page; `count` is still answered as ThePornDB's.
- **After the live test (2026-12-19):** a page paced by recent searches answered from held Scenes
  (12, then newer ones on page 2). Now a Viewer's request waits for its turn within its deadline
  (`Waiting.deadline`, `pause` spins; `wait` injectable, tests move the mocked clock in
  `withClock`), `VIEWER_WAIT_MS` 11 s with `VIEWER_FETCH_MS` 4 s a request, a list is fetched until
  `covered` reaches the page's end, and a first page that could not reach ThePornDB marks the ask
  `heldOnly` (later pages fetch nothing) until page 1 is asked again.
- **Numbers kept by the keep:** `sceneFromThePornDB` holds each Scene's site, parent, network and
  shared Performer numbers beside it (a WeakMap); `keepThePornDBScenes` stores them in the existing
  `theporndb/n/<hh>` buckets (`rememberThePornDBNumbers`: one read and at most one write a bucket,
  8 buckets a keep at most, none for keys this instance stored already), so a Studio's or
  Performer's page a kept Scene named asks no `/sites/` or `/performers/` look-up (live on
  2026-12-19 page 1 took 9.2 s with the look-up after searches had taken the pace).
- **After the code review (2026-12-19):** the time is StashFlow's 15 s from when Ether took the
  request (`viewerAnswerBy` from `X-Ether-Deadline`, read in `stash/routes.ts`, passed as
  `GraphQLOptions.answerBy`; a lane wait does not move an adapter request's header, only a
  resolve's, `wasm.go` `CallDetailed`); one Viewer's request at a time waits on the pace
  (`VIEWER_WAIT_KEY` `theporndb/viewer-wait`), and a turn written is read back (`Pace.by`) so two
  instances rarely share one; pages are fetched and kept one by one until `covered` reaches the page
  (`fetchAndKeep`); both keys show StashDB's Scene in place (`keepThePornDBScenes(…, {inPlace})`,
  `Kept.inPlace`); the keep's StashDB requests end by the answer's time (`boundedBy`, a host view
  whose `http` sets `timeoutMs`); the ask is changed from a fresh read (`changeAsk`, `after`); the
  numbers ride on the page (`ThePornDBPage.numbers`, no WeakMap) and are stored only by a Viewer's
  request, 200 a key (`NUMBERS_A_KEY`). `listsGrew` stays a WeakSet of the request's host: passing
  it as a value would thread a flag through `sceneFinder` and every paging call.
- **After the second live test (c2958f6, 2026-12-19):** StashFlow's strip (24) and grid (30) sent
  at once ended a Studio at 20: one request held the pace's waiting mark, the other answered from
  held Scenes and marked the list held-only. Now one request fetches a list (`AskRecord.fetching`,
  claimed and read back, released at the end; `after` is gone); the other asks it to reach its page
  (`fetching.wantTo`, read by the fetcher after each page) and waits for the pages (`waitForFetch`,
  `pause.idle`: a spin in Ether; tests let the other request run, `withClock`), taking no turn.
  Each page kept is written to the ask at once (`FetchHooks.kept`). `heldOnly` is never set while
  another request fetches. Test: "opens a Studio as StashFlow does", the live sequence, checking
  each page is the newest in order and no page is asked twice.
- **Reconciled with the ThePornDB-only lists (67f1fb8):** one pace helper, this branch's: the
  directory's `live(host, answerBy)` asks through `viewerThePornDB` (`on-demand.ts`, the former
  `waitedOn`) until `GraphQLOptions.answerBy`, so a tab page shares the deadline, the single-waiter
  rule and the read-back turn with searches and Scene lists; its own `VIEWER_WAIT_MS` (4 s from
  its first ask) is gone. The branch's commits were squashed into one to rebase over it.
- **Left for later:** a ThePornDB slower than the budget, or cooling down, still gets a short page,
  and StashFlow stops paging until the page is reopened. With other
  filters on the list the count is the held one. Not timed on live.
- **Matching:** unchanged (the same keep and gap-fill, now also in the request). No kind item
  field, settings key or manifest permission added.

## StashDB Studio's or Performer's list with ThePornDB's extras (2026-12-19, "Cheaper")

- **Built:** `theporndb/stashdb-lists.ts`: `noteStudioTwin` / `studioTwinsOf` / `studioTwins`
  (StashDB Studio → ThePornDB twins, written by `stashDbStudiosOf` when name and address agree and by
  `history.ts`'s twin step), `thePornDBTwinOf` (Studio or Performer), `twinVerdict` (ThePornDB's
  total, a page of 1, vs StashDB's `studioScenes` / `performerScenes` count, a page of 1; kept 30
  days), `clearlyMore` (≥ 20 Scenes and ≥ 10% more). `askForFoundScenes` (`on-demand.ts`) asks the
  twin through `answerInRequest` when the verdict says more (`twinWorthFetching`, `soleStashDbList`);
  the count is never ThePornDB's. `stash/scenes.ts` reads `SceneContext.studioTwins` so a StashDB
  Studio's list names its twins' Studio names. Fake StashDB answers `queryScenes` by `parentStudio`
  or `performers` sorted by created. Test: `test/theporndb-stashdb-lists.test.ts`.
- **Seams to reuse:** `studioTwins` / `thePornDBTwinOf` for anything going from a StashDB Studio to
  ThePornDB's; `twinVerdict` for any other "does ThePornDB have more" question.
- **Decisions:** StashDB's own count (the Catalogue may hold a window); capped twins skipped and
  remembered as such for the month; first twin noted when several; a verdict not asked in time is
  not stored. Pairings made before this build have no reverse entry until re-paired (a week at
  most; no migration, unreleased data).
- Keys added: `theporndb/pair/stashdb-studio/<hh>` (256), `theporndb/more/<hh>` (64), in
  `storage.ts`. No kind item field, settings key or manifest permission added. Matching unchanged.


## #59 Lookups as one module, ThePornDB its first adapter (2026-12-19, spec docs/stashdb-scopes)

- **Built:** `src/lookups/lookups.ts`, source-neutral: `AskRecord`, `answerInRequest(host, adapter,
  ask, page, answerBy, now)`, `waitForFetch`, `changeAsk`, `fetchAndKeep` (pages in order until
  `covered` reaches the page), `lookUpFoundScenes(host, adapters, filter, criteria, …)` (the count
  of a list alone; `besideList` for another source's Studio or Performer alone), `viewerAnswerBy`,
  `boundedBy`, `leaveForBackground`, `openAsks` (forgets week-old done asks and holds every source's
  together to `MAX_ASKS` 1,000, the oldest done first), `writeAsk`. `theporndb/on-demand.ts` is now
  ThePornDB's adapter (`thePornDBLookups`: pages of 25, `viewerThePornDB`, `keepInRequest`, the
  twin verdict as `besideList`, `laterLists` = JAV/movies) plus its Background work step and task
  (unchanged name and id); `askThePornDB` and `askForFoundScenes` stay as thin wrappers, so callers
  and tests did not change.
- **Seams to reuse:** a new source is a `LookupAdapter` (`source`, `perPage`, `lastPage`, `owns`,
  `keyId`, `connect(host)` → `reader(ask, {fetchUntil, answerBy, now})` with `page(n)` → `PageKept`
  and `finish()`), added to the adapters list `askForFoundScenes` passes (#61: StashDB first). Its
  Background work task steps `openAsks(host, adapter, now)`. The shared cases
  `src/testing/lookup-cases.ts` (`lookupCases(name, setup)`, world `LOOKUP_WORLD`) run in
  `test/lookups.test.ts`; StashDB's adapter adds a `lookupCases("StashDB", …)` there.
- **Decisions:** asks moved to `lookups/ask/theporndb/…` (unreleased, no migration); the cap is
  held when Background work reads the asks, not on each write (spec "as built"). `lookups.ts` still
  takes `pause` and `LEAST_FETCH_MS` from `theporndb/client.ts` (the tests' clock patches `pause`
  there). `test/storage-budget.test.ts` now checks `lookups/` families too.
- No kind item field, settings key or manifest permission added. Matching unchanged. No CHANGELOG
  line (nothing an Owner or Viewer sees changes).
## Scopes 02: StashDB's Scope at set-up, and Days of recent Scenes (#60, 2026-12-19)

- **Built:** `src/catalogue/scope.ts`: `scopeIn(settings)` (the whole, from a year on, Recent days
  only; an unset choice read as v1: from a year when `importFromYear` is set, else the whole; null
  for "From a year on" with no year), `stashDbScopeUnchosen(host)` (no choice and no build started,
  or from a year with no year), `readRecentDays` / `recentDaysIn` (empty 30, 0 to 365), `recentFrom`
  (the Scope's date), `SCOPE_UNCHOSEN_TEXT`. `CatalogueFilters.recentDays` (in `filterKey` as `r`,
  only when set; never the date). The job asks `scope.from` on every Scene walk on Recent days only
  (a sync's too) and skips, without removing, a re-fetched Scene dated before the days; 0 days walks
  no Scenes. Gate: `catalogueWanted`, the catalogue task's Run now, `syncNowAction`, the wizard's
  build test; Needs attention `stashdb-scope-unchosen` (`AttentionRead.scopeUnchosen`, said by
  set-up step 2 before set-up finishes). ThePornDB's window reads `readRecentDays`
  (`NEW_RELEASE_DAYS_SETTING`, `DEFAULT_NEW_RELEASE_DAYS`, `readNewReleaseDays`, `MOST_DAYS` gone).
  Test: `test/stashdb-scope.test.ts`.
- **Seams to reuse:** `scopeIn` / `readFilters` for "which Scope" (#61's "every Scope but the
  whole": `filters.fromYear || filters.recentDays !== undefined`, or `scopeIn`);
  `recentFrom` for the Recent days' date (#67's Rolling window).
- **Decisions:** "started" also counts `catalogue/build` and set-up's `buildStarted`; the year
  applies only on From a year on (ThePornDB's filters too); the Scope's help does not yet say "the
  rest looked up" (#61 adds it when lookups exist); test fixtures with a StashDB key now set
  `stashdbScope: "whole"`.
- Settings keys added: `stashdbScope` (select, no default), `recentDays` (number, min 0, max 365);
  `newReleaseDays` removed (unreleased). No kind item field or manifest permission added. Matching
  unchanged.

## Scopes 07: Favourites' whole histories on StashDB (#65, 2026-12-19)

- **Built:** `src/stashdb/history.ts`: `wantStashDbHistory` / `unwantStashDbHistory(host, {kind, id},
  reason)` (as `theporndb/history.ts`, reason `"favourite"`), `stashDbFavouriteChanged` (called
  beside `favouriteHistoryChanged` in `stash/graphql.ts`), `stashDbHistoryStep` and
  `stashDbHistoryTask` ("Whole histories from StashDB", `stashdb-history`, level 3, in
  `work/tasks.ts`). Walks `stashdbSource`'s `studioScenes` / `performerScenes`, pages of 100, no
  pace; only on a chosen Scope that is not whole, with a key and StashDB's card on. Each step first
  reconciles the Favourites with the walks. Test: `test/stashdb-favourite-histories.test.ts`.
- **Seams to reuse:** for Touched (#66, #67), `stashDbHistoryWalks(host)` → `{studios, performers}`
  and `ofWalkedHistory(scene, walks)`. `keepHistoryScenes` (private) is a copy of the Catalogue's
  write of a StashDB Scene without the Scope's date; fold it into #61's keep when both have landed.
- **Decisions:** the upkeep lives in the task's step (no sync of its own to hang it on); nothing is
  written on the whole of StashDB; a finished walk is never re-walked while favoured.
- Keys added: `stashdb/history/<studio|performer>/<uuid>` (in `storage.ts`; the budget test now
  checks `stashdb/` families too). No kind item field, settings key or manifest permission added.
## Scopes 03: StashDB lookups (#61, 2026-12-19)

- **Built:** `src/stashdb/lookups.ts`: `stashDbLookups` (pages of 100, `lastPage` 1,000, no pace,
  each request `boundedBy` the answer's time; `connect` null with no key or on the whole of StashDB
  or an unchosen Scope, so nothing is asked); `stashDbLookupTask` "What Viewers look up on StashDB"
  (`stashdb-on-demand`, level 1: a search's first page, a list's newest 3 pages, a page a step, then
  done). `src/lookups/found-scenes.ts` `askForFoundScenes` (moved from `on-demand.ts`) asks
  `[stashDbLookups, thePornDBLookups]`. `src/catalogue/keep-stashdb.ts` `keepStashDbScenes`: the
  Catalogue's write of StashDB Scenes outside the walk (What to import, Local file mark, Available,
  upcoming left out unless listed), now also ThePornDB's `keepStashDbInPlace`. Client:
  `searchScenePage(term, page, perPage)` (with `count`), `scenesByDate(…, scope, filter)`; the fake
  answers both over HTTP. Shared cases run for StashDB in `test/lookups.test.ts`; end to end:
  `test/stashdb-lookups.test.ts`.
- **Seams to reuse:** `keepStashDbScenes` for any StashDB Scene kept outside the walk (#62's
  trending, #65's histories); `lookupFilters`' rule (What to import less `fromYear`);
  `stashDbLookups.connect` as "StashDB is looked up".
- **Decisions:** the shared held-only case now searches "69" (StashDB's search matches any one word,
  so "Harbour Nights 69" found the whole Studio). A StashDB list ask fetched in a request is done by
  Background work after its newest 3 pages (none fetched when the request already went further),
  so it is asked again a day later, as ThePornDB's. Not built here: Tags (#64),
  the both-keys count with ThePornDB's extras (#63).
- **After review:** #65's `keepHistoryScenes` now writes through `keepStashDbScenes`, which took its
  additions (a Missing Local file held, refused items left out one by one) and `withoutScopeDate`.
  ThePornDB's Background work step no longer walks again a list a Viewer's request fetched: it goes
  on from the request's pages, newest first, to its newest 250 (`fetchOnFromRequest`), then marks
  the ask done, as StashDB's step does. After #66: StashDB's lookup keep (`keepLookedUp`, both the
  request's pages and Background work's) notes each kept Scene with `noteLookedUp`, as ThePornDB's
  `keepFetched` does.
- No kind item field, settings key or manifest permission added (the Scope's help text changed).
  Matching unchanged.
## #66 What counts as Touched, and how the add-on learns of it (2026-12-19, spec docs/stashdb-scopes)

- **Built:** `src/scope/touched.ts` `touchedCheck(host)` → a check of a `HeldScene` (`heldSceneOf(item)`),
  `isTouched` for one: Watch history (play, O, resume, rating; any Viewer), `scope/played`,
  `scope/ether/<viewer>`, Favourite Studio or Performer, a StashDB history walk wanted
  (#65's `stashDbHistoryWalks` / `ofWalkedHistory`), `localFile` or the Local indexes
  (`LocalFileStore.holdsAnyFor`), `pack-fav/files/` records. `src/scope/seen.ts` lookup records
  (`noteLookedUp`, `lookedUpOn`, `dayOf`, `hexOf`): FindScene, stream and screenshot routes,
  ThePornDB's `keepFetched`. `src/scope/ether-touches.ts`: watch events (`playEventsDelivered`,
  `/ether/event` acks an event only when both it and the folders handler took it), the Viewer's
  daily sweep (`sweepEtherState`, in `stashRoute` after the answer), `DUE_KEY`/`MAX_DUE` for #67.
- **Measured on a throwaway Ether (tw-f, removed after):** a deleted item's Ether state does not
  come back with the same id (new `plugin_items.seq`, new rating key). Spec, ADR-0009 and the skill
  say so; `EtherStores` forgets a deleted Scene's state (MemoryHost `onKindsDelete`) as Ether does.
  The Scenes library is adapter-only as shipped: Ether's own apps show no Scene unless the Owner
  publishes it.
- **Seams to reuse:** #67's removal task: `touchedCheck` once a pass (or page), `lookedUpOn` /
  the `scope/seen/<2 hex>` buckets, writes `DUE_KEY`. #61's StashDB keep calls `noteLookedUp`.
- **Decisions:** no record for a StashDB Scene while the Scope is the whole (#60's `scopeIn`); a
  full record key drops its oldest; sweep's played/rated kept for good, stars and
  playlists replaced; a resume point counts as a play; a parent Studio's Favourite counts for its
  own Scenes only (hints carry no parent Studio id, so `ofWalkedHistory`'s parent test cannot fire).
- **Manifest:** `contributes.events.subscribe` gains `viewer.watch.watched` and
  `viewer.watch.progress`. `KindsService.favorites` typed (`KindFavorite`). Keys `scope/seen`,
  `scope/played`, `scope/ether`, `scope/due`, `scope/state` in `storage.ts`; the budget test
  checks `scope/`. No kind item field or settings key. Matching unchanged. No CHANGELOG line.
## #63 Both keys, StashDB not whole: StashDB first, ThePornDB in the time left (2026-12-19, spec docs/stashdb-scopes)

- **Built:** the tests of the both-keys order on a Scope that is not whole (a search's overlaps shown
  once as StashDB's, StashDB asked first; StashDB slow leaves ThePornDB's search to Background work
  within the answer's time; a StashDB Studio's page with a twin ThePornDB clearly has more of shows
  the extras in date order among StashDB's), all in `test/both-keys-not-whole.test.ts`; the order
  itself was #61's. New: the count of a looked-up StashDB Studio's or Performer's list alone is
  StashDB's total plus the twin ask's `kept` (`lookUpFoundScenes`; `answerInRequest` now answers
  `kept`).
- **Seams to reuse:** #64's Tag page: `FoundScenesAsked.total` takes a beside ask's `kept` when the
  first source's total is known; a Tag's beside asks can add theirs the same way.
- **Decisions:** `kept` is the ask's since it was last renewed (a day after done), so the count may
  dip after a day until the pages are fetched again; FindScenes' `Math.max` with the held count
  bounds it below. No count added on the whole of StashDB (no StashDB total there).
- No kind item field, settings key or manifest permission added. Matching and Merging unchanged.

## Scopes 04: StashDB's sync outside the whole (#62, 2026-12-19, spec docs/stashdb-scopes)

- **Built:** `catalogue/job.ts` `apply` (`scopeDateOf`, `walkingAll` in `ApplyContext`): on From a
  year on and Recent days only, a Scene dated outside the Scope is written only when held and never
  removed for its date; outside a walk of every Scene each such id is read from Ether
  (`src/catalogue/held-item.ts` `heldSceneItem` / `heldSceneIds`, the "just before the id" read
  moved out of `theporndb/keep.ts`), and a held one is judged by `withoutScopeDate` (moved to
  `filters.ts`; `keep-stashdb.ts` re-exports it). A sync's `scenes` stream on Recent days only asks
  without the date. Trending: `StashDB.trendingScenes(limit)` (client and fake wire);
  `refreshTrending` on a Scope that is not whole fetches the whole Scenes, keeps those not held
  (`keepStashDbScenes`, 100 a write) and notes every held trending Scene looked up. Test:
  `test/stashdb-sync-scope.test.ts`.
- **Seams to reuse:** `heldSceneIds(host, ids)` for "which of these does the Catalogue hold" from a
  job; `scopeDateOf` is job-private (the Scope's date as a test on one Scene).
- **Decisions:** a walk of every Scene is unchanged (from a year on its year still removes on a
  narrowing until #68); Tags and Studios left out are not asked of StashDB on a sync, as in v1, so
  a held Scene edited into one is removed; every trending Scene held is noted, not only those kept
  that day, so one that stays trending does not roll off; the trending search still lists at most
  Ether's 256 values a browse, as on the whole. Matching unchanged.
- No kind item field, settings key or manifest permission added. CHANGELOG line added.
## #64 A Tag's page looks Scenes up from both sources (2026-12-19, spec docs/stashdb-scopes)

- **Built:** a FindScenes of one Tag alone asks each source for the Tag's Scenes newest first
  (`lookUpFoundScenes`: `soleList`/`onlyCriterion` take `tags`; `Ask` kind `tag`, `ListKind`).
  StashDB: `queryScenes` with `tags`. ThePornDB: a `tpdb-` Tag its own ask (its total the count);
  a StashDB Tag its ask beside StashDB's (`besideList` → `pairedTag`, `asksTag`), `kept` added to
  StashDB's total. `tagQuery` (on-demand.ts) finds the ThePornDB Tags by name: `stashDbTagPairs`
  (tags.ts: a StashDB Tag's name and every plain name/alias the list pairs with it) or the name
  kept Scenes gave a ThePornDB Tag (`thePornDBNames`); `ThePornDBLists.tagsNamed` gives numbers.
  Background work: a Tag ask always goes through `fetchOnFromRequest`.
- **Seams to reuse:** `TPDB_QUERY.tags`; Tag numbers stored by plain name, `tags/<plain>` in
  `theporndb/n/` (`numbersOf`; `rememberThePornDBNumbers` writes sites and Performers first); the
  fakes answer `queryScenes` with `tags` (StashDB) and `tags[<n>]`/`tag_and` (ThePornDB).
- **Decisions:** numbers by plain name, not UUID (one key finds both a StashDB Tag's ThePornDB
  pairs and a ThePornDB Tag's own); the name sent with `tags[<n>]` is the one asked by; StashDB's
  `owns` is a UUID only; a ThePornDB Tag no kept Scene named asks nothing. **Left undone here:** the
  measurement from Ether of `/scenes?tags[<n>]=<name>` (the brief forbids calling ThePornDB); done
  2026-12-20 (3411271, the spec's Tags bullet): the query as built holds.
- No kind item field, settings key or manifest permission added. Matching and Merging unchanged.
## #67 The Rolling window: untouched Scenes removed (2026-12-20, spec docs/stashdb-scopes)

- **Built:** `src/scope/removal.ts`, `removalTask` "Removing untouched Scenes" (`scope-removal`,
  level 3, daily, `nextDueAt` the next UTC day): `kinds.items` 1,000 a step, the rule in the spec's
  "As built (#67)", `kinds.delete` 500 a call and `ReleaseStore.forget`; `scope/due` written at
  each pass's end (≤500, soonest first); `scope/state` `{v, pass?, last?}` (other fields kept).
  Setting `keepUntouchedDays` ("Keep untouched Scenes for (days)", What to import, after Days of
  recent Scenes), read by `catalogue/scope.ts` `rollingWindowIn` / `keptByDateDays` /
  `readKeptByDateDays`. ThePornDB's 30-day re-walk only while under `keptByDateDays`
  (`widening.ts` `daysToWalk`). `seen.ts` `lookupRecords(kv)`: each bucket read once a page.
- **Touched widened:** `HeldScene.parent` from `hints.stash.studio.parent` (new hint, written by
  `stashHints` from now on); paired ThePornDB Performers read as their StashDB Favourite
  (`asPairedPerformers`); `theporndb/history.ts` `thePornDBHistoryWalks` (every ThePornDB walk
  wanted, any reason) keeps its Scenes as #65's StashDB walks do.
- **Lookup records:** a ThePornDB Scene the feed keeps for a Release is noted looked up
  (`feed.ts`). Tests that held old untouched Scenes for other purposes note them looked up
  (`theporndb-merge.test.ts`) or set a longer window (`theporndb-widening.test.ts`).
- **After review:** the pass's reads are watched (a failed one stops the step, nothing deleted);
  a Scene goes only after a due list of an earlier day named it (`scope/state.dueDay`; at most 500
  removed a day, which #68's narrowing must widen); `HeldScene` reads `performerIds` and marks cut
  Performers and an unknown parent (`network` without the parent's id) as Touched; a Favourite
  StashDB Studio's pair-store twins count. Tests: `twoPasses` in `test/rolling-window.test.ts`.
- **Seams to reuse:** #68 (narrowing): `removalTask.runNow` starts a pass at once (writes
  `scope/state.pass`); keep `scope/state`'s other fields. #69 (Status): `scope/state.last`
  `{day, endedAt, read, removed}` and `pass` `{read, removed}`.
- **Decisions:** removal runs with the library published beyond the adapter (the Owner,
  2026-12-20; the setting's help and the user guide warn); an unchosen Scope keeps every StashDB
  Scene; unread settings or unreadable storage remove nothing; images' records not forgotten
  (keyed by image id, shared); the always list is read from the settings each pass. Tests that
  asserted a walk's Scenes stay after an unfavourite now say they leave
  (`stashdb-favourite-histories.test.ts`); `theporndb-rewalk.test.ts`'s 30-day case sets a window of 40.
- Settings key added: `keepUntouchedDays`. Hint added: `stash.studio.parent` (opaque to Ether). No
  kind item field or manifest permission. Matching unchanged.

## #69 v1 installs keep their Scope (2026-12-20, spec docs/stashdb-scopes)

- **Built:** no code; the proof from v1.0.0's own data. `scripts/v1-fixtures.sh` extracts the v1.0.0
  tag and runs `scripts/v1-fixtures.mts` there (v1's catalogue job, scan and StashFlow mutations over
  its fakes, a fixed clock: the same bytes each run) into `test/fixtures/v1-install-from-2024.json`
  and `v1-install-whole.json` (settings, KV, items, the StashDB world). `test/v1-upgrade.test.ts`
  loads one into a `MemoryHost` and drives `handle`: from a year, a search looks up a Scene from
  before the year, two removal passes and a year on remove nothing v1 held (in-year Scenes, a Local
  file's, a Missing file's, a Local Scene), v1's rating still reads, a v1 Favourite's history is
  walked; the whole: no StashDB search, no pass.
- **Seams to reuse:** the fixtures for any later v1-compatibility test (#70's Status page can read
  them); `scripts/v1-fixtures.mts` to add v1 data (run the script, commit the JSON).
- **Decisions:** the fixture's Favourites are a Performer and a Tag, not a Studio: with a Studio
  Favourite, #67's `parentUnknown` Touches every v1 sub-Studio Scene and the test could not tell
  whether the year keeps them. CHANGELOG line; the Scope's help says what an empty Scope reads as.
- Settings help changed (`stashdbScope`). No kind item field, settings key or manifest permission.
  Matching unchanged.
## #68 Narrowing the Scope (StashDB scopes 10)

- **No walk for a narrower Scope date:** `catalogue/filters.ts` `onlyScopeDateNarrowed(before,
  now)`; `job.ts` `filtersChanged(key, filters)` replaces the plain `filterKey` comparison in
  `syncDue`, `walksEveryScene` and a run's `mixed`. The year left `scopeKeepsAllOf` (and so
  `keepsAllOf`, `mustPrune`); `apply` reads a Scene outside the Scope's date from Ether on every
  Scope that is not whole, a walk of every Scene too (`heldDecides`): held, written and judged
  without the date; not held, neither written nor removed. `ApplyContext.walkingAll` is gone.
- **The pass on the next schedule:** `catalogue/scope.ts` `scopeNarrowed(before, now)`, the one
  copy of the rule (`onlyScopeDateNarrowed` reads it through `scopeOfFilters`);
  `scope/state.applied` (the Scope the last pass started with), `pass.scope`. No `applied` is no
  narrowing.
- **After review:** a due page goes only once every Viewer whose sweep ran within 7 days has read
  it (`ether-touches.ts` `pagesSweptByAll`, `ACTIVE_DAYS`; `due.ts` `DueCursor {list, page, swept}`,
  `openDue`, `dueIdsUpTo`, `dropPassed`); `DueRead` gained `of`, and a Viewer read through today
  costs one read (`readThrough`); a sweep starts no call it lacks the time for; an unreadable list
  names nothing. Lookup records are written on the whole too (`seen.ts`). `twoPasses` takes a
  visit, for tests with an active Viewer.
- **The due list, paged:** `src/scope/due.ts` (`DUE_KEY` and `MAX_DUE` moved there from
  `ether-touches.ts`; `MAX_DUE` is now `MOST_DUE_PAGES` × `DUE_PAGE`, 100 × 500). `scope/due` is
  `{v: 2, gen, day, lasts}`, pages `scope/due/<gen>/<n>`; `scope/state.dueDay` is gone (the list's
  `day`), `pass.due` is a `DueDraft`, `pass.duePage` the published page the walk is at. Sweeps:
  `sweepDuePages`, `scope/ether/<viewer>.due` `{gen, pages, of}`, 10 pages and 1 s a request at most.
  Test helper to publish a list: `publishDue(kv, await addDue(kv, newDraft(now), ids), day)`.
- **Docs:** the Scope's help, set-up step 2's body and the What to import group's description warn
  of a smaller Scope; user guide "Untouched Scenes leave"; spec "As built (#68)" with the
  throwaway's timings.
- **Decisions:** listed by the first pass, removed the next day (#67's rule kept; the ticket said
  the first pass); listing in id order, not most overdue first. No kind item field, manifest
  permission or setting added. Matching unchanged.

## #83 Creator-site Scenes only when looked up (2026-12-20, spec docs/stashdb-scopes)

- **Built:** `creatorSites` is a `select` ("lookups" default, "false", "true"); `readCreatorSites`
  answers `"off" | "lookups" | "on"` and reads a saved boolean as Off or On. `keepThePornDBScenes`
  keeps creator sites' Scenes on "lookups" unless passed `recentDaysWalk` (only `walkDayPage`, with
  the setting read once a step). The feed keeps a creator site's Scene its Match alone brings only
  after `keep()` stored the Release, then notes it looked up. `src/theporndb/single-creator.ts`:
  rule A (`namedAfterItsPerformer`, free), rule B (`oneCreatorIn`, parentless Studios only, by
  object or by `parent_id`/`network_id`: `StashStudioRef.underAnother`; verdicts in
  `theporndb/solo/<hex>` 90 days, reads queued in `theporndb/solo-reads` by `walkDayPage`
  (`queueStudioReads`) and read one a step by `windowStep` (`readNextStudio`) before its page; a
  Studio ThePornDB will not answer for is dropped with no verdict; on On the list is emptied). The
  colon test compares with `plain`.
- **Seams to reuse:** `creatorSiteLeftOut(host, scenes, {recentDaysWalk, choice})`;
  `singleCreatorStudios` (cached verdicts, no request) for any other keep.
- **Decisions:** rule A is equality only (the issue's wording); its recall recomputed for equality
  (spec: 28 of 72 day-A Scenes, 16 of 32 Studios read, 1 studio Scene). A Studio not read yet counts
  as a studio (its first Scenes the walk meets are kept and roll off); fewer than 4 Scenes is no
  creator verdict, read again in 14 days; "Off" applies B's cached verdicts to lookups too.
- **Review fixes:** the flag turned round (`recentDaysWalk`); the Local-file case is tested (it was
  kept already: the keep's `localFiles` path takes a Scene with a file whatever the creator rule);
  the feed's order; a failing Studio read no longer stops the walk; `underAnother`; Studio wording.
- **Near Matching:** the feed's Match is unchanged; only what it keeps after a Match, and when.
- Settings key changed kind: `creatorSites` bool → select (values chosen so saved booleans show).
  Studio ref field added: `underAnother` (not a kind item field). No manifest permission.

## #70 Status page, user guide and the final review (2026-12-20, spec docs/stashdb-scopes)

- **Built:** `src/scope/status.ts` `scopeRows(host, settings, {stashdb, unchosen, inEther}, now)`
  gives the Status page's "StashDB's Scope" row and the removal rows ("Removing untouched Scenes"
  while a pass runs, "Scenes looked up and kept", "Removed in the last pass", "Due to leave"), all
  from one read of `scope/state`. The removal task's pass now tallies `inScope`, `lookedUp` and
  `dueCount` per page and writes `last.{inScope, lookedUp, due, listed}`; `readScopeState` and
  `ScopeState` are exported. `due.ts` `dueListed(draft)`.
- **Docs and the review:** README's "How it works" and requirements, the user guide (What it does,
  What you need, Which to choose, the three Scopes with trade-offs, Build, Settings in the tab's
  order, the Status rows, Known limits "What Ether cannot tell the add-on", Other Ether apps), the
  help of StashDB's Scope (Tag's page, Favourites), Released from (year) (looked up, not out of
  reach), Keep untouched Scenes for (its source's Scope), ThePornDB Studios to always import (taken
  off: the Rolling window), set-up's closing line, and the checklist's ThePornDB texts (no Studio
  from its Releases alone; creator sites only when looked up).
- **Decisions:** the creator-sites choice is not on the Status page (it shows no ThePornDB
  setting). No kind item field, manifest permission or setting added. Matching unchanged.

## #58 final review fixes (2026-12-20, spec docs/stashdb-scopes)

- **Behaviour:** `scope/seen/<2 hex>` and `scope/played/<hex>` are bucketed by FNV-1a of the whole
  id (`fnvBucket`/`fnv1a`, `local/store.ts`), as `releases/` is: StashDB's UUIDv7 ids crowded every
  record into `scope/seen/01`. The screenshot route notes no opening (list cards); FindScene and
  the stream do, both sources. `/ether/configure` calls `noteScopeBeforeSave` (`scope/removal.ts`):
  it writes `scope/state.applied` from the old settings while they kept every StashDB Scene, so a
  narrowing from the whole says "Narrowing the Scope". "Due to leave" reads `last.next` (listed and
  past its last day by the next pass), the rest "later". `keepUntouchedDays` help: by date, the
  longer of it and the Days of recent Scenes.
- **Renamed (stored):** `scope/ether/<viewer>`'s `used` is `touched` (also `sweepDuePages`' answer);
  the task ids `stashdb-on-demand` and `theporndb-on-demand` are `stashdb-lookups` and
  `theporndb-lookups` (v1.0.0 had neither). No migration: only unreleased builds wrote them.
- **Seams to reuse:** `catalogue/scope.ts` `scopeHoldsAll(scope)` (the one "StashDB is not whole",
  a type guard; `stashDbAllKept(settings)` over it) and `inScopeByDate(scope, day, today)` (the
  build's date rule, `recentFrom`); `readSettings` everywhere in the feature; `numbers.ts`
  `count(k, noun)`; `lookups/lookups.ts` `BACKGROUND_SCENES` (250, both sources' Background depth),
  `askNamed`, `askStepEnd`; `lookups/wait.ts` (`pause`, `LEAST_FETCH_MS`, moved from
  `theporndb/client.ts`); `stashdb/history.ts` `WalkedScene`; `thePornDBHistoryWalks(host, ignoring)`.
- **Decisions:** an always-imported Studio's Scenes are ThePornDB's Scope, kept by the removal's
  `judge` alone, not Touched (`touchedCheck` ignores walks wanted only for `"always"`), as CONTEXT
  says. `touchedCheck` was already built once a step (a step is one page of 1,000); keeping it
  across steps would need storage, so left. Removed: `ON_DEMAND_SCENES`, on-demand.ts's and
  touched.ts's unused re-exports. No kind item field, manifest permission or setting added.

## #88 Settings that work in Ether's drawer, and short help texts (2026-12-20, spec docs/stashdb-scopes)

- **Number defaults:** `recentDays` and `keepUntouchedDays` declare `default: 30` in the schema
  (Ether's drawer draws an unset number as 0 and cannot save one empty). `rollingWindowIn` reads
  unset or 0 as `DEFAULT_KEEP_DAYS` (30), no longer the Recent days. `recentDays` keeps 0 as "none"
  (the Owner's off switch, `min: 0`); unset reads 30 as before. No help says what an empty number
  means.
- **Removed:** "ThePornDB Studios to always import" (`alwaysImportStudios`), with
  `ALWAYS_IMPORT_SETTING`, `ALWAYS_REASON`, `ALWAYS_KEY` (`theporndb/always`), `followAlwaysImport`,
  `alwaysImportOptions` and its picker route, the removal's always-list Scope, and the Status row's
  "always" count (now "ThePornDB Favourite Studios imported", one number). `thePornDBHistoryWalks(host)`
  lost its `ignoring` argument: every wanted ThePornDB walk is Touched. No migration (never shipped):
  a walk an earlier build wanted for `"always"` stays wanted, and so Touched.
  `test/theporndb-favourite-studio.test.ts` shows a Viewer's Favourite does the same on a
  ThePornDB-only install and with both keys.
- **Short texts:** every field help, group description, set-up step body (manifest), the wizard's
  intro and closing, and the Status checklist's instructions rewritten to a sentence or two;
  `test/settings-schema.test.ts` bounds them (help 160, group description and step body 200,
  checklist 200, Markdown links counted by their words). Dropped details went to the user guide
  (local scan settings now have their own lines there).
- **Decisions:** no kind item field, manifest permission or setting added; one setting removed
  (unreleased). Matching unchanged.

## #90 Settings shown only when they apply (2026-12-20, spec docs/stashdb-scopes)

- **Built:** Released from (year) has `visibleWhen: {key: "stashdbScope", in: ["fromYear", null, ""]}`;
  `stashdbScope` declares `default: null` so Ether serves an unset Scope as null (an absent field
  hides every field naming it). Ether stores that null on a save; `scopeIn`/`chosenIn` read it as
  unset (tests added in `test/stashdb-scope.test.ts`).
- **Not hidden, and why:** Days of recent Scenes and Keep untouched Scenes for apply to ThePornDB
  whatever StashDB's Scope, and a condition names one field; ThePornDB's creator sites, JAV and movies
  cannot follow its token, as the drawer drops integration-owned fields (the two keys) from the
  values it decides by (`publicPluginSettings`). Hint providers', Packs' and the Local editor's
  children as before.
- **Seam:** `test/settings-visible.test.ts` evaluates the schema as Ether does, on the drawer's and
  set-up's values, for each key set, Scope, and a v1 install with no Scope. Ether facts in the
  `ether-plugins` skill, pages-and-ai.md.
- **Decisions:** no kind item field or manifest permission added; one setting default declared (null).
  Matching unchanged.

## #92 Scopes 15: the settings laid out as a whole, ThePornDB on its own tab

- **Built:** five tabs, no `advanced` group: Catalogue (`catalogue`), What to import (`import`),
  ThePornDB (`theporndb`), Playing Scenes (`playing`), Local files (`local`). Fine tuning's fields
  went where they belong (hint switches and Packs' numbers under their switches, Performers screens
  list after the genders, Local files' own tab). "Only with a ThePornDB API token" is the ThePornDB
  tab's description and set-up step 2's body, no longer each help. Reasoning per field: spec,
  "The settings' layout (#92)".
- **Seam:** `test/settings-schema.test.ts` holds every key's kind, default, options and bounds
  literally (v1.0.0's and those added since) and each tab's labels in order;
  `test/guided-setup.test.ts` holds step 2 as the first three tabs' fields in tab order.
- **Strings that name a tab:** the checklist's step 2 (`status/setup.ts`), `SCOPE_UNCHOSEN_TEXT`
  (`catalogue/scope.ts`), `NO_NEW_DAYS` (`catalogue/sync-now.ts`), the Local editing refusal
  (`local/stashflow-edit.ts`).
- **Decisions:** no setting key, kind, default or value meaning changed; group ids changed (Ether
  keeps nothing by them). No kind item field or manifest permission added. Matching unchanged.

## Scopes 16: Performer search across sources (2026-12-21, spec docs/stashdb-scopes)

- **Diagnosis:** on non-whole StashDB Scopes (`recent`, `fromYear`), `catalogueQuery` always excluded
  `inLibrary: "no"` and `findPerformers` filtered out `performers/hidden` (`performer-presence.ts`),
  hiding every StashDB Performer without a held Scene even though opening their page looks up their
  Scenes. With both keys saved, `FindPerformers` never asked ThePornDB and `FindPerformer` skipped
  live lookup for unpaired `tpdb-` Performers.
- **Built:** `catalogueQuery` takes `hideUnheld = true` (when `false`, drops `inLibrary: "no"` and
  filters `sceneCount: ["1..1000000"]` unless `scene_count` is asked). `findPerformers` reads
  `stashDbAllKept(settings)`, skips `performers/hidden` on non-whole Scopes (filtering only
  `scene_count > 0` unless `scene_count` is set), and accepts `answerBy`. On non-whole Scopes, plain
  name searches (`canAskStashDbLive`: `q`, `name`, or `aliases`, no `scene_count`, supported sort,
  no `IGNORED_BY_STASHDB` filter) query StashDB live first even when `performersReady` is true,
  falling back to `cataloguePage` only on `StashDBError`. `askStashDb` (`src/stashdb/lookups.ts`)
  queues StashDB lookup asks from `findPerformer` and `findStudio` on non-whole Scopes (once the row is found), and
  `findTags` passes `allKept` as `hideEmpty` so Tags with 0 held Scenes stay visible on non-whole
  Scopes. `presenceDue` returns `false` on non-whole Scopes. With both keys saved,
  `thePornDBPerformerExtras` (`src/stash/theporndb-directory.ts`) appends ThePornDB-only Performers not already on StashDB on name searches (`q`, `name`, `aliases`) without StashDB-only filters
  or random sort, respecting gender filtering, pace, cooldown, 10-minute kept answers and `answerBy`, scanning from page 1 so offsets match the kept stream, and remembers
  their names and numeric ids. `FindPerformer` resolves an unpaired `tpdb-` Performer live whenever
  a ThePornDB token is saved.
- **Seams to reuse:** `thePornDBPerformerExtras`, `catalogueQuery(..., hideUnheld)`, `askStashDb`.
- **Decisions:** no kind item field, manifest permission or setting added. Matching unchanged.

## #95 Scopes 17: Per-source settings tabs and split Days of recent Scenes (2026-12-21, spec docs/stashdb-scopes)

- **Built:** replaced `catalogue` with `stashdb` ("StashDB": Scope, Released from (year) visibleWhen
  `["fromYear", null, ""]`, `recentDays` visibleWhen `"recent"`, StashDB API key). Moved
  `keepUntouchedDays` to the end of `import` ("What to import", help says either source). Added
  `theporndbRecentDays` ("ThePornDB's days of recent Scenes", 0..365, default 30, 0 = none) at the
  top of `theporndb` ("ThePornDB", keeping `"Only with a ThePornDB API token."` once in the tab
  description). **Playing Scenes** and **Local files** unchanged.
- **Migration:** kept `recentDays` as StashDB's key (no orphan key in Ether's Advanced tab). Added KV
  marker `scope/recent-split` (written on `POST /ether/configure`, listed in `src/storage.ts`).
  Before settings are saved after the split, `thePornDBRecentDaysIn(settings, splitSaved)` falls
  back to a saved `recentDays` when `theporndbRecentDays` is unset or at Ether's overlaid schema
  default (30). `theporndb/widening.ts`, `catalogue/sync-now.ts` and `scope/removal.ts` read each
  source's own Recent days and `keptByDateDays`.
- **Strings and docs:** updated `SCOPE_UNCHOSEN_TEXT`, `NO_NEW_DAYS`, `status/setup.ts`,
  `manifest.json` step 2 body/fields, `CONTEXT.md`, `README.md`, `docs/user-guide.md`,
  `docs/stashdb-scopes/spec.md`, `CHANGELOG.md`.
- **Decisions:** one setting key added (`theporndbRecentDays`); `recentDays` kept for StashDB;
  no kind item field or manifest permission added. Matching unchanged.

## #98 Fix local file scan infinite loops and Background work 12h timeout (2026-12-21)

- **Zero-progress budget loops:** in `src/local/scan.ts` (`run.folders`, `run.queue`, `run.relook`,
  `run.relookOnThePornDB`, `reshape`, `splitEarlierParts`), `src/local/moves.ts` (`probeForMoves`),
  and `src/local/frames.ts` (`takeFrames`), ensured each loop processes at least one item before
  checking the 4 s `CALL_BUDGET_MS` deadline. Added `framesAfter` cursor to `ScanRun` and
  `{ after, onCursor }` to `takeFrames` so frame capture resumes past already-checked Local Scenes
  (not advancing past `rate_limited`).
- **Hash and probe wait caps:** exported `PHASH_TIMEOUT_MS` (5 min), `MD5_STALL_MS` (5 min),
  `MD5_MAX_MS` (30 min), and `HASH_SLOT_WAIT_MS` (10 min) in `src/local/claim.ts`; `hashJob` tracks
  `{ id, startedAt, lastBytes, lastProgressAt }` on `ScanRun.hashing`, calls `folders.hashCancel`
  when timed out, and bounds busy-slot waits via `ScanRun.hashSlotWaitAt`. Added
  `MAX_PROBE_RATE_WAITS = 3` (`ScanRun.moveProbeWaits`) for `probeForMoves` `rate_limited` waits in
  `src/local/scan.ts`.
- **Clean Background work exit:** exported `WORK_MAX_RUN_MS = 10 * 60 * 60_000` in
  `src/work/job.ts`, tracked `startedAt` on `Carried`, and returned `done: true` cleanly once
  elapsed both while idle-waiting and after stepping a task while work remains.
- **Tests:** added `test/local-scan-bounds.test.ts` covering all three classes of bounds.
- **Decisions:** no setting key, kind item field, or manifest permission added. Matching unchanged.

## #99 Scopes 18: Move What to import after ThePornDB and clarify Last N days wording (2026-12-21, spec docs/stashdb-scopes)

- **Built:** moved `theporndb` before `import` in `settings.schema.json` and reordered set-up step 2
  `fields` in `manifest.json` (`stashdb`, `theporndb`, `import`, `playing`, `local`). Relabelled
  `stashdbScope`'s `"recent"` option to `"Last N days (set below)"`, `recentDays` to
  `"Days to import"`, and `theporndbRecentDays` to `"ThePornDB's days to import"`, updating their
  descriptions without changing any key, kind, default, min, max, option value, or `visibleWhen`.
- **Status and set-up copy:** updated `src/scope/status.ts` (`"Last 30 days: 3 Scenes"` /
  `"Last 0 days (none)"`), `src/catalogue/scope.ts` (`SCOPE_UNCHOSEN_TEXT`),
  `src/catalogue/sync-now.ts` (`NO_NEW_DAYS`), `src/status/page.ts` (row `"new-scenes"`), and
  `src/status/setup.ts` (`NEW_SCENES`, ThePornDB-only step 2, `nothingYet`). Updated `README.md`,
  `docs/user-guide.md`, `docs/stashdb-scopes/spec.md`, and `CHANGELOG.md`.
- **Decisions:** no setting key, default, kind item field, or manifest permission changed.

## #102 Scopes 19: Align StashDB and ThePornDB settings wording (2026-12-21, spec docs/stashdb-scopes)

- **Built:** updated `settings.schema.json` to align the `stashdb` and `theporndb` tab descriptions
  (`"Which <source> Scenes are imported ahead..."` / `"Only with a <source> API key/token..."`),
  relabelled `recentDays` to `"StashDB's days to import"`, and removed redundant `"On Last N days: "`
  and `"With From a year on: "` prefixes from `recentDays` and `importFromYear`. Kept `"On:"` on
  off-by-default bool switches (`jav`, `movies`), and kept every key, kind, default, min/max, option
  value, and `visibleWhen` unchanged.
- **Docs and tests:** updated `src/catalogue/scope.ts`, `CONTEXT.md`, `docs/user-guide.md`,
  `docs/stashdb-scopes/spec.md`, `CHANGELOG.md`, `test/settings-schema.test.ts`, and
  `test/settings-visible.test.ts`.
- **Decisions:** no setting key, default, kind item field, or manifest permission changed.

## #104 Scopes 20: Make StashDB's Performers database opt-in (off by default) (2026-12-21, spec docs/stashdb-scopes)

- **Built:** added `importPerformers` (`"StashDB's Performers"`, bool, default `false`) to the
  `stashdb` group in `settings.schema.json` and set-up step 2 `fields` in `manifest.json`. Exported
  `IMPORT_PERFORMERS_SETTING`, `importPerformersIn`, and `readImportPerformers` in
  `src/catalogue/performers.ts`; gated `importable`, `performersReady`, and `performersPage` on
  it. In `src/stash/directory.ts`, gated `readHidden` on `readImportPerformers` so stale
  `performers/hidden` does not hide live results when toggled off, and updated the
  `IGNORED_BY_STASHDB` error message to mention turning on **StashDB's Performers** in settings.
  Kept existing `performer` items and `performers/state` intact on toggle-off.
- **Tests and docs:** added opt-in tests in `test/performers.test.ts`; updated
  `test/settings-schema.test.ts`, `test/settings-visible.test.ts`, `test/build-timing.test.ts`,
  `test/performer-search-sources.test.ts`, `test/background-work.test.ts`,
  `test/background-work-upkeep.test.ts`, `test/background-work-catalogue.test.ts`,
  `docs/user-guide.md`, `docs/stashdb-scopes/spec.md`, and `CHANGELOG.md`.
- **Decisions:** one setting key added (`importPerformers`, default `false`); no kind item field or
  manifest permission added.

## #106 Scopes 21: Show and run StashDB's Performers only on The whole of StashDB (2026-12-21, spec docs/stashdb-scopes)

- **Built:** added `visibleWhen: { key: "stashdbScope", equals: "whole" }` to `importPerformers` in
  `settings.schema.json`. Gated `importPerformersIn(settings)` on `stashDbAllKept(settings)` in
  `src/catalogue/performers.ts` so non-whole Scopes never import, sync, or read the Performer
  catalogue even if `importPerformers: true` was previously saved. Clarified the `performersStep`
  early-return message and `IGNORED_BY_STASHDB` error in `src/stash/directory.ts`.
- **Tests and docs:** updated `test/settings-visible.test.ts`, `test/performers.test.ts`,
  `test/performer-search-sources.test.ts`, `docs/user-guide.md`, `docs/stashdb-scopes/spec.md`, and
  `CHANGELOG.md`.
- **Decisions:** no setting key, default, kind item field, or manifest permission added.

## #108 Direct link to the Stash app in guided setup's Connect an app step (2026-12-21)

- **Built:** updated the `stashflow` setup step in `manifest.json` so `link` is
  `/apps/plugin:community.fizzwhirl.stash-apps:stash` and `linkLabel` is `"Turn on Stash in Apps"`.
  Ether v0.4.1's `web/src/pages/apps/Apps.tsx` opens the matching app tab even while disabled.
- **Tests and docs:** updated `test/guided-setup.test.ts`, `docs/user-guide.md`, `upstream/contract.md`, and `CHANGELOG.md`.
- **Decisions:** no setting key, default, kind item field, or manifest permission added.

## #110 Scopes 22: Moving from 1.0 needs a reinstall (2026-12-23, spec docs/stashdb-scopes)

- **Also logged here:** e7f8ed9 (2026-12-22, no ticket) removed the `performer` kind, `importPerformers`
  and the Performers update, and made the directory lists fill each page after their filters.
- **Measured:** on a throwaway Ether v0.4.1, updating 1.0.0 to the build without that kind answers HTTP
  400 "kind was removed", with `replaceLibraries: true` too; 1.0.0 stays installed. Uninstall then
  install works, with settings at their defaults.
- **Built:** docs only (CHANGELOG, README, user guide, spec, ADR-0009). The Owner chose the reinstall
  over keeping an unused `performer` kind. The next release is a major version (2.0.0).
- **Left:** the code and tests that read a v1.0.0 install's data (`scopeIn`'s unset Scope with a year,
  `test/v1-upgrade.test.ts`, `scripts/v1-fixtures.*`) no longer have an install to serve.

## #113 Scopes 23: Remove the code that only read v1.0.0's data (2026-12-23, spec docs/stashdb-scopes)

- **Removed:** the unset Scope read as v1 read it (`chosenIn`, `buildStarted`; `scopeIn` is now null for
  unset, unknown, or a year missing, and `stashDbScopeUnchosen` is that alone); ThePornDB's fallback to
  `recentDays` (`scope/recent-split`, `splitSaved`, `noteRecentDaysSplit`); a boolean `creatorSites`;
  `test/v1-upgrade.test.ts`, its fixtures, `scripts/v1-fixtures.*`. Released from (year) shows only on
  From a year on.
- **No Scope, by install:** ThePornDB alone: as before, and nothing names the Scope. Both keys: ThePornDB's
  days are walked, nothing of StashDB is built. A Scope cleared after a build: before, it read as the whole
  and kept syncing; now it stops, keeps every StashDB Scene, and the Owner is told to choose.
- **Built for that last case:** the Status page's next sync reads "Waits for StashDB's Scope", and
  `catalogueWanted` settles StashDB's card from "loading" (`settleWhileOff`), as when the card is off.
- **Kept:** `"default": null` on `stashdbScope` (Ether's jump to a setting it hides follows
  `data-setting-controller`, drawn only while the named value is present: `SchemaForm.tsx`,
  `SettingFocus.tsx`, v0.4.1); `keepUntouchedDays` 0 read as 30; `ITEM_SHAPE` rewrites; `filterKey`'s form.
- **Tests:** a test whose install has StashDB built sets `stashdbScope`; ThePornDB's days in tests are
  `theporndbRecentDays`. No kind item field or manifest permission added.

## #116 Background work: ThePornDB's tasks take turns of its pace (2026-12-23)

- **Seen on live:** New Scenes from ThePornDB had every turn, ThePornDB sync and New releases none for
  hours. A refused step came back a whole gap (3 s) after its refusal, always just after the winner.
- **Built:** a refused step comes back after `retryInMs` and says so (`TaskStep.refused`, from
  `thePornDBWaiting(…).wait`); the job marks `refusedSince` from it. Within a level the longest refused
  goes first, and one refused for over two minutes counts as level 1 (`chooser.ts`, rules 2 and 3). Overdue counts from `refusedSince`.
- **Decided:** upkeep alternates with the level-1 first import (it waited for it by design, #45), so
  the import is slower while they have work.
- **Both keys:** ThePornDB Scenes into StashDB (a request for each held Scene) would take half the import's
  turns, so its run starts by itself once the days to import are walked; Run now still starts it.
- **Tests:** `test/theporndb-turns.test.ts` gives a request 700 ms; with instant requests the fault does not show.

## #119 New releases: a name two ThePornDB Performers share (2026-12-23)

- **Seen on live:** "130 left to match" for hours, though the feed had its turns: `scenesOn` asks
  ThePornDB once a Performer, and a call has one turn, so the first was asked again for ever
  (a Hint provider's numbered Scene with several Performers too).
- **Built:** `daysMatches` (`playback/feed.ts`) keeps each Performer's Matching Scenes on the queued
  release (`days`). StashDB still answers all in one request.
- **Rule for the next lookup:** a step needing several paced requests keeps what each one answered.

## #121 Performer, Studio and Tag lists to their end; Performer sorts with ThePornDB alone (2026-12-23)

- **Found in review:** a list with rows left out was read from the source's first page each time, 20
  pages at most, so it ended early (page 81 of 6,000 Performers); Favourites, rated rows and Scene
  count lists repeated rows after one that was gone; random pages were short; rated rows ignored the
  Scene count filter; a both-keys Performer search repeated ThePornDB rows from page 2.
- **Built:** `stash/list-places.ts`, one fill loop for all of them: each batch read notes how many rows
  came before it, so a page goes on from there. A jump far past the known places starts at an estimate.
- **ThePornDB's `/performers` orders, measured:** `asc_name`, `desc_name`, `recently_created`,
  `reverse_created`, `recently_updated`, `reverse_updated`, `most_relevant` answer; `recently_birthed`
  and `reverse_birthed` are in its spec and answer 422. None is by popularity.
- **Decided:** most popular is by Scenes in the Catalogue (`theporndb/popular.ts`), counted with the
  held Scenes at each sync's end, with names and pictures from the items: a row asked of ThePornDB
  would cost 3 s each.
- **Left:** a page that needs more ThePornDB requests than a Viewer's time allows (only a rare gender
  shown, about four requests an answer) still comes short; birth date was asked for and is refused, as above.
## #122 Scopes 26: JAV among movies, Trending without StashDB, Local Scenes' photos, New releases' last faults (2026-12-23)

- **JAV among movies:** `sceneKindOf` (`theporndb/jav-movies.ts`) reads a movie whose title starts with its
  `external_id`'s product code as a JAV title. New item hint `listedAmongMovies` (no kind item field), read by
  `listOfItem`, the one place that says which list answers a kept Scene by id. `/movies` is walked only with
  movies on; such a title is kept only with JAV on too. No released version wrote one as a Movie, so no
  migration: one a test install holds becomes JAV when next kept, else stays as it is.
- **Trending:** `listGroups` leaves it out without a StashDB key (`GroupContext.stashdb` stands for one in tests).
- **Photos:** `stash/performer-photos.ts` asks StashDB for a page's Local Scene Performers (`performersById`,
  two requests of 50 at most, remembered a day an instance), so Local Scenes saved before have them too. Asked beside the Studio logos,
  with 2 seconds to answer; a failure is remembered 5 minutes.
- **Feed:** a release ThePornDB answers badly for goes to `FeedState.putBack` with a `retryAt` (5 minutes, then
  hourly), so neither the queue nor the run waits for it; it is given up at a third bad answer or later, more than
  24 hours after the first. Two different releases in a row stop all asking of ThePornDB for as long (`bad.until`), and
  what needs it meanwhile is put back uncounted; StashDB is still asked. The review found why a count alone will
  not do: with `/scenes` failing and `/performers` answering, good releases were gone within the hour. An outage of
  over a day can still cost the releases asked about in it. With `MAX_QUEUE` waiting the indexers are not read.
- **Code search:** with JAV and movies both on, `/movies` is searched after `/jav` found nothing
  (`codeSearchesDone` counts the answered searches of both). A search is noted only when it found nothing.
- **Tests:** the Local file tests ask Play again (`resolve`); Play on a folded Local Scene answers the Scene it became.
## #125 Ether v0.4.2's hidden items, 3D Releases and artwork links (2026-12-23)

- **`minEther` stays 0.4.1:** each is told apart by `frontend.artURL` (`servesStoredArt`) or ignored by the older
  Ether. #126 holds what cannot be (set-up fields by source) and drops `directVersion`'s VR branch with it.
- **`allowStereo` on the resolve reply, not the item:** the item flag would need every VR Scene written again.
- **Local Scenes written on v0.4.1** get their frame as artwork at the first scan's end after Ether is updated
  (`STORED_ART_SHAPE`). Items already hidden then are not written again: Ether's own library lists them until they are.
- **Watched time not adopted** (`frontend.reportPlayback`): Ether counts a play on it, and StashFlow's `SceneAddPlay`
  counts the same one (`kinds.played`), so a play would count twice.
- **Checked on a throwaway v0.4.2-beta.10** with a stand-in for StashDB: the frame in Ether's library, Kodi's two kinds
  of picture opened with no sign-in, a Missing file's Scene unlisted and back, and #126's conditions. Not checked: a 3D Play.

## #126 Ether v0.4.2 required, and settings shown by source (2026-12-23)

- **The Owner's decision:** the feature branch asks for v0.4.2-beta.10 (`minEther`, both pins); stable v0.4.2 is pinned
  before it merges into main.
- **Dropped with v0.4.1:** `servesStoredArt`, `STORED_ART_SHAPE` (now `LOCAL_SCENE_SHAPE` 2) and `directVersion`: a VR
  Scene's Direct names nothing, and the resolver's `allowStereo` lets its 3D Releases play, the fallbacks too.
  As for any Scene, Ether first reopens what last played (15 minutes, or while its NZB is kept), so a Local file added
  since waits for that. A reply Ether cached before the update lacks `allowStereo` for up to 15 minutes.
- **One gap:** a field takes one condition, so with the StashDB key removed later, the saved Scope still shows its year or
  its days.
- **`ether-watch` follows stable releases only:** run on main, it reads main's own pins.

## #130 A scan saves only its next files (2026-12-23)

- **`local/parked.ts`:** a long list of `ScanRun` keeps its next 50 entries in `local/scan`, the rest 50 a key, each
  written once: the waiting files (`queueParked`, counted by `filesWaiting`) and the relook's Local Scenes for ThePornDB
  (`relookParked`). A new list worked through a request or a hash job at a time goes the same way.
- **Order:** keys, then the state naming them. Keys stay until the next scan starts: the page's buttons write back a state
  read a moment before, which may name a key taken since. A key whose read fails is tried again, never passed over.
- **Measured in the tests** (4 polls a hash job): about 25 KB saved a file at 100 and at 400 files; before, 45 KB and 169 KB.
- **Not changed:** the listing's own calls and the move probes still save the whole list, a few calls a scan.

## #132 StashFlow v1.47.0, and JAV and movies tried on a real install (2026-12-23)

- **StashFlow v1.47.0:** its new calls (`FindPerformerLegacy`, `FindSceneLegacy`, `PerformerIdentity`, `SceneAssociations`,
  the scrapers' legacy ones) are for Stash before v0.31 or its tagger, which saves nothing here. Its new image rows on a
  Performer's, Studio's and Tag's page ask `findImages`, answered empty, and are then not drawn.
- **A JAV title's copy among ThePornDB's movies is never kept** (`keptKind`; before, kept with both switches on): 23 of 23
  found on a throwaway install had their `/jav` twin, so each showed twice.
- **A search reads `/jav` and `/movies` in the Viewer's request** with ThePornDB alone (`on-demand.ts`, `otherLists`):
  before, `SSIS-196` answered nothing until Background work ran, up to 15 minutes later. It waits for the pace only while
  nothing is found, or for a product code's JAV titles; waiting always made a third search in a row take 9 s. A search's ask is keyed by the lists it reads too (`searchLists`):
  words searched before a switch was on stayed "done" for a day.

## #134 Movies Matched by title, volume and Studio (2026-12-23)

- **`matching/movie.ts`** answers for a Scene whose facts say `movie` (Scene type Movie), before the code shortcut and rule
  (f), and for a file's own name in a Favourite's Pack. Play itself opens no Pack for a movie (`isPackFor`). Measured in `docs/research/release-matching.md`, "Movies".
- **A volume whose Release names neither Studio nor year** is taken only when the movie has a running time (`timed`):
  Play's length check then tells two Studios' films of one title apart.
- **Not done:** the recent-release feed looks no movie up, so a movie becomes Available by a Play or by being prepared ahead.
  Two of ThePornDB's listings of one movie both Match a Local file, which is then identified as neither.
- **A movie's one wave of searches waits up to 8 s** for every indexer: at 3 s a throwaway's Play missed Releases the harvest had.
- **Kleverig's two Japanese sections** (30 and 31) were read on a throwaway: 17 Threads in 400 days, all in 31, all films, no
  product code. They bring no JAV title a Release.

## #136 A source's tab says it is not connected; stricter movie Matching (2026-12-23)

- **A tab cannot be hidden** (Ether v0.4.2-beta.10: a group takes no `visibleWhen`), so each source's tab starts with a
  `readonly` field drawn only while its key is not saved (`visibleWhen … equals: false`; Ether serves false for a missing key).
- **Movie Matching** reads every bracket, before the title too: a tag in capitals, or the Studio's with no Performer of the
  movie and no number. `X` alone is no tech word; only a number at a title's end is its volume.

## #138 Prepared ahead never stands in for a real search (2026-12-24)

- **`savedOnly`** on a prepare run (`PackRun`, `SearchState`, `PackSearchState`) marks Background work's searches, which Ether
  answers from saved results since v0.4.1. The caller says so (`prepareCall`'s last argument), not Ether's skip reasons, which
  are display sentences. Such a run that finds nothing leaves the Scene's record as it was (`nothingSaved`), one that finds
  something sets no `searchedAt`, and a Play starts a run of its own in its place.
- **"Nothing found" at Play needs a search** (`resolve` reads `searchedAt`, not `checkedAt`): a feed or saved Release that a
  check put aside left the Scene unsearchable for an hour. Saved results join a record's Releases (`besideKept`), never replace them.
- **A Local-file Scene a Viewer opened with nothing found** waits an hour in `prewarm/state` (`askedNothing`).
- **Pack searches made that way are never kept** (`packSearch`), even with results: kept a day, they stood in for a Play's.
- **On live, 2026-12-23:** of 43 Scenes Prepared ahead, 5 ended with a Release that plays; the recent-release feed alone had
  given 75 Scenes theirs.

## #140 Fewer settings for preparing ahead (2026-12-24)

- **`prepareAhead`** (a switch, `preparesAhead` in `prewarm-queue.ts`) took the place of `prewarmPerDay`; `PREWARM_PER_DAY`,
  `LISTINGS_PER_FAVOURITE` and `RESCAN_MS` are fixed. The limits guarded indexer searches Background work no longer makes (#138).
- **Off** stops queueing at every caller and the work itself; Scenes a Viewer opened (`asked.ts`) go on.

## #151 Vela is a supported app (2026-12-24)

- **`onSceneItIsNow`** (`playback/now-of.ts`: a Merged Scene's twin, a folded Local Scene's target) stands in front of both `resolve` and `prepare`: the job must write its record
  under the id Play reads.
- **`browse.sorts` are what Vela lists, not what the add-on may ask:** `index` and `rating` are gone from them, and StashFlow's
  length sort still asks `index` (Ether v0.4.2-beta.10 checks only `field:` sorts, `host_kinds.go:648`).
- **The Studio is a search field**, so a Title filter's text reads it too, as it did Tags and Performers.
- **Not found:** why Ether shows no Continue row for a part-watched Scene, though its page resumes it.

## #154 Studios of one name at two addresses (2026-12-24)

- **After the first full Merge on live** (1,477 Merged, 7,082 held) 455 Scenes still showed twice; 255 were of a Studio of the
  same name whose addresses differ, 125 of Studios named differently (`Nubiles` and `Nubiles.net`, a network for its site), most of the rest listed twice by ThePornDB.
- **`nameOnly`** is kept with the pairing, so one kept without it is asked again. Used only when no Studio agrees on name and address.
- **Two StashDB Scenes that Match still refuse the Merge**, though only one has the title: as for a Studio paired by its address.

## #156 A search's StashDB lookups together (2026-12-24)

- **Measured on live:** a new search took 10 to 14 s; each looked up 13 to 49 new Performers and 1 to 7 new Studios on StashDB, one by one.
- **`askTogether`** (`http-many.ts`) sends six at once, Ether's cap a site, and each group's answers are written before the next is asked.
- **`partly`:** a keep in a Viewer's request leaves out only the Studios StashDB failed on. Asking 12 Studios at a time, one failure lost them all.
- **Simulated** at 450 ms a request, a page of 25 with every Studio and Performer new: 6.8 s and 25 kept, from 14 s and 14 kept.
- **Left as it is (the Owner's choice):** a search still reads ThePornDB's pages after StashDB's Scenes fill the page.

## #158 A Merge run starts with no old proposal (2026-12-25)

- Found by the review before an install: the daily check's loose proposals were still there when Run now started the run again, and the run
  Merges on one proposer alone. Its first step now drops all but those of Scenes already Merged.

## #164 A query's cost has a limit, workflows keep no token (2026-12-25)

- **`collect`** reads each fragment once for one object. 26 levels of fragments, each spreading the next twice, took seconds
  and each further level doubled it; fragments that are cyclic or very long chains are read whole, with no depth limit.
- **Checkouts keep no token** (`test/workflows.test.ts` holds every workflow to it). A step that pushes runs `gh auth setup-git`: git then asks
  `gh`, which answers with that step's `GH_TOKEN` and stores nothing.
- **The Claude action at v1.0.298** puts its app token in origin's address before Claude runs (`git-config.ts`, `replaceCheckoutCredentials`). It clears
  checkout's token from `include.path` files only, and checkout v7 names its file by `includeIf.gitdir`, so that token stayed
  usable beside it. Its tag mode (`claude.yml`) fetches the pull request's head before that, so a private repository would need a token there.
## #161 Recheck covers ThePornDB's Scenes (2026-12-25)

- **Recheck asks no Catalogue source.** It asked StashDB alone for the Scene, so a ThePornDB Scene stayed Available for good and the task needed
  the StashDB key. It now reads Ether's own item (`heldSceneItem`) and hands it to `checkLength` and `settle` (`{ item }`), for both sources alike.
- **Why not `installSources`:** each ThePornDB Scene would cost a turn of the pace the sync and Viewers share, and `sceneToItem` of ThePornDB's
  answer loses the StashDB Tags and Performers the keep paired, shows a Merged Scene's hidden item again, and brings back a removed Scene.
- **A read or write that fails** keeps its Scene for the next call, behind the others (`unmark`, `probe`). `UNMARK_PER_CALL` counts Scenes looked at.
- `recheckStep` no longer takes a StashDB client. The task has no `sources` line: that names keys all needed, and Recheck needs either.
- No kind item field or manifest permission added.
## #160 What kept a Merged ThePornDB Scene keeps its StashDB Scene (2026-12-25)

- **The fault:** the removal judged the StashDB Scene by its own id. On live, up to 486 of 1,477 Merged were to go from 2026-12-26.
- **`mergedIntoScene`** (`merged.ts`) reads the redirects the other way, strictly, once a step and only when asked; `touchedCheck`
  and `judge` use it. One listing on an install that never Merged. The hidden item is read back for its Favourites, but its
  `localFile` mark is not counted: its files are the StashDB Scene's.
- **No repair pass:** `judge` reads the Merged ids' lookup records through the redirects, so Merges by any build are covered, and
  no write races a Viewer's. `carryLookedUp` (`seen.ts`) is a new Merge's.
- **Turns:** `turns.ts` knows a third, `removal`, which never steps beside `merge`.
- **`local/leave.ts`** leaves the Scope's date to the removal (`withoutScopeDate`), as every walk does.

## #165 A failed storage or settings read never counts as empty (2026-12-25)

- **`kvRecords(fits, empty)`** (`kv-records.ts`): `read`, `look` (says `damaged` apart from `nothing`) and `change`, which throws and writes
  nothing when its read failed. Records kept for good are read and changed through it. The tasks' positions are read through it and written whole
  with a plain `put`, so a damaged one keeps no copy. `readJSON` is for caches, hints, queues that fill again and pages.
- **A damaged value never jams a task:** it reads as empty, and `change` or `drop` keeps a copy at `damaged/<key>`. The Merge log is put
  together again from its keys; the Merges of a damaged log key are passed over, so a Viewer's history of those stays on the old id. Damaged
  redirects are read from the proposed twins by the removal (`mergedIntoScene`), and written again (`mendRedirects`) by the next Merge in their
  key, the daily check, a run's start before it drops proposals, and a removal pass's start (without a StashDB key too). The removal also skips
  every hidden `tpdb-` item: only a Merge hides one. A hidden StashDB Scene (`local/deleted.ts`) is judged as any other. Only a twin whose item is hidden is written: not every proposal was Merged.
- **`readSettings` and `readSecret`** (`secret.ts`) throw. Only Ether's "is not saved" means no key. A step or `wanted` that throws is tried
  again by the Background work; pages catch it (`isSaved`, `scanStateForPage`), and Viewers' lists go by the settings the instance
  read last (`settingsForViewer`). A task that cannot read its key is not wanted, so nothing would say why: Needs attention tries the keys and
  settings itself (`readUnread`).
- **A Viewer's change to a Scene** (play, rating) is refused while the redirects cannot be read: on a Merged Scene's old id no list would show it.
  Their lists and look-ups go by the id given.
- Keys and formats are as they were. No kind item field or manifest permission added.
## #173 Tags on ThePornDB's Scenes open, list and star (2026-12-25)

- **The fault:** items hold Tag names only, and `tag-ids.ts` knew StashDB's ids alone, so every other Tag's id was its name.
- **`thePornDBTagIds`** (`theporndb/names.ts`): ThePornDB's ids by name, written with the names kept by id and filled from them once,
  so what earlier builds kept is read and no item is written again. New keys `theporndb/names/tag-ids` and 16 under it.
- **`tagIds`:** StashDB's id first, ThePornDB's only for a name StashDB said it lacks (not while it cannot be asked, or a star could go to
  the wrong one). Without a StashDB key the StashDB map is not read: its ids could not open.
- **`tagNamed`** resolves a bare name for `FindTag` and the star, asking ThePornDB's `/tags` for exactly that name last; `heldTag` is the page of
  one no source has, its reason in the description, which StashFlow asks for. `nameFacet` filters by the name itself.
- **A renamed StashDB Tag** (`letGoOfOldNames`, from `findTag`): the map's old name becomes `[null, when, id]`, unknown but once that Tag's, and
  `otherNamesOf` adds such names to its Scene filter (any of, none of; not "all of" several Tags, which a facet cannot ask).
- **Ids by name can lose a name** to two writes at once (KV has no compare-and-set); `thePornDBTagNamed` writes it again when it had to ask.
- **Two ThePornDB Tags of one name are left as they are:** the name gives the one kept last, and when that one is renamed the
  name has no id until it is asked for. Both list the same Scenes, items holding names only.
- **Favourites only with both keys** lists ThePornDB's Performers and Studios too, by the names kept (`ownRow`).
- **StashFlow's Save** sends a bare name back for such a Tag: the Local Scene's own stored Tag of that name is kept.
- **The StashDB client** answers null for a Performer, Studio or Tag id that is no UUID, without asking. Test doubles behind HTTP need
  UUIDs for those three.

## #176 A new search with both keys answers in time (2026-12-25)

- **Profiled** on a throwaway Ether (busy Mac, "piano lesson"): 14.8 s and 51 StashDB requests in 14 rounds one after another, 0.3 to 1.6 s
  each (Studios paired, their days, their Performers, 12 Studios at a time, for two pages of ThePornDB's); then 15.5 s with 24 requests, 19 of
  them for Studios' days, most read a second time, since a page not checked whole was forgotten; then 29 s, 15.7 s of it one request for Studio logos. The first
  write of a new search's 100 StashDB Scenes took 3 to 5 s there (SQLite's one writer).
- **`studioScenesOn`** took the place of `studioScenesFrom`: a Studio's day is one alias of a request (stash-box sets no complexity
  limit). Read from the oldest day on, 25 Scenes of one Studio months apart were 25 requests in a row, and with StashDB slow no ask ever got through.
  `performersByName` takes several names, and linked Performers are asked by id together.
- **`AskRecord.underWay`** (new, optional) holds what of a page is settled. `withPage` writes it for a request and for Background work alike,
  each from a fresh read. `openAsks` leaves out an ask a Viewer's request is fetching.
- **`LookupAdapter.searchBy`**, `boundedBy(…, most)` and `CHECKS_AN_ANSWER` are the limits. StashDB's own part of a search keeps its time.
- **StashDB's Tag list** (30 pages) is read six pages at once, and a Viewer's keep takes one of any age rather than wait.
- **Simulated** at 450 ms a round (`SEARCH_TIMES=1 node --test test/theporndb-search-time.test.ts` prints each search): 50 new Studios 13.9 s and 136
  requests before, 6.8 s and 38 after; one Studio's 50 days 13.9 s with 30 rows, now 4.5 s with 40.
- **After a review of the first build:** Background work and a Viewer on one search counted Scenes twice (37 for a page of 25), so
  `underWay.shown` holds ids and `withPage` joins them. The limit was for each ask, 40 checks for a search with 20 Studios named; it is one count
  handed to every reader. Performers not asked about in time stayed unpaired for good (the build before did it too): `stashDbPerformersOf` says
  who, and Background work keeps their Scenes again (`AskRecord.unpaired`, new and optional), apart from the page's own count: leaving
  them unsettled stopped a search at 30 of 50 Scenes when StashDB failed on one Performer. It tries three times, and an ask StashDB's failure
  stops goes behind the others (`putOffAt`), where the oldest one blocked them all. A list's page past the ten Background work fetches is finished by it too. Tag ids are asked in the
  logos' own `fetchMany` call: Ether's calls block the guest, so one started a tick later would wait for the logos all the same.
- No kind item field or manifest permission added.
## #163 Set-up finishes for each app, and Status in plain words (2026-12-25)

- **Steps 5 and 6** (`status/setup.ts`): Vela's Play comes from Ether's watch events; Kodi reports none, so its Play is the Scene its
  FindScene asked for (`kodiAsked`) that `resolve` then gave sources for (`kodiHanded`). No new permission or kind field.
- **Plain failures** (`plain-failure.ts`): the one place an error becomes words, for the Owner (`plainFailure`, `plainCaught`) and for a Viewer
  (`viewerWords`). The error in full is on Diagnostics (a sync's) or in the add-on's log.
- **Health says no age:** Ether stores a changed reason again, and it asks each minute; the Status page says how long ago.
- **`importFromYear` has no `minimum`:** Ether checks bounds on every save, a hidden field's too, so a stored 0 would block saving anything
  else. The lowest year is refused in `/ether/configure`, and a stored 0 is told, not changed.
- **Links** (`status/view.ts`, `PLACES`): a table's link cell, as a page of Ether's has no other link; each page ends with the other two.
- **The Merge run's counters** (`Pass.read`, `found`) are optional: a run begun without them carries on and gives no number.
- **Run timings** left the Background work line for Diagnostics ("Last call of the run under way").
- **Kept:** the Background tasks' names, which the guide and Ether's jobs card use; each has `does` beside it instead.
- **From a real install** (a second commit): a refused key stops the build step until its source accepts one (`buildRefused`); how long a
  build takes goes by the Scope (`buildTime`); Scenes in Ether with ThePornDB alone is Ether's own tally, as its sync counts hourly; a
  `key_rejected` sync error is no reason once the key is accepted.
- **The sources step asks Ether's listing** on Status, in Test and in the wizard alike (`indexersListed`), only until set-up is finished. An
  indexer listed that has answered nothing yet is said in the wizard, and does not hold the step.
- **A sync a refused key stopped** (`status/stopped-sync.ts`): a test that turns the answer to accepted writes Run now's press for it, so it does
  not wait out the 15 minutes. A test cannot start a job (only an action answers one), so Background work takes the press at its next
  call, 2 minutes after it at the earliest, or at its next schedule call. ThePornDB's days keep no error of their own: a failed pause while the token was refused stands for it.
- **`finished` is also written by the Status page and Test** (`noteFinished`): the record alone does not hold Ether's listing, nor a refused key's removal.
- **ThePornDB alone with its days at 0:** step 3 is open in the wizard too, until a Studio is imported.
- **`progressLine` drops the task's name** from the start of the task's own words.
- **Seams:** the add-on's routes through `handle`; `test/setup-agrees`, `setup-any-app`, `plain-words`, `page-links`, `theporndb-merge`.
## #175 Performers by fewest Scenes opens empty (2026-12-25)

- **Found:** the search by halves for the first Performer with a Scene needs about 12 StashDB requests; when 8 s ran out it kept
  only its lower bound and answered no rows, and the next pages read on from there one StashDB page at a time. With several genders
  listed there was no search at all, so every page read 40 StashDB pages of Performers with no Scene.
- **Built** (`stash/list-places.ts`): both bounds are kept (`Places.some`), also when a request fails, and the next request goes on by halves,
  from places kept before this too. Begun again after 10 minutes it looks first where the start was (3 requests, not 12).
  `leftOutFirst` is now a test on a row, so genders left out all through the list do not matter.
- **Seam:** `rowsFrom` answers `unfinished` when time or batches ran out before the page's first row; `answeredPage` turns that into
  `PageNotFoundYet`, a GraphQL error (`PAGE_NOT_FOUND_YET`). Performers, Studios and Tags from StashDB use it.
- **Decided:** ThePornDB's lists do not: they never answer an error (`theporndb-directory.ts`, "Never an error").
- **Left:** the first ask on a slow StashDB still takes its 8 s and then says so. No kind item field or manifest permission added.
## #162 Lists by a Viewer's history, random order, home counts (2026-12-25)

- **`by-ids.ts`** (`pageAmong`, `countAmong`): Scenes by id in parts of Ether's 256, put together here in the list's sort. A plan says
  `among` (only these) or `without` (left out) when its ids do not fit; shorter lists go as before. `LeftOut` (`paging.ts`) drops the latter from every route's pages and count.
- **`ViewerState.history`** joins Ether's plays and ratings to the add-on's records. Ether lists no played Scenes, so one rated only in
  Ether's apps is known only where an event or the sweep named it.
- **`ListTooLong`** refuses a list that would outlast `answerBy`; "Date added" over ids in parts goes by release date, as Ether's items carry no added date.
- **Random:** a first page of one Scene has a seed of its own (StashFlow's button); `random` paged through keeps the hour's. A filtered list
  is read once an instance (`shuffles`) up to `SHUFFLE_ALL_UPTO`, now 3,000; a longer one is drawn from four dates. Leaving out hidden Scenes is no filter (`onlyLeavesOut`).
- **`GetStats`** reads only the fields asked (`fieldsAsked`). New KV: `stash/sizes`, StashDB's sizes for a day. `visibleScenes` is the count of Scenes everywhere.
- **Live, 16,179 Scenes:** 250 ids counted 46 to 132 ms, 40 rows of them 56 to 98 ms, all 250 rows 200 to 290 ms; 1,000 rows of a Tag 0.48 s.
- **Scenes left out are often the newest, in one run.** So a list with a `LeftOut` reads on in ever larger batches until its page is full,
  and `answerBy` ends it with `ListTooLong` (`inTime`), never with a short page. Random jumps are not used where most of a list is left out.
- **More names than 256** (`scenesWithAny`, the Favourite Performers filter): their Scenes are read whole and named as the history's are. Parts
  cannot be counted apart, a Scene may have Performers of two; so a list of about 10,000 Scenes or more may be refused
  (live: 256 Performers' first 1,000 rows took 0.6 to 1.3 s).
- **Beside up to 256 names** Ether is asked by name, as before. When those leave few ids a browse (200 Favourites and 1,000 plays), the
  history's Scenes are asked without the names and checked here (`forParts`): the cost is the history's, never all the Favourites' Scenes.
- **The age sort's buckets** (two Featured genders) leave out every age before them, too many values beside about 135 names or more: a page that
  reaches such a bucket is read by the names' Scenes (`byNames`), so it can be refused where the first pages are not.
- **Trending** that does not fit beside the names goes in parts too, where it was cut; it still lists 256 at most. A Performer's name matches here as Ether folds it.
- **A text search** reaches 1,000 Scenes and has no cursor: with all of them played, "never played" says the list is too long.
  When its rows are full, the played among them are left out by Ether in a second search (`textRows`).
- **Home counts are the whole history,** not what is listed now: a play of a Scene since hidden or removed happened. StashDB's sizes wait 3 s at
  most, and after a failure the old ones stand 10 minutes.
- **Left:** two O-counts sent at once by one Viewer can lose one.

## #167 One Scene a source always fails, or a changed filter, never stops or outlives a run (2026-12-25)

- **`theporndb/left-out.ts`**: `leaveOut` (an item) and `leaveOutPage` (a page, else its whole list) are called where a request threw; they
  answer "out", the step that tries again, or null (throw it on: an outage). The other request is `getNow`'s, a different item each minute. One key a task,
  `theporndb/left-out/<merge|sync|history|window>`, so no two tasks write one. Diagnostics reads only those that exist.
- **The Merge** (`fetchedAgain`, `retryLeftOut`): a run that left something out covers no note (`coveredTo` -1). `mayBeTwin` holds back, in the run and after each daily check
  (`noticedStep`), what an unread Scene may be the twin of by title or day; such a note is written anew, so it is looked at once a day.
- **A page of a history** is read again by the last day read before it, not by its number, which new Scenes move.
- **The sync's position is a stream's own when behind** (`SyncState.behind`, `Run.since`), for one more read, then passed over (`endOfStream`,
  `walkDaysAgain`). A first build fetched samples to tell the list's order; one sample that always failed stopped the sync, and a list newest
  first was read whole every day for ever, so it went. The published API (`/specs`, read 2026-12-25) gives `/changes` an `id` and `uuid`
  only and no order; its real order was not measured (it needs the token).
- **Widened choices** are read as a walk is opened (`withFiltersNow`, `withChoicesNow`), not at the settings save, so a restart loses none.
  Data from before has no `with`: adopted without a walk.
- **Box 3 is the removal's** (`judge`, `hasNameLeftOut`), not a walk of the whole of StashDB: the due list gives each Viewer's sweep its day, and
  its pages mark who is listed for a name left out and since when: an earlier day's list alone had named a Scene for its age.
  Touched keeps a Scene as in any pass. The catalogue's own walk, within the days or from a year on, still removes a played one, as before.

## #168 Walks at the pace allowed, and a Merge run that asks about few (2026-12-25)

- **`untilNextTurn`** (`theporndb/client.ts`) is what a step that asked ThePornDB something answers as `continueInMs`, in every walk. It was
  a whole gap from the step's end, which left a turn in four unused but also let the tasks refused meanwhile go first. Ready at the same moment, the task
  in hand took every turn, so it now comes a second after its turn while the pace refused anyone in the last two gaps (`theporndb/pace-refused`).
  It is never under a second: with steps of 3 s or more a walk was always ready, and a level-3 task that asks ThePornDB nothing got no step.
- **The Merge run** (`whomToAsk`, `merge.ts`): `Pass.page` holds the Scenes of the page read back still to be asked about, and those waiting for their
  Studio's pairing; absent in a run begun before, which carries on from its `cursor`. A Scene is left out only by Studio and day.
- **`theporndb/merge/outdated`:** a held Scene StashDB holds is not kept again when ThePornDB changes it, so its item can have an old Studio or day, and the
  run would miss a twin's second proposer. The sync notes it (`outdated.ts`); the note goes when a fetch finds them agreeing, the sync keeps the
  Scene again, or it is removed or Merged. The value is the run that asked last, so one noted mid-run is still asked about.
- **The look** (`Pass.phase` `look`, `lookStep`), before the merge phase: every noted Scene not asked about in this run, then every held Scene
  with the title of a twin found (`theporndb/merge/titles/<n>`, gone at its end), read again until a reading finds no new twin. With edits nothing
  noted, no Merge the old code refused was made: over eight Catalogues of 500, 123 wrong Merges without the look, none with it, for 123 requests
  more (2,349, the old code 4,000). 130 of the old code's 1,028 were not made: an un-noted Scene alone with its twin is found by nobody and stays
  shown twice. One whose title changed un-noted as well as its Studio or day is not counted against another's Merge.
- **With #167's left-out Scenes:** one ThePornDB fails on, as the run asks or as it looks, leaves `Pass.page` and goes into `Pass.look.asked`, and
  holds back what #167's `mayBeTwin` says. The look also asks about those an earlier run or the sync left out (`unreadScenes`): their items are old and nothing
  noted them, and the run no longer asks about every Scene. The waits #167 added are `untilNextTurn`'s; its minute between tries stays.
- **Proof:** `src/testing/held-catalogue.ts` generates near-misses of each kind. `test/theporndb-merge-whom.test.ts` compares the Merges with the strict
  rule over every Scene; old code and new Merged the same: 728 of 4,000 (4,000 requests, now 1,771) and 1,071 of 6,000 (6,000, now 2,888).
- **The tie-breaker's evaluation** (`src/eval/`) is routed in the research build alone; `build.mjs` refuses it in the add-on's bundle (127 KB of cases).
- No kind item field or manifest permission added.

## #166 One module writes Scene items (2026-12-25)

- **Built:** `catalogue/write-scenes.ts`. `writeScenes` (a page) and `writeScene` (one, a refusal thrown) build items from a Catalogue source's answer;
  `rewriteHeld` writes the item Ether holds again in a new state. `sceneItem` is what the catalogue's walk (`job.ts`, `apply`) builds with: its batching
  stays its own. Local Scenes and Scenes being hidden are still written by their own modules, from items of their own.
- **Decided:** a ThePornDB Scene is built from ThePornDB's answer by its keep alone. Every later change starts from the item Ether holds, so StashDB's
  Performers and Tags stay with no read of the pairings (a KV read a Performer).
- **The held item is read by the writer itself, just before the write.** The first build took it from callers (`held`, `justRead`): the review showed a
  Merge or a pairing landing in between undone by it. It costs an item read, and for ThePornDB a KV read of the Merges, for each change of Available.
- **A Scene Ether does not write in time** is listed (`catalogue/late-writes`, at most 200) and its walk goes on; the task "Scenes to save again" keeps it on
  its own 1, 4 and 12 hours apart, then gives it up. A page is held, and no try counted, while Ether writes nothing: asked by writing another held Scene, read again just before, as
  it is, its `etag` the same time spelled otherwise, as Ether skips a write that changes nothing. An item of our own for that could stay and be seen.
  In an empty Catalogue there is no other Scene to ask by, so a page is held a day at most. The catalogue's walk has its own rule for a Scene written late, unchanged. The list keeps
  which of ThePornDB's lists a Scene is on, as a new JAV title has no item to say it; a Scene the removal takes leaves the list.
- **An item in hand is written when Ether holds none** and the Scene became Available: trending Scenes Prepared ahead enter the Catalogue so.
- **The feed's creator-site Scene** was written before its keep, and stayed when the keep left it out. It is now written once, by the keep; one whose keep
  failed after its Release was stored is kept by the next try, which finds the Release and no item.
- **Moved:** `CatalogueState`, `readState`, `emptyState`, `Run`, `Task` to `catalogue/state.ts`; `asJobHost`, `ADAPTER_ONLY` to `job-host.ts`; `kindsOf` to `catalogue/kind.ts`.
## #186 Faults a run of the whole add-on found (2026-12-25)

- **Replies to Ether** (`forEther`, `plugin.ts`): every `/ether/` route's JSON leaves as an object. A list of the routes Ether parses
  (`PARSED_BY_ETHER`) had missed, one after another: schedules and events (until 2026-11-22 the hourly sync never started from its schedule), configure (#196: every
  save a 500 on Ether v0.4.1), and health, since v1.0.0: `CheckHealth` drops a string without an error and shows Healthy. A kind's resolve had
  failed so on v0.3.16. `test/plugin.test.ts` asks each route.
- **A list scrolled** (`stash/scroll.ts`, `stash/scroll/<hex>`): a search, and a Studio's, Performer's or Tag's page not newest first, while a source is
  asked for it. The first build counted from the top past what was shown: a page asked again lost Scenes, and nothing past 4,000 was reached. Now each
  page's ids are kept: asked again it answers them, any other page goes on from the one before it (cursors kept under the scroll's id, not the library's
  stamp), and at the end comes what Ether added since page 1 (`scenesCame`, within the list's own filter, its `added:asc` order from a cursor of our own). Text searches
  are read from the top, at most 1,000. The last two scrolls are kept, for page 1 asked again meanwhile. No request more to a source.
  Seams: `test/search-scroll.test.ts` (the three ways a list is paged), `test/lookups.test.ts` (each source, list and order).
- **A search's count** while the source has more: ThePornDB's total under its 10,000 cap, else one more than shown. StashDB's counts any Scene with one of the words, so it is not used.
- **`lookups/widened-at`** (`lookups/widened.ts`): a settings save that lets more in ends the day every stored answer stands. A save that lets less in, or changes the Scope's dates alone, does not.
- **`trending`** alone is not asked of a source, and without a trending list kept it is searched in titles, not read for names.
- **Requests a day:** 84 measured for a new day, JAV titles and movies on; 155 is a day a month old (ADR-0008).
- No kind item field or manifest permission added.
## #174 Random order reaches every Scene (2026-12-25)

- **`places.ts`:** the Scene counts keep up to 32,768 Scenes as places in date order, taken by a hash of the id, so at one rate whatever the date.
  KV `counts/live/places`, 0.45 MB for 16,000 Scenes, 0.9 MB at most. `TALLY_VERSION` 5: a tally in use is recounted once; until then a random order
  of more than 3,000 Scenes holds the newest 3,000.
- **`stretches.ts`** cuts the library, or the dates a list asks, at them; **`spreadPage`** (`paging.ts`) reads the stretches whole in seeded order: each
  Scene once, by construction, even when Scenes came or went since the count. It replaces the jumps to random dates, weighted by year: on live's
  16,237 Scenes those reached 5,712, and beside "never played" 2,330 of 3,000.
- **Which lists:** the library, and any of more than 3,000 Scenes that keeps `SPREAD_MIN_SHARE` (one in 60, so that one in 50 always does) of the
  library or of its dates. A range of dates is sized by the places in it, not by the years' counts. A filter the counts say nothing of is counted by
  Ether, unless a trial of 80 Scenes says it holds over 20,000: the trial alone cut 4,000 of 16,000 Scenes 8 times in 25, and one in 50 of 500,000 11
  times in 12; now none of either. By age Ether is asked no total: 640 Scenes are tried and one in 120 is enough (20 of 20 libraries whole at one in 50).
- **While it is scrolled** a list keeps the length its stretches were cut to (`Remembered.step`), also from one play to the next: cut anew for a count one
  Scene higher, all its positions meant other Scenes (914 repeats in 16,000).
  "Never played" is cut for itself, not as the library under the same seed was: with 15,500 of 16,000 played a page took up to 199 browses, not 67.
- **A count Ether fails to give** is asked once while the library is unchanged, noted beforehand in a library of over 20,000 Scenes; the trial's guess
  stands in. Whether to try first goes by the library's size and the rows Ether would read, not by what a Viewer's Rules leave.
- **Refused for time**, a page keeps the lots it read (`Remembered.sofar`, in the one write a request has), and goes on from there when asked again.
- **`promoteTally`** drops what was counted only once the meta record names it in use, and the job no longer stores a last lot before it: one stopped at
  any write is done again whole, or leaves a tally that is counted again.
- **A Rule** is allowed for by the Scenes the Viewer sees from one place to the next. An empty stretch says which after it are empty too.
- **Written:** a lot of places once as it is counted, all joined when they have grown by half, and at the end; none when a recount finds the same. An
  import of 500,000 Scenes writes 7.8 MB for them, the job's state included, where a list kept whole at every store wrote 396 MB. A sync writes none.
- **Cost of a first page of 40, in Ether:** 0.06 s on 16,000 Scenes, as before; on 500,000 0.11 s, before 0.06 (modelled from live's times a browse).
- **Left:** a page asked with none above it remembered starts about where it would, so beside plays or a filter it can share Scenes with its
  neighbours; a Scene played while scrolling can bring a few up again.

## #189 The Merge run passes a Scene that cannot be written; random order on a list still fetched (2026-12-25)

- **Merge** (`theporndb/merge.ts`): `mergeIntoStashDB` writes the StashDB Scene first, by `writeScenes` (#186's rule for late and refused Scenes, its
  list and task included), and throws `TwinNotWritten` when Ether did not take it. It had moved the Local file and Releases before the write, so a run stopped there
  left them on a Scene Ether did not hold. `WriteOptions.available` says what is about to be the Scene's. `orNoted` notes the failed Merge with its `tries`
  on the note a daily check already covers (`theporndb/merge/candidate/<id>`, a new optional field), so no second schedule; `noteTwin` keeps the tries when the sync
  or a check finds the twin again. `failsAlone` asks StashDB for another twin before a failure counts. `mergeStep` saves its cursor after each Merge.
- **The look** gives a twin StashDB fails on its proposer's title; only a run begun before titles were kept asks for them.
- **Random order** (`stash/scroll.ts`, `mayShift`): scrolled like any order. `drawn` (`paging.ts`) orders a growing list by a hash of seed and id, so a Scene that
  comes moves the others by one place; at the end `scenesCame` starts from the first Scene ever added, not from page 1, so the 3,000 a shuffle holds, or a new seed
  each hour, lose none. A list no source is asked for keeps `shuffle` and its reads. The Random Scene button (`random`, one Scene) is not a scroll.
- **A Merge while scrolling:** the Merge log's pairs since the scroll began (`mergesSince`); nothing new is stored in a scroll.
- **No one item holds a step:** a Merged Scene Ether does not hide is kept in `theporndb/merge/unhidden` and tried by the daily checks (`hideAgain`), `HELD_KEY` staying
  till then. `holdsOr` is how the run asks `stashDbHolds`: on a failure each Studio's day by itself, the failing one left out by `leaveOut` (`STASHDB_FAILING`), which
  `mayBeTwin` then minds. Its list is cleared once both sources answered, no longer by ThePornDB's answer alone.
- **The review's five** (test names in `theporndb-merge`, `theporndb-left-out`, `local-store-stopped`): a Merge is noted in `unhidden` before it is Merged, so a stop
  before the hiding is made good by the daily check. A note given up is never rewritten when its twin is found again (that had begun its 30 days anew each time), and one whose
  Studio's pairing is over a week old is paired anew (`askAgain`) and tried after the next check, not dropped. `holdsOr`'s asking by day moved to `stashdb-failing.ts`: a keep
  and the sync use it too, and after three tries import the day's Scenes without StashDB's answer, listed with the Merge's left-out ones, which ask again daily. The cap of 100
  counts Studios there (`Asked.group`), 1,000 Scenes in all; such a Scene holds back a Merge of its day only for its own Studio. `LocalFileStore.put` tells the new Scene
  before the record is written and the old one after. A run started by itself saves its pass at once: with a Scene left out before it, it had begun again at every step.
- **Left:** a list newest first remembers no pages, so there a twin of the
  same day can still show after its Merge.
- No kind item field or manifest permission added.

## #190 One failed read never wipes the set-up record; random order in a module of its own (2026-12-25)

- **Set-up record** (`status/setup.ts`): `noteFinished`, `kodiAsked` and `kodiHanded` change it through `setupKept.change`, whose read throws; they had read it leniently
  and stored it whole, so one failed read left a record of one event. `readSetup` is for what is shown alone.
- **Ether's time-out** (`ether-error.ts`, a leaf): `isTimeout` for one host call past its own time (a Scene written late, a batch cut smaller), `tookTooLong` for the words an
  Owner or Viewer reads, which also takes the whole request's end and SQLite's writer held by another write. Neither of those lists a Scene as late: nothing can be written
  after the first, and the second says nothing of the Scene. New to `isTimeout`: PostgreSQL's `canceling statement due to user request`, SQLite's `interrupted (9)`, Go's
  rolled-back transaction. The texts are in `upstream/contract.md`. `reasonOf` is the one reader of an error's text there (`errorText` is gone).
- **`stash/paging.ts` in four, a move alone:** `random-scenes.ts` (a random order: `randomPage`, which also answers a list no random order can be had of in time, from the
  newest-first page it is handed; `drawn`, `randomSeed`), `estimates.ts` (how many Scenes a list holds), `scene-browse.ts` (Ether's browse, its cursors and bounds, the
  Scenes left out here), and the pages themselves. Random order reads through the second and third, so those had to leave `paging.ts` too, or the two would import each other.
- **Leaf modules:** `making-room.ts` (`putMakingRoom`, `trim`) and `plugin-id.ts` (`PLUGIN_ID`), so that `kv-records.ts` imports no Play; `AgesAsked` is in `host.ts`, beside the
  query that carries it. Import cycles, the modules in the largest: 14 before, `kv-records.ts` among them, and 5 after, without it; type-only imports counted, 126 and 92.
- **`sameOnEveryRoute` runs two more routes:** "never played" by a Viewer with 300 played Scenes that would pass the filter (more than one browse can leave out), and the list
  scrolled three Scenes a page. Neither found a fault. Seen to fail with the Scenes left out let through, and with a page of a scroll skipped.
- **One name, one thing:** `list-places.ts` has `ListPlaces` and `keptSoFar`, `stretches.ts` `isAtOrPast`, `by-ids.ts` `comparatorOf`, `random-scenes.ts` `stretchOrder`;
  `Places` is `places.ts`'s and `orderOf` `search-orders.ts`'s.

## #191 Lists never end early; the Scene counts with ThePornDB alone (2026-12-25)

- **A remembered end is let go.** With no library stamp (`stash/paging.ts`), a page past the end, or short, goes by Ether's count of the list as it is now
  (`pageByCount`); with one, an empty later page asks whether Ether's count is still the stamp's. The page a list ended on is read again by its cursor in place of by its
  Scenes, one read as before. A page past the end costs one count. Pages go by offset, as Stash's do: Scenes that come before the place read may show some again.
- **What a list remembers goes when a Scene is written or removed** (`catalogue/scene-writes.ts`, which every such write goes through): the stamp has a mark beside Ether's count and
  StashDB's last sync, neither of which moves when one Scene comes as another goes. At most one write of 13 bytes in five minutes an instance, and one KV read a minute for each Viewer.
  A list is behind by a minute after the first change, and by up to five more for those that follow it. A step killed by Ether before its mark leaves it to the next write.
- **The places a list reached outlast the mark** (`recallPlaces`, `stash/positions.ts`): a page ends on a cursor of its last Scene's sort value and ref (`afterScene`,
  `stash/paging.ts`), not on how many come before, so a Scene that leaves, moves or comes there costs no other its turn. By **Date added** a walked list still counts: Ether gives no added
  time with a Scene, so one that leaves the stretch just read hides another until page 1 is asked. The remembered end, the count and the remembered Scenes go. The mark moves about once in five minutes while Scenes are written; the first page asked after it, at 25 a page, takes 2 browses however deep
  (page 5, 25, 60 or 100; a browse is about 0.35 s), and one past the end 4 or 5, or 7 where Ether is asked no total (`test/deep-pages.test.ts`). Page 1 starts the list afresh. A page with no
  place near it reads up to there 1,000 Scenes a browse where Ether answers the list; a walked list is read page by page, its places saved every 5, so a page refused goes on when asked again.
  A walked list by age shows past its end nothing that came above the places reached, until page 1 is asked.
- **Every random order is a scroll** (`mayScroll`): what each page showed is kept, so Scenes that come, or a recount that cuts the order anew, repeat and lose none, and what
  came is shown at the end. It costs a few KV reads and writes a page, of up to 24 bytes for each Scene shown so far (20,000 at most), and no browse until the Catalogue changed. A
  page asked before those above it goes by about where it is, as before.
- **A scroll goes on without its source** (`wasScrolled`): one KV read a page, only where a source that would be asked cannot be.
- **The Scene counts task** (`stash/recount-task.ts`): wanted with ThePornDB's token where StashDB's sync has not the counts in hand (`stashDbCounts`): no key, card off, not
  built, no Scope, or failing for three hours with no success between (`lastError.since`), its first build too. Both go by the one record in `counts/meta`. The task drops a
  build's own tally as it takes over; a build carried on begins another, and a sync adds only what it brings after a recount that ended meanwhile (`Run.tally.live`, `next`).
  With neither key nothing is counted. A Catalogue that has doubled is recounted at once. The Status page lists the task with StashDB's key saved only once it has run (`Task.unlessSaved`).
- **Status** takes Scenes in Ether from Ether itself until a sync of StashDB's has counted them, and again once its key is removed; and the summary says Scenes are being imported until a sync finished, counted or not.
- **A Local file moved between Scenes:** which Scenes have a file is read from the index and borne out by the file's record, so an entry left by a stop marks nothing; the scan
  notes the Scene a file leaves before it writes the record (`noteLeaving`), and the next scan's end writes that Scene again or takes it out. `store.ts`'s write order is #189's.
- **Text:** Ether cuts a page's title and description together, so the descriptions were shortened; its "From community.…" pill beside them is Ether's.
- No kind item field or manifest permission added.

## #196 The last test's small faults (2026-12-25)

- **Scenes in Ether** (`countsForPage`, `theporndb/catalogue-counts.ts`, for Status and Test): Ether's tally at each opening, two items by key and a sum over
  `plugin_item_tally`'s row a level (Ether's source, v0.4.2-beta.10; not timed). `scenesInEther` stands in when Ether does not answer. Looked up by Viewers says when it was counted.
- **A new search that answered 0, then 2:** with both keys the sources are asked in turn (#63), as the guest's calls block and ThePornDB's keep needs StashDB's Scenes held.
  StashDB's part took about 4.7 s; #176 ends ThePornDB's 6.5 s after Ether took the search, and no request goes in the last 3 s of that, so ThePornDB was never asked (requests +0) and
  the ask was left to Background work. Nothing wrong was remembered: asked again, it asked ThePornDB.
- **Mended** in `answerInRequest`: a first page with under 3 s left to fetch in (`SHORT_ASK_MS`) that nothing held answers (`Held.none`) gets until 11 s (`searchBy`, `empty`). Read
  only then, as reading a search can ask StashDB about its words. The question to the language model (`learnInline`) now ends by the answer's time too: 8 s more after an 11 s search would pass StashFlow's 15 s.
- **Left:** a StashDB part of over 8 s still leaves ThePornDB unasked, and a ThePornDB request that fails or takes over 4 s is not sent again in the same answer.
- **The 11,381 writes of that search** are SQL statements, not Scenes (`QueryStats.Writes`): one search page of at most 100 Scenes, each written once (tested). On SQLite Ether sends for a new
  item one statement each for the item, its search text, every field value (about 50 a Scene, 22 of them Tags) and its pictures, then two for each distinct value in the chunk of 8 or fewer (the
  counts by level and in all) and two for each Performer. Modelled on 100 of the test's Scenes: 12,800 (chunks of 8) to 17,500 (of 1), so 11,381 is some 65 to 90 Scenes. An unchanged Scene costs no such write.
- No kind item field or manifest permission added.

## #198 A Studio StashDB names with its web ending (2026-12-25)

- **The name** (`ofTheName`, `theporndb/studio-pairs.ts`): the exact name first; only where the source searched has none, a StashDB name or alias less its web ending
  (`withoutWebEnding`, `matching/fold-name.ts`, which a movie's search uses too). `rule-f.ts` keeps its own forms: it reads release names with the dot gone.
  With the address agreeing it is a full pairing; at another address, or with none at ThePornDB, `nameOnly`. StashDB's further pages are still read until one of the exact name is found.
- **Run now** on "ThePornDB Scenes into StashDB" (`Pass.asksAgain`, `HowAsked.noneSince`) asks again about each Studio paired with none before the run began. Other runs and all else keep "none" a week.
  Cost: one ThePornDB request a Studio at the pace (3 s apart) and one to three to StashDB. On live 485 Studios, so about 25 minutes more.
- **Checked** on live's held Scenes, read-only, old code against new: 112 more Merges, none lost, one Studio pair more, titles, days, Performers and known lengths all agreeing.
- **Left:** a Favourite StashDB Studio's twin is searched on ThePornDB by StashDB's name, ending and all; whether ThePornDB's search finds the shorter name so was not measured.
## #199 A new search's first answer (2026-12-25)

- **The longer wait** (11 s, #196's) is for few Scenes too: under `GOOD_RESULTS` (10) when ThePornDB would not be asked at all, or a page not full when it can be asked in time.
  Decided once before asking (`answerInRequest`); it ends early when the page is full (`full`).
- **883 beside 18 rows** was ThePornDB's `meta.total` for the search (`countWhileAdding`), whose search is loose, so it can count Scenes that never answer. The page was short because the
  time or the 36 checks ran out, or because Scenes without the words counted as covering it (`covered`). StashFlow asks no page after a short one (`_hasMore`, `list_pagination.dart`) and shows no count
  in its lists; Kodi's add-on asks for everything at once; Vela reads Ether's library. The count falls to what is held once ThePornDB's pages end, or one has no Scene that answers (`AskRecord.dry`).
- **Only Scenes that may answer the words** are checked with StashDB and written in the request (`stash/search-words.ts`, `SearchWords.answers`); the others are `PageKept.later`, kept by Background work
  at one more request for the page. The words are read once, StashDB asked for them in the same call as its search (`beside`).
- **Names StashDB's Scenes state** (Tag ids, names) are kept as they are fetched (`noteNamesOf`), so a Tag's page asks for neither: one round less.
- **Measured on fakes** (StashDB's search 1.2 s, a round 0.45 s, 35 ms a Scene written; before, then after): two words, none right: 11.0 s and 35 StashDB requests, 1.7 s and 2. Three right on
  StashDB alone: 5.6 s, 2.2 s. StashDB's search at 4.7 s: 3 Scenes in 9.1 s, 18 in 9.4 s. A Tag of 801 by title, 1.5 s a round: 8.0 s and 4 requests, 6.5 s and 2; 3.5 s of it writes 100 Scenes.
- **One owner of Ether's text rule** (`searchTokens`, `textMatches`, `mayMatch`, `stash/browse-match.ts`): words split at every sign, as `tokenizeSearchQuery` does (same tokens as its Go for a letter, any one
  character of the first two planes, a letter: 129,000 strings). A Scene is put off only when it lacks a word that names nothing alone or beside its neighbours, by its own names, their aliases and StashDB's known names for them.
- **A repeat settles** (`settledTo`, `passed`). Requests to StashDB + ThePornDB in 15 hourly asks, nothing in between, 8d82920 then now: a name with 9 Scenes 69+4, 67+3; a word beside a Performer's
  filter 70+4, 70+2; two words one in ten has 68+2 (5 Scenes shown), 16+5 (13). With Background work after each ask the last is 68+2, 75+7: more Scenes shown, and the pages read again for those put off.
- **A StashDB that hangs** is waited for 3 s a request once a search's usual time is over (`patientTo`): 7.0 s for the 3 Scenes held.
- **Scenes put off that left their page** are asked for by id: StashDB's six at once, ThePornDB's one a step (`UnpairedPage.moved`).
- **Left:** a word the language model learns in the same answer (`learnInline`) is not known when the Scenes are judged: those it would add come with Background work.
- **Left:** a page can still be short when StashDB is slow or its Studios are all new, and StashFlow then ends the list there until it is asked again; a settled one stays so for the day. Not run on an Ether.
- No kind item field or manifest permission added.

## #202 The first answer on a real Ether (2026-12-25)

- **Measured** on a throwaway Ether (v0.4.2-beta.10, SQLite, both keys) with each host call timed, five new two-word searches, 4.6 to 11.5 s: `kinds.upsert` 30 ms a Scene (3.0 to 3.4 s for
  100); ThePornDB's Studios, days and Performers checked with StashDB in two parts one after the other, 3.1 to 3.5 s and 20 to 26 requests; StashDB's search 1.4 to 2.3 s, then ThePornDB's
  0.6 s; the add-on's own work 0.5 to 0.8 s; browses 2 to 8 ms. The tests' costs are those now (`src/testing/real-costs.ts`): the fakes had left the writes out of most tests.
- **"garden hose" fell from 11 Scenes to 8** though none was lost: the 11 were StashDB's, titled so. The first ThePornDB Scenes with the Tag Garden made the search read as that Tag and "hose", which
  eight Scenes meet; 37 have both words. Now the words as typed follow a reading that names a Tag or a look beside other words and does not fill a page (`ScenePlan.typedToo`, `title-search.ts`).
  A Tag alone, a Performer or Studio beside Tags, and ages or years are read as before. Cost: one browse more, two on a later page.
- **8 of 145, 5 of 237:** the count was ThePornDB's while the page was short "for want of time" (`behind`, gone). A short page counts what is held.
- **Mended:** both searches in one call (`takingAlong`); StashDB's page written as far as the Viewer's page needs, and a word that names a Tag asked of the Scene (its text or that Tag) rather than
  let through; the page's Studios in one round (`studiosLike` takes several, five a request; `STUDIOS_A_KEEP` gone). A further page is not begun when one as long as the last would end too late.
- **Seconds, rows (ThePornDB's), StashDB + ThePornDB requests, before then after, the same database:** leopard heels 9.4, 5 of 300 (0), 23+1; 9.3, 29 of 29 (24), 11+1. camping tent 6.0, 11 (0), 3+0;
  9.1, 40 of 104 (39), 19+2. landlord's daughter 10.8, 12 of 34 (9), 29+1; 7.3, 14 of 14 (11), 12+2. velvet curtain 4.6, 8 (6), 11+1; 3.3, 8 (6), 8+1. The first three again: 0.2 s, the same rows, no request. The fifth, picnic blanket, had no requests left for an after.
  The first two ran before the words' check was made quicker (1.5 to 1.7 s of them, 0.15 to 0.25 s in the last two: `searchedWords`). "garden hose" now 37 of 37, "leather corset" 33 of 33.
- **After the review of c4b8040:** its "sure to show" went by names Ether does not index (aliases, credits, codes) and by any word's beginning, so "red dress" stopped at 20 rows of 40 where half of
  StashDB's 100 said Reddish or had the Tag Redhead. Now the Scenes Ether surely lists (`textMatches` over the names indexed) only go first, and the browse says when the page is full (`ViewersPage.short`):
  writing goes on until then or until none is left, and a page left full is asked for again once it lists fewer (`underWay.fullTo`). A few Scenes too many are written, ten at least a time.
- **Random worlds incomplete with Background work:** no Scene was lost for good, a Viewer's later ask got it. A search Background work had finished, then scrolled further and failing or out of checks,
  stayed finished for it. It is opened again, and StashDB's pages are read as far as a Viewer asked. Of 400 worlds none stayed incomplete; 13 needed one more round: in the four traced the last page fell in the ten seconds before an ask is tried again.
- A Studio's, Performer's or Tag's page that is not full counts what is held too (20 of 230 is 20 of 100). The fakes' browse finds text by Ether's own rule. `roundMs` is 500, derived from the after traces, not measured anew.
- **Left:** a later page of a search StashDB finds much for asks StashDB for the same 100 again.
- No kind item field or manifest permission added.

## #204 More product codes of ThePornDB's JAV titles (2026-12-25)

- Of 200 listed titles 98 had no code read and 2 had a part of one. Now 52 of the 100 are read, 48 are not.
  - Read: 18 with `AI` after the number, 4 with a piece's letter, 16 a part, 11 a split number, 2 a seven-letter label, 1 digits first.
  - Not read: 19 a number of one or two digits, 15 a shop's prefix (`h_-5rbc-164ai`, `h113sl-014ai`, `15ald-00730ai`), 8 a digit inside the label or a letter before the number, 6 a one-letter label.
- **A split number, not a part:** `SAVR-012-02` was taken for part 2 of SAVR-012. The label's titles of the same weeks run from 1146 to 1235, `PARATHD-046-09` stands beside 4535 and 4536, `DSVR-02-036` beside `3DSVR-2038`: ThePornDB dashed a number padded to five digits.
- **A part** (`JKSR751-06`) is two digits after a dash, in a release name too, unless a date follows; one digit there stays a disc of the whole.
- `C` after a title's number is not read (it marks subtitles). `codeSearches` pads only a plain code, so a release named by another shape costs one request.
- **Checked:** the fixture names and the names found for the 40 sampled codes, the 200 titles against each: 76 Matches before and after, none gained or lost. Every code found in those names, and live's StashDB codes, against each name: 1,590 kept; 37 gained, all the same number padded another way; 2 lost, both a date read as a code by the check itself.
- Seams: `test/product-code.test.ts` (new), `codeMatches`, the movies' JAV copies. No kind item field or manifest permission added.
- **Left:** `DSVR-2036` is not taken for `3DSVR-2036`; no date code or `FC2-PPV` was among the 200 (the second is read, date codes are not).
- **After the review of 84aed8e:** a split number is joined only where ThePornDB's `external_id` or title is read (`productCode`); it had been joined in StashDB's codes too, so `HB-01-005` Matched HB-1005 and not itself. In a Pack, a file's two-digit part is a piece of the whole title, as `-A` and `-CD1` are; a title that is a part takes only its own.
- **`AI` set apart is ambiguous** (`RMD-633 AI`: the remaster, an AI edit of the plain title, or a Performer's name in capitals), so both titles take such a name; a joined `RMD-633AI` is the AI title's alone. The feed looks the plain code up first, then the AI one, a request more under ThePornDB's usual pace. No name in the fixtures has `AI` there.

## #208 Lists scrolled to their end (2026-12-25)

- **Studio:** StashFlow sends `depth` null, so the list held the Studio's own Scenes while StashDB's pages and count are its sub-Studios' too. A Studio asked for brings them at any depth now; one left out still only with `depth`.
- **Tag:** page 1 needs two of ThePornDB's pages (forty Scenes a day) and its part ended before the second, so the list was `heldOnly`. "37 new of 40" on asking again was the right order, a consequence of that.
- **Search, three causes:** (1) the phrase searched is another name of one Tag, and #202 had the words as typed follow only a reading that does not fill *one* page, never a Tag alone: the list ended with that Tag's Scenes, with about 550 held that have the words. (2) Scenes counted as covering a page that are not on it (`later`, in place). (3) A page out of time went out short.
- **Now:** the words as typed follow on the page where the reading runs out (`fewRead`), by a phrase that is one Tag too, not by a single word (`cherry` stays the Tag). `FoundScenes.asTyped` says a list ends so; `Held.short` reads on only for such lists, else a Performer's name would be "not found yet" for as long as the sources find the words.
- **Why the tests passed:** no sub-Studios, no Tag with a page of Scenes a day on one source, no Studio of its own per search result, no phrase that is a Tag. All are worlds in `src/testing/both-sources.ts` now.
- **Real Ether, both keys, before then after:** Studio 3 pages and a jump to 2011, then 12 full pages in order, 480 Scenes, none twice. Tag: ThePornDB on page 1 only, then 37 to 39 of each 40 on 5 pages, none twice; page 1 7.3 s then 9.5 s; later pages 0.6 to 7.8 s and 1 or 2 StashDB requests, then 7 to 13 s (two of four asked twice) and about 15.
- **Search on the real Ether:** run before cause 1 was known: no early end, but page 2 "not found yet" five times. With cause 1 mended, only replayed over that database, sources off: pages 1 to 4 full of 573. StashDB's allowance was spent.
- **Random worlds:** 400, none lost, doubled or wrong. Of about 3,900 pages 170 were "not found yet" with sources that answered, and came when asked again.
- **Left:** a Studio tile's `scene_count` is its own Scenes only. A search with other criteria may still end early. After page 1 is asked again Scenes of one day may stand in another order.
- No kind item field or manifest permission added.
- **After the review of 4dc1f0b:** one rule in place of the special cases. Each source has a frontier, the day down to which its Scenes are held without a gap; a page past the first shows only what is above the least far one, goes on from a day and not a place, and the list ends once each source has. `heldOnly`, `HeldDay`, `behind`, the remembered end and `lastDay` went.
- **Orders without a frontier** (a search, by title): read on until the page is listed full; the end only when each source ended. A phrase that is a Tag with more Scenes than Ether can leave out (256 values) now goes on with the words as typed.
- **The proof is a walk over random worlds** (`test/list-walks.test.ts`; `WALKS=0-636` for more): six kinds of list, 636 worlds each, none wrong; five of the six kinds are red on 4dc1f0b with the six worlds of the usual run.
- **StashDB requests of a Tag's later page:** 25 Studio days and 13 Performers a request (10 and 6 before), and two of ThePornDB's pages checked together: 3 on average and 8 at most in the walks, from 15. The larger requests are not timed on the real StashDB yet.
- **Limits:** Ether's text search ends at 1,000 Scenes; a first page left short by slow sources ends the list until it is opened again; after a slow first page the second may begin with newer Scenes (6 of 636 Tag worlds); a source that stays down keeps later pages "not found yet"; a Studio's or Performer's list with another filter may still end early.
- **After the review of b85654f:** a source that refused still capped the pages by its old frontier, so with ThePornDB down after page 1 a Tag showed 40 of StashDB's 300. It now leaves the scroll (`takingPart`, `Scroll.out`), as does one that is slow for two asks in a row in which no source moved. It is asked last, when the others run out; two such asks in a row that get nothing end the list.
- **ThePornDB down (no answer, 401, 429, 503) from page 1, 2 or 4 of that Tag:** all 300 of StashDB's, 1 to 3 asks "not found yet"; the same 10 minutes and 26 hours later; once it answers, 500 in order.
- **StashDB down:** ThePornDB's new Scenes cannot be checked, so none is added; what is held is shown to its end. A Tag or Studio nothing is held of cannot be named then, and errs as before.
- **A search with a filter no source answers** says "not found yet" once a day at most on page 1. A failed request for 25 days or 13 Performers is asked once more in tens and sixes, and the rest of the answer keeps to those.
- **Walks again:** 636 worlds of each of the six kinds, and each with eight outages (either source, from page 1, 2 or 4 on, or pages 2 to 4): none wrong. A list a source left is opened again once it answers, and must then be whole and in order.
- **After the review of e7b0a63, a search by date:** StashDB answers by relevance and takes no order (`searchScenes`; `queryScenes`' text looks in titles alone), so its answer is read to its end before page 1, 1,000 Scenes at most with names and dates only (`stashdb/found.ts`, 4 pages in the first call, 6 in the next), and whole Scenes by id as the pages need them. ThePornDB takes `q` with `orderBy=recently_released` and gives it by date; the answer is checked for that and for its words, else it is read best first. A search has a frontier for each source now, as a Studio's list has.
- **Ether honours `sort` for a text search** (v0.4.2-beta.10, `resolveSearchOrder`); the fake had ignored it, so the walks could not assert a search's order. They do now.
- **ThePornDB's part of a search was dropped rightly, and ended wrongly:** none of the 25 on its first page had both words in what Ether indexes, and one such page was taken for its last. Now three in a row are.
- **`StudiosLike` was 5 Studios a request;** a real Tag's page has 25 to 40 Studios no page had before, the fake's had nine in all. Now 40 a request, both ThePornDB pages together. A large request ends after 3 s, and the smaller size is kept for a day.
- **Real Ether, the lists of the review, before then after:** search page 1 6.1 s then 11.9 s, dates rising 95 times in 6 pages then never in 4, ThePornDB's Scenes none then 128 of 160; Tag's later pages 9 to 14 StashDB requests then 6 or 7, median 7.1 s then 5.6 s.
- **Limits:** a search's first page takes about 12 s where StashDB finds 1,000 Scenes. When a source has no time left on page 1, page 2 begins above page 1's end, once. Scenes of a ThePornDB search read best first may come at the list's end. StashDB's Scenes past its best 1,000 are not listed.
- **Walks:** 636 worlds of each kind, plain and with eight outages, a search's order asserted: one fault, left. A filtered search whose sources are slow and refuse now and then passed over 9 held Scenes, there when it was opened again.
- **On live, big searches "took too long" from page 3 (72fc0bf):** the Owner requires women, and two in three of the Scenes ThePornDB finds have no such Performer as the add-on reads them, so one page of forty took five to seven of ThePornDB's pages, each a turn of the pace (3 s). On live 34 of them (102 s of turns) gave 210 Scenes for five pages. The throwaway had no gender required, which is why its runs passed. With live's What to import it failed alike: 6 pages, 3 "not found yet".
- **Where a page's 8 to 9 s went (its host calls timed):** requests and turns 5 to 6 s, the add-on's own work 1.4 to 1.9 s, writing Scenes 0.4 to 1 s, KV 0.1 to 0.4 s for 700 calls. Half the own work was one thing: a searched Tag's family read from all Tag names anew for each reading of the list (now once, `tagFamilyIn`).
- **Now:** ThePornDB is asked for Scenes with a required gender alone (`performer_genders[Female]=1`; measured: `Female` and `Male` are its words, `FEMALE` and a list are a 422; 2,580 found became 1,705), and up to four pages are read before StashDB is asked about them. Background work asks alike; it had read a dated search's pages in another order, and then each Scene by id.
- **The count:** ThePornDB's own (672) was of every Scene it finds, and at the list's end the count was of those kept (108). Now the sources' counts are taken down by the share kept so far, and added.
- **Real Ether after:** another big search, 6 pages, none "not found yet", 17 of ThePornDB's requests; opened again the same count. ThePornDB's allowance did not reach for three searches.
- **Left:** a Performer without a shared record has a gender under `extra`, which the add-on does not read, so their Scenes are left out where a gender is required: about a third of a search's.
- **A search opened again left Scenes out (a526bc5, and 72fc0bf on live):** Ether gives a plugin's text search best first whatever sort it asks (`adapterKindBrowse` passes neither sort nor cursor), against what was noted here before. A page was the best few hundred put by date, so which Scenes it had changed as more were kept; the first opening lacked some too. Now every Scene the search gives is read and sorted, days asked for by range past 1,000. The fake answers so too.
- **A second cause of the same:** once more than 1,000 held Scenes had the Tags a search names, the words' own Scenes were left out for good. The real search that failed had under 300, so it was the first cause.
- **A page asked again within 10 s** asked its source nothing, and counted as its second failure, which put ThePornDB out of the scroll. A later page is now asked for at once.
- **A filtered search's page went on Scenes the filter leaves out:** of the 800 ThePornDB finds for one search, 12 were long enough. ThePornDB's `duration` is that length to the second, so it is asked for the longest first; for a Tag, `tags[<n>]` beside `q`. Two `performer_genders` find either (800 for one, 828 for both). StashDB's search says each Scene's Tags and length, so only those that pass are asked for whole.
- **Real Ether after (another search, women required):** opened three times, 5 pages, none gone, the third the same as the second; opened first 11.3 s then 3.7 to 6.7 s, again 0.5 to 0.7 s. Filtered by length: 88 Scenes in 3 pages, 9.8, 0.9 and 1.5 s, where page 3 had not come. Beside Background work: 10.2, 4.3, 3.5 and 5.0 s. None "not found yet". By a Tag, 4 pages: 10.7, 9.2, 10.0 and 10.4 s, and beside Background work 11.3, 4.3, 6.1 and 4.4 s with one "not found yet"; opened again none gone. Page 1 had none or two of ThePornDB's Scenes, as the time ran out before they were checked, so page 2 began with newer ones; opened again all were in order.
- **A text search of more than 1,000 matches took up to 1,099 browses (5e931e6)** when the page needed near 1,000 of them (Kodi's `per_page: -1`, page 25 of 40): each narrowed the days by a few Scenes. `newestText` now takes five at most: the best 1,000 say how the days are spread, ranges of about 700 are asked for one after the other, and past five the best of the older ones follow in order. Three or four were enough for 1,050 to 60,000 matches; the fifth is for a range that held too many.
- **Cost:** a page reads up to 1,000 rows of a search with that many. A filtered search asks StashDB for its search again though the words alone were asked for. Sorts other than by date have the best 1,000 in their order.
- No kind item field or manifest permission added.

## #219 StashFlow v1.48.0 (2026-12-26)

- **It opens the Scenes beside the one playing** in real paused players (`PlaybackPreloader`), in place of 1.46's warm-up request (`StreamPrewarmer`). For a Scene not ready that was a whole Play nobody asked for. Nothing in the request tells it from a Viewer's Next, and a wrong guess would refuse a press, so the Scene's address decides: one not Available is listed at `stream.video` (`NOT_AVAILABLE_STREAM`, `stash/stash-scene.ts`), which StashFlow does not take for Direct (`streamSourceKind`) and so never opens ahead. It plays the same. An Available one keeps `stream`.
- **Not kept from the warm-up:** in 1.48 a next Scene that is not Available no longer joins Prepared ahead, as the app asks us nothing about it. Since Ether v0.4.1 that work reads saved results only, so it seldom made the Scene ready in time. The warm-up of 1.47 and older is answered as before, at either address.
- **`ids` on `FindPerformers` and `FindTags`** (a picker reads the ones already chosen, and drops from the filter what it does not find by the id it asked): each answered as its own page answers it, under the id asked, one at a time, as ThePornDB is asked. One whose source has no key now is left out; a source that fails fails the list, so the filter is not changed by it.
- **The feed is not covered:** `tiktok_scenes_view.dart` opens the next Scene whatever its address, as in 1.46, and nothing in its request says so. Scrolling it plays each next Scene. In the guide.
- **The versions menu** did nothing on Apply while `stream.video` played, as no entry had that kind (`_selected`). `sceneStreams` has one more entry for StashFlow, which the menu shows no row for.
- **Real StashFlow 1.48.0** (its debug build on an Android emulator, our adapter on a memory host, five-minute videos): with a Scene playing for 45 s, the next one, not Available, was never asked for; Next played it at `stream.video`; the one after it, Available, was opened ahead 1 s later, and Next then asked for nothing new. Its own repositories pass against the adapter (`compat/run-stashflow.sh`).
- **`ScenesDestroy`** is read-only, with the older `SceneDestroy`.
- **The compat test** follows StashFlow's moved files (`ServerProfile` is in `core/domain/entities`, the GraphQL client is `package:graphql`), so it no longer builds against 1.47.
- **Why no Claude session had adopted it:** the compat run of 2026-12-25 opened the pull request, then its Claude step ended at "Workflow initiated by non-human actor: github-actions". `ether-watch.yml` starts that run with its job's token, so its actor is always the bot. The step names it in `allowed_bots` now; `ether-watch.yml`'s own runs come from its schedule, whose actor is a person. It takes effect once on main, where the schedule runs.
## #211 The gender on a site's own Performer entry (2026-12-26)

- **One seam:** `performerGender` (`theporndb/source.ts`): the main profile's (`parent`, or a `/performers` record itself), also when empty; `extra.gender` only with no main profile. `genderOf` is private now. Every import, search, list and refresh reads Scenes through `sceneFromThePornDB`, so `keepScene`, the item's genders, `featured` and the Performers screens follow; `performerRow` (`stash/theporndb-directory.ts`) uses the same function.
- **Who they are is unchanged:** an entry has no birthday or link here, so its name, gender and `extra.birthday` alone pair it with nobody. As before, a Scene both sources surely hold pairs the Performers it names alike, and their pair is kept; more entries reach that rule now, as fewer Scenes are left out before it. Names alone (never gender) decide a Scene's Match and Merge.
- **`extra.birthday` is left.** ThePornDB's schema gives a main profile a `birthday_type` and `extra` none, so an estimate cannot be told. Read, it would let Youngest and Oldest age leave out Scenes now not judged, put numbers in the age fields Rules read, and as `identity.birthday` pair an entry with StashDB's Performer (the new test goes red). 104 of the 232 Scenes measured had one.
- **Side effects:** such a Performer is now a Featured Performer when their gender is listed, searched for among the first, and in "Genders with an unknown age", so an app's age filter, which wants every Featured age known, leaves their Scenes out.
- **How many more, an estimate from searches, not a day's releases:** 232 of 925 Scenes (25%) were left out in the issue's measurement, so a third more are kept. In the ten recorded searches (`tpdb-replay`, asked for women) 1,187 of 2,905 that had the words were left out (41%; 7% to 58% a search): a ceiling, as the recording kept neither those Scenes nor why. Creator sites count in both, and the days leave most of them out.
- **Scenes passed over** come in at a day's re-walk (7 and 30 days), by an ask older than a day, or by a Favourite starred again (its walk is forgotten when unstarred). No walk begins again for this by itself.
- The test world `leftOutSearchWorld` leaves its Scenes out by an empty main profile now. Test: `test/theporndb-own-entry.test.ts`.
- **Seven days of releases (2026-12-19 to 25), both rules on the same 22,038 Scenes**, a woman required, oldest age 39, creator sites "Only when looked up": 1,150 kept, not 1,124, so about 4 more a day; StashDB holds one of the 26 already. Before StashDB's own are taken out. On creator sites 10,352, not 6,376: about 570 more a day, kept only with creator sites "Everywhere", or as someone looks them up. So the searches' 25% to 41% are nearly all creator sites'.
- No kind item field or manifest permission added.

## #228 StashDB's walk into the Scene index, and everything held (2026-12-26)

- **The task** `scene-index` (`catalogue/index-task.ts`): every held item once (`kinds.items`, those the index has passed over), then StashDB's walk a page a step (level 3), with `SceneIndex.upkeep` before each page and hourly after. State: `scene-index/filled` (`index-state.ts`), which also has `indexAnswersLists`, the one question a list asks, and the Status row (`indexProgress`).
- **The walk misses nothing:** StashDB takes a page number, so an offset alone cannot overlap the page before. `overlapping` picks a page size up to a fifth smaller whose page begins at least a twentieth of a page early; the page must hold one of the last five ids of the one before, else the walk begins again, once. Scenes added or changed meanwhile come by the sync from the walk's start (`Run.indexSince`).
- **The sync** (`job.ts`) puts every changed Scene in the index before it writes the Catalogue's, whatever the Scope. A walk of every Scene (`full`) asks within the Scope, so it does not move the index's `since` on; the next ordinary sync starts from there. With 0 days to import a sync is never `full` now: there was no Scene to walk, and it would never have been the index's.
- **One place for item writes:** `scene-writes.ts` calls `index-writes.ts`. Give `upsertScenes` the Scenes the items were built from. An item alone changes only the marks of a row there is (`SceneIndex.mark`). StashDB's rows are the walk's from the first write, and outlive their item. An index that fails notes the ids (`scene-index/missed`) and the task puts them right.
- **Marks of a Scene the walk meets** come from the plugin's stores (Local files, Releases), as its item's do, held or not: Ether has no read of many items by id in a job.
- **The quota:** it stops when the index takes what Ether's durable quota leaves after 256 MiB, and goes on when there is room.
- A test of other tasks calls `indexFilled(host)` (`testing/work.ts`). Test: `test/index-fill.test.ts`.
- Left: the real walk is not timed. No kind item field or manifest permission added.
## #229 Scene lists from the Scene index (2026-12-26)

- **The seam:** `SceneFinder.indexed` (`stash/scene-finder.ts`) answers a page from the index or null, and `onlyEther` there says which plans are Ether's. FindScenes asks it first; everything after that line, `askForFoundScenes` and `scroll.ts` among it, is the old way, for #231 to delete. Groups still use `find`.
- **`stash/index-list.ts`:** the question (parts on one state of the index), the scroll's record (`stash/index-list/<hash>`), and filling a page. **`stash/rows-listed.ts`:** What to import, a Local file or a touch, shared with #225's counts. **`lookups/by-id.ts`:** fetching by id and keeping; #224 adds ThePornDB there. **`lookups/fetch-ahead.ts`:** a task, "The next page of lists".
- **Offsets without a growing state:** page p starts at (p-1) x size, plus the places passed over before it, noted only where that number changes. So a page can be asked again, and a scroll without Rules notes nothing.
- **The index's interface** was asked for one more sort, `field:youngest` and `field:oldest` over the genders listed (added to `memory-index.ts`), and must take text queries inside `sources`.
- **Host calls** (MemoryHost, 40 Scenes none of which is held, page 2): 1 request by id, 2 browses, 1 upsert, 14 KV reads, 3 KV writes. Before the cut 130 reads, 42 writes and 49 single item reads. A page opened before: 1 browse, 8 to 11 reads, 1 or 2 writes, no request. The first import of 400 Recent days Scenes: 30 KV reads for 747. Not timed on a real Ether yet.
- **What made it so:** the index's `held` mark (`catalogue/index-held.ts`: `markedHeld`; `HELD` in every row put for a held Scene, carried over by a walk's put); `maybeStored`, the Scenes whose Releases and Local files are worth asking for (`WriteOptions.stored`; never for a caller that has just stored one itself); a page's looked-up records in one key (`scope/seen/page/`). A Scene held is still asked of the stores exactly, so a sync of held Scenes reads as many as before.
- **ThePornDB on:** lists stay as before the index (`asksThePornDB` in `scene-finder.ts`), as #228's `indexAnswersLists` says yes on an install of ThePornDB alone. For #230 to take out.
- **Tests:** `test/lists-from-index.test.ts`, and every filter of `sameOnEveryRoute` is now asked of the index too. `compat/serve-adapter.ts` answers from the index: StashFlow 1.48.0's own code passes, and the replies differ from Stash's as they did before.
- No kind item field or manifest permission added.

## #224 ThePornDB's studio Scenes in the Scene index (2026-12-26)

- **The task** `theporndb-index` (`theporndb/index-task.ts`): the list of sites (`index-studios.ts`; `index-sites.ts`, pure), the walk by rounds (`index-walk.ts`), the day's changes (`index-changes.ts`). State: `theporndb/index/state` (`index-state.ts`), which has `thePornDBWalked`, the one question a list asks, and the Status row's part.
- **Last at the pace:** level 3 with a period of a day, and a walk refused a turn waits 30 s without telling the job, which would else bring it before everything after two minutes (`refusedSince`). The changes are level 2 and take turns as others do.
- **Cheap to keep:** one small key a request. The lists are in keys of 500, this round's and the next's apart; the site list in keys of 1,000 until it is sorted. About 1,085 requests for the sites, 12,600 lists by the sample, some four days in all.
- **What a creator is** differs from `keep.ts` (`PLATFORM_SITES` 2, learnt as Scenes come): with every site known it takes 10 and most of the parent's sites. `keep.ts` still counts a studio with two series named after it as a platform, for the days to import.
- **Twins** (`src/index/twins.ts`): keys, so the real index can match the parts of two sources in its upkeep.
- **GraphQL** answers `studio.parent` null whatever the site is under, and has no JAV or movie. `created`, `deleted` and the ids agree with REST (8 Scenes compared). So what a site is under is kept: 64 keys `theporndb/index/sites/<n>` by the UUID's end, and the names above in `theporndb/index/above`. Creators' sites named after their platform are not in it. A site the walk has filed and ThePornDB moves later is filed anew only by a walk after a gap.
- **Sorting the sites** is a step of its own: 2.3 s for 108,406 made-up rows and 0.9 s to file them, in Ether's QuickJS (v0.3.28's `LoadJS` in a `go test`, within 64 MiB).
- Tests of other tasks: `thePornDBInstall` and `indexFilled` have this one done. Test: `test/theporndb-index.test.ts`, `test/index-twins.test.ts`.
- **Manifest:** network permission `theporndb.net` added. No kind item field.
- Left: the real walk, on a throwaway Ether.

## #230 Lists over both sources (2026-12-27)

- **One condition gone:** `asksThePornDB`. `SceneFinder.indexed` answers with ThePornDB on; everything after it in FindScenes is still the old way, for #231, but `lookUpFoundScenes` stays: `index-list.ts` calls it (`filledLive`).
- **`theporndb/scenes-by-id.ts`:** GraphQL's Scenes, for a page (`whole`) and for the day's changes. Test data: `test/fixtures/theporndb-scenes-2026-12-26.json`, three real Scenes by REST and by GraphQL. The one difference is the site's own picture.
- **`heldOnlySources`** (`rows-listed.ts`): the sources with no key. `ofAnySource(any, heldOnly)` takes them, so a count beside a list (#225) should pass them too.
- **What to ask ThePornDB:** `thePornDBBesideIndex` gives `now` (the page waits) and `later` (`leaveFoundScenes`). An ask left beside a StashDB Studio's or Performer's list has `beside`, and the task judges it first (`judgeBeside`), so the answer makes no request.
- **Later pages** add what came as another part of the question (`cameSince`), by comparing the ids of both states, for lists of at most 20,000.
- **The Merge** asks StashDB as it did: the index cannot say that exactly one Scene of the Studio Matches. ThePornDB Scenes kept by a page were not checked when kept, so the daily check meets them.
- **The task "The next page of lists"** needs no particular key, so the Status page shows it always.
- **Changed tests:** `theporndb-only` (its fake answers GraphQL, and has ten creators' sites, as the walk's rule needs), `theporndb-viewer-wait` (numbers are stored by a request that asks ThePornDB). Test: `test/lists-from-both-sources.test.ts`.
- Left: with StashDB's key removed, a ThePornDB Scene whose StashDB twin is in the index and not held is not listed (`index/twins.ts` goes by all rows). Not timed on a real Ether.
- No kind item field or manifest permission added.

## #223 The Scene index itself (2026-12-27)

- **One seam:** `sceneIndex(host)` (`index/scene-index.ts`): `put`, `mark`, `remove`, `upkeep`, `at`, `status`; on a state, `page`, `counts`, `values`, `known`. `test/scene-index.test.ts` compares it with `testing/ether-browse.ts` on random Scenes and queries; `test/scene-index-parts.test.ts` stops it at each write.
- **Parts overlap in date.** By ranges of dates each put rewrites the range it falls in; as built a put writes itself and says what of older parts is gone or marked anew. A page asks every part (some 70), which is why each question is one read and one loop a part.
- **Costs found late:** a blob read is 0.2 ms, not 0.05, so reads that lie near each other are one; titles, term rows and names are most of the size.
- **Tag words are left to the Tags** (`tag-words.ts`): the words of the 14 Tags a Scene has were a quarter of the first format. A word of more than four Tags is kept whole, as uniting so many lists is slower.
- **Not met:** the first page after a restart, for four kinds of list (spec, "The index as built"). Pages, size and memory are.
- **With the lists on it (#228, #229, #224, #230):** a page of 40 Scenes not held reads the plugin's storage 26 times at most, ten of them the index's (its list of parts, and whose turn it is to change it). Kept in blobs it loses nothing, where the in-memory one had lost Scenes Ether held: a test of the Merge then lists a pair once.
- **Twins and the Merge differ in one case:** the index hides a ThePornDB Scene when one StashDB Scene has its day, title, Studio and a Performer (`index/twins.ts`); the Merge (`strictTwin`) is also unsure when StashDB has a second of that day, Studio and Performer by another title.
- **Room:** the walk stops at the quota less 256 MiB, 805 MB of the 1 GiB, which counts parts replaced in the last half hour: about 3.9M Scenes.
- **For whoever asks:** a page of ids alone is quicker sorted by `released` than with no sort, which reads each title. `values` and a merge of 65,536 rows (68 s) are for Background work.
- No kind item field or manifest permission added.

## #225 Counts of Studios, Performers and Tags from the Scene index (2026-12-27)

- **`index-counts.ts`** is the one place a row's Scenes are asked: `indexCounts(host, names, touched)`, null while `indexAnswersLists` says no, then `of(kind, rows)`. `graphql.ts` makes it once a request and hands it on as `Mine.indexed`; every number in `directory.ts` and `theporndb-directory.ts` goes through it.
- **A request never calls `IndexView.values`** and counts 100 rows at most to choose among (`numbersToPick`); more take the kept order's numbers.
- **The orders** (`scene-orders.ts`) are made by a task, `scene-orders`, one share of the values a step on one `mark`; `stash/scene-orders-next` says how far it is. They are blobs in Ether's cache (`kept-order.ts`), so losing one only means making it again. One used in the last 10 minutes is not replaced, or a scroll would show a row twice.
- **StashDB's rows of an order** are read by name (`studiosNamed`, `tagsNamed`) or by id (`performersListed`, new), a page in one request.
- **Which names are StashDB's:** `values` over StashDB's part of the index alone (`sources: { stashdb: [] }`).
- **ThePornDB's names** the walk does not keep come from the newest Scenes of the rows shown (`namedByScenes`, `graphScenes`), many in one request.
- **A search's names** (`libraryReader`: whether the library has a Tag or Studio, and how many Scenes) ask the index too, once it answers.
- **`stash/counts.ts` stays, all of it:** before the walk ends every list falls back on it, and `paging.ts`, `random-scenes.ts`, `scene-finder.ts`, `title-search.ts`, `words/vocab.ts` and the Status page read it still. For #231, once nothing falls back: `counts`, `byScenes`, `sortedHere` and `EXACT_*` in `directory.ts`, `exact.ts`, `recount-task.ts`, `theporndb/popular.ts`'s numbers.
- Left: not timed on the real index, neither the last step (it puts up to 365,000 rows in order in one call) nor a search's read of a whole order.
- Test: `test/counts-from-index.test.ts`. No kind item field or manifest permission added.
## #226 New Releases Matched against every indexed Scene (2026-12-27)

- **The seam:** `scenesInIndex` (`playback/feed-index.ts`) answers, for up to 40 named Releases, each one's Scene, null (its source has none), or undefined (ask the source as before). `askIndex` in `feed.ts` puts those found first in the queue and marks the rest (`indexAsked`, `notOnStashDB`), so nothing is fetched twice for a Release that waits on ThePornDB's pace.
- **The same candidates as before:** the exact day, and the name's first two or three words as a Performer's name. One kind is lost: StashDB's search by name also gave a Performer whose alias it is when their name holds the same words ("Lily Lane May", alias "Lily Lane"), and the index has no aliases. None of the 6,307 recorded names was such.
- **`noOthers`** (`matching/rule-f.ts`) is new beside the rule, which is unchanged: `mayBeAnothers` lets one word differ, so with an index behind StashDB "First Date" would have gone to "First Anal".
- **Seen, as before:** the rule takes `TeamSkeetStepSiblings` for a Scene of `TeamSkeet Selects` that day with the Performer.
- **Requests:** 250 Releases, 100 of them of Scenes not held: at most 7 requests by id and no other, where there were two or three a Release. The indexers are read as before.
- **Changed for StashDB's Scenes, with the index:** one not held is held too when its Release does not start at once (it was not before, and its Releases were stored for nobody), and is noted looked up: a Scene older than the Rolling window left at the next pass before.
- **`FeedState.later`:** the Releases nothing Matched, 300 at most, apart from the queue so that they hold up no read of the indexers.
- **ThePornDB:** its Scenes are fetched by id in one GraphQL request. While it answers badly (`FeedState.bad`) none is asked for, and the Releases put back are asked of the index again. A row can have a paired Performer's StashDB name and the Scene fetched ThePornDB's: ThePornDB is then asked as before.
- **Questions to the index:** 7 for 250 Releases with one source; not timed on a real Ether with 3.8M rows.
- **Not changed:** the StashDB ids TPB's catalogue names are still read one by one, and only for Scenes inside the Scope's dates: without them a Hint provider would be asked more.
- Test: `test/feed-index.test.ts`. No kind item field or manifest permission added.
## #238 StashDB's walk into the Scene index, faster (2026-12-27)

- **The cause was not the Scenes** but where a job runs: Ether lowers a job step's priority, on macOS to the efficiency cores alone (skill `ether-plugins`, `runtime.md`). Time a task's code in a job, never in a request. The times: spec, "The index as built".
- **`rowsByDate` / `rowsStep`** (`stashdb/client.ts`, `sync.ts`): a page of `RowScene`, what a row is made of and no more; `SceneToIndex` takes it, so `index/row.ts` cannot read a field the walk does not ask for without the types saying so. A field added to a row goes into `RowScene` and `QUERY_ROWS`. The fake answers with those fields alone.
- **`PutValues`** (`index/put-values.ts`): what follows from a value's text alone, kept by the instance (30,000 values). `IndexState.find` remembers where ids are, for one state.
- **`keysToRead`** (`storage.ts`): a store asked of a whole page lists its keys first. The walk must ask the stores itself: a Local file or a Release can be of a Scene with no item.
- **Order of an item's fields counts:** `plainFields` puts Available and the looks where they were, else every item would be written again (`test/catalogue-items.test.ts` said so).
- **Upkeep:** parts of 2,048 rows and more wait until they fill a part (24 at most), so a walk's row is merged once. A sign is worked out otherwise than before: rows from an earlier build of this feature are written once more when a sync brings their Scene.
- **Left:** to go under 15 s a page on a Mac the put would have to write no part of its own: rows kept as Ether's JSON until a full part can be made of them would save about a third by estimate, as lists do not use the index before the walk ends.
- Tests: `test/stashdb.test.ts`, `test/index-fill.test.ts`, `test/scene-index-parts.test.ts`. No kind item field or manifest permission added.
## #231 No Scope to choose; the old paths go (2026-12-27)

- **One way for every list:** the index (`stash/index-list.ts`), Available, Local files, Groups, Trending and a Viewer's history with it. `kinds.browse` is asked by `stashId` alone (`stash/scene-browse.ts`). `src/testing/ether-browse.ts` stays as what the index is held against, one page with no cursors.
- **Two questions kept apart:** a list is always answered from the index; "is StashDB whole in it" is `!stashDbToAsk(host)`. `besideIndex` (`lookups/found-scenes.ts`) asks either source for what its part lacks; `feed-index.ts` trusts StashDB's part only once it has caught up.
- **Before the Owner presses Start importing** the days to import are 0 (`readWanted`, `job.ts`): the walk begins with the key, and the sync then keeps the index alone. `BUILD_KEY`, `buildStarted`, the wizard's step key `build` and its route keep their names, as Ether remembers steps by key.
- **"StashDB's Scenes were imported"** is `importedStashDbScenes` (`state-key.ts`): a sync that kept the index alone says nothing of it, else a key tried and removed would stop ThePornDB's imports.
- **Trending Scenes** go into the index alone, no more into Ether, so Vela has those Ether holds.
- **Settings gone:** `stashdbScope`, its year. **Kept:** `recentDays`, `theporndbRecentDays`; 0 is "none", as Ether cannot save an empty number.
- **Names moved:** `src/scope/` is `src/rolling-window/`, its keys `rolling-window/…`; `catalogue/scope.ts` is `catalogue/settings.ts`; `scope-options.ts` is `import-options.ts`. No migration: no release wrote them.
- **A twin whose source is asked nothing** (`IndexAsk.heldOnly`): `TWIN_HELD` marks beside `TWIN` that StashDB's Scene is held.
- **Found on the way:** `IndexState.said` named how many later parts say rows of a part are gone, not which; once upkeep made two of them one, a kept answer could show a removed Scene again. The random test of twins found it when asked with `heldOnly`.
- **Found on the way:** a Studio's page asked in the same millisecond as a search lost ThePornDB's turn twice and showed nothing; `takeTurn` (`theporndb/client.ts`) now takes the next once.
- **A test that lists needs the index:** `indexItems(host, items)`, `indexWalked(host, "stashdb", scenes)` for StashDB's own (their ids UUIDs), then `ordersMade(host)` for a list by Scenes (`src/testing/work.ts`). An item put straight into `kinds` is in no list.
- **Not measured** on a real Ether: lists during a walk, the removal pass on every install that holds something.
- No kind item field or manifest permission added.
## #242 ThePornDB asked for each thing once (2026-12-27)

- **One reader of `/changes/scenes`:** `index-changes.ts`, hourly. `keepChanged(host, scenes, now)` (`changed-scenes.ts`) gives Ether what is Ether's of Scenes fetched by GraphQL, for the changes and for those chosen from the index. The Merge hears of a held one by `noteStrictTwins`, before it is kept.
- **The days to import** (`widening.ts`): paged through once, today and later first (`Window.onward`); at its end `ThePornDBIndex.from` says from which day on the index has every Scene, and those days are never paged. `begin(host, now)` sets where the changes start. `chooseStep` takes what the index has and Ether lacks; `takeUp` says when (a day begins, What to import or the days change, the walk ends, a gap).
- **`askScenes`** (`graph-asked.ts`): up to 100 Scenes, halved when ThePornDB fails, one left out alone; the reader of the changes asks for that one again a day later, whichever task met it.
- **Creators:** `siteDirectory(host)` answers `{ creators, above }`. `creatorSiteLeftOut` asks it once `directoryRead`; before, `platformsShown` errs towards leaving out, as the walk's end brings in what was a studio's. Gone: the platforms learnt, rule B's queue, verdicts and requests, `underAnother`, four kinds of storage key.
- **Turns** (`index-task.ts`, header): the changes are level 1; the walk has the level of the import (`importLevel`), so they alternate. A first import of 30 days takes twice the time for it.
- **Kept from before:** `walkDaysAgain`, re-reads at 7 and 30 days and the sync's `behind`, for JAV titles and movies, which no index has.
- **For tests:** `thePornDBInstall(tpdb, { newIndex, platforms, changedFrom })`. By default the index is "walked" and nothing is paged; `newIndex` for days to import, with every Studio in `tpdb.sites`, else the walk ends without its Scenes. A platform needs 10 pages of creators' in the fake's sites. `FakeThePornDB.broken` for `/scenes/<id>` fails that Scene by GraphQL too.
- **Left:** a new Studio under nobody with fewer than 4 Scenes stays a studio; a changed Scene ThePornDB fails on is tried a day later, not the next hour; after a gap the held Scenes outside the days to import, and creators', stay as they were; with creator sites "On" a creator's Scene listed ahead of its date is not taken as its day begins.
- **Not measured** on a real Ether: the requests "after" are counted from the code.
- No kind item field or manifest permission added.
## #244 Narrow Rules, outages, Status and texts (2026-12-27)

- **A Rule cannot be asked about** a Scene Ether does not hold, so `stash/index-list.ts` writes, looks, and goes on: `Reading.fill` answers `resume`, `Scroll.part` keeps what an unfinished page got, `PageNotFoundYet` has StashFlow ask again. A change to `fill` is tested in `test/lists-with-rules.test.ts`, which moves the clock by what a request and a write take.
- **StashFlow's Retry of page 1 takes a new random seed:** `openingKey` is the list's key without it.
- **`keepFetched(..., { lookedUp: false })`:** the caller notes the shown (`noteShown`); the hidden have no looked-up record, so the removal takes them.
- **`sourceAsked` / `indexHasAllOf`** (`catalogue/source-asked.ts`): the two questions about a source. Ask them, never a key alone.
- **`rowsAsked` / `askOfRows`** (`stash/rows-listed.ts`): what a list and its count ask alike.
- **`keptNames`** (`stash/known-names.ts`): names without StashDB. `writeScenes` and the sync's `apply` note them. `tag-ids.ts` imports nothing of the directory, or `catalogue/` would load in a circle.
- **Status:** `indexProgress` says a walk waits for its key or card; the panel shows from the key on.
- Tests: `test/lists-with-rules.test.ts`, `test/names-held.test.ts`, and in the feed's, set-up's and settings' own. No kind item field or manifest permission added.
## #243 Faults of the Scene index with several instances at it (2026-12-27)

- **`Planner`** (`index/durable-index.ts`): a change is a function from a state to what changes in it, asked before the turn and again in it when the state is another. `IndexState` is made with the state before it and looks only at the parts that came since (`Looked`). `writeBody` stores a part but for its statements; `end` stores those with the head (`PartHead.apart`).
- **`sceneIndex(host, until)`**: when a change gives up waiting for the turn (`TurnTaken`). `call-kind.ts` says whether the call is a step of Background work, noted by `handle`; a test's call outside `handle` is one. Only `orNote` (`index-writes.ts`) gives a limit.
- **Misses:** `scene-index/missed/<time>-<random>`, one a miss, and `scene-index/any-missed` while there are some, as `kv.list` looks at every key the plugin has (`kvList`, Ether's `internal/plugins/store.go`): a page must not ask for a list of keys. `keepScroll` looks for keys its record does not name once an hour an instance, for the same reason.
- **`put(source, scenes, marksOf)`**: the mark of the state from before the marks were read.
- **`IndexStatus.begun`** names the filling. `readIndexState` and `readThePornDBIndex` read a state of another filling as a fresh one, one storage read more each: a list's page has 28, the Status page 13. A step that began before the index did changes nothing (`change`, `index-task.ts`).
- **`BlobGone`** goes by Ether's words ("not found"); `MemoryHost` now says them.
- **`anotherInstance(host, before)`** (`src/testing/instances.ts`): a second instance over a test's storage, told of each call before it is made. `test/scene-index-together.test.ts` has four of them change the index at once, some dying: 12 seeds, under 2 s. Three of the faults showed only so.
- **Left:** a note of a Scene whose row is there puts right its marks, not what else changed of it, until a sync brings it; the files a crash left, and those of a part whose head is the file lost, are deleted by nobody.
- No kind item field or manifest permission added.
## The item's shapes

`ITEM_SHAPE` (`catalogue/item.ts`), as it was raised. 2: Performers' genders, network and sites (2026-11-20). 3: `featured` (2026-11-20). 4: the featured Performers'
ages and looks (2026-11-21). 5: `availability`, `debuts` and `ageKnown` as pick lists, as Ether cannot change a field's type; `production`, the Tags' `categories` and
`tagAliases`, a `backdrop` (2026-11-23). 6: every Tag alias, every age from 18 up (2026-11-23). 7 and 8: no Tag aliases, for their size (2026-11-24). 9: no `sites`
and `categories` (7 rows a Scene, for Rules and Ether's console alone), no Tags in the hints (58% of them), no control characters in names (2026-11-24). 10: `performerIds`, `agesAll`, ages under 18
(2026-11-25). 11: the length in `index`, `performerCount`, `tagCount`, `studioAliases` (2026-11-29). 12: `agesByGender` and the length in minutes, for Rules; no `agesAll` (2026-11-30). 13: no
`ageKnown` (v1). 14: the shop's cover of a JAVStash title of an amateur label or sold on disc alone (2026-12-29).
## #248 The Scene index's code after the Scope went (2026-12-27)

- **No behaviour changed but one:** a Viewer's request tidies nothing of the index. `SceneIndex.crowded` has the index's task wanted at once past 80 small parts; `isBackgroundWork` tells the two
  apart (`index/durable-index.ts`). Without Background work they stop at 1,000 (`MOST_TINY`), and what would come after is noted as missed.
- **`scripts/check-exports.mjs`** (in `files:check`) refuses an export nothing imports, and one only a test imports, but for a named few.
- **Said in one place:** a row's marks, `index/marks.ts`; what the two index tasks share (room, a step of tidying, whose walk goes first), `catalogue/index-keeping.ts`; how far the filling is,
  `catalogue/index-filling.ts` (it was `index-state.ts`; `readIndexFilling`); a page's number and size, `pageAsked` (`stash/scenes.ts`); `ORDERED` (`stash/index-list.ts`) is raised when a list's order changes.
- **Names:** "import" for what the Owner starts (`IMPORT_ASKED_KEY`, `importStarted`, `/ether/v1/setup/start`, the wizard's step `start`), and "build" for nothing but the bundle. v1.0.0 wrote
  `catalogue/build` and has the step `build`; no code reads them, as moving from 1.0 is a reinstall under another plugin id (`CONTRIBUTING.md`, "Compatibility"). An install of a build from before this one is asked to start its import again.
- **Modules cut where a caller needs one side only:** `stash/directory.ts` into `name-reader.ts` (a search read for names), `directory-criteria.ts`, `directory-rows.ts` and `stats.ts`;
  `index/part-format.ts`, `part-terms.ts` (`part.terms`), `part-lists.ts` and `in-order.ts`; `playback/feed-scenes.ts` (a new Release's Scene); `lookups/answer-time.ts`.
- **Left whole:** the rest of `index/part.ts` (words, numbers, ids and titles share its columns), and the asks and the request that fills them in `lookups/lookups.ts` (two requests at once speak through an ask's record).
- No kind item field or manifest permission added.
## #250 What the orders by number of Scenes cost (2026-12-27)

- **An order of all Studios, Tags or Performers** takes a sixth of the time it did (294 s to 47 s for the three on slow cores, 76 steps to 16; the table is in the spec, "The index as built").
  `PartTerms.countWithin` adds to one map for all parts; `Tally` (`index/rows.ts`) is the rows counted against; `RowWindow.around` reads a shared list with what lies about it, for the count
  only, as a merge would read far more. `IndexView.values` takes `until` and goes through as many shares as are begun before it. The count alone of a list is `page` with `limit: 0`: with 1 it is put in order too.
- **What is kept between steps** is one or more blobs a step, by number of Scenes, so the last step puts whole runs together. `runsOf` sorts by name; Performers of one number are in no order.
- **When one is made** is `isDue` in `scene-orders.ts`: a day, a week for the names a search reads, half as many Scenes again, a walk's end. The key of a kept order has no date in it, or each day would be another question.
  `KeptUp` is what is kept of one for that.
- **Departure:** an order nobody uses is made again all the same when the index has grown by half or a walk ends, as a list opened then would lack most of its rows.
- **Not done:** counts kept by part (in the spec, why).
- **To measure it:** the figures are of Ether's own engine with a host that answers KV and blobs from a copy of an index; a loop there costs some 30 times what it does in Node, so Node's times say little.
- No kind item field or manifest permission added.
## #251 A pasted link, id or hash; the adult mark; Retry-After (2026-12-27)

- **`pastedIn` / `knownIds` / `lookUpPasted`** (`lookups/pasted.ts`), used by `sceneFinder.find` before any word is read. The Scene is shown by an ordinary list of its
  id alone, so What to import, Rules, a Merge and a twin work as in any list. `firstPage` (`stash/index-list.ts`) is such a list's: no scroll noted, no source asked beside the index, nothing
  fetched ahead. No source answering is `PageNotFoundYet`, as an empty page would be taken for the answer.
- **ThePornDB by name:** its API takes "slug, id or uuid" (its OpenAPI file; not tried live). It answers an id only on the list it is on, so a bare id asks each list the Owner keeps.
- **`"adult": true`** in the manifest: read in Ether's source, it changes the Marketplace's list alone (`upstream/contract.md`).
- **`retryAfterMs`** (`retry-after.ts`): 3 s to an hour. ThePornDB's goes into its cooldown, which every instance reads. StashDB's is kept by each instance (`stashdbFor`): another
  asks once and learns it. The sync waits as long before it tries again.
- **`instanceMemory` is one for a job's host and a Viewer's** (`sameInstance`): `asJobHost` had a memory of its own each call.
- **Run now waits in calls of 5 minutes at most** (`LONGEST_CALL_WAIT_MS`, `work/run-now.ts`): Ether fails a job that asks for a longer one, which a `Retry-After`, or ThePornDB's longer cooldowns, made it do.
- **Left:** a Local Scene is not found by its file's hash; a link to a Studio or Performer is read as words.
- No kind item field added; one manifest field (`adult`), no permission.
## #252 Vela finds Scenes that Ether does not hold (2026-12-27)

- **`src/vela/`:** `liveSearch` (`/ether/v1/kinds/scene/search`), `expandFacet` (`…/expand`) and `readingWithoutViewer`, the host whose `kinds.browse` reads by id
  from `kinds.items`, as neither call names a Viewer. `browse.liveSearch` and `browse.expand` in the manifest; Ether indexes nothing again for them.
- **The search is `sceneFinder`'s** with `PageAsked.alone` (`firstPage`, #251), so that it cannot read differently from a Stash app's.
- **Facets:** `studio` and `performers`. Vela's Performers tab goes by `featured`, but opens a person by id, and Ether looks that up in each `people` facet named: with `featured` too it would ask twice.
- **Seen on a throwaway Ether** (v0.4.2-beta.10, SQLite, port 32754, 5,000 made-up Scenes, each round of requests taking 0.5 s; its folder is `~/.ether-test/scene-vela`):
  a search answered in 5 to 30 ms with what was held, and with the rest after 1 to 3 s, 4 s on a new instance; a Performer's page came with 20 more in 1.2 s, a Studio's had 200 in 8 s; a Rule on a
  Studio hid what its search and page brought; the Rolling window's pass took the pinned ones. A star set in Vela did not keep its Scene, as the guide says.
- **In tests only:** ThePornDB's Scenes, a source that is down.
- **Left:** what a Viewer's Rules hide is fetched and stored all the same, as Ether does not say who asks; a page opened again does not count as looked up while nothing is brought.
- No kind item field or permission added; two manifest fields.
## #255 DeoVR's first list (2026-12-27)

- **A second adapter,** `deovr` (`none_lan`), routed in `src/plugin.ts` to `vrRoute` (`src/vr/routes.ts`), which is not given the posted body. The Stash routes never see its requests, nor the other way round.
- **Seams:** `vrLists(host, viewer, answerBy)` (`vr/lists.ts`) gives `{name, scenes}[]`, the Scenes as Ether's items: where a list is added. `vrTiles`, `vrScene`, `findVrScene` (`vr/scene.ts`) write a Scene
  for any player, `versions` a list already. `linksFor` and `VrLinks` (`vr/address.ts`) are its addresses. `vr/deovr.ts` has DeoVR's shapes and nothing else.
- **Shared with Stash apps now:** `playReply` (`playback/play-reply.ts`), the answer to a request for a Scene's file; `localPictureReply` (`local/picture-reply.ts`); `blobReply` (`stash/images.ts`);
  `hostOf` and `isPrivateIp` (`playback/away.ts`).
- **The file's route** looks the Scene up once in 5 minutes for a Viewer (`openedScene`), as each range comes there. Ether checks the Rules on every one: a Rule made while a Scene was open was a 404 on the next range, on a test Ether.
- **`MemoryHost.mount` and `.published`:** the adapter a request came through, and its published address.
- **On a test Ether** (SQLite, a made-up MP4, a stand-in for StashDB in the bundle) all of the way was tried with `curl`; a library of one Scene took 14 ms.
- **Left:** a Local Scene is a VR Scene by its Tags alone until file names are read (#258).
- No kind item field or manifest permission added.
## #266 Trailers from ThePornDB (2026-12-27)

- **`trailersOf(kv, items)`** (`theporndb/trailers.ts`) says the trailers of some Scenes from their items and what is kept beside them, for a player that may be given one: the VR
  players' `videoPreview` (#267). It asks nobody. `noteTrailers` keeps one beside an item; `trailerFile` is the one rule of what counts as an address.
- **Not built: `paths.preview` for StashFlow.** Its player sends the token to any server (the spec, "As built (#230, both sources)", has what was tried). Once a StashFlow release
  takes its headers from `mediaHeadersForUrl` there, `toStashScene` can be given the address; how to tell an older app is still to be decided, as its requests do not name its version.
- **Not built: a request for a trailer alone.** The one `births.ts` makes already tells it.
- **ThePornDB's GraphQL gives JAV titles and movies by id,** without saying so. Nothing asks it for one: the comment in `scenes-by-id.ts` says why, `trailers.test.ts` holds it.
- `hints.trailer` is new; it is no declared field, so `ITEM_SHAPE` stays. No kind item field or manifest permission added.
## #267 Trailers as DeoVR's previews (2026-12-27)

- **`VrScene.trailer`** (`vr/scene.ts`), null for none, from `trailersOf`: any VR player's. `deovr.ts` alone names it `videoPreview`, and leaves the field out without one.
- **`noteVrTrailers`** (`theporndb/index-walk.ts`) keeps the VR Scenes' trailers from whatever puts ThePornDB's Scenes in the index: the walk and the days paged through on a new install. The
  hourly changes come by GraphQL and bring none.
- **`IndexView.stashDbTwins(ids)`** gives the StashDB Scene each ThePornDB one surely is, by the index's own twin keys, whether or not the ThePornDB one is listed.
- **The side store is bounded by bytes now** (48 KB a key, 3 MB in all), not by 150 a key: 13,400 would not have fitted, and as the walk reads the newest first, the newest would have been dropped.
  It drops no Release for a trailer any more when storage is full (`takesNoRoom`).
- **Left:** an install whose walk is over has the trailers of what it reads from then on only; the walk reads its lists again after a gap. A VR Scene ThePornDB adds later has none unless REST brings it.
- No kind item field or manifest permission added.
## #256 A stand-in for DeoVR (2026-12-27)

- **`compat/vr-player.ts`** is the player: `VrPlayer(reach, address, …)`, with `open`, `askForEach`, `showPictures`, `press` and `report()`, what a person would see go wrong. `reach` sends one request:
  `overHttp` to a real Ether, `deovrDoor` (`src/testing/deovr-door.ts`) in tests, which stands for Ether before the adapter. Its shapes are strict: a field the spec does not name fails the library or the Scene,
  so a field added to `vr/deovr.ts` goes into its `LIBRARY` or `SCENE` too.
- **`compat/vr-ether.ts`** runs it on a throwaway Ether of its own, with `compat/vr-entry.ts` as the plugin: `--scenes`, `--videos`, `--pause`, `--home-address`, `--keep`. All held on v0.4.2-beta.10, SQLite, macOS.
- **500 Scenes are too many** for Ether's limit when each is asked for twice (the spec, "The lists"): 350 for #259.
- **Found on the way:** Ether serves no file of a plugin whose setup wizard has a required step left (404 `item_not_found`), though its Scenes are listed; and keeps "nothing to play" for a minute.
- **In tests only:** the giving up at 18 s, the limit, blank pictures, a changed Projection.
- No kind item field or permission added.
## #261 What a VR player asked for, on Diagnostics (2026-12-27)

- **`noteAsked`** (`src/vr/asked.ts`), called once by `vrRoute` for each request; the page's part is `src/status/vr-player.ts`, first on the page and only when there are rows. `askedFor` in `vr/routes.ts` reads a path
  once for both: a new address under `/deovr` goes there.
- **Storage:** `vr/asked/<instance>`, a key an instance, written without reading, at a row's 1st, 4th, 16th request and so on, or after a while. A new instance that finds four other keys takes their rows over and deletes them.
  The page reads those keys and adds them up; it reads nothing more before there are any.
- **Numbers are "at least":** what an instance has not written yet is written with its next request, and lost if it ends first. In a test, 400 Scenes over four instances cost 20 writes at most.
- **Seen on the throwaway Ether** of `compat/vr-ether.ts` (now a check there): the rows of the whole run, and the press given up after 5 s named as such.
- **Left:** rows older than a week are no longer shown, and are deleted with the next request of a VR player, not before.
- No kind item field or permission added; eight strings in the manifest.
## #257 The file a PC can play, and each version in DeoVR's menu (2026-12-27)

- **Built otherwise than the spec said** ("Which Release on a PC", as built): a VR player's Play is a named source (`vr`, then `vr-<file>`), not a note that turns `handOrder` round, as Ether shares a Scene's answer
  between apps. No other app's Play reads or writes anything new.
- **Seams:** `pc-order.ts` says what is known of a file (`FileFacts`, from its name and probe) and puts what a PC decodes first; `vr-play.ts` has the source names and the note (`vr/plays`, one key);
  `vrFiles` and `forVrPlayer` in `resolve.ts` choose. `revisited`, `searchAfresh` and `lookFor` were parts of `answer` and are shared now.
- **Decided:** a VR Scene whose width is not known is taken to be twice as wide as high, for "H.264 wider than 4,096"; a type nobody states is no MP4; a torrent nobody holds is not held on to for the next press.
- **Left:** the fall-back comes with the next request, not within the first. A Play begun again within 15 minutes of its first press, with Ether restarted in between, gets the next file though the first was good (seen on a test Ether).
- No kind item field or manifest permission added.
## #258 VR Scenes open with the right Projection (2026-12-27)

- **Seams:** `vr/projection.ts` is pure: `projectionOf(facts, noGuess)`, `oneProjection(versions)`, `markOf` for the title, `hasPlayersMark` for a file's name. DeoVR's own words for them are in `deovr.ts`.
- **`playback/vr-files.ts`** (`vrFilesOf`) reads the files of many Scenes at once, for the library, one Scene and `resolve` alike, on `ReleaseStore.getMany` (cuts a record out of its bucket's text) and `LocalFileStore.forScenes`.
- **`vr/marked.ts`:** `isVrSceneOrMarked` in place of `isVrScene` where one Scene is asked about; `markedScenes`, their ids for the lists (`vrRows`, `vr/viewer-lists.ts`, since #259).
- **Decided:** a version that says nothing counts as the usual one, since DeoVR hides its Projection button once it is told one.
- **Seen on a test Ether:** `Boat_360_TB.mp4` without a Tag, listed and opened as `[360 TB]`, `sphere`, `tb`. Not seen in the player itself.
- No kind item field or manifest permission added.
## #260 What DeoVR's titles say of a Scene with nothing to play yet (2026-12-27)

- **Seams:** `markFor` (`vr/scene.ts`) writes all that stands after a title; `vrStoredOf` (`playback/vr-files.ts`) says with a Scene's files whether nothing was found lately, by `nothingFoundFor` (`playback/store.ts`), which `resolve` goes by too.
- **Nothing new for the press itself:** a `media` reply waits, goes on and is asked again as Ether has it (`upstream/contract.md`).
- **Seen on a test Ether** (SQLite, port 32756, `~/.ether-test/scene-vr-257`; a stand-in with slow searches and files of this Mac in place of a debrid service's): the 18 s, the 503, the second press without a second search, a press given up. For #257: a VR player's
  MP4 beside another app's MKV of one Scene, one `ETag` for both names of a file, and the next file at the second press when the first would not open.
- **A test Ether answers 404 for every file until the set-up step StashDB is done or skipped** (`vr.py skip stashdb`).
## #259 All the VR lists (2026-12-27)

- **No ids are kept for a Viewer:** the request makes the lists from the Scene index. Why is in `docs/vr-players/spec.md`, "The lists", with the figures under "Measured".
- **Seams:** `listsOf(host, viewer, {held})` (`vr/viewer-lists.ts`) gives the lists in their order, each with `ids(offset, limit)`: a new list is a line there. The request asks with `held`,
  the task without. `vrLists` (`vr/lists.ts`) shares 350 tiles out among them and reads the Scenes. `viewersLately` (`vr/viewers.ts`) says as whom a player asked.
- **For the Stash side too:** `sceneFinder(…).ids` with `listedIds` (`stash/index-list.ts`), a filter's ids with nothing fetched or noted; `savedCriteria` (`stash/saved-form.ts`), StashFlow's saved form as a request has it.
- **The held VR Scenes are read once** (`MOST_HELD`), and lists of ids picked out of them: looking ids up in the whole index costs a new instance 0.4 s for 500.
- **`playback/prewarm-filters.ts` reads saved filters by `savedCriteria` too** since: before, what StashFlow leaves out, and the second number of a range, were lost there.
- **Joined with #258 and #260:** every list has the titles' marks and the marked Local Scenes, on one clock (the spec, "The lists"). `compat/vr-ether.ts` has all of it: `--filters`, two files a Scene, a Local Scene by its name alone, and a search
  longer than Ether's 18 s. A search counts there only when a Play began it, as Background work now Prepares the lists' first Scenes.
- No kind item field or manifest permission added.
## #262 The guide for VR players, and who can reach them (2026-12-27)

- **Tried in Docker** with `ghcr.io/braedonsaunders/ether:0.4.2-beta.10`: what Ether takes for home behind a bridge and behind three kinds of proxy. The table is in `docs/vr-players/spec.md`, "Who can reach it". To play someone outside
  on one machine: a Docker network of a public range with `com.docker.network.bridge.enable_ip_masquerade=false`, whose containers ask at the network's gateway and keep their addresses.
- **Named for all VR players:** the adapter is `vr`, "VR players" in Apps; the path stays `/deovr`. DeoVR's own shapes stay in `vr/deovr.ts`.
- **Seams:** `listsFilled` (`vr/lists-task.ts`) tells a library still being fetched from an empty one. `markFor` (`vr/scene.ts`) leaves the mark out where the title says it.
- **Found:** Ether's console has no Published addresses for an adapter without sign-in, so a player that used a 172.16 to 172.31 address is told to use the server's name.
- No kind item field or manifest permission added.
## #276 What the review of VR players found (2026-12-27)

- **Where things are now:** what a VR Scene is, in `catalogue/vr.ts` (`isVrScene` for one Scene, `hasVrTag` for its Tags alone, `markedScenes` for the lists) with the marks in `catalogue/vr-marks.ts`, so nothing in `playback/`
  imports from `vr/`; the record `vr/lists` in `vr/lists-record.ts` (`readLists`, `keepLists`, `listsFilled`); a request's headers in `request-headers.ts` (`headerOf`, `isFromStart`).
- **`local/marked-scenes`:** `LocalFileStore` keeps it in `put` and `remove`, once the task has made it (`recordMarked`). One not made yet is left so by them, as it would pass for whole.
- **`projectionOf` answers "unusual"** where something is known that is not 180° side by side and no rule fits; null is "nothing known" alone.
- **`listsOf` keeps its `held`:** which Scenes, whose names and which reading of words go together, and two functions would share all the rest.
- **Left:** a Viewer's history, Favourites or saved filters that storage cannot read cost the library, which then says so: without them it would list what is not so.
- No kind item field or manifest permission added.
## #129 Ether v0.4.2 (2026-12-27)

- **Pinned stable v0.4.2** in both pins and `minEther`; beta.10 is out of `ether-release.sha256`. Every row of `upstream/contract.md` was read at the tag. Ether's change since beta.10 touches ours in four places: idle instances closed or replaced, one fetch slot an origin kept from jobs, an indexer refused by host and port, and a saved source checked against a sharper copy after its 15 minutes.
- **An instance goes after 10 quiet minutes,** so what it holds in memory is read again more often. Its replacement gets a `/ether/configure` nobody saved: `noteNamesLeftOut` compares with the stored settings first, so it writes nothing.
- **In Vela, from the guide's limits:** a part-watched Scene is on the library page (ether#1922, seen on a throwaway), a playlist's card leaves out hidden Scenes (ether#1924) and filters follow a Viewer's limits, with counts that are a least number above 5,000 Scenes (ether#1926); the last two read in the source, not run.
- **Not in v0.4.2:** `keepTouched` on `kinds.delete` (ether#1921, next beta), `kinds.replace` (1923), a Play's reason (1925), faster writes of new items (2032), set-up links to other sites (2034).
- **PostgreSQL, a copy of a live database** (17,971 Scenes; restored from a dump: 6.7 GB of what was 37 GB with swollen indexes), the build before the rename kept: 2 s without an answer, its background steps done within 10 s, no plugin item table rewritten. PostgreSQL gets no snapshot before an update, so a dump is the way back. SQLite with 5,296 Scenes: 1.9 s, then 84 s of steps behind working lists.
## #278 VR players: an optional name and password (2026-12-27)

- **Seams:** `vrLock` (`vr/lock.ts`) says why a request is not let in, or null, and gives `coded(path)`, which every link is made with (`linksFor`). Its one place is `answer` in `vr/routes.ts`: a new route
  there is locked without more. DeoVR's words and fields for it are in `vr/deovr.ts` (`deovrRefused`, `deovrSignIn`). `lockSettingsErrors` answers Ether's `/ether/configure`: the first setting the plugin refuses.
- **`host.crypto`** (Ether's `ether.crypto.run`) is new to the plugin: random bytes and HMACs in constant time, which the guest has no other way to.
- **The code is in the query as `code`:** Ether's logs blank that name, and its adapter takes `token`, `password` and their like out of the query.
- **Decided:** while guesses go on, the right password waits too; what is open plays on. A guard for each caller needs its address, which Ether does not give.
- **Seen on a test Ether** (`compat/vr-ether.ts`): the stand-in asked to sign in, refused, let in, playing on after a pause, shut out by a changed password; neither password nor code in Ether's log, call log or data folder.
- No kind item field added. A manifest permission: the secret `vrPassword`.
## #272 Random order opens from Scenes fetched already (2026-12-27)

- **`IndexedList.first`** (`stash/index-list.ts`) is what a random list begins with: page 1 as the seed showed it within the hour (`Scroll.opened`), then what was fetched ahead for the
  list before (`Scroll.ahead`). `questionOf` puts those still listed first and the shuffle without them after. `keyOf` is one key for every seed, so `openingKey` is gone; `Scroll.sort` tells seeds apart.
- **`ORDERED` is 2,** also for the shuffle: `mixed` (`index/shuffle.ts`) mixed too little, and the first place of a list came up far too often.
- **`scenesById` asks for the Studios' images,** and `noteStudioLogos` (`stash/directory-rows.ts`) remembers them, so a page asks for logos only of Studios whose Scenes it did not fetch.
- **Left:** a random list refreshed again and again without a scroll to its second page still waits for StashDB each time, as fetching ahead of page 1 would be a request more than before. If the Scenes
  fetched ahead have left Ether by the time they are shown (weeks), they are fetched again and another page ahead of them: one request more, once.
- **Status, in its own commit:** before anything ran, the Scene index line said it was taking in Ether's Scenes; it says "StashDB: starts soon" until the first of them are taken in. It does not say that
  it waits for Start importing, as it does not: the index fills once a key is saved, at the schedule's first call, up to 15 minutes after the plugin loads (`workSchedule`, `test/index-fill.test.ts`).
## #274 A StashDB page that arrives too late is asked again smaller (2026-12-27)

- **`StashDBError.late`** (`stashdb/client.ts`): Ether gave up waiting. `failure` stays `unreachable`, so whoever does not walk treats it as before.
- **`pageStep`** (`stashdb/sync.ts`) halves a late page as it does one too large, and notes the size to grow back to (`WalkCursor.fullSize`); a page within `QUICK_MS` doubles the next, where little
  is then read again. One too large, or StashDB's own smaller pages, forget that size: they stay small. `Run.slowPage` hands the size on to the run's next walk.
- **Status** says that the answers arrive slowly while `fullSize` is there. A failed StashDB sync is tried again within 15 minutes (`FAILED_PAUSE_MS`), as it always was; Status said the hour.
- **Not told apart:** a connection that hangs until Ether gives up looks like a late page, so the page is halved four or five times, some two and a half minutes, before the waits begin.
- **Not changed:** a Favourite's history (`stashdb/history.ts`) asks for 100 at a time already, and again after 5 minutes.
- No kind item field or manifest permission added.
## #129 Ether v0.4.2 (2026-12-27)

- **Pinned stable v0.4.2** in both pins and `minEther`; beta.10 is out of `ether-release.sha256`. Every row of `upstream/contract.md` was read at the tag. Ether's change since beta.10 touches ours in four places: idle instances closed or replaced, one fetch slot an origin kept from jobs, an indexer refused by host and port, and a saved source checked against a sharper copy after its 15 minutes.
- **An instance goes after 10 quiet minutes,** so what it holds in memory is read again more often. Its replacement gets a `/ether/configure` nobody saved: `noteNamesLeftOut` compares with the stored settings first, so it writes nothing.
- **In Vela, from the guide's limits:** a part-watched Scene is on the library page (ether#1922, seen on a throwaway), a playlist's card leaves out hidden Scenes (ether#1924) and filters follow a Viewer's limits, with counts that are a least number above 5,000 Scenes (ether#1926); the last two read in the source, not run.
- **Not in v0.4.2:** `keepTouched` on `kinds.delete` (ether#1921, next beta), `kinds.replace` (1923), a Play's reason (1925), faster writes of new items (2032), set-up links to other sites (2034).
- **PostgreSQL, a copy of a live database** (17,971 Scenes; restored from a dump: 6.7 GB of what was 37 GB with swollen indexes), the build before the rename kept: 2 s without an answer, its background steps done within 10 s, no plugin item table rewritten. PostgreSQL gets no snapshot before an update, so a dump is the way back. SQLite with 5,296 Scenes: 1.9 s, then 84 s of steps behind working lists.
## #280 Both sites' work at a fair share of the time (2026-12-27)

- **`Rest`** (`work/chooser.ts`, rule 6; `WorkState.rest`): after a step of a task whose steps take 10 s or more, half as long again belongs to the other tasks whose steps fit in it. `TaskRecord.took` holds
  each task's last three step times; the middle one counts (`usualMs`). The job keeps the rest until the first choice after it, in which the long task comes behind the others at its own level.
- **Why the job waits in a rest:** counting time spent and giving the turn to who had least does not help by itself. ThePornDB's tasks are nearly always waiting for their pace, some 2 s, when the turn is
  given, so the walk got it, and a page cannot be interrupted.
- **Not chosen: a ThePornDB request sent beside StashDB's page** (`takingAlong`). On a good connection the page arrives in 4 to 6 s and the other 40 s are the index's own work, so it would add one request a
  page, and one task would have to send and keep another's.
- **Left: turns of ThePornDB's pace not used during a page are lost.** Two saved up (`takeTurn`) would give a third more requests in the simulation, but up to 25 in a minute with a Viewer's two, where ThePornDB
  refused at about 25.
- **The simulation** of the real mix is in `test/theporndb-turns.test.ts` ("beside StashDB's walk"), through `workStep` and the real client.
- No kind item field or manifest permission added.

## #289 What the review before the install found (2026-12-27)

- **An order made as What to import changes** has the time the one before it was last used, so the two tied and page 2 of a scroll came from the new one, whose making had also dropped the old one's blobs.
  Of a tie the one made first is now the one in use (`lastUsed`, `stash/kept-order.ts`), and the new one's first use is noted at once. Left: orders are not kept for each Viewer, so another Viewer who opens the list meanwhile moves the scroll to the new one.
- **A run of the VR lists** notes the Viewers it began with (`Run.of`), so one who asks meanwhile is due right after.
- **A saved filter that is a Scene's link or id** is a VR list of that Scene, if the index knows it by id. One by a file's hash is not: only a source can say whose it is, and `ids` asks none.
- **Status** says "within the hour", of the index and of the sync (`lastError.waitsLonger`), while StashDB asks for more than 15 minutes (`Retry-After`, an hour at most).
- **The import step's time, measured** on a new install with both keys: 6 of ThePornDB's 30 days in 6.5 hours, beside both walks.
- No kind item field, manifest permission or KV key added.

## #291 VR players in set-up, and a name in Apps that says what they are (2026-12-27)

- **Ether draws only an adapter's `label` on its Apps page** (`ConnectionHub.tsx`, `frontend_adapter.go`, v0.4.2): `clients` is read nowhere. So the label names the subject and both players,
  without "Classic": Ether refuses a label with more than two words in three capitalised (`LintCopy`).
- **Set-up's step `vr`** is optional and has no test: it links to the entry in Apps, and takes the name and password.
- **A VR player counts for the last two steps**, as Kodi does: a library it was let in to is an app connected, a file it asks for with `GET` is a Play once Ether is handed sources for it.
  The wizard itself checks Connect an app only after a Stash sign-in is made, so an Owner without a Stash app skips it; the checklist needs no skip.
- No kind item field, manifest permission or KV key added.

## #295 Where a StashDB invite key is found (2026-12-28)

- **The link goes to StashDB's own guide, and no key is copied:** StashDB replaces them. It is in set-up's first step, the README and the user guide.
- **A field's help is plain text in Ether** (`SchemaForm.tsx`, v0.4.2), so the key's help in Settings names the site without a link.
- No kind item field, manifest permission or KV key added.

## #299 JAVStash can be connected, and is asked by its own rules (2026-12-28)

- **`src/pace.ts`** is ThePornDB's pace made general (`paceClient`, `untilNextTurn`, a `PaceOf` a site); ThePornDB's client keeps its keys and behaviour.
- **`src/javstash/client.ts`** is `createStashDB` over a `fetch` that keeps JAVStash's rules: username in `User-Agent` (asked once, kept with a mark of the key), a turn each 1.2 s, no search of JAVStash's own.
  `createStashDB` takes a `name` for its messages; `StashDBFailure` has `paced`, with `retryInMs`.
- **`PLUGIN_VERSION`** (`plugin-id.ts`) is `manifest.json`'s; a release writes both and builds the bundle.
- **Not yet:** its key alone passes no step, imports nothing, and is not in the Status page's checklist or Needs attention (#303).
- Manifest: network `javstash.org`, secret `javstashApiKey`, integration `javstash`. KV: `javstash/pace`, `javstash/pace-refused`, `javstash/viewer-wait`, `javstash/user`. No kind item field.

## #301 JAVStash's Scenes are ids of the plugin's own, and open and Play by link or id (2026-12-28)

- **`javs-<uuid>`** goes on in `withJavStashIds` (`javstash/source.ts`), round the client that `javStashFor` gives, and comes off there; nothing else handles bare JAVStash ids. `stashBoxSource` is StashDB's adapter told its name; JAVStash's has no word search.
- **Index ids:** shape 4. A part with JAVStash's ids has a fifth zone; one without is written as before, and an older one is read (`test/fixtures/scene-index-2026-12-28.json`, written by the build before).
- **By id:** `fetchById` and `lookUpPasted` ask JAVStash a request after another, ahead of Background work (`OWNER_AHEAD_MS`). A Performer's, Studio's or Tag's page is JAVStash's record, else the name kept (`known-names.ts`). Birthdays take one request a Scene page.
- **Pictures:** `artReply` for a Scene's (StashFlow, VR); none in Kodi, and none for a Performer or Studio. Ether fetches the kept item's picture from javstash.org itself, outside the plugin's pace and `User-Agent`.
- **Harmless until later:** not in `CatalogueSources.list` nor asked for hashes, Packs or twins; no days to import; no Favourite's history; `held` rows in the index.
- **For the index's walk:** `INDEX_SOURCES` is stored by position, so `javstash` goes last.
- KV: Studio names of JAVStash's join `stash/names/studio/<hex>`. No kind item field, manifest permission or key added.

## #300 JAVStash measured with a key (2026-12-28)

- **Results:** `docs/research/javstash.md`, section 8; the spec's index walk, sync, pairing, names, Studio, compilations and VR are written from them.
- **For #302:** new Scenes are not in the edit stream, so the sync reads `UPDATED_AT`; a page may be 1,000 Scenes.
- **For #305:** a Release's code may be in a shop's spelling (`sone00718`), and a site's ending is part of a code (`-10mu`).
- **Pictures** are on JAVStash's own host: #310, before any build with #301 meets a key.
- The measuring job is not kept.

## #302 JAVStash's Scenes are in the Scene index (2026-12-28)

- **`catalogue/index-walk.ts`** is a stash-box's walk a page at a time (`walkFrom`, `nextPage`), used by StashDB's task and JAVStash's (`javstash/index-task.ts`, `index-state.ts`). `overlapping` now takes the
  page size that brings most new Scenes, so StashDB's walk asks a little less too.
- **Pages are gathered** in an instance's memory (`SCENES_A_PUT`) and put together with the state. The state's `gathering` and `atOnce` are for instances that change places.
- **What changed** is `UPDATED_AT`, then `EDIT_STREAMS` (now in `stashdb/sync.ts`), then `batchRefetches`: `changesPage` has every changed Scene whole, which is where #303 can write those Ether holds.
  Not done there: `performerMerges`, and items held in Ether, which stay as they were written.
- **`CATALOGUE_SOURCES`** is the list to go through where two sources were named. `indexWalked` and `indexDropped` take the source. `indexHasAllOf("javstash")` is true once the walk and its changes are in.
- **`javStashForRows`** is a client whose every call is one request (no `sisters`); its rows have the fingerprints and aliases (`rowsInFull`). #303's import needs `javStashFor`.
- **`index/cut-words.ts`** cuts Japanese into pairs, for any source. A run an earlier build kept whole is found by its beginning (`test/fixtures/scene-index-whole-runs-2026-12-28.json`, written by the build before).
- **`IndexRow.also`**: a JAVStash row's code and aliases, words only. **`ALSO_NAMED`** is asked in a query, no field: a search that names a Performer lists the JAVStash Scenes with that name among theirs (`SceneContext.alsoNamed`). #304 and #306 can replace it by a pairing.
- **Once after the update** the orders of Studios, Performers and Tags are made again, as what they are kept by names a third source.
- KV: `javstash/index/state`. No kind item field or manifest permission added.

## #313 The Scene index has room for all three sources (2026-12-28)

- **`KEPT_FOR_OTHERS`** is 128 MiB: StashDB, ThePornDB and JAVStash are about 900 MB together, and the index may use 939.
- **A plugin cannot raise its own durable quota** (Ether v0.4.2: 1 GiB, `RuntimeOverrides[id].DurableBytes`, the Owner's alone), so Status says where to.
- No kind item field, manifest permission or KV key added.
## #314 JAVStash's trending titles are in the Trending Group (2026-12-28)

- **`catalogue/trending.ts`** keeps a list a source (`LISTS`: its name and key, in the order they take turns) and has the two readers all others use: `trendingIds`, the lists of the sources asked now
  taken in turn, and `trendingTexts`, the Group's name and sentence. Another source's list is a line in `LISTS` and a `refreshTrending` in that source's Background work.
- **`refreshTrending` takes what asks,** not a client. An empty answer counts as a failed one, for StashDB too. It throws only when the request's turn has not come.
- **JAVStash's** is a step of `javStashIndexTask`, wanted as upkeep once a day, ahead of the walk's next page and without room for the walk.
- **The Trending Group goes with StashDB's card too,** where only its key counted; the built-in filter is left out with no key at all.
- **`queueTrending`** fetches its candidates by `fetchById`, so JAVStash's take one request for all, and a source that does not answer leaves the ten places to the other. `preparedAheadWanted` takes no StashDB client any more.
- **`inTurn`** is in `src/in-turn.ts`, for Groups and this.
- **For #304:** `trendingIds` is where a title's hidden row becomes the one shown, at the better place. Until then a hidden row drops out of the list and its count, and may be the one Prepared ahead.
- **JAVStash's VR Tag `VR専用` is in `VR_TAGS`** (`catalogue/vr.ts`), for the VR lists and for a Play's 3D Releases.
- **Not covered:** Scenes queued before a key was removed are still prepared.
- KV: `javstash/trending`. No kind item field or manifest permission added.
## #310 A JAVStash title's cover shows on the first look (2026-12-28)

- **What and why:** the spec, "Pictures". A first build answered with a plain picture and left the cover to Background work; the Owner refused it, so nothing of it was landed.
- **`shopPicture`** (`javstash/shop.ts`) reads the shop's id from a Scene's `urls`; `sceneToItem` puts the picture into `art`. Such an item has no `StashHints.cover`; one with a cover hint is JAVStash's own picture's.
- **`countRequest`** (`javstash/minute.ts`) counts JAVStash's requests, a KV key each, put before the others are read: exact without a compare-and-set. `javStashNow` is the client for someone waiting, `javStashFor` Background work's.
- **`fetchCovers`** (`javstash/covers.ts`) asks for several covers at once and keeps them; `coverReply` is an app's request, `kodiPictures` a list's. `picturesTask` only fetches ahead.
- **`upsertScenes` keeps the copy:** an item built from JAVStash's answer knows of none, so it is put on there, for every writer, the sync to come too: one read of the item held for each such Scene written without artwork.
- **A 403 rests the pace too,** for any request, and **`javStashRefused`** waits 5 minutes when JAVStash is out of reach (`retryInMs` is 0 then, not absent).
- **`http.fetch`, not `fetchToCache`:** that one tells no headers, so a `Retry-After` would be lost.
- **`FakeJavStash`** answers pictures and fails the test on a wrong address, a missing name or a key sent.
- **Not confirmed, as nothing was asked of JAVStash:** that a picture needs no key, that it is resized, how long one takes, and that no redirect is made.
- KV: `javstash/sent/*`, `javstash/covers/state`, `javstash/covers/new`, `javstash/covers/rests`. No kind item field or manifest permission added.

## #317 ThePornDB's popular Scenes are in the Trending Group (2026-12-28)

- **`theporndb/popular.ts`** counts the people who have a file of each Scene of a day, whoever asked for the page (`countPage`), and makes the list
  (`listPopular`) for `keepTrending` in `catalogue/trending.ts`: a list made of ids there are, where `refreshTrending` asks a source for one.
- **`theporndb/popular-task.ts`** is a task of its own, "Popular on ThePornDB": in the index's task it would have the walk's turns or none. It asks for the days
  that the days to import do not page through (`daysLeftToPage`), one an hour while the walk is not over.
- **`trendingIds` names StashDB's Scene** for a ThePornDB one surely the same, from `twins` kept with the list; both ids while StashDB is not asked, of which the index lists one.
- **For #304:** the pairing by product code can fill `twins` in the same way; `keepTrending` takes them.
- **The tests' installs** have every day counted already (`popularCounted`), so other tests count their own requests.
- KV: `theporndb/popular`, `theporndb/popular/days`, `theporndb/left-out/popular`. No kind item field or manifest permission added.

## #304 A JAV title several sources hold is listed once (2026-12-28)

- **`index/twins.ts`** has the rules and keys, **`index/titles.ts`** settles them (`settleTitles`, in place of `settleTwins`), and **`index/carried.ts`** finds the row listed by what the one not listed has.
  `testing/twins.ts` is the plain reference, which random rows and questions are checked against.
- **What else hides a title whole** goes in `marksOfTitle` (`titles.ts`), which has all its rows together: for #309, its age rule.
- **`index/chosen.ts`** says which row of a title a list has when `IndexAsk.sources` leaves some out. An instance keeps its answer for a question, and works out only what a new part turns.
- **`IndexView.listedAs(ids, ask?)`** says which of some ids a list has as another of their title, and as which. `trendingIds` goes by it for all three sources, ThePornDB's by name too, so `keepTrending` takes no `twins`.
- **`IndexAsk.everyRow`** is for a caller that asks of rows and not for a list: what Ether holds, counts of it, the feed.
- **`pairingCode`** (`matching/product-code.ts`) is a reading of its own. Matching's `productCode` and `titleCode` are as they were; #305 may take it up.
- **A key of codes is not in an index filled before this:** the unreleased feature has no migration. A walk begun again writes them.
- **Orders of Studios, Performers and Tags** count a value that both rows of a title have twice (`values`); the numbers shown do not.
- **`scene-index-together.test.ts` fails for other seeds than its own,** before this change too: its writers' turns go by timing.

## #309 No Scene with a Performer under 18 (2026-12-28)

- **One rule, `leftOutByAge`** (`catalogue/adults-only.ts`, ADR-0013). It is applied where the sources' clients answer (`marked`: such a Scene says it is deleted and stays in its page, so no walk's count of a page changes),
  where Scenes are written (`write-scenes.ts`, `job.ts`, `leave-by-age.ts`), and in the index by every question (`IndexState.absent`).
- **In doubt out:** the rule has an age of its own, `youngestAt` (a part of a birth date counts from its last day, of a Scene's from its first; release or production date, the earlier). `ageAt`, for the ages shown and filtered by, is as it was.
- **Rows stay, hidden,** and hide the same Scene on the other source, both ways, Available or not (`index/titles.ts`; any shared key is enough, and only a row's own age counts). `known` and `status` still have them;
  `IndexView.leftOutByAge` says which they are, and why (`own`, `twin`). `markedHeld` and `maybeStored` ask it too, or a held one would not be found to be removed.
- **From before the rule:** a row has every gender's youngest age and a birth after the Scene. An item has the ages but not such a birth, so what is asked by id asks the row as well (`withoutLeftOut`). Where an item is all there is of a
  ThePornDB Scene (a JAV title or movie), it says nothing of a birth after it, nor of a Performer with no gender unless everyone is listed, until it is written again.
- **An index filled by a build before this** has only the ages worked out, so not a year or month alone, a production date, a site's own birthday or the other source's copy: it is filled again once (live's is, for #304 as well). No migration.
- **ThePornDB's REST and GraphQL:** a site's own birthday of a Performer (`extra.birthday`) is in REST alone, and nothing in this repo shows that GraphQL offers it (ThePornDB was not asked). GraphQL's answer keeps the row's mark (`scenesFromGraph`), and a changed Scene
  with an undated Performer is asked of REST by itself before it goes in, unless it is listed with the same day and undated Performers. By the figures of docs/scene-index/spec.md that is at most some 1,000 of the day's 28,800 requests; not measured.
- **Found out late,** by a fresh answer or a pairing made after the walk: whoever fetches a listed Scene calls `leaveByAge`, which marks the row, so that it is not counted and asked for again at each look.
- **Birth dates corrected:** StashDB's edits of a Performer's birth date refetch their Scenes. ThePornDB says only that a Performer changed: the Scenes of theirs are asked for again when the index lists one they were under 18 in by
  the birthday given now (by id, theirs or the paired StashDB one), or when it is another than Scenes were left out by (`theporndb/minors.ts`), once a birthday.
- **Matching** still weighs such a Scene, so that a file or Release that is surely its own is not given to another (`goneAtSource`).
- **Measured** on a generated index: the first question of an instance takes 1 to 3 ms more at a million rows (9 to 12 ms), about 1 ms at 300,000; later ones take what they did.
- **The Local library** asks both ways too (`isSceneLeftOut`): no part, fold or Local Scene is made of such a Scene's file (`test/local-adults-only.test.ts`, each claim step).
- New row field `underAge`, "yes" on every row the rule leaves out by its own answer. The changes' run (`theporndb/index`) has `births`, the Scenes still to ask of REST. `rolling-window/state` has `adultsOnly` once a pass has removed what was held.
- KV: `theporndb/minors/<hex>`, whom ThePornDB Scenes are left out for, and by which birthday. No kind item field or manifest permission added.

## #305 JAV titles searched and Matched by product code (2026-12-28)

- **What it does and its limits:** the spec, "By product code".
- **`matching/jav-name.ts`** is all of a JAV title's own reading: `javSearches` (a Play's searches), `javSays` (whose name it is, asked by `codeMatches` and `releaseVerdict`) and `codesNamed` (the codes a name
  may carry, read loosely, as the rule decides afterwards). It takes codes apart by #304's `pairingCode`. Nothing in it is asked of a Scene without `SceneFacts.jav`, so western Scenes go the way they went.
- **`titlesCoded`** (`javstash/by-code.ts`) is the lookup by code for Background work: hand it the names that come next, and they share the request. It throws `paced`.
- **`scenesByCode`** on the stash-box client and on JAVStash's source: codes and ids in one request.
- **JAVStash is in `CatalogueSources.list`,** between StashDB and ThePornDB. Packs for Favourites still go by StashDB and ThePornDB alone.
- **`Queued.codeLeft`** (the scan) keeps a file that waits for JAVStash's turn from being looked up by fingerprint again.
- **Proof on the recorded harvests** (640 Scenes, 9,034 names): the same 9,641 searches and the same verdict for every name, 1,078 Matched, before and after.
- **Left for later:** what is held through a new Release goes through `writeScenes`, so #309's rule there covers it.
- **`javstash/at-rest.ts`** is what a lookup by code goes by after a failure: `javStashRest` before asking. `titlesCoded` notes how each request went, but a rejected key. In the feed `takeWaiting` lets those that waited go on, in the scan `byCode` decides who waits.
- **`javstash/rejected-key.ts`** is the one record of a rejected key. The client writes it (`StashDBOptions.keyHeard`) and refuses by it before anything is sent; `keyWhileAsked` answers null by it, so the index's
  task, the covers and the lists stand as with the card off. A new caller of JAVStash needs nothing of its own. The first list that finds the key rejected still answers "not found yet"; the app's next try is answered.
- KV: `javstash/codes-unknown`, `javstash/by-code-rest`, `javstash/key-rejected`. No kind item field or manifest permission added.

## #303 JAVStash's recent days, sync and histories (2026-12-28)

- **What and why:** the spec, "Kept in step".
- **`StashBox`** (`catalogue/stash-box.ts`: `STASHDB`, `JAVSTASH`, `STASH_BOXES`) is what `syncStep` (`catalogue/job.ts`), the tasks (`work-task.ts`) and the histories (`stashdb/history.ts`)
  are told. Where a source keeps something is a table by its name: `STATE_KEYS`, `UPCOMING_KEYS`, `IMPORT_ASKED_KEYS`. StashDB's keys and shapes are as they were.
- **`daysToImportIn(settings, source)`** and **`keptByDateDays`** (`catalogue/settings.ts`) answer for every source.
- **The hourly list by `UPDATED_AT` is the sync's alone.** The Scene index says from when it needs it (`javStashFollowedFrom`); `javStashIndexTask` walks and asks for the trending titles, no more.
- **`javStashForSync`**: one request a call, and a step's second waits up to 20 s for its turn. `"paced"` is no failure: `waitsForTurn`.
- **`keyHeard`** (`StashDBOptions`) tells what each answer says of the key. JAVStash's client writes `rejected-key.ts` by it, the one place that says how the key stands: `isLeftAlone` for what is sent (a day), `isRejected` for
  what the Owner is told (until one is accepted). Whoever tells the Owner has it from `sourceKeys`, and the sentence is `JAVSTASH_KEY_REJECTED`. Set-up's record keeps the last answer too, for `finished` and `carryOnOnceAccepted` alone.
- **`deletedScenesLeave`** asks for the Scenes by `scenesById`, a group a request.
- **Tests:** `src/testing/javstash-install.ts` is an install with a JAVStash key, alone or beside the others.
- **For #309:** every answer comes through `clientFor` and `withJavStashIds` (`javstash/key.ts`), over `createStashDB`. Pages are counted by the source's own count, so a Scene marked and kept in its page is safe.
  Scenes are written by `apply` (`job.ts`) and `write-scenes.ts`. What lists sources by name there needs `"javstash"`.
- **Left:** the Packs of JAVStash's Favourites are not looked for, the sync's Scenes have no `sisters`, and there is no list of Performers, Studios or Tags with JAVStash alone.
- **Lists of Performers, Studios and Tags** with JAVStash alone: #324.
- KV: `javstash/state`, `javstash/import-asked`, `javstash/sync-asked`, `javstash/upcoming`, `javstash/history/*`. `javstash/index/state` lost its changes. No kind item field or manifest permission added.

## #324 JAVStash's Performers, Studios and Tags in the apps (2026-12-28)

- **What and why, and what each list asks:** the spec, "Performers, Studios and Tags".
- **`ListsOf`** (`stash/directory.ts`): the lists StashDB's client answered are of either stash-box now, `stashDbLists(db)` or `javStashLists(db)`. `listsFrom(host)` (`catalogue/source-asked.ts`)
  says whose an install shows: StashDB's, else ThePornDB's, else JAVStash's.
- **`withKeptLists`** is round `javStashOf`'s client: whatever asks JAVStash for a list or one of them for an app is kept, and has the ids of its pictures alone (`picture`).
- **Pictures** (`javstash/people-pictures.ts`): `portraitLink` makes a row's link, `portraitReply` answers it, `fetchPortraits` asks for several. `fetchPictures` (`javstash/covers.ts`) is under them and the covers.
  `MOST_FOR_A_LIST` (`minute.ts`) leaves room for a page's own (`onOwnPage`).
- **With a rejected key, or the card off,** `javStashLists(host, null)` answers from what Ether holds (`stash/held-lists.ts`). `listsFrom` goes by the saved key alone, as for the other two.
- **For #326:** `javStashRows(host, site, kind, ids)` reads rows by id, a hundred a request, with their pictures; `pairPerformers`, `sameStudios` and `sameTags` (`javstash/performer-pairs.ts`) tell who is one;
  `findPerformer`, `findStudio` and `findTag` (`stash/directory.ts`) make one's page.
- **`withJavStash`** (`stash/javstash-extras.ts`) puts JAVStash's own rows after another source's list.
- **`performersNamed`** (`javstash/named-performers.ts`) finds JAVStash's Performers by a Latin name through the index's words, as `queryPerformers` reads no alias. The fakes read none either.
- **For #305:** so `javStashSource.performersNamed` knows a Performer by the Japanese name alone, not by the Latin one a file has.
- **Seen on the way, not changed:** by stash-box's schema StashDB's `queryPerformers(names:)` reads no alias too, and the Performers screen's alias filter (`directory-criteria.ts`) counts on it.
- **Pairings:** `performer-pair-store.ts` holds JAVStash's too, by a hub id: StashDB's Performer, or ThePornDB's while StashDB is not known to have them. `performerTwins` gives all the ids.
  `scene-orders.ts` makes an order for JAVStash's lists. It is made on an install where Ether holds no Scene yet too.
- **`noteNames`** keeps JAVStash's Tag names by id, for a Tag's page while JAVStash cannot be asked.
- **For #306:** a name goes to an app by `toStashPerformer`, `toStashStudio` and `toStashTag`. **For #304:** nothing here reads which Scene of a title is listed; the numbers are the index's.
- **On Scenes** (`stash/scene-portraits.ts`): `portraitsOnPage` for a Scene's page, `withKeptPortraits` for the cards of a list.
- **Not covered:** a Performer is paired only once a search by name has listed both, so a StashDB Favourite nobody searched for has no JAVStash history. A browse without a search beside
  another source, and Kodi there, do not show JAVStash's own.
- KV: `javstash/lists/<hex>`, `javstash/pictures-lacking`, `javstash/portraits/<hex>`, `javstash/sizes`, `stash/names/tag/<hex>`; `images/<hex>` names their copies too; the pair and Studio twin keys hold `javs-` ids. No kind item field or manifest permission added.

## #306 JAVStash's names in Latin letters or as JAVStash has them (2026-12-28)

- **What and why, the rule and how it does:** the spec, "Names".
- **`javstash/names.ts`** is where a name is chosen. `shownNames(person, await namesShown(host))` gives any Performer's name and other names: for **#326**, whose table can keep JAVStash's name and aliases
  and choose as a row is shown, or sort by what it gives. `latinIn` tells the Latin name alone, `nameShown` picks of the two, `otherNames` lists the rest.
- **A row of a list** keeps `name` as JAVStash's; `shownAs` is what `toStashPerformer` shows and `sortRows` sorts by. `withKeptLists` puts both on, `latin` as an answer is kept and `shownAs` after.
- **Never compare a name in an item's `performers` or `featured` with one of the index or of hints** without `ownNamed(item)` first: the item has the name shown.
- **The names kept** (`known-names.ts`) are JAVStash's; `keptLatin` has the other, known once `keptNames` or `nameLookup` named the Performer.
- **A held Scene without a row in the index** is put there with the names its hints have, so it is found by the Latin one too.
- **The name filter** of the Performers list, with JAVStash alone, finds Latin names as a search does.
- **`performerNames`** (`matching/facts.ts`) has a JAVStash Performer's Latin name of one word, which it left out: the one change of what Matches.
- No kind item field or manifest permission added. Hints: `stash.performers[].latin`, no higher `ITEM_SHAPE`, as nothing with JAVStash is released. A Local Scene's details have it too. KV: `javstash/names`.
- **The Local library** asks both ways too (`isSceneLeftOut`): no part, fold or Local Scene is made of such a Scene's file (`test/local-adults-only.test.ts`, each claim step).
- New row field `underAge`, "yes" on every row the rule leaves out by its own answer. New KV family `theporndb/minors/<hex>`: whom ThePornDB Scenes are left out for, and by which birthday. The changes' run (`theporndb/index`) has `births`, the Scenes still to ask of REST. `rolling-window/state` has `adultsOnly` once a pass has removed what was held.
- No kind item field or manifest permission added.
## #321 The Scene index's random test with other seeds (2026-12-28)

- **All 40 failures of the seeds 1 to 200 were one fault of the index:** two instances both had the turn to write, and the later one's state was made of the one before the other's,
  so that change was undone. It took a turn that ran out while its holder stood still, or two that found it free at once. `Turn.settled` waited by the clock and could not rule it out.
  `switchTo` now goes by the order Ether makes a plugin's puts in (`upstream/contract.md`): a put, the look at the state, the look at whose turn it is, the state.
- **Two more, each of which emptied the index:** a merge that waited over three minutes for the turn to write could name files that another had just deleted (`Turn.stillGoesOn`), and
  `deleteOldLists` could delete the list another was about to name.
- **The test's model** let a later put land before an earlier one, which Ether does not. It now keeps their order, and in exchange lets the clock go on while a state is being written, and sleep 4 or 40 minutes.
  40 seeds, some 5 s; 1 to 1000 pass.
- One KV key added, `scene-index/in-order`, written with each change: a page none of whose Scenes is held makes six writes of KV, not five. No kind item field or manifest permission added.

## #309 The under-18 rule for JAVStash's Scenes (2026-12-28)

- **JAVStash's answers are marked** where StashDB's are: its client is `createStashDB`'s (`asAnswered`). Its rows go in whole, so its walk counts and goes on as before.
- **The bar is of the whole title** (`marksOfTitle`): `TWIN_UNDER_AGE` is on every other row of a title of which one row says it, and on each row that shares a code or key with such a row, also where
  that makes no title (`Titles.besideUnderAge`). It is a mark of its own, taken out in `IndexState.absent` and not in `hidden()`, and `titlesAt` lets no such row be one a list may have, so `chosen.ts` cannot bring one back.
- **`IndexView.leftOutBeside(scenes)`** asks it of Scenes as their source gives them now, in the index or not: each write (`allowed`, `job.ts`) and `isSceneLeftOut` go by it.
- **`indexLeftOut` notes one the index did not know,** a JAV title of ThePornDB, as no walk reads those and JAVStash's row must go with it.
- **`IndexView.heldLeftOut()`:** the removal is wanted as soon as Ether holds a Scene whose row is left out, whichever source's row says it, and takes those first.
- **`catalogue/ages.ts`** has what the rule reads of dates, out of `item.ts`: `stashdb/client.ts` marks its answers by the rule, and may import nothing that imports a client.
- **JAVStash's sync, days to import and histories** go by the rule as StashDB's do (`job.ts`; `keepStashDbScenes`, which takes one held out of Ether too). One kept back until its date is judged again on the day,
  by what every source's row says then.
- **The lookup by code** (`scenesByCode`) answers such a title marked. It still Matches, so that its Release or file is given to no other: the feed keeps neither Scene nor Release (`feed.ts`), and a file stays that Scene's,
  shown nowhere. Either way the title is noted for its other sources' rows (`leaveByAge`), also before JAVStash's walk has come to it. As its row is absent from every question, each new Release of it asks JAVStash for the code again, at most every ten minutes.
- **A code in the name of a file that StashDB's Scene has** gives it to that Scene, as for any file; what JAVStash alone knows of it counts once its row is in the index.
- **What a source says of an age is noted as its answer comes** (`hearsAges`), whatever becomes of the Scene after: Merged, a creator's own, a JAV title, Matched to nothing. The header of `catalogue/leave-by-age.ts` lists the ways in,
  and `test/adults-only.test.ts` has a test of each ("each way a source's answer comes"). A new way in goes through `asAnswered`, `scenesAnswered` or `indexThePornDBScenes`, or calls `hearsAges`. A ThePornDB Scene that gets no row
  otherwise has one while it is left out, and loses it when ThePornDB says otherwise (`indexNoLongerLeftOut`).
- **A birthday corrected at ThePornDB** is held against every row, one hidden behind another source's copy too, and for a Performer not paired with StashDB's against the StashDB Scenes of their name that a ThePornDB Scene was Merged into.
- **Within one source** two Scenes of one code and different Studios are two titles (`Titles.besideUnderAge`): a western Studio numbers its own (`EP-10`). Between sources, and within JAVStash, a code alone goes on being enough.
- **A Scene its source has deleted** (`deletedThere`, set by `marked`) says nothing of the live ones of its code: its item and its row go, and it bars no other. A stash-box's Scene does not
  name the one it was merged into (`docs/research/stashbox-schema.graphql`), and a live one with no date shares no key with any row, so there is no exception for one merged by id.
- **A ThePornDB Scene Merged into StashDB's** has the keys of StashDB's row while it is left out (`IndexView.titleKeys`), held or in the index alone. Each answer puts it again, as StashDB's row may have come or changed since.
- **A remembered birth date** that leaves the Scene out is asked for again at each opening (`stash/births.ts`): a corrected one is listed at once.
- **While Ether still holds one** `heldScenes` (a page of a scroll begun before), the stream and screenshot routes and a VR player's five minutes ask the index (`withoutLeftOut`, `isIdLeftOut`). A link of Ether's own (`.ether-media`) comes to `resolve`, which refuses it.
- **A Local Scene whose file is named by the code of such a title of JAVStash's** is in no list either, whatever its length (`IndexState.localLeftOut`). It is not deleted: Ether keeps its item hidden (`hideLeftOut`, as it is written and in each
  removal pass), and lists it again once JAVStash says otherwise. New item hint `fileCodes` (no kind item field), which a Local Scene written before gets at the end of the next scan (`LOCAL_SCENE_SHAPE` 3).
- **`catalogue/left-out-names.ts`** came out of `filters.ts`, which may import no source's key: a key's client now notes ages.
- **`codeKey` mixes its two hashes better:** of 338,000 made-up codes 674 pairs had one key, and by chance it is 13; it is 14 now. Two codes with one key would leave out, or list as one, two titles.
- **Measured** with 1,150,000 made-up Scenes of StashDB's, 402,000 of JAVStash's and 300,000 of ThePornDB's (Node on a Mac), none left out and then 2% of each: an instance's first list 5 to 8 ms and 8 to 11 ms,
  the next ones 0.1 to 1.1 ms and 0.3 to 1.4 ms, a put of 2,200 Scenes 88 and 94 ms, `leftOutBeside` of 40 Scenes 8 ms both.
- **Not covered:** a JAV title of ThePornDB left out by its Performer's birthday, when ThePornDB corrects that: its lists of a Performer's Scenes have no JAV titles, so it is out until it is changed itself or looked up again.
- No kind item field, manifest permission or KV key added.

## #330 A JAVStash title shows the English title and Tags another source has (2026-12-28)

- **What and why:** the spec, "The language". The setting is `javstashLanguage` (#306's `javstashNames`), its values as they were.
- **Never read `item.title` or `fields.tags` of a held item for a decision:** they are what shows. `ownNamed(item)` has JAVStash's title, Tags and names, `ownTags` the Tags, `titlesOf` every title it may be found by.
- **`fetchToKeep`** (`lookups/by-id.ts`) is `fetchById` for Scenes that are written: use it wherever a fetched Scene is kept, or its item has no English until a list or the hourly pass sees it. `StashScene.english` carries the words to `upsertScenes`.
- **`IndexView.english(ids)`** names the records; `IndexAsk.ownTitles` orders by JAVStash's own titles. Two marks in the index: `TWIN_ENGLISH`, `GIVES_ENGLISH`, settled with the pairing (`marksOfTitle`).
- **The order of a list by title changed,** so `ORDERED` (`stash/index-list.ts`) is 3.
- **`english(ids, asPut)`** answers for Scenes as they are about to be put too, so a title that pairs as it is imported is written with its English words when Ether holds the other record. Nothing is asked for it: where Ether does not hold that one, a list or the hourly pass brings them.
- **A title left out by the under-18 rule** has no English and gives none: no `GIVES_ENGLISH`, and `englishRecords` passes it over.
- **Not covered:** an app that asks for one held Scene by id shows the words its item has, new ones once a list or the pass brought them. A Studio's name stays JAVStash's.
- Hints: `stash.english`, no higher `ITEM_SHAPE`, as nothing with JAVStash is released. KV: `javstash/names` has two more fields. No manifest permission added.

## #333 Scenes dated ahead kept as ids and dates (2026-12-28)

- **The kept list** (`catalogue/upcoming.ts`) is `{ release_date }` by Scene id. Whole Scenes an earlier build kept under the same key read as they are, and go as their dates come.
- **`RunTask` has a third kind, `{ due: n }`,** after the Scene walk: up to `n` due ids a step, by `scenesById` with the sync's own client. `dueNow` (`job.ts`) passes over it without a step or a request when none is due.
- **What comes back is that step's `Changes`,** so `apply` treats it as a page's Scenes. An id not answered, or deleted there, is among its `deletes`.
- **A bad or late answer asks for fewer** (`askFewer`); one Scene the source cannot answer alone goes in `Run.leftKept`, with those Ether did not take, for the next run.
- **Measured** with 1,000 kept Scenes of some 5 KB (`test/upcoming.test.ts`), the most a step read and wrote of the list: 9.5 MB and 4.75 MB before; 138 KB and 69 KB in the import now, 69 KB and nothing in a sync that changes none.
- No KV key, kind item field or manifest permission added.

## #336 The Scene index's puts and merges of Japanese Scenes (2026-12-28)

- **What and why, with the times:** `docs/scene-index/spec.md`, "JAVStash's walk". The format is as it was, and what is written of the same Scenes or parts, byte for byte: checked, with the parts merged as before, over a walk of 60,800 made-up
  Scenes and two mixed runs of the three sources with removals, marks and searches.
- **`MERGE_BYTES`** (`index/durable-index.ts`) bounds a merge by the bytes of its parts, beside `TIERS`; a part of half that is not merged again.
- **`cutWords`** (`index/cut-words.ts`) gives a text's pairs of letters as numbers (`index/pairs.ts`) and its other words; `indexedWords` is the same as texts. `KINDS` says of each UTF-16 unit what it is, looked up once an instance by the
  rule for a whole text; a letter that may be another beside its neighbours sends the text through `cutByText`.
- **`RowsByKey`** (`index/part-gather.ts`) is how anything is gathered by key from several parts: `key * span + row` in a `Float64Array`, sorted by the engine, the rows cut out by a copy into a `Uint16Array`.
- **`PartContent.nextWord` and `nextTerm`** may give views of shared memory: good until the next is asked.
- **Never `split(regex)` or `matchAll`** for each title or name (`test/index-merge.test.ts` counts the expressions made).
- **Not covered:** base64 is a sixth of a merge and a twelfth of a put, and Ether's engine has none of its own. The walk is not at the pace of its requests on slow cores: a put for five pages is some 40 to 70 s there. No real walk was run.
- No KV key, kind item field or manifest permission added.
## #326 Performers, Studios and Tags of every Catalogue source are one list (2026-12-28)

- **What and why:** `docs/scene-index/spec.md`, "The lists". `src/directory/` is the table (`table.ts`), what tells it (`facts.ts`, `collect.ts`), where it is kept with what came since (`state.ts`; `beside.ts` says who of those is one with whom), the lists
  read from it (`find.ts`), the pairing (`pairs.ts`), the counts (`count.ts`) and its Background work (`task.ts`). `stash/directory.ts` answers an app, `directory-details.ts` fetches the rows of a page.
- **Whoever puts a Scene in the index tells the lists,** as `SceneIndex.put` calls `tellOfScenes` itself. An item Ether holds tells only that somebody has a Scene (`asItWas`): its names are as they were when it was written.
- **Read the table with `rowsFor`, inside `overTables`,** which reads once more when another instance let go of the table, and begins the kind again when Ether lost a blob of it.
- **Chosen among three:** a storage key a name bucket (some 350,000 Performers are over what 10,000 keys of 50 MiB hold with their aliases), rows in the Scene index's own parts (a merge each hour, and every search a read of all parts), and one table read
  whole. The last is the least code and the fastest page; its price is that all of it is written when tens of thousands are new, so what is new waits beside it, in a small table and in notes.
- **In `beside.ts` a row is known by its `no`,** looked up anew for each join: a join may move any row to the changes, and one held from before it was put in twice, which stopped the work each hour ("offset is out of bounds").
- **Never mark a row as having no Scene from what a page counted:** the lists are told before the index has the Scene. A scroll keeps whom it left out (`leaveOut`).
- **Removed:** `javstash-extras`, `held-lists`, `scene-orders`, `kept-order`, `named-performers`, `javstash/performer-pairs`, the sizes kept for the home counts, and ThePornDB's extras in a search.
- **A Studio's found pairs and a Performer's** are in `theporndb/found-pairs.ts`, read wherever pairs were read before: a star, a history, a page's Scenes.
- **`listPage` and `rowsListed`** (`testing/lists.ts`) ask for a list as StashFlow does, with and without a request around it.
- **Not covered:** other names only ThePornDB has of a Performer are known once that Performer was opened. While JAVStash or ThePornDB rejects its key, its Scenes that Ether does not hold are in no list, as before, and so
  are those who have no others. A Studio of JAVStash's shares StashDB's row by a web address only when the names agree too.
- KV: `directory/`, `stash/answers/`, `theporndb/pair/found/`. No kind item field or manifest permission added.

## #340 JAVStash's Performers by the name their web addresses have (2026-12-28)

- **What, why and how well:** `docs/javstash/spec.md`, "The language". `latinNameOf(name, aliases, urls)` counts the addresses that have each alias; `latinIn` takes a Performer as a client answers them, `urls` and all.
- **`StashDBOptions.inFull`** (was `rowsInFull`) asks the web addresses of every Scene's Performers too, for JAVStash alone. `sceneFields` and the queries made of it are built once a client.
- **`Facts.latin`** is the name an answer with addresses told, `ownNames(...).latin` the one the table has, and `latinNamesListed` that of these ids. `names-task.ts` puts it in the items (`itemWithLatin`).
- **A row that shows another's name (`LENT`)** has its own name first of the others and the Latin one next. Whether a row is news is asked of the row as it would be kept, so what a row cannot keep is told once.
- **Not covered:** a pass over the items begins only when the index changed, as before, and never where only Local Scenes credit JAVStash's Performers: those keep a former name. An item's `performerNames`, which Matching reads, follow
  when its Scene is read again. A short name may stand in a longer one's address (`Yu A` in `mikami-yua`). `Alice` and `アリス` are not read as one. No migration: a table and items an earlier build wrote have the new name once JAVStash tells of the Performer again.
## #343 A debrid service that cannot say what it has cached (2026-12-28)

- **What and why:** ADR 0007, tier 3 as amended. `triedAtPlay` (`readiness.ts`) is a torrent with `downloadRefused`; the field's name stays, as records hold it.
- **`inTiers` leaves them out beside a Release `knownToPlay`,** and hands two beside an NZB, for Play and a VR player alike; a Local file leaves them out in `resolve` and `vrOrder`.
- **`shownOrder`** (`resolve.ts`) is what StashFlow's menu and file details show: `handOrder` without them. `vrStoredOf` keeps them, as a VR player's Projection is read from their names.
- **Cut a Scene's Releases with `bestKept`** (`readiness.ts`), never `rank(...).slice`: five uncached 2160p torrents pushed a 1080p NZB or a held Pack's file out of the record, and ten pushed them out of a search.
- **`toTry`** (`resolve.ts`) is what a Scene with nothing else hands over. It asks the debrid service again after 15 minutes: Ether answers a torrent it played as cached for 12 hours, with Real-Debrid too.
- **Chosen:** no rule names a service, as Ether does not say which kind it has. `pending` is not set beside them: `tryPendingFallback` ends the press on "preparing".
- **Doubles:** `cannotSay` and `added` in `fakeSources`; its `debrid_check` leaves `cached: false` out, as Ether does.
- **Ether seldom says that one was not there:** "not cached" is no refusal (`IsPluginRefusal`, `kindstream.go:101`), so a press again
  within 15 minutes opens the list it kept, and the plugin is not asked. Put aside (`notThere`) is for an app that names what failed, or an ask within those minutes. So a sixth torrent is seldom reached.
- **Rare edges left:** Ether's "not cached" is remembered for 30 minutes only, so a Play later than that asks TorBox again for each torrent tried. For a torrent of 100 files or more (`likelyZipOnly`) Ether
  does not believe TorBox's "not cached" until TorBox has refused to add it, so it is added once more. A VR player's Play is handed one torrent an ask, so five that are not there take five presses.
- **Not covered:** nothing was run on a real Real-Debrid account. Packs with such a service: #345.
- No KV key, kind item field or manifest permission added.
## #342 The pictures of JAVStash's Performers and Studios most looked at are fetched ahead (2026-12-28)

- **What and why, with the numbers:** `docs/javstash/spec.md`, "Pictures". `peoplePicturesTask` (`javstash/people-task.ts`) is `picturesTask`'s sibling; it stands back while that one is wanted.
- **`src/directory/` is only read:** the task takes ids from the lists' table (`Listed.find`) and asks JAVStash itself whose picture is which, 25 requests at first. The lists' own asking (`directory/task.ts`) has the pictures of some
  rows and drops them; keeping them there would save those 25 and cost its records a column.
- **`noteLooked`** is told by `drawnRows` of the pictures of a page and those after it, and of the next hundred rows once the last page of a hundred is opened. Those are asked for through `withKeptLists` with the question the page will ask, so the ids must be in the list's order.
- **`fetchPortraitAhead`** (`javstash/people-pictures.ts`) is one picture at Background work's pace. `cachedImage` answers for a copy Ether has dropped too: that is how none is fetched twice.
- **A test that counts pictures or requests** of lists gives JAVStash's fake its pictures only after `w.work()` (`ready` in `test/javstash-people.test.ts`): else they are kept ahead.
- **`javstash/portraits/<hex>`** goes by a hash of the whole id, and names the copy too: `keptPortraits` notes one it had to look for, and the task calls it for each hundred that came.
  `images/<2 hex>` still goes by the picture's first two digits: all 500 pictures of the Performers with most Scenes are v4 ids, spread evenly (at most 7 on a pair). Should JAVStash's newer pictures get v7 ids, those would share a key and push each other out.
- **A picture that did not come** has an `until` in the task's queue; there is no count of tries.
- **Left as they are, being rare:** Ether's cache refuses to take a picture (the step fails, and is tried again on the schedule); a hundred that JAVStash fails on each time is asked for first again and holds up those after it;
  once 192 MB are reached none is fetched ahead again until people are forgotten (`MOST_ASKED`).
- **Not covered:** the size of a picture is an estimate, and going through the table once a day was not timed on Ether's engine. A picture changed at JAVStash comes at the next look.
- KV: `javstash/people/`. No kind item field or manifest permission added.

## #345 Torrent Packs with a debrid service that cannot say what it has cached (2026-12-28)

- **What and why:** ADR 0007 as amended; `upstream/contract.md` has which calls are foreground, and what `release_files` does in each.
- **`playback/cannot-say.ts`** learns that a service cannot say: `release_files` of a made-up info hash, in the schedule's own call
  alone, as a foreground call would add it. It asks every hour. Two failures running, 30 minutes apart, and `debridCannotSay` is true; one answer and it is
  false. Its `unknown: true` replaces this once Ether has it (ether#2120).
- **`PackSearchState.toAdd`** holds those Packs, apart from `leads`, filled only when `mayAdd`. So nothing changes where every service can say.
- **`addToRead`** reads them once `leads` and `queries` are empty and `worthAdding`. `listFiles` leaves `cached` undefined when the listing
  failed: only `false` is remembered (`packs/not-there`, a week).
- **`checkDescriptors` asks nothing where a service cannot say,** as asking adds the torrent, unless `mayAdd`: a Scene's own torrents at a
  Play, two a wave. So Background work adds nothing, whoever pressed it, and a Pack read before is added again only by `addToRead`.
- **`Candidate.refHash`** is the info hash Ether read of a Pack known by descriptor alone, kept with the Pack: `debrid_check` can then be
  asked. The Pack's key stays its `torrentRef`. Set only by `addToRead`: TorBox's `debrid_check` does not see a zipped torrent of 100 files or more, which `release_files` does.
- **A short Pack Release keeps `downloadRefused`** (`t` in `PackFileRef`): it was lost, so a Pack's file to try became one to download.
- **`triedBefore` stays:** torrents Ether may download are handed over with `pending`, and its job reads the Packs in the same press. `searchAfresh` is not called there.
- **`packsLeft`** on a Scene's record: Packs were left for torrents to try. `toTry` searches again for them once `triedLately`. When all
  the NZBs found fail their check, the same job goes back to the Packs.
- **Chosen:** three Packs a Play, but the second and third only in the Packs' first 20 seconds: Ether spaces adds to Real-Debrid 20 s apart, so two fit there.
- **Doubles:** `fakeSources` fails a background listing with the words a plugin sees, and answers a torrent it listed as cached from then on.
- **Not covered:** nothing was run on a real account or a running Ether. A service that fails for half an hour is taken for one that
  cannot say until its next answer, at most 45 minutes later; Ether still asks it before any add. A service with 100 files or more in a
  Pack (`likelyZipOnly`) may then get it added. Favourites' Packs and Prepared ahead add no
  Pack, by a Run now neither (its calls are foreground, so a torrent known by descriptor alone was added there before).
- **Left as they are:** NZB Packs listed first may use up the Packs' 30 seconds, so none is added in that Play (Real-Debrid beside Usenet).
  A magnet Ether is still converting may be answered as not cached, and is then left out for a week. With "remove uncached" off, each Pack that is not there stays in the account, and may download there (not checked).
  A Scene whose file is in a Pack known by descriptor alone stays Available with such a service, as Recheck cannot ask.
- KV: `debrid/says`, `packs/not-there`; `packsLeft` in a Scene's record. No kind item field or manifest permission added.

## #348 Torrents to try: the best seeded first (2026-12-28)

- **What and why:** ADR 0007 as amended. `rank` (`search.ts`) sorts those `triedAtPlay` by seeders in the places they have among the
  others, so whatever is ranked, kept or handed over has the order, and no other Release moves.
- **`inTiers`** counts the seeders of a torrent to try as part of its quality: Ether reorders sources of one `tier` by size and delivery (`RoutePlayableTierContext`).
- **A short Pack Release** keeps the seeders of a torrent to try (`e` in `PackFileRef`).
- **Before seeders** still go the away cap (`capFirst`) and, for a VR player, what a PC decodes (`pcFirst`).
- **Not covered:** not run again on an Ether. A record stored before keeps its order until its next search or debrid check.
## #339 The lists' asking takes what its requests take, and leaves the walk its time (2026-12-28)

- **What and why, with the times:** `docs/scene-index/spec.md`, "The lists". A step took 19 s because `next` looked at each kind once for every kind of work, seven times, and each look made the ids of all rows there were to ask for; then once more to ask, and once a
  minute for the want.
- **`rowsToAsk`** (`directory/state.ts`) is for whoever is to ask the sources: which rows of the tables as stored, looked up once for a table, and the ids the notes say were asked. `rowsFor` makes rows of the notes, which takes a look at everybody.
- **`resting`** (`directory/task.ts`) holds a source's next turn too, not a refusal alone, so no step is spent on being refused.
- **Never let short steps of the lists come back at once beside a walk:** in the job's own rules they then take every turn of a shared pace, and the walk has none. Hence `WALK_FIRST_MS` and `WALK_NEXT_MS`.
- **`Rest.isTurn`** tells a source that waits for its turn from one that refused or failed: `nextOf` has a name alone wait for the first and go past the second. Without it JAVStash's answer ended the asking of Tags StashDB has other names of.
- **`directory/walked`** has the 10 seconds for every instance. A pool of 3 or more has no instance of its own for jobs (`CallDetailed` in Ether's `internal/plugins/wasm/wasm.go`): a job's call takes the one last given back, by a job or an app.
- **Not covered:** the names a source said it has none of are in an instance's memory, so another instance asks it of those once more.
- KV: `directory/walked`. No kind item field or manifest permission added.
- No KV key, kind item field or manifest permission added.

## #351 Torrents to try: seeders in groups, then quality, then size (2026-12-28)

- **What and why:** ADR 0007 as amended. `rank` orders torrents to try by `seederGroup`, score, the seeders themselves, then `sizeStep`.
- **None is a group below one to three seeders,** though both round to 0: Ether compares "any seeders" before their number (`activeTorrent`, `ranking.go:165`).
- **`sizeStep`** reads `fileSize` of a file inside a Pack, never the Pack's size. A size not known goes last.
- **One Ether `tier` for a group, score and resolution:** Ether then opens up to four of them at once after two failed, and plays a ready one without waiting for those before it.
- **The 20 s between adds** is waived where the session broker marks a Viewer's Play (`core.WithExplicitPlay`), so in Vela, Plex and Jellyfin. A plugin's own app goes to the kind resolver without the mark: ether#2122.
- **Tried on the test Ether (#348's order, spacing set to 3 s):** two Scenes played in some 15 s each. This order was not run there.
- No KV key, kind item field or manifest permission added.

## #341 The first look at a page of JAVStash's Scenes (2026-12-28)

- **What and why, with JAVStash's times:** `docs/javstash/spec.md`, "What a page asks". `stretchOf` (`javstash/stretch.ts`) says from the index whether a page's Scenes lie together in a list, `javStashLists`
  (`stash/source-lists.ts`) which lists the app's is of, and `scenesInStretch` (`stashdb/client.ts`) asks for one, with others by id in the same request.
- **`mayAskStretch` and `noteStretchFailed`** (`javstash/stretch.ts`) keep a list that hangs from costing the page: at half the time left, a page of 40 was lost where by id alone it had opened.
- **Ask the index for a count before a page** (`limit: 0`), and give a page a sort: without one it is put in order by title, which took 1.4 s of a first page.
- **The plugin's own part** of a first page was 1 to 2 s in Ether's engine, a third of it the same thing done again. Now once each: a Scene's draft for the index (`drafted`, `index/part-build.ts`) and a Performer's
  ids (`comingIn`, `javstash/source.ts`), both remembered by the source's own objects, so never change one of those in place. A Performer is one object only where all that is said of them is the same: by id alone, one of
  two birth dates in an answer was lost to the under-18 rule.
- **Latin names are dear there:** a first telling by #340's rule took some 3 ms a Performer, not the 90 µs of Node, and each of some four askings after it 0.2 to 0.8. `latinIn` remembers by the list of aliases, the name and the addresses,
  so an answer with addresses never has the name of one without. `bestOf` asks one sign after another and the addresses only where the ones before them do not tell; `levelled` runs an expression only on a text with its letter. The names are
  the same: 151,000 made of 500 recorded Performers, but for an alias with no letter of a to z (`Ø`), which could throw. A page of 25 Scenes with 250 cast entries, nearly all different, spent 1.5 s on them and spends 0.4; an instance's first 3.2 and 1.2.
- **A put of a Scene whose row is as it was** sets its marks (`putting`, `index/durable-index.ts`), for every source.
- **Not covered:** a Tag opened as StashDB's has no stretch of its own, as no JAVStash id of a Tag is kept beside its name. A random page and a search have only the plugin's own part shorter, as their Scenes lie far apart. The page fetched ahead by Background work goes by id too: it does not know its list. The first request of an instance costs some 2 s to start it. No real JAVStash was asked by the plugin.
- KV: `javstash/lists-rest`. No kind item field or manifest permission added.

## #354 A first page of JAVStash's lists and Scenes on the whole index (2026-12-28)

- **What and why, with the times before and after:** `docs/javstash/spec.md`, "Performers, Studios and Tags" and "What a page asks". Measured on the test Ether with JAVStash's key.
- **`javstash/lists-rest` was set by a healthy list:** 3 s was less than a stretch of 40 Scenes takes on a slow minute. `stretchWaits` says how long one is waited for, and `fromJavStash` (`lookups/by-id.ts`) notes a failed one only once those by id came.
- **`sideBySide`** (`http-many.ts`) sends the first request of each of some asks in one `fetchMany`, whatever each reads before it, and answers what became of each.
- **A page's rows and the pages after it:** `drawnRows` asks for the page alone, `noteLooked` has the pages after it (`javstash/people/looked`, `next` a list for each page, Tags too), and `keepPages` keeps a request's answer page by page, under the question each will ask.
- **The plugin's own part of a page of Scenes** was 1.0 to 5.8 s, most of it on the cast. The Latin name of a Performer the lists know is read from their table (`chosen-names.ts`), where their web addresses were told; a Performer said alike in several Scenes is
  taken apart once (`comingIn`); and a row that stands tells the lists nothing (`hasRow`, `index/durable-index.ts`).
- **A field takes 256 entries,** `people` as `strings`, or Ether refuses all that is written with the item, by a message `isItemRejection` did not know (`invalid item: item "…"`). `MemoryHost` refuses so now.
- **A rest is a key of its own** (`pace.ts`, for ThePornDB too): it was a part of the pace's value, which each answer and each turn read and wrote back, so a 200 sent beside a 429 put the time before it back. `awake` and `takeTurn` answer which rests were over
  as the request went (`Gone`), and `answered` takes away those alone. `sideBySide` hears refusals first, one answer after another.
- **A gap in a page** (`atGap`, `index-list.ts`): `Progress.stalls` counts the asks that got no further, and after `MOST_STALLS` the page is shown without what never comes. Those (`FAILING`) and the ones owed do not make their source `silent`, and are `apart` in what is asked: alone at the head of the next page, they closed the list.
- **Pages of one list are one scroll** and go on with the tables and notes its first page had, so a measurement of what a table costs begins with page 1.
- **Not covered:** a list page is JAVStash's 1 to 2.4 s at least, unless Background work was there first. Keeping all Studios and Tags ahead (some 50 requests) would take that away for them; it is not built. A page of collections with hundreds of Performers each spends
  5 s of its own, 3.4 of them in Ether's engine. By id, a page of 40 at JAVStash's slowest may still be shown in two asks. Vela's own screens were tried with the fake alone.
- KV: `javstash/rest/`, `theporndb/rest/`, `scene-index/failing`. No kind item field or manifest permission added. `javstash/people/looked` and the two paces have another shape, which only unreleased builds wrote.

## #252 All Scenes, the plugin's own screen in Vela (2026-12-29)

- **Built:** `src/vela/screen.ts` (sources `scenes` and `choices`), `screens/scenes.json`, and the manifest's `screens` capability and contribution, off as installed. What and why: `docs/scene-index/spec.md`, "Vela"; what of Ether: `upstream/contract.md`.
- **`rowsInVela`** (`stash/rows-listed.ts`) is `rowsAsked` with the VR Scenes Ether holds. A finder is given it as `rows` (`FinderViewer`), as `indexCounts` already was.
- **`shows`** is one Scene the Viewer may see: Ether drops it where the library is not shown in Vela, and the document goes by that. With nothing held and none come in time there is none to give, so the source fails (502) and Vela offers "Try again".
- **Not covered:** the document was checked by `plugin:check`, and its new conditions were not seen in a real Vela. The names and the count are in the wire answer while the library is not shown in Vela, as Ether does not tell the plugin.
- No KV key, kind item field or permission added. A new manifest capability, `screens`.
- **After review, the same day:** the screen had its own way through the index, and missed or repeated Scenes when that changed. It is now a list of `stash/index-list.ts` that comes piecemeal (`Piecemeal`).
- **Left as they are:** a source that is down for good leaves "Try again" at the end of the list, as nothing tells it from one that is busy. JAVStash is asked again for a Scene that always fails
  with up to nine others, so those may be passed over with it for a while.

**The Scenes page, the same day** (the Owner: "a more suitable browsing experience"):

- **Built:** Home with rows, Performers, Studios and Tags, and lists opened from them, in the library's place in Vela (`libraryKind`). `src/vela/screen.ts` has who asks and which source, `scene-lists.ts` the Scenes and rows, `name-lists.ts`
  the others, `asking.ts` what they share; `screens/index.json` and `screens/scenes.json` draw them. The source `choices` is gone.
- **One page, not five:** tabs that `navigate` would each open a page over the last, without Vela's navigation bar. They set a param. A search typed on Home shows what it finds in place of the rows, as a field cannot navigate.
- **Of the shared lists:** `IndexedPage.waits`, `FAVOURITES_FIRST` (a sort of the plugin's own), `ListSources.newLogos`, and `keptRow` with sources. What a Stash app is answered is as before.
- **Not covered:** the documents passed `plugin:check` and Vela's own reading of them, run outside Vela at four widths; the first build was tried in Vela 0.3.28 in five themes. An SVG logo Ether refuses to draw leaves the Studio's name in its place: `svg-clean.ts` mends some for StashFlow, and Ether fetches the
  original here. Ether's page for the library has filters and collections this one has not.
- No KV key, kind item field or permission added.
- **After the first look in a real Vela:** Home stayed blank, as `param.view` is empty there without an address that has it; every margin was double, as Vela pads the page itself; Mochi cut the tabs' labels, so they have a template of their own (`chip`).
  The headings of the five went. The strip above a list opened, some 80 px, is Vela's frame with its button to go back, and stays.
- **After the review:** the favourites' newest are cut from the rows of who asks (`GroupContext.vr`), so Vela's have the VR Scenes Ether holds; `atOnce` grows again after an ask that got further; a first answer that fails is said, with the tabs left (source `views`).
  Names whose every Scene a Rule hides are listed, as in StashFlow. Seen in five themes in Vela 0.3.28; what came with the review was drawn outside Vela alone.

## The index built at full speed, and tidied once (2026-12-30)

- **Tidying that never ended:** the most changes there may be was held against what the parts say (`PartEntry.says`), which goes on being said after the part it
  speaks of is written again. Past 100,000 every step wrote one more whole part (live, 7:24 on, 4 to 5 minutes each). Now the rows gone or marked are counted (`toWriteAgain`).
- **`Task.walkLeft`:** Run now carries a task that has it to its end, behind other presses, through failures, for 10 hours of a run at most (`run-now.ts`). `sceneIndexTask` and `javStashIndexTask` have it.
- **The catalogue button presses the walks that are not over** (`pressWalks`, `sync-now.ts`), JAVStash's first. `javStashWalkLeft` beside `stashDbWalkLeft`.
- After Ether restarts, a walk goes on in Background work, at its own speed, until the next press.
- No KV key, kind item field or permission added.

## The first Play in StashFlow kept within its 5 seconds (2027-01-01)

The redirects and the searches in the player's own requests gave way to playlists and the job a day later ("Most Scenes play the first time", below).

- **Why redirects:** StashFlow's player drops a request with no byte for 5 s, and each redirect gives it a fresh 5 s. Asked of StashFlow too (Alchemist-Aloha/StashFlow#354).
- **`src/playback/search-wait.ts`:** the stream route, for `libmpv` from the first byte alone, sends the player round to `stream.video?wait=…`, at most 7 times. Each answer makes the job's next search, or a few quick ones (`prepareCall`, `brief`; `askOfWave`), in the job's own run. Then the Play goes to Ether. `resolve` answers `pending` once for a run no job has (`PackRun.unclaimed`), so that the job starts, checks what was found and carries the search on; 250 ms later Ether has the Releases.
- **Tried first and dropped:** Ether's streaming search (`stream`, `indexer_search_results`), over only when every indexer is, 30 s with one behind a browser challenge. And asking a wave's searches in short turns: Ether keeps no answer that is an error or holds a private torrent, so one that came between turns was lost and asked for again.
- **A Scene's page** gives `stream.video` as the address while it must be searched for, as Ether's ticket goes past the plugin. So casting during that first Play fails, as it did from a list: the address needs the sign-in, and StashFlow casts without it.
- **Seen:** on a throwaway Ether 0.4.2 with three indexers, 2026-12 Scenes never searched for: found by the first wave after 3.3 and 3.7 s, by the second after 9.6 to 12.5 s (3 to 7 redirects), no answer over 3.4 s. `resolve`, asked as Ether asks it beside the job, then had the Releases in 0.3 s, and in 2.5 s where a second plugin instance had to start. In StashFlow 1.49.1 on Android, searches of 2.8 s each, then the video (the plugin's routes on a test server, not an Ether).
- **Known edges:** a debrid service slow to answer, or a Pack read before and known by descriptor alone, can still take an answer past 5 s. While four other Scenes are prepared, Ether refuses the job, and the Play with it, though a Release is stored (`ResolverJobConcurrency`).
- No KV key, kind item field or permission added.

## Jobs make way for an app in use (2027-01-01)

A player that queued is no longer sent round (`queuedMs` is gone), and the job stands back as "Most Scenes play the first time", below, says.

- **Seen on the production server, 2027-01-01 18:06:** the second Scene opened in StashFlow had its page after 7 to 12 s, and its player the first answer after 12.6 s, past the 5 s it waits. Two jobs, the first Scene's prepare job (steps of 8 to 19 s) and Background work (9 s), held two of the three lanes Ether has for all but `resolve`; StashFlow's eight requests went one at a time through the third, behind one of 7 s that wrote 24 Scenes.
  Ether's own pool with pretend waits gave the same: the player's wait was 11.8 s with two jobs, 6.5 s with one, 3.5 s with none.
- **`src/work/viewer-asking.ts`:** GraphQL, the stream route, the VR library and what Vela asks the plugin (a search, a Studio's or Performer's page, Scenes) note that an app is in use (`work/viewer-asked`, written every 5 s at most by each instance). For 10 s after a note, Background work starts a step only once in 15 s (`workStep`; its level 1, what a Viewer opened or looks at and the syncs, goes on), and a prepare job whose Play was handed something that starts at once waits up to 20 s in all (`standBack`, `prepare.ts`), its Packs' time moved on with it. A Play still waiting for its job, and Run now, go on.
- **A player that queued:** `X-Ether-Deadline` tells how long its request waited (`queuedMs`). After more than 1.2 s it is sent round at once, three times a Play at most (`wait=2qq`: two redirects, both at once), and the search is made in its next request.
- **Tried on a throwaway Ether 0.4.2**, the plugin's own routes and jobs with pretend searches (2.8 s), checks (3.5 s), a 9 s background step and a 7 s page request, twice, the same each time: opening a second Scene while the first one's job was going, the player's first answer came after 8.2 s before this and 3.6 s with it, and the page's short requests after 4.1 to 5.5 s before and 0.3 to 1.0 s with it. A first Scene opened while a background step ran: 6.3 s before, 3.5 s with it.
- **Then tried with everything real, and it did not help there** (StashFlow 1.49.1 in an emulator, Ether 0.4.2 on PostgreSQL with the whole Scene index, real searches, debrid and Usenet; main's build and this one from the same starting point). Of seven Scenes opened through the player's 5-second path on each build, four gave up on main's and three on this one, and every Scene that was the same on both ended the same way. All three that were ThePornDB's gave up on main's, and both on this one. The Scene page's own requests took 6 to 14 s, with or without a job's step in a lane, some while writing 2,000 rows and more: the player queues behind them. The pretend trial above gave each page request a fixed short time, so it could not show this.
- **Known edges:** a step under way is not stopped, so a request can still wait for one (up to 19 s seen). What Ether lists itself, in Vela or on its own pages, is not noted: it never waits for a lane of this plugin's.
  A Scene left before anything was found is still searched for, as Play pressed again relies on it. A VR player's Play records no `servedAt`, so its job does not wait. A job that waits keeps one of Ether's four places for these jobs.
- In tests, `runBackgroundWork` takes it that nobody uses an app.
- A KV key added: `work/viewer-asked`.

## Most Scenes play the first time (2027-01-02)

- **How it was measured:** StashFlow 1.49.1 in an emulator, recorded; then its requests played back against a throwaway Ether 0.4.2 on PostgreSQL with the whole Scene index,
  real indexers, debrid and Usenet: the page's own requests, and a player that opens an address for 5 s and a playlist's in turn. Each build began from the same copy of the database.
- **What made a first Play fail**, in the order it was found:
  - *The page before it.* A strip of 24 unheld Scenes wrote each to Ether (some 40 ms), so a page took 6 to 14 s and the player queued behind it. Lists now write none (`lookups/listed-scenes.ts`).
  - *Searches one after another*, as Ether makes a plugin's host calls one at a time. Each is started with `timeoutMs: 1` and joined after (`start-searches.ts`).
  - *Packs before the check* of an NZB at hand: turned round (`packsAfter`).
  - *The first open*, up to 5 s for a torrent not in the account or an NZB not fetched: the job opens it first (`open-ahead.ts`).
  - *The second answer queued too.* The playlist repeats its ticket four times, so that none of the plugin's places is needed for some 12 s.
  - *Four strips and a job's step at once.* With 24 Scenes each a strip took 2 to 3 s, and a step of Background work (4 to 19 s on a new install) held one of the
    three places: 3 of the first 9 players gave up. A strip now has 12 (`STRIP_SHOWN`), and steps come half as often while an app is in use (`longestStretch`): none did.
  - *A cast of many* has a strip each, ten at once. One whose turn comes 1.5 s or more after its page was opened (`work/page-opened`, `pageIsLate`) shows those of its first 200 that
    Ether holds or a list showed lately, and asks no source (`stripInHaste`). For a Viewer with Rules they are the held ones alone. Asking the index for the held ones alone was tried first: it is a question of its own, and working out its
    `chosen` rows took 6 s.
  - *A step after a long one.* The pause follows the last step of any task, up to 10 minutes: an index merge of 20 to 40 s was followed by another at once.
  - *A copy known beforehand* has an address ending in `/stream`, which StashFlow's relay asks for itself (`Dart/…`, `bytes=0-` and `bytes=-131072`) while the player's 5 s run. Opening one not opened
    lately took 2.6 s behind the strips. The relay now gets a 503 at once (`isStashFlowRelay`), so the player asks by itself, with 5 s of its own, and is kept waiting.
  - *ThePornDB's Tags* were read from storage for every list (0.19 s).
- **StashFlow follows no redirect of a list request** and asks again for none that failed, so a strip cannot be sent behind the player. The player opens the address the list gave, not the Scene page's.
- **Tried and dropped:** three NZBs of Packs listed side by side (`detach`): of five Scenes found in no Pack listed one by one, none was found, for up to twice the NZBs fetched.
- **What came of it**, main's build and this one from the same start, no Scene of either played before:
  - *Thirty Scenes picked from twelve words, by requests as StashFlow makes them.* Of the 21 both opened, 14 had a Release that plays. This build played all 14 at the first try, after 4 to 28 s;
    main's played 2, and gave up at 5 s on the other 12.
  - *The newest cards of four words, tapped in the app.* Of 18, 15 had one. This build played all 15, after 0 to 9 s; main's 13. Both it lost were copies known beforehand, slow to open, which the
    relay waited for. Most of these were Available already, so main's did better than above.
  - *Other players, real apps, the same two builds* (2027-01-02). Kodi 21.3 with its Stash add-on, 23 Scenes: all played the first time on both, main's after 4 to 26 s and this build after 3 to 19 s. It asks with HEAD, and again after Ether's
    503 at 18 s. Vela 0.3.30, 11 Scenes: 8 played on both, after 4 to 22 s; the other 3 had no Release that plays. Vela asks again by itself after the same 503. So neither needed the waiting part, and neither plays more often with this build.
  - *StashFlow's nightly 1.49.1+165*, which waits 30 s (their #354), 12 cards: the 9 with a Release played on both builds, main's after 0 to 14 s, this one's after 0 to 6 s. On main's its player waited 15 s for one answer.
- **Ether's streams for each Viewer** (`server.defaultStreamLimit`, 2 as installed): in Kodi a third Scene opened within about two minutes of two others was refused with 429, on both builds, as Ether counts a stopped one until it has been idle that long. Not seen in
  StashFlow or Vela. Lifted for the trial above.
- **Known edges:** with a cast of ten the player gave up behind the strips in one of three runs (that Scene has no Release). Its first answer can also queue for 5 s on an Ether just started or idle for ten minutes, where each new instance costs 1.5 to 2 s and its first list up to 6 s more.
  Ether's ceiling of instances a plugin may have is the Owner's to raise (`runtime-limits`, 4 by default). A step under way is not stopped.
  The first search by a word after Ether's first start, or one that matches no title (`evilangel`), took 10 to 28 s, as before.
- KV keys added: `lookups/listed`, `stash/logos/<hex>`, `work/waited-for`, `work/page-opened`. The manifest's `sources` permission goes from `search+check` to `acquire+check`, for `debrid_acquire`. Ether installs no update that asks for more until the Owner accepts it, and the Marketplace's entry has to name the permission too.
