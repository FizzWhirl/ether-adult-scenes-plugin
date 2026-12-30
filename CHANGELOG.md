# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/); a version is `manifest.json`'s. Each version names the
Ether it needs when that changes.

## [Unreleased]

ThePornDB joins StashDB as a source of Scenes, every list and search answers from an index the plugin keeps
of both, and Vela is supported. The plugin is now called **Adult Scenes**. **Moving from 1.0 needs a reinstall.**

### Before you update

- **Ether takes this version as another plugin,** so it does not update 1.0. Its name was "Adult scene apps
  (Stash)", and its id is now `community.fizzwhirl.adult-scenes`. Remove 1.0 first: while both are on, your
  apps still reach 1.0. The steps are in the user guide, under
  [Moving from 1.0](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#moving-from-10).
- **You lose** the plugin's settings, keys and chosen folders; every Viewer's Watch history, Favourites,
  ratings, saved filters and playlist entries for these Scenes; the details you gave Local Scenes and the
  list of Ignored files; the Rules and app switches of the Scenes library; and the Catalogue, which
  fills again.
- **You keep** your video files, and Ether's own sources, Viewers and other libraries.
- **Ether v0.4.2 or later is needed.** An older Ether refuses the install.
- **Press Start importing in set-up.** StashDB's newest Scenes are not imported until you do.

### New

- **ThePornDB as a Catalogue source,** alone or beside StashDB. It needs only a free account. With both,
  StashDB is the record and ThePornDB adds only the Scenes StashDB lacks. A new Scene comes within about an hour.
- **JAVStash can be connected:** its key is saved and tested on its own card. Lists, searches, filters and sorts then cover
  all its titles, some 400,000, once the Scene index has read them. Search by any part of a Japanese title, by product code, or by a Performer's
  Japanese or Latin name. One that StashDB or ThePornDB also has is listed once, as JAVStash
  has it unless What to import leaves that out, and found by what either says of it. A title's cover comes from the shop
  that sells it, or from JAVStash through the plugin.
- **JAVStash's recent days are imported into Ether** once you press **Start importing**, and kept up to date every hour: new titles, changes,
  Merges and deletions. How many days is a setting, 30 as installed. A Favourite maker or Performer brings their whole history. JAVStash works alone, or beside StashDB and ThePornDB.
- **JAV titles are found by product code:** a Play searches your indexers for the code alone, one or two searches where there were
  about four, and never takes a Release with another code. Where nothing found starts at once, it looks inside the Packs of up to three of the title's Performers. New Releases and your own files named by a code are Matched to JAVStash's
  titles. A neighbour's code, one part of a title, or several codes in one name is no Match.
- **Performers, Studios and Tags are one list of every source,** in StashFlow, Kodi and every other app. One that several sources have is there once, with the
  Scenes of all, and a star brings the history of all. Search by any part of a name, or another name, in Latin or Japanese letters, and sort or filter the whole list. It is
  the plugin's own, so it opens with no source answering. JAVStash's pictures come through the plugin, which fetches those of Favourites and of whoever has most Scenes ahead, and any other when you first look at it.
- **JAVStash's language** is a setting: English or Latin letters, where known, as installed, or as JAVStash has it, mostly Japanese. With the
  first, a title that StashDB or ThePornDB has too shows their English title and Tags, and Performers show in Latin letters. A search finds either.
- **JAVStash's trending titles** are in the Trending Group, the built-in saved filter and a search for `trending`. With a StashDB key
  too, they take turns with StashDB's Scenes, and the Group is called Trending.
- **Popular on ThePornDB:** the Scenes of the last weeks that most people have a file of, counted 8 days after each came out. With ThePornDB
  alone they are a Group, a built-in saved filter and a search for `trending`. With another source's key they take turns in Trending.
- **A Scene index:** the plugin keeps a small record of every Scene of StashDB, and of ThePornDB's studio Scenes, and
  answers lists, searches, filters, sorts and counts from it. Any page of any list, in any order, has its Scenes, each
  once, and a count that stays the same as you scroll. It fills by itself once a key is saved, newest Scenes first: a
  few hours for StashDB, about four days for ThePornDB. Meanwhile lists and their counts grow, and a search, or a
  Studio's, Performer's or Tag's page, also asks the source for the Scenes not in it yet. **Start importing**, or **Sync now** on
  **Status**, has StashDB's and JAVStash's part fill at full speed, which goes on while you watch. When it stops because the disk is
  nearly full, **Status** says so.
- **Ether holds only the newest Scenes ahead,** not all of StashDB: the last 30 days, or the days you set. Set-up is
  done in minutes, and Ether's database stays small. Any other Scene is fetched when a list first shows it, the next page
  ahead of you. A Favourite Studio or Performer brings their whole history.
- **Untouched Scenes leave:** a Scene from before those days that nobody plays, rates, stars or has a file of is
  removed after 30 days, or the days you set. It stays in the lists, and is fetched again when someone looks at it.
- **A new Release brings its Scene:** your indexers' newest Releases are Matched against every Scene of the index, and the
  Scene of one that Matches is kept, to be downloaded or checked at Play too.
- **A Scene with a Performer recorded as under 18 on its date is always left out,** whichever source says so, and there is no setting
  for it. Those already in Ether are in no list from the update on, and are then removed.
- **A Scene with a Tag named exactly Loli, Shota, ロリ or ショタ is always left out too,** from every source, and those Tags are in no
  list. Names that only hold such a word leave nothing out.
- **Changing What to import** shows in lists at once, and so does turning JAV titles or movies off.
- **When StashDB or ThePornDB says how long to wait** before asking again, the plugin waits that long, up to an hour.
- **Over a slow connection** the import from StashDB goes on, a smaller page at a time, where it stood still before.
- **When StashDB or ThePornDB is slow or down,** lists show the Scenes Ether has, and the others once it answers. A list
  with none to show says so, and can be asked again. A Studio's, Performer's or Tag's page opens by the name kept, with the
  key removed too.
- **Rules that hide most Scenes** make a list take several asks, each going on where the last one stopped, and the list is
  shown to its end. Scenes fetched and hidden leave Ether again within some days.
- **StashFlow 1.48:** Next and Previous start sooner, as it opens the Scenes beside the one playing. Only
  Available ones are opened ahead, except in its feed, so your indexers are not searched for a Scene nobody
  played.
- **A gender you require or leave out** also counts for Performers with no ThePornDB profile of their own, by the
  gender given with the Scene.
- **The number of Scenes** on a Studio, Performer or Tag is what its page lists, with ThePornDB alone too. Sorting by it
  works for any number of them, with a search or filter as well.
- **JAV titles and movies** from ThePornDB, each with its own switch, off as installed.
- **Vela, Ether's own app,** can show and play the Scenes. It stays off until you turn it on: see
  [Watching in Vela](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-vela).
- **Vela finds Scenes Ether does not hold:** a search brings the newest it finds, and a Studio's or Performer's page fills with
  their newest Scenes when you open it.
- **A Scenes page in Vela** to browse every Scene, those Ether does not hold too: rows of the latest, the trending, your favourites' newest and
  those ready to play, and pages of Performers, Studios and Tags. It takes the place of Ether's own page for the library. It is off until you turn
  it on: in Ether, open the plugin on the **Plugins** page, and on its **Overview** tab, under **Placements**, turn on **Vela › Scenes**.
- **Paste a Scene's link** from StashDB, ThePornDB or JAVStash into the search, or its id, or a file's OSHASH or PHASH, and you
  get that one Scene, whether Ether holds it or not.
- **VR players:** DeoVR Classic and HereSphere can show and play VR Scenes on your home network, some with a preview, in lists of their own and one for
  each filter you save in StashFlow. Not tried with the real apps yet. There is no sign-in unless you set a name and password, and it is off until you turn it on and pick a Viewer, in set-up or in Apps: see
  [Watching in a VR player](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#watching-in-a-vr-player).
  Diagnostics lists what a VR player asked for and what it was answered. StashFlow and Kodi leave VR Scenes out, unless you turn off **Hide VR Scenes from non-VR players** under **What to import**.
- **A search read as Tags** goes on with the Scenes that have the words as typed, once the Tags' own run out.
- **Local files are looked up on ThePornDB** too, when StashDB does not know them.
- **Search finds a Studio's Scenes** by any plain word of the Studio's name, in Kodi too.
- **Scene type** (JAV or Movie) is a condition for Rules.

### Changed

- **The plugin comes with no Hint provider.** 1.0 asked three Stremio addons unless you turned them off. Now you enter the manifest links of up to five
  in set-up or under **Stremio addons**, and approve each site where Ether asks. The three still work: see
  [Known working Stremio addons](https://github.com/FizzWhirl/ether-adult-scenes-plugin/blob/main/docs/user-guide.md#known-working-stremio-addons).
- **Torrents play with a debrid service that cannot say what it has cached,** such as Real-Debrid, AllDebrid or Debrid-Link. With
  Ether's **Cached torrents only** on, as installed, a Play used to offer none of them. Now Ether is given five that
  Match, best seeded first, and plays the one that is there. With Real-Debrid a Play in StashFlow, Kodi or a VR player may get through only two or three. Anything known to play still goes first, and such a Scene is not marked Available.
  StashFlow's stream menu does not list the torrents it only tries.
- **Torrent Packs are read with such a debrid service too,** which is only possible by adding them to your debrid account. A Play adds up
  to three, and only when nothing else is found for the Scene, or what was found did not play. A Pack that is there is then played,
  and stays in the account. Ether takes one that is not there out again, unless you turned that off.
- **Performers are no longer imported into a library of their own.** StashFlow's Performers screen can no longer filter all Performers by
  measurements, height, the end of a career, tattoos or piercings, nor sort them by height. Those filters still work on
  your own Favourites and rated Performers. Rules on the Performers library go with it.
- **Ether is told that the plugin is for adults.** Should a Marketplace offer it, Ether lists it there only with
  **Show adult content** on. An installed plugin, its updates and what Viewers see are not affected.
- **The settings, pages and guide say "plugin",** as Ether does. They said "add-on".
- **A wrong Stremio addon link is refused as you save it,** with the reason at its box. One on a site Ether has yet to approve shows as needing attention
  instead, within a few minutes of the approval.
- **Set-up's sources check is easier to read:** a line each for your indexers, debrid service and addons, with what is left to do first.
- **Set-up links to [StashDB's guide](https://guidelines.stashdb.org/docs/faq_getting-started/stashdb/accessing-stashdb/)** and [JAVStash's Discord](https://discord.gg/jq2anJbxDb), where
  an invite key can be found, for anyone without an account.
- **Settings are seven tabs:** StashDB, ThePornDB, JAVStash, What to import, Playing Scenes, Local files and VR players. Fine
  tuning is gone.
- **Fewer numbers to set:** New Scenes prepared a day is now the switch **Prepare new Scenes ahead** (at most
  40 a day). Packs per Favourite (60) and Look again every (7 days) are fixed.
- **The Status page** says how far the Scene index is from the moment a key is saved, and when it waits for a key or a card.
  It says in plain words what went wrong and what to do, links to where you put it right,
  and says what each kind of Background work does.
- **Scenes in Ether,** on the Status page, is counted as you open the page, not at the last sync.
- **3D Releases of a VR Scene** play automatically, unless your quality profile in Ether plays 3D only when
  picked.
- **The only Usenet copy of a Scene gets a second try.** One that passed its check but stopped during Play used to be given up for
  good. Now a Play an hour or more later may find it once more. If it fails again, it is given up.
- **A Scene with no length** takes the one its Releases agree on, torrents and Usenet alike, once two different ones do. Trailers and
  other videos that do not fit are then left out, as for any Scene. The length is shown on the Scene, and lists sort and filter by it.
- **StashFlow's Tag, Performer and Studio pages** no longer list every Group.
- **Sorting Performers by career length** is refused with a message, as Stash refuses it.

### Fixed

- **Ether shows the plugin as needing attention** when it does, such as when a key was refused. It always said
  Healthy.
- **StashDB's syncs no longer stand still on its merged Tags.** Everything deleted, merged or renamed is one quick
  request, not seven slow ones. Should StashDB not answer for it, new Scenes still come in, it is asked for again each
  sync, and **Diagnostics** says so.
- **Play searches your indexers** for a Scene that was Prepared ahead with nothing found. It used to say no
  Release was found for up to an hour.
- **Scenes Prepared ahead for your saved filters** are those the filter lists. What it leaves out was prepared too, and nothing was for a range such as 20 to 30 minutes.
- **Lists by your own history are whole.** Filters and sorts by plays, rating, O-count or resume stopped at
  about 250 Scenes, and the Favourite Performers filter at 256 Favourites.
- **A parent Studio's page in StashFlow** lists its sub-studios' Scenes too, not only its own.
- **Random order shows every Scene of a list, once.** It repeated some and never reached others. StashFlow's Random
  Scene button gives another Scene each time, not one an hour.
- **A list of Scenes no longer stops early,** nor repeats any, when Scenes arrive while you scroll it.
- **StashFlow's home screen** shows your own plays, Scenes played and O-count, which read 0.
- **Performers, Studios and Tags screens** no longer stop before the end of the list.
- **Set-up finishes with Kodi alone.** Its last step waited for StashFlow.
- **Kodi shows** pictures for Local Scenes, and the Studio logos StashDB has only as SVG.
- **A renamed Tag** on a Scene opens and lists the Scenes that carry it.
- **StashDB's sync no longer fails** when more than 1,000 Scenes leave the Catalogue at once.
- **A first scan of many files** writes far less to the drive, and a long scan no longer runs into Ether's
  12-hour limit.
- **When Ether cannot read its storage or settings for a moment,** the plugin waits, where it could go on as
  if nothing was set.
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
