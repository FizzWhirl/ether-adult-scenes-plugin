# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/); a version is `manifest.json`'s. Each version names the
Ether it needs when that changes.

## [Unreleased]

**Three sites, one catalogue, and more apps to watch in.** The plugin is now called **Adult Scenes**. It adds ThePornDB
and JAVStash beside StashDB, lets you start browsing within minutes of installing, and works in Vela and
VR players too. **Moving from 1.0 needs a reinstall.**

### Before you update

- **Remove 1.0 first.** Ether sees this version as another plugin, so it does not update 1.0, "Adult scene apps
  (Stash)". Follow
  [Moving from 1.0](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#moving-from-10).
- **You lose** the plugin's settings, keys and chosen folders; every viewer's watch history, favourites, ratings, saved
  filters and playlist entries for these scenes; the details you gave your own files, and the list of ignored ones; and
  the scenes library's Rules and choice of apps.
- **You keep** your video files, and Ether's own sources, viewers and other libraries.
- **You need Ether v0.4.2 or later.**
- **Press Start importing in set-up.** StashDB's and JAVStash's newest scenes are not imported until you do.

### New

**More to browse**

- **Start without a StashDB invite.** ThePornDB works alone or beside StashDB, with a free account. JAV titles and movies
  have a switch each, off as installed.
- **Browse some 400,000 Japanese titles** from JAVStash. Search by title, product code or performer, in Japanese or Latin
  letters, and choose which language is shown. Releases and your own files are matched by product code.
- **Start browsing within minutes.** You no longer import all of StashDB first, which took hours. Lists, searches, filters and sorts
  cover all of StashDB and JAVStash, and ThePornDB's studios, from a small index. It fills by itself, newest first:
  from a few hours to a day or more for JAVStash and StashDB, then about four days for ThePornDB.
- **Use far less of Ether's database.** Ether holds only the last 30 days, or as many as you choose, and the scenes your
  viewers use. Any other is fetched when someone looks at it, and one nobody uses leaves again.
- **See a performer's, studio's or tag's scenes from every site in one place.** Star a performer or studio to bring in
  their whole history.
- **See what is popular on all three sites.** Trending takes in JAVStash's trending titles and what is popular on
  ThePornDB.
- **Find older scenes as they become available.** Your indexers' newest releases are matched against the whole index.

**More ways to watch**

- **Watch in Vela,** Ether's own app, with a page to browse every scene. Both are off until you turn them on, and Vela's
  switch turns on no other app: see
  [Watching in Vela](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-vela).
- **Watch VR scenes in DeoVR Classic and HereSphere,** on your home network. Off until you turn it on, and not tried with
  the real apps yet: see
  [Watching in a VR player](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-a-vr-player).
  StashFlow and Kodi leave VR scenes out, unless you turn off **Hide VR Scenes from non-VR players**.
- **Skip to the next scene sooner** in StashFlow 1.48: Next and Previous start almost at once when that scene is ready to
  play.

**More control**

- **Go straight to a scene.** Paste its link or id into the search, or a file's OSHASH or PHASH.
- **Scenes with a performer recorded as under 18 are always left out,** going by their age on the scene's date. So are those
  with a tag named exactly Loli, Shota, ロリ or ショタ. No setting turns this off.
- **Set Rules by scene type,** JAV or Movie, for ThePornDB's scenes. JAVStash's have none.
- **Tell apps and sites apart at a glance.** Each shows its own logo on Ether's Apps and Integrations pages, and the plugin
  has an icon of its own.

### Changed

- **You choose the Stremio addons.** 1.0 asked three unless you turned them off. Now none is asked until you enter its
  link and approve its site in Ether, up to five. The three still work: see
  [Known working Stremio addons](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#known-working-stremio-addons).
- **Torrents play with Real-Debrid, AllDebrid and Debrid-Link,** which cannot say what they have cached. Play tries up to
  five. To look inside packs, it may add up to three to your debrid account, when nothing else is found or plays.
- **Settings are shorter.** There are seven tabs, with fewer numbers to set. **Prepare new Scenes ahead** is one switch,
  at most 40 a day.
- **The Status page tells you what to do.** It says in plain words what went wrong, links to where you put it right, and
  shows how many scenes each site has.
- **A site you turn off is asked less.** The searches in settings no longer ask it, and **Start importing** and the
  Diagnostics page say that it is off.
- **More scenes get a second chance to play.** The only Usenet copy of a scene that stopped during Play is tried once more,
  an hour or more later. A scene with no length takes the one two of its releases agree on.
- **3D releases of a VR scene play by themselves,** unless your quality profile plays 3D only when picked.
- **Performers have no library of their own in Ether,** and Rules set on it go with it. In StashFlow, height, the end of a
  career, tattoos and piercings now filter only your favourite and rated performers, and measurements filter nobody.
- **Released from (year) is gone.** Lists show scenes of every year, and an app can filter them by date.
- **Rules that hide most scenes make lists slower,** as each scene is fetched before Ether can judge it: see
  [Rules](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#rules).
- **Ether knows the plugin is for adults,** so a Marketplace lists it only with **Show adult content** on.

### Fixed

- **Ether tells you when the plugin needs attention.** It always said Healthy.
- **Syncs keep going when StashDB is slow.** They could stand still on its merged tags, on a slow connection, or when more
  than 1,000 scenes left at once.
- **Play searches your indexers again** for a scene looked for ahead with nothing found. It could go on saying that for up to an
  hour.
- **Lists show every scene they should:** when sorted by your own history, for favourite performers, and while new scenes
  arrive. A parent studio's page lists its sub-studios' scenes too.
- **Random order shows every scene once,** and StashFlow's Random Scene gives another each time.
- **StashFlow's home screen counts** your plays, scenes played and O-count. They read 0.
- **Search finds a studio's scenes** by any plain word of its name, in Kodi too.
- **Kodi works on its own.** Set-up finishes with Kodi alone, and Kodi shows pictures for your own files and more studio
  logos.
- **A first scan of many files is lighter.** It writes far less to the drive, and a long one no longer runs into Ether's
  12-hour limit.
- **Away from home, play first** works when your public address starts with `fc` or `fd`, such as `fdhome.example.com`. It
  was taken for a home address.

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
