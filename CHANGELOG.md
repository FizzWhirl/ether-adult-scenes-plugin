# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/); a version is `manifest.json`'s. Each version names the
Ether it needs when that changes.

## [Unreleased]

### Before you update

Ether asks you to approve one changed permission: **Sources** goes from "search and check" to "acquire and check". With it the
plugin can have your debrid service open a cached torrent while StashFlow waits for it.

### Added

- The **Scenes** page in Vela starts with **Recently watched**: the scenes you played last in StashFlow or
  Ether's own apps, so you can go on with one.
- Ether's own page for the library in Vela has a **History** tab, and rows of the scenes that are ready to play and of your own files. The
  rows of a studio or tag that changed each day are gone.
- StashFlow says when there is nothing to play. It used to stop without a word; now it shows a video that says no working copy
  was found, or that your indexers could not be searched. The scene's page says when Play searches again, above its description.
  From Ether 0.4.3 on, Vela, Plex, Jellyfin and Emby are given the reason too.
- A new tag, **Unavailable**, has the scenes that were searched for and not found. Filter by it in StashFlow to list them or leave them
  out. Scenes not searched for yet don't have it.
- Scenes can be separated by type: the new tags **Type: JAV**, **Type: Movie** and **Type: VR** are at the top of the tag list in
  StashFlow, Kodi and Vela. StashFlow and Kodi have the VR one only while they show VR scenes. With
  them you can also make a library of its own for a type in Ether. Scenes you already have get them in the background.

### Fixed

- Kodi plays the version you picked in StashFlow, and no longer fails on a scene when its add-on is set to a lower resolution.
- The **Scenes** page in Vela no longer stops the plugin once it knows many scenes. Opening it after Ether had been idle could fail,
  close the plugin for StashFlow and Kodi too, and have Ether turn it off. Rows now show what they had last while they are brought up to date.
- The first list in StashFlow, Kodi and Vela after Ether has been idle comes sooner.
- Lists in StashFlow and Kodi load on a slow computer too. The first one could need more time than Ether gives it, and then failed
  every time. Now the plugin finishes it in the background.
- The first play of a scene in StashFlow now starts by itself in most cases when a copy is found that can play. StashFlow gives up on a
  video after 5 seconds, so the plugin now keeps it waiting until a copy is found, checked and opened.
- Finding a copy is quicker in every app. Your indexers are searched side by side, and a Usenet copy is checked before the plugin
  looks inside packs.
- Opening a scene in StashFlow and Kodi is quicker. A list now shows its scenes before Ether saves them, and the rows on a
  scene's page have 12 scenes each.
- Browsing and playing is quicker while the plugin is busy. Background work slows down while someone uses StashFlow, Kodi, a VR
  player or Vela, and pauses while a scene is being looked for.
- A scene starred, rated or put in a playlist only in Vela or another of Ether's own apps is no longer removed with the scenes
  nobody touched. This needs Ether 0.4.3 or later.
- More new releases, and files you add, are recognised as JAV titles: names with spaces in the code (`FC2 PPV 1234567`), a word joined
  before it (`HD-ABC-123`), or a number that looks like a year (`ABC-2040`).
- Play no longer takes a Caribbeancom Premium video for the ordinary Caribbeancom one with the same date and number.
- Play no longer takes the second part of a JAV title named by its site and date (`011624_001-CD2`) for the whole title.
- StashFlow 1.49 no longer makes a failed request each time it opens a scene whose video name has a `/` or `\` in it.

## [2.0.0] - 2026-12-31

The plugin is now called Adult Scenes. You can browse ThePornDB and JAVStash as well as StashDB, start within minutes of
installing, and watch in Vela and VR players too.

### Before you update

**Moving from 1.0 needs a reinstall.** Ether sees this version as a different plugin, so it won't update 1.0, "Adult scene
apps (Stash)". Follow [Moving from 1.0](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#moving-from-10).

- You lose the plugin's settings, keys and chosen folders; everyone's watch history, favourites, ratings, saved filters
  and playlist entries for these scenes; the details you gave your own videos, and the list of ignored ones; and the
  scenes library's Rules and choice of apps.
- You keep your video files, and Ether's own sources, viewers and other libraries.
- You need Ether v0.4.2 or later.

### New

#### ThePornDB

Browse ThePornDB's scenes, on their own or together with StashDB's and JAVStash's. You need an API token, which comes with
a free account. When the plugin can tell that two sites have the same scene, it lists it once.

You choose:

- whether to include JAV titles, and whether to include movies. Both are off as installed, and you can set Rules for each.
- whether to include clip creators' own scenes. As installed, they show only once you look up or star
  a creator.
- how many days of its newest scenes to import: 30 as installed, up to 365.

#### JAVStash

Browse Japanese titles from JAVStash, on their own or together with the other sites. You need an API key, and an invite key
can be found on [its Discord](https://discord.gg/jq2anJbxDb). Search by title, product code or performer.

You choose:

- whether titles, tags and performers show in English or Latin letters where known, or as JAVStash has them, which is
  mostly in Japanese.
- how many days of its newest titles to import: 30 as installed, up to 365.

#### More ways to watch

- Vela, Ether's own app, which also gets a page to browse every scene. Both are off until you turn them on: see
  [Watching in Vela](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-vela).
- DeoVR Classic and HereSphere, for VR scenes at home. This is off until you turn it on, and not yet tested with the real
  apps: see [Watching in a VR player](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-a-vr-player).
  Where ThePornDB has a trailer, the player can show it as the scene's preview. StashFlow and Kodi leave VR scenes out,
  unless you turn off **Hide VR Scenes from non-VR players**.
- Next and Previous start sooner in StashFlow 1.48.

#### Easier to start and to browse

- Start browsing within minutes. 1.0 imported all of StashDB first, which took hours. Now the newest scenes come first,
  and the rest arrive over the next few days.
- Use less disk space. Ether keeps the last 30 days, or as many as you choose, and the scenes people use. Older ones still
  show in lists and searches.
- See a performer's, studio's or tag's scenes from every site on one page, and what is trending on all three in one list.
- Paste a scene's link into the search to go straight to it. Its id, or a file's OSHASH or PHASH, works too.
- The plugin has its own icon, and each app and site shows its logo in Ether.

### Changed

- You now choose the Stremio addons yourself. 1.0 used three unless you turned them off. Enter the ones you want, up to
  five, and approve each in Ether. The same three still work: see
  [Known working Stremio addons](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#known-working-stremio-addons).
- More torrents play with Real-Debrid, AllDebrid and Debrid-Link. When nothing else plays, up to three torrents that hold
  many scenes may be added to your debrid account to look for yours.
- Settings are down to seven tabs, with fewer numbers to set. **Prepare new Scenes ahead** is one switch.
- The Status page says what to do when something goes wrong, and how many scenes each site has.
- When you turn a site off, the searches in settings leave it out, and **Start importing** and the Diagnostics page say
  that it is off.
- A scene that stopped while playing gets a second try an hour or more later, when its only copy is on Usenet.
- More scenes show a length.
- 3D copies of a VR scene play by themselves, unless your quality profile plays 3D only when picked.
- Performers no longer have a library of their own in Ether, and Rules set on it go with it. In StashFlow, height, the end
  of a career, tattoos and piercings now filter only your favourite and rated performers, and measurements filter nobody.
- **Released from (year)** is gone. Lists show scenes of every year, and an app can filter them by date.
- Rules that hide most scenes make lists slower: see [Rules](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#rules).
- A Marketplace lists the plugin only with **Show adult content** on.

### Fixed

- Ether tells you when the plugin needs attention. It always said Healthy.
- Syncs no longer get stuck when StashDB is slow.
- Play searches again for a scene that had no copy earlier. It could say that nothing was found for up to an hour.
- Lists no longer miss scenes when sorted by your own history, for favourite performers, or while new scenes arrive. A
  parent studio's page lists its sub-studios' scenes too.
- Random order shows every scene once, and StashFlow's Random Scene gives another each time.
- StashFlow's home screen shows your plays, scenes played and O-count. They read 0.
- Searching any plain word of a studio's name finds its scenes, in Kodi too.
- You can finish set-up with Kodi alone. Kodi also shows pictures for your own videos, and more studio logos.
- Scanning many videos for the first time is easier on the drive, and no longer stops after 12 hours.

### Known issue

- StashFlow gives up on a video that hasn't started within 5 seconds, and the first play of a scene can take longer. The
  search goes on, so press Play again after half a minute or so.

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
