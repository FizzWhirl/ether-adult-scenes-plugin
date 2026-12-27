# Review: what Ether v0.4.2 changes for the add-on

Read on 2026-12-27 in Ether's source at v0.4.2 (`651eb9587`), compared with v0.4.1 (`ddf83ae46`),
the oldest supported. `internal/plugins`, `internal/pluginitems`, `internal/core/kinditem.go`,
`internal/app/frontend_adapter.go`, `schemas/` and the plugin docs were compared file by file
against every row of `upstream/contract.md`. Paths below are under `internal/` at v0.4.2 unless
named otherwise. `ether plugin check` passed on the add-on's package (issue #293), and so did
`npm run check` with `ETHER_BIN` set to v0.4.2.

**No row of the contract moved.** The add-on keeps working on v0.4.1 and v0.4.2 with no change,
and `minEther` stays at 0.4.1.

## What the add-on could use, later

Each of these would need `minEther` raised to 0.4.2. On v0.4.1 an unknown `frontend.streamURL`
option is refused, and the new host calls are missing. A route can tell which it is running on
from `hostApiVersion`, which is 3 from v0.4.2 on (`HostedAPIVersion`, `plugins/contract.go:38`).

- **Watch history from StashFlow in Ether's History** (ether#1505, filed by us; `f2f0b0b1b`,
  `2e53ba30f`). `frontend.reportPlayback({streamUrl, itemRef, state, positionMs, durationMs?,
  deviceName?})` (`ReportPlayback`, `plugins/host_kinds.go:1567`; `FrontendPlaybackReport`,
  `plugins/contract.go:1833`) gives History its watched time, and gives Ether's own resume and
  completion. `frontend.streamURL(item, {deviceName})` (`plugins/contract.go:1809`, checked by
  `validatePlaybackDeviceName`, `plugins/host_kinds.go:1560`) names the device on the play
  (`docs/plugin-kinds.md:1488`). The add-on already reads StashFlow's resume and plays
  (`src/stash/viewer-state.ts`). To forward them it would have to remember which ticket URL it
  gave each Viewer for each Scene. A report is refused once that ticket can no longer be redeemed.
  It also writes Ether's own progress (`state.Progress` in `reportAdapterPlayback`,
  `app/frontend_adapter_playback.go`), so a play the add-on also marks with `kinds.played` must
  not count twice. That is a feature with its own ticket and a test on live.
- **3D Releases in automatic Play** (ether#1803, filed by us; `6bc556964`). An item or a resolve
  reply with `allowStereo: true` (`core/kinditem.go:134`, `:1204`) lets Ether pick a 3D Release
  for a Viewer whose quality profile leaves 3D unset (`KindAutoSource`,
  `releaseparse/stereo.go:200`; `kindAutoSource`, `plugins/adapters/kindresolver.go:4859`).
  Without it Ether still leaves 3D out of automatic Play, as v0.4.1 always did
  (`stereoKindSource`, v0.4.1 `kindresolver.go:4531`). This could replace Direct's first choice
  for a VR Scene (`src/catalogue/vr.ts`, `src/stash/versions.ts:116`), which matters for the VR
  players feature (#254).
- **Artwork links** (`a98828bfe`). `frontend.artURL(itemRef, {role?, blobRef?, absolute?})`
  (`ArtURL`, `plugins/host_kinds.go:1465`) gives out a 20-minute link under
  `/stash/.ether-art/`, which Ether serves itself (`proxyHandler`,
  `plugins/frontendadapter/proxy.go`; `IssueArtwork`, `plugins/frontendadapter/tickets.go`).
  Local Scene pictures and cached logos could go there and stop passing through the adapter as
  `blob` replies (`blobReply`, `src/stash/routes.ts`).

## What issue #251 needs to know

- Ether's Marketplace hides a plugin marked adult from an Owner who doesn't show adult content
  (`MarketplaceAdult`, `plugins/contract.go:132`; `plugins/install.go:694`). The mark is the new
  top-level `adult` or the Stremio `behaviorHints.adult` (`plugins/contract.go:110`). v0.4.1
  already reads `behaviorHints.adult` (`stremio/manifest.go:146` at v0.4.1, and its schema takes
  any `behaviorHints`). So #251 can use it without raising `minEther`. An install from the
  package file is not affected.

## Nothing the add-on must change

- **Plays through a ticket appear in History** (`f2f0b0b1b`). A ticket served on the raw path is
  now counted as a play (`TrackRawTicket`, `plugins/frontendadapter/media.go:53`;
  `trackRawAdapterTicket`, `app/frontend_adapter_playback.go:25`). It does not count toward the
  stream limit and writes no Watch history, so nothing overlaps with `kinds.played`.
- **Guided setup can pair a device** (ether#1446, filed by us; `04336eafa`). It works only for a
  frontend adapter that declares `pairingPaths`, where the app shows a code
  (`plugins/setup.go:145`; `CompleteAdapterSetupPairing`, `plugins/setup_pairing.go:182`).
  StashFlow signs in with a pasted key, so the `stashflow` step keeps its `appToken` sign-in.
- **Idle instances are closed, and a grown one is replaced** (`913ebe49e`). Beyond the first, an
  instance nothing used for 10 minutes is closed. One that grew by 16 MiB is replaced at most
  every 6 hours by a fresh instance that first gets `/ether/configure` (`poolIdleAge`,
  `grownBytes`, `replaceRest`, `plugins/wasm/wasm.go:912`; `trim`, `:1356`;
  `configureReplacement`, `:1674`). The add-on already treats instance memory as a cache over kv
  (`src/instance-memory.ts`), and answers `/ether/configure` the same each time.
- **A plugin update stops its jobs and starts its schedules again** (`6c9a0661c`). A running job
  ends as `stopped_for_plugin_update`, and recurring schedules are due again right after the
  update (`stopActionJobs`, `plugins/action_jobs.go:1068`). v0.4.1 cancelled them too. Background
  work keeps its place in kv, so the next run continues from there.
- **A library refreshed when the Owner opens it** (`sync.onOpen`). This applies only to a pull
  library that declares it (`QueueLibraryOpen`, `pluginitems/sync.go:146`, called from
  `app/frontend_adapter.go:477`). The add-on's kinds are push.
- **Capped totals** (`core/item_totals.go:9`, 1,025) apply to Jellyfin and Emby lists only
  (`frontends/mediabrowser/browse.go:1811`). `kinds.browse` from the adapter still counts
  exactly when asked to.
- **Item art can name a blob** (`blobRef`). An art entry needs a `url` or a `blobRef`, and a
  `url` starting `ether-kind-art:` is refused (`plugins/host_kinds.go:303`, `:306`). The add-on
  writes StashDB's image URLs only (`src/catalogue/item.ts:481`).
- **A slow higher-quality copy can be overtaken** (`core/kinditem.go:1071`). After eight
  seconds, a lower-resolution copy that is ready may take over from a higher one still opening,
  across tiers too. Play may start sooner on a smaller copy. The add-on's tiers keep their
  order otherwise.
- **Fetches yield to Viewers** (`acquireKey`, `plugins/host_fetch_many.go:79`). Background
  `http.fetch` and `http.fetchMany` calls now give way to Viewer requests for each origin's six
  places. The Catalogue's StashDB walk may wait a little longer while StashFlow is busy.
- **Not used by the add-on**: TCP, crypto and byte-source host calls (`plugins/host_tcp.go`,
  `plugins/host_crypto.go`, `plugins/byte_source.go`), ZIP members in `fetchToCache`
  (`plugins/host_data.go`), Marketplaces, source scope and background category search,
  `metadataOnly` and `hidden` items, `presence` and `facetValues` fields, poster ratings,
  schedule names, and subtitles and audio facts on a source (`schemas/plugin-manifest.v1.json`,
  `schemas/plugin-sources.v1.json`).

## For the install on live

From the release notes (`release-notes/v0.4.2.md`, at the root of Ether's repository): with
millions of titles, the update keeps working in the background for hours, longer on a hard disk,
and search doesn't show every title until its new index is ready (lines 17 and 449). In a plugin
library of a million items, the first page can take some seconds for a Viewer whose Rules hide
nearly all of it (line 459). The live Catalogue has about a million Scenes.
