# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/); a version is `manifest.json`'s. Each version names the
Ether it needs when that changes.

## [Unreleased]

The plugin is now called **Adult Scenes**. ThePornDB and JAVStash join StashDB as sources of Scenes, lists and
searches reach far beyond the Scenes Ether holds, and Vela and VR players are supported. **Moving from 1.0 needs a reinstall.**

### Before you update

- **Ether takes this version as another plugin,** so it does not update 1.0, "Adult scene apps (Stash)". Remove 1.0
  first, then install this one: see
  [Moving from 1.0](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#moving-from-10).
- **You lose** the plugin's settings, keys and chosen folders; every Viewer's Watch history, Favourites, ratings, saved
  filters and playlist entries for these Scenes; the details you gave Local Scenes, and the list of Ignored files; and
  the Rules and app switches of the Scenes library.
- **You keep** your video files, and Ether's own sources, Viewers and other libraries.
- **Ether v0.4.2 or later is needed.**
- **Press Start importing in set-up.** StashDB's and JAVStash's newest Scenes are not imported until you do.

### New

- **ThePornDB as a Catalogue source,** alone or beside StashDB, with a free account. JAV titles and movies have a switch
  each, off as installed.
- **JAVStash as a Catalogue source,** some 400,000 Japanese titles. Search by title, product code or Performer, in
  Japanese or Latin letters. A language setting chooses which are shown. Releases and your own files are Matched by
  product code.
- **Every Scene, in a small space.** Lists, searches, filters and sorts answer from an index the plugin keeps of all of
  StashDB and JAVStash, and of ThePornDB's studios. It fills by itself, newest first: a few hours for StashDB, about four days for ThePornDB.
- **Ether holds only the newest Scenes,** 30 days as installed, and those your Viewers use. Any other is fetched when
  someone looks at it, and one nobody uses leaves again. Set-up is done in minutes.
- **One list of Performers, Studios and Tags** from every source. A star brings the whole history of a Performer or Studio.
- **Each app and source shows its own logo** on Ether's Apps and Integrations pages, and the plugin has an icon of its own.
- **Trending** takes in JAVStash's trending titles and what is popular on ThePornDB.
- **A new Release brings its Scene,** however old: your indexers' newest are Matched against the whole index.
- **Vela, Ether's own app,** can show and play the Scenes, and has a page to browse them all. Both are off until you turn
  them on, from an optional set-up step, and Vela's switch turns on no other app: see
  [Watching in Vela](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-vela).
- **VR players:** DeoVR Classic and HereSphere, on your home network. Off until you turn it on, and not tried with the
  real apps yet: see
  [Watching in a VR player](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-a-vr-player).
  StashFlow and Kodi leave VR Scenes out, unless you turn off **Hide VR Scenes from non-VR players**.
- **Paste a Scene's link or id** into the search to get that one Scene. A file's OSHASH or PHASH works too.
- **Left out always:** a Scene with a Performer recorded as under 18 on its date, or with a Tag named exactly Loli,
  Shota, ロリ or ショタ. There is no setting for it.
- **StashFlow 1.48:** Next and Previous start sooner.
- **Scene type** (JAV or Movie) is a condition for Rules, for ThePornDB's Scenes. JAVStash's have none.

### Changed

- **No Hint provider comes with the plugin.** 1.0 asked three Stremio addons unless you turned them off. Now you enter
  the links of up to five, and approve each site in Ether. The three still work: see
  [Known working Stremio addons](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#known-working-stremio-addons).
- **Torrents play with Real-Debrid, AllDebrid and Debrid-Link,** which cannot say what they have cached. A Play tries up
  to five. To look inside Packs, it may add up to three to your debrid account, when nothing else is found or plays.
- **Performers have no library of their own in Ether.** In StashFlow, height, the end of a career, tattoos
  and piercings now filter only your Favourites and rated Performers, and measurements nobody. Rules on that library go with it.
- **Released from (year)** is gone: lists show Scenes of every year, and an app can filter them by date.
- **Rules that hide most Scenes** make a list slower, as each Scene is fetched before Ether can judge it: see
  [Rules](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#rules).
- **Settings are seven tabs,** with fewer numbers to set. **Prepare new Scenes ahead** is a switch, at most 40 a day.
- **A source whose card is off** is not asked by the searches in settings, and **Start importing** says that it is off.
- **The Status page** says in plain words what went wrong and links to where you put it right. It says how many Scenes
  each source has.
- **The only Usenet copy of a Scene** that stopped during Play is tried once more, an hour or more later.
- **A Scene with no length** takes the one two of its Releases agree on.
- **3D Releases of a VR Scene** play automatically, unless your quality profile plays 3D only when picked.
- **Ether is told the plugin is for adults,** so a Marketplace lists it only with **Show adult content** on.

### Fixed

- **Ether shows the plugin as needing attention** when it does. It always said Healthy.
- **When StashDB is slow,** syncs go on. They could stand still on its merged Tags, on a slow connection, or when more
  than 1,000 Scenes left at once.
- **Play searches your indexers** for a Scene Prepared ahead with nothing found. It used to say so for up to an hour.
- **Lists are whole:** by your own history, for Favourite Performers, and while new Scenes arrive. A parent Studio's page
  lists its sub-studios' Scenes too.
- **Random order** shows every Scene once, and StashFlow's Random Scene gives another each time.
- **StashFlow's home screen** shows your plays, Scenes played and O-count, which read 0.
- **Search finds a Studio's Scenes** by any plain word of its name, in Kodi too.
- **Set-up finishes with Kodi alone,** and Kodi shows pictures for Local Scenes and every Studio logo.
- **A first scan of many files** writes far less to the drive, and a long one no longer runs into Ether's 12-hour limit.
- **Away from home, play first** also works for an address that starts with `fc` or `fd`.

## [1.0.0] - 2026-12-16

The first public release. Adult scene apps (Stash) turns Ether into a Stash server: StashFlow and
Kodi's Stash add-on browse, search and play the whole StashDB Catalogue through your own Ether.

- **Catalogue:** every StashDB Scene with its Studio, Performers, Tags and Groups, synced hourly,
  or a narrower part of it by gender, year, Tag, Studio, length or age.
- **Play through Ether:** Releases found through your indexers, debrid services and Usenet
  providers, offered only when they Match the Scene, best first, with fail-over to the next.
- **Packs:** the Scene's file found inside a torrent or Usenet Pack, including files in parts and
  RAR sets.
- **Prepared ahead:** new Scenes of Favourite Performers and Studios, and those your saved filters
  list, are looked for before anyone presses Play.
- **Your own files:** folders you pick in Ether are matched to StashDB Scenes and play from disk.
- **Per Viewer:** Watch history, ratings, Favourites and saved filters, with Ether's Rules applied
  in the apps.
- **Optional:** three Hint providers that suggest torrents, and a language model for misspelt
  searches and unclear Pack files.
