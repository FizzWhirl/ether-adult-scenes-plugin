# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/); a version is `manifest.json`'s. Each version names the
Ether it needs when that changes.

## [Unreleased]

The plugin is now called **Adult Scenes**. This version adds ThePornDB and JAVStash beside StashDB, lets you start
browsing within minutes of installing, and works in Vela and VR players too. **Moving from 1.0 needs a reinstall.**

### Before you update

- **Remove 1.0 first.** Ether sees this version as another plugin, so it does not update 1.0, "Adult scene apps
  (Stash)". Follow
  [Moving from 1.0](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#moving-from-10).
- **You lose** the plugin's settings, keys and chosen folders; everyone's watch history, favourites, ratings, saved
  filters and playlist entries for these scenes; the details you gave your own videos, and the list of ignored ones; and
  the scenes library's Rules and choice of apps.
- **You keep** your video files, and Ether's own sources, viewers and other libraries.
- **You need Ether v0.4.2 or later.**
- **Press Start importing in set-up.** StashDB's and JAVStash's newest scenes are not imported until you do.

### New

**More to browse**

- **ThePornDB,** alone or beside StashDB, with a free account. JAV titles and movies each have a switch, off as installed.
- **JAVStash,** with some 400,000 Japanese titles. Search by title, product code or performer, and choose the language
  they are shown in.
- **Start browsing within minutes.** 1.0 imported all of StashDB first, which took hours. Now the newest scenes come
  first, and the rest are added over the next few days.
- **Less disk space.** Ether keeps the last 30 days, or as many as you choose, and the scenes people use. Older ones still
  show in lists and searches.
- **One page for each performer, studio and tag,** with their scenes from every site.
- **Trending from all three sites,** in one list.

**More ways to watch**

- **Vela,** Ether's own app, with a page to browse every scene. Both are off until you turn them on: see
  [Watching in Vela](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-vela).
- **DeoVR Classic and HereSphere,** for VR scenes on your home network. Off until you turn it on, and not tried with the
  real apps yet: see
  [Watching in a VR player](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-a-vr-player).
  StashFlow and Kodi leave VR scenes out, unless you turn off **Hide VR Scenes from non-VR players**.
- **Next and Previous start sooner** in StashFlow 1.48.

**More control**

- **Paste a scene's link into the search** to go straight to it. Its id, or a file's OSHASH or PHASH, works too.
- **Set Rules by scene type,** JAV or Movie, for ThePornDB's scenes.
- **Each app and site shows its own logo** in Ether, and the plugin has an icon of its own.

### Changed

- **You choose the Stremio addons.** 1.0 used three unless you turned them off. Now you enter the ones you want, up to
  five, and approve each in Ether. The same three still work: see
  [Known working Stremio addons](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#known-working-stremio-addons).
- **Torrents play with Real-Debrid, AllDebrid and Debrid-Link.** When nothing else plays, up to three torrents that hold
  many scenes may be added to your debrid account to look for yours.
- **Settings are shorter:** seven tabs, with fewer numbers to set. **Prepare new Scenes ahead** is one switch.
- **The Status page tells you what to do** when something goes wrong, and shows how many scenes each site has.
- **Turning a site off is clearer.** The searches in settings leave it out, and **Start importing** and the Diagnostics
  page say that it is off.
- **A scene that stopped while playing gets a second try** an hour or more later, when its only copy is on Usenet.
- **More scenes show a length.**
- **3D copies of a VR scene play by themselves,** unless your quality profile plays 3D only when picked.
- **Performers have no library of their own in Ether,** and Rules set on it go with it. In StashFlow, height, the end of a
  career, tattoos and piercings now filter only your favourite and rated performers, and measurements filter nobody.
- **Released from (year) is gone.** Lists show scenes of every year, and an app can filter them by date.
- **Rules that hide most scenes make lists slower:** see
  [Rules](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#rules).
- **A Marketplace lists the plugin only with Show adult content on.**

### Fixed

- **Ether tells you when the plugin needs attention.** It always said Healthy.
- **Syncs keep going when StashDB is slow.** They could get stuck.
- **Play searches again** for a scene that had no copy earlier. It could say that nothing was found for up to an hour.
- **Lists no longer miss scenes** when sorted by your own history, for favourite performers, or while new scenes arrive. A
  parent studio's page lists its sub-studios' scenes too.
- **Random order shows every scene once,** and StashFlow's Random Scene gives another each time.
- **StashFlow's home screen shows your plays, scenes played and O-count.** They read 0.
- **Search finds a studio's scenes** by any plain word of its name, in Kodi too.
- **Set-up finishes with Kodi alone,** and Kodi shows pictures for your own videos and more studio logos.
- **Scanning many videos for the first time** is easier on the drive, and no longer stops after 12 hours.
- **Away from home, play first** works when your public address starts with `fc` or `fd`, such as `fdhome.example.com`.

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
