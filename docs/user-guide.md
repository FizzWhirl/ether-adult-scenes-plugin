# User guide

How to set up Adult Scenes, use it, and look things up. The [README](../README.md) is the
short version. How the plugin works underneath is in [Upkeep](upkeep.md).

> **Adults only (18+, or the age of majority where you live).** This plugin catalogues adult content.

**Set up:** [What you need](#what-you-need) · [Moving from 1.0](#moving-from-10) · [Setup](#setup) ·
[The Scene index](#the-scene-index) · [The plugin's pages](#the-plugins-pages)

**Use:** [Connecting StashFlow](#connecting-stashflow) · [Connecting Kodi](#connecting-kodi) ·
[Watching in Vela](#watching-in-vela) · [Watching in a VR player](#watching-in-a-vr-player) ·
[Searching](#searching) · [Filters and sorts](#filters-and-sorts) ·
[Favourites, saved filters and Groups](#favourites-saved-filters-and-groups) ·
[Choosing a version](#choosing-a-version) · [Your own files](#your-own-files)

**Look up:** [Settings](#settings) · [Untouched Scenes leave](#untouched-scenes-leave) · [Rules](#rules) ·
[Status, Local library and Diagnostics](#status-local-library-and-diagnostics) ·
[When something is wrong](#when-something-is-wrong) · [Known limits](#known-limits) ·
[Privacy](#privacy) · [Permissions](#permissions) · [Checking a download](#checking-a-download)

A few words used throughout:

- The **Catalogue** is every Scene the plugin knows, whether or not a file of it has been found.
- Its **Catalogue sources** are StashDB, ThePornDB and JAVStash.
- A **Release** is a torrent or Usenet post that may be a Scene. A **Pack** is a Release holding many Scenes.
- A Scene is **Available** once something ready to play has been found for it.
- The **Owner** runs Ether and installs the plugin. A **Viewer** is each person who watches.

## What you need

- **Ether v0.4.2 or later.** Ether refuses the plugin on an older version.
- **A Catalogue source:** a StashDB API key, a ThePornDB API token, a JAVStash API key, or more than one.
  - **StashDB:** an invite key can be found in [its guide](https://guidelines.stashdb.org/docs/faq_getting-started/stashdb/accessing-stashdb/), which also
    shows how to join and where your API key is. Your account needs only the READ role.
  - **ThePornDB** is open to anyone with a free account.
  - **With StashDB and ThePornDB,** StashDB is the record, and ThePornDB adds only the Scenes StashDB lacks.
  - **JAVStash** has JAV titles, and works alone or beside them. An invite key can be found on
    [its Discord](https://discord.gg/jq2anJbxDb). A title that StashDB or ThePornDB also has is listed once, as JAVStash has it,
    when both give it the same product code and their dates are at most two months apart. You find it by either's names. The other's
    Scene is listed too while it is Available or you have a file of it.
- **Sources in Ether:** an indexer that covers adult releases, and a debrid service or a Usenet provider.
  Without them you can browse Scenes, but only your own files play.
- **An app:** StashFlow, Kodi with its Stash add-on, or Vela. For VR Scenes, DeoVR Classic or HereSphere.
- **Disk space:** up to 1 GB for the plugin's [Scene index](#the-scene-index), and some 30 MB in Ether's
  database for each 1,000 Scenes Ether holds. The last 30 days are a few thousand. SQLite or PostgreSQL will do.
- **A language model in Ether** (optional; **Integrations › Language model**). It works out misspelt search
  words and picks unclear files in Packs. A reasoning model works, but takes a few seconds to answer.

## Moving from 1.0

This version has a new name, Adult Scenes. It was "Adult scene apps (Stash)". Ether takes it as another plugin,
so it does not update 1.0. Remove 1.0 before you install it: while both are on, your apps still reach 1.0.

1. Note your settings. They start again at their defaults, and you are asked for your keys and folders again.
2. In Ether, open **Plugins** and open **Adult scene apps (Stash)**. In its **More actions** menu press **Remove…**.
3. If Ether shows **Undo its changes first**, turn it off. Undoing takes the Catalogue apart a Scene at a
   time, which can take hours. Everything is removed either way.
4. Press **Remove**, install **Adult Scenes** from Ether's Marketplace ([Install](../README.md#install)), and press **Run setup**.

**You lose:**

- the plugin's settings, keys and chosen folders;
- every Viewer's Watch history, Favourites, ratings, saved filters and playlist entries for these Scenes;
- the details you gave Local Scenes, and the list of Ignored files;
- the Scenes library's Rules and its choice of apps;
- the Catalogue, which fills again.

**You keep** your video files, and Ether's own sources, Viewers and other libraries.

## Setup

Set-up takes about fifteen minutes. The [Scene index](#the-scene-index) then fills by itself, and you can browse
and search meanwhile.

When you install the plugin, press **Run setup**. To come back later, open the plugin on Ether's
**Plugins** page. Its **Overview** tab has **Continue setup** (**Plugin setup** once every step is done):
press **Open** beside it. Each step is saved as you go, and you can open the steps in any order.

### 1. Connect a Catalogue source

Paste your StashDB **API key** (from your StashDB account page), your ThePornDB **API token** (from the API
page of your ThePornDB account), your JAVStash **API key** (from your JAVStash account page), or more than one. Press **Check the keys**. The step says what each source answered.
No account yet? An invite key for StashDB can be found in [its guide](https://guidelines.stashdb.org/docs/faq_getting-started/stashdb/accessing-stashdb/),
and one for JAVStash on [its Discord](https://discord.gg/jq2anJbxDb). It only makes the account: the plugin needs the API key you get after.

This step is required: Ether hides the plugin's Scenes until it is done. You can change a key later on
its card on Ether's **Integrations** page. Once a key is saved, the [Scene index](#the-scene-index) begins to fill.

### 2. Choose what to import

Lists and searches find every Scene, whatever you choose for the days here. The days say which Scenes are also brought
into Ether ahead: the newest 30 days of each source, unless you change it. Those show at once, are
[Prepared ahead](upkeep.md#prepared-ahead), and can show [in Vela](#watching-in-vela).

The other choices narrow every source, in lists too: genders, ages, Tags and Studios to leave out, and length. Each
is explained under [Settings](#settings). You can change them later.

### 3. Import the newest Scenes

Press **Start importing**.

- **From StashDB,** the first Scenes show within a minute, and 30 days take some minutes.
- **From JAVStash,** 30 days take some minutes too.
- **From ThePornDB,** 30 days take 4 to 8 hours, because ThePornDB is asked only once every 3 seconds. On a new install with
  StashDB's key too they take a day or more, as the [Scene index](#the-scene-index) fills beside them. They start with the token, before you press.

It carries on when you close the drawer, so go on with the next steps. The same press [fills the Scene index](#the-scene-index) at full speed. After the import, the plugin syncs
every hour.

### 4. Set up sources

Press **Open Sources**. Add an **indexer** that covers adult releases, and a **debrid service** or a **Usenet
provider**. Come back to the step and press **Check the sources**: it finishes once Ether lists an indexer.

Some debrid services, such as Real-Debrid, AllDebrid and Debrid-Link, cannot say what they have cached. See
[Known limits](#known-limits).

**Stremio addons (optional).** Some already know a Scene's torrents, so Play can start sooner. Press **Add an addon**, paste the link to its
manifest (a few are under [Known working Stremio addons](#known-working-stremio-addons)), then press **Check the sources**.

- If the step asks you to press Approve for a site, as on Ether 0.4.2, press **Approve** beside it on this plugin's **Settings** tab, under
  **Approved addresses**. Reload the page if it is not listed there. On that Ether, press **Check the sources** after you paste a link:
  **Continue** does not save it.
- An address on your own network is never listed: type it there.

You can add them later too: see [Adding a Stremio addon](#adding-a-stremio-addon).

### 5. Add your own files (optional)

Pick the folders that hold files of Scenes, press **Save**, then **Save and continue**. The plugin only
reads them. You can do this later too: see [Your own files](#your-own-files).

### 6. Connect an app

Set up the apps you want to watch in, one or several.

**Vela** needs neither Stash nor a sign-in:

1. Choose which Viewers see the Scenes library: everyone who does also finds Scenes in Vela.
2. On Ether's **Libraries** page, open **Scenes**, then its **Settings** tab.
3. Under **Show in apps**, turn on **Vela**, and save. The other apps stay off.

[Watching in Vela](#watching-in-vela) says what you get there, and how to add the plugin's own page.

**StashFlow and Kodi** need Stash on and a sign-in:

1. Press **turn Stash on** in the step, and switch **Stash** on. You do this once, for everyone.
2. Back in the step, choose the person under **Choose a viewer** and press **Create app sign-in**. It shows
   a **Server address** and an **Access token**. The token is shown only once.
3. Put them in the app: see [Connecting StashFlow](#connecting-stashflow) or
   [Connecting Kodi](#connecting-kodi).

If the sign-in says "app unavailable", Stash is still off.

The Server address is the Stash app's published address if you set one (**Apps**, Stash, **Published
addresses**). Otherwise it is the address you opened Ether's console from. So open the console by its network
address, not `localhost`, or a phone cannot reach it. The token works at any of Ether's addresses.

The step finishes when StashFlow or Kodi first connects. With only Vela or a VR player, press **Skip for now**.

### 7. Connect a VR player (optional)

Only for VR Scenes in **DeoVR Classic** or **HereSphere**. Press **Turn Adult VR on** in the step, switch it on, pick a Viewer
under **Browse as**, and save. Then follow [Watching in a VR player](#watching-in-a-vr-player) on the PC or headset.

Without a name and password, anyone on your home network can list and play these Scenes. You can set both here, or later.

### 8. Play a Scene

Open a Scene in your app and press **Play**. The first play of a Scene can take a little longer, while a good
Release is found. Leave the player open: [StashFlow waits for it](#when-a-scene-does-not-start). In Vela, the step finishes once you pause the Scene or it ends.

### Adding another source later

- **StashDB, added to ThePornDB:** save the key. Lists fill with its Scenes by themselves. To import its newest days
  too, open **Plugin setup** and press **Start importing**. ThePornDB Scenes that are surely StashDB's too are then
  [Merged](upkeep.md#merging-a-scene-both-sources-hold).
- **JAVStash, added to either:** save the key. Lists fill with its titles by themselves. To import its newest days too, press **Start importing** in
  **Plugin setup**.
- **ThePornDB, added to StashDB or JAVStash:** save the token. Its Scenes come in by themselves.

## The Scene index

The plugin keeps a small record of every Scene, and lists, searches, filters, sorts and counts are answered from it. It
fills by itself in the background once a key is saved, the newest Scenes first:

| Source | What it holds | How long it takes |
|---|---|---|
| **JAVStash** | Every title | A few hours, up to ten on a slow computer |
| **StashDB** | Every Scene | A few hours, or a day when its answers arrive slowly, once JAVStash's is done |
| **ThePornDB** | Every studio's Scenes, but not [creator sites'](upkeep.md#creator-sites), JAV titles or movies | About four days, once StashDB's is done |

**While it fills, everything works.** Lists show the Scenes Ether has and those read so far, so they and their counts
grow. A search, or a Studio's, Performer's or Tag's page, also asks the source for what is missing, which can take a few
seconds, and what it finds stays.

The **Status** page says how far each source is from the moment its key is saved, and when one waits for its key or its card. After that, what changed on each source is read every hour.

**To fill it faster,** press **Start importing**, or **Sync now** on the **Status** page. JAVStash's and StashDB's Scenes are then read at full speed until they
are all in. This uses more of the computer, and does not pause while someone watches. By itself, the index fills with what the computer has to spare, which on a
Mac is much less. ThePornDB's goes no faster, as it is asked only once every 3 seconds. After Ether restarts, press it again.

**With all three sources** the index is about 900 MB, nearly all the plugin may store as Ether is installed (1 GiB). If it is ever full,
the oldest Scenes are left out and **Status** says so. To make room, open the plugin in Ether, and raise **Saved data** under **Limits**.

## The plugin's pages

The plugin has three pages in Ether. They are in no menu. To open one, either:

- open the plugin on Ether's **Plugins** page, and on its **Overview** tab press the page's name beside
  **Appears in**; or
- press **⌘K** (**Ctrl+K**) anywhere in Ether's console, and type the page's name.

| Page | What it is for |
|---|---|
| **Status** | What the plugin is doing, and anything that needs you. |
| **Local library** | Your own files: scans, Local Scenes and their details. |
| **Diagnostics** | Numbers for tracking down a problem. |

Each page ends with links to the other two. What they show is under
[Status, Local library and Diagnostics](#status-local-library-and-diagnostics).

## Connecting StashFlow

[StashFlow](https://github.com/Alchemist-Aloha/StashFlow) runs on Android, iOS and desktop. Each Viewer needs
their own sign-in. Set-up makes the first. For anyone else, open **Connect apps** in Ether, choose **Stash**
and create one for that person. The same page lists the sign-ins, and can remove them.

In StashFlow, add a server:

1. **Stash URL:** the Server address, such as `http://your-ether:32720/stash`.
2. **Authentication Method:** **Bearer Token** (in 1.48, under **Show more**).
3. **Token:** the Access token.

**Behind a reverse proxy,** forward `/stash` to Ether unchanged. Lists, pictures and Play all stay under it,
so the rest of Ether can stay behind a sign-in.

Watch history, resume points, ratings, Favourites and saved filters belong to the Viewer whose token is used.
Plays and ratings are shared with Ether's other apps, both ways. Resume points and O-counts are not.

**Next and Previous** start almost at once in StashFlow 1.48 and later, when that Scene is Available: the app opens
it while the one before it plays. A Scene that is not Available is looked for only when you get to it. The feed is
different: StashFlow opens the next Scene there whether it is Available or not, so scrolling it searches your indexers.

### When a Scene does not start

StashFlow gives up on a video that has not started within 5 seconds, and has no setting for it. The first Play of a Scene
can take longer, while the plugin looks for a good Release. So the plugin keeps StashFlow waiting until a Release is found and
opened. That takes 5 to 20 seconds for most Scenes, and up to a minute where the plugin has to look inside Packs. Leave the
player open.

When there is nothing to play, StashFlow shows a video that says so: nothing was found, or your indexers could not be
searched. The Scene's page then says so above its description, with when Play searches again: an hour after nothing was
found, two minutes after a search failed. The line goes away once a Release is found. If StashFlow shows an error instead, a
Release was found but did not open in time, or Ether was too busy to answer, as just after it starts: play the Scene again.

While StashFlow waits, a torrent your debrid service has cached is added to your account, as it would be when it plays.

While someone uses StashFlow, Kodi, a VR player or this plugin in Vela, Background work slows to about a tenth of its usual
pace, and it stops for up to 3 minutes while a Scene is looked for. It is back at its own speed about 30 seconds after the app's
last request.

A Scene that is Available is found already, so it seldom takes that long. **Prepare new Scenes ahead**, in the plugin's
settings, makes more of them ready.

## Connecting Kodi

[Kodi's Stash add-on](https://github.com/gitgiggety/plugin.video.stash) uses the same kind of sign-in, but the
token goes in the address:

1. Create a sign-in for the Viewer, as above.
2. In the settings of Kodi's Stash add-on, set the server address to
   `http://kodi:<token>@your-ether:32720/stash`. That is the Server address with `kodi:<token>@` after
   `http://`.
3. Leave its **API key** empty.

Scenes list up to 1,000 on a page. Saved filters show as filters. Performer, Studio and Tag screens open their
Scenes. A resume point saved in StashFlow is offered, and the O-count is kept.

What differs from StashFlow:

- Kodi keeps its own resume points and play counts, and does not send them back.
- The Performers, Studios and Tags screens show only the first 200 of the list by name. A saved filter, or
  StashFlow, reaches the others.
- Kodi's search does not read names and ages as [StashFlow's does](#searching).
- There are no markers and no Tag images. A Local Scene with an image beside its video shows a card with its
  title. In a very long list the last pictures can be blank.
- There is no menu of versions. The version you picked in StashFlow plays in Kodi too. The lower-resolution option does nothing.

In Kodi 21.3, a list of 1,000 Scenes opened in about 9 seconds, and Play started in 6 to 13.

## Watching in Vela

Vela is Ether's own app. It shows the Scenes from Ether's library. This is off as installed, because Vela is
often shared with people the Scenes are not for.

Choose first which Viewers see the Scenes library: everyone who does also finds Scenes in Vela's search and
on its Home. Then, in Ether:

1. On the **Libraries** page, open **Scenes**, then its **Settings** tab.
2. Under **Show in apps**, turn on **Vela**, and save. The other apps stay off.

You get **Recommended**, **Library**, **Studios**, **Performers**, **Tags** and **History**, which has what you watched in StashFlow and
Ether's own apps, the last first. **Recommended** has rows of the Scenes you can continue, the Available ones as **Ready to play**, your own files, the newest and those
added last. Search finds a title, Studio,
Performer or Tag, also in Scenes Ether does not hold yet (see below). You can filter by Studio, Performer, Tag, year, Scene type, looks, Ages in the Scene,
Available and your own files. Rules apply as they do in StashFlow. A Scene's page names its Studio, and
whether it is a JAV title or a movie, in Vela 0.3.0 and later.

**Scenes Ether does not hold yet** come in two ways, from the plugin's [Scene index](#the-scene-index):

- **A search** brings the newest 40 Scenes it finds. The words are read as in StashFlow, so a Performer and a year work,
  and so does [a pasted link or id](#searching). What Ether holds shows at once, and the rest within a few
  seconds. If a slow source brings them later, search again.
- **A Studio's or Performer's page** fills with their newest 200 Scenes when you open it, the first 20 at once. Ether looks
  for more once a day at most. The **Studios** and **Performers** tabs list only those with a Scene in Ether, so search for any other first.

They keep to What to import, and [leave again](#untouched-scenes-leave) as others do. A source brings
nothing while it has no key or its card is off.

What StashFlow does and Vela does not:

- **The Library tab, filters and Tags show only the Scenes Ether holds:** the newest days, and what a search, a page or
  another app has brought. [The Scenes page](#the-scenes-page) shows the rest.
- **A search in Vela goes by the index alone.** Until it has filled, and for creators' own Scenes on ThePornDB, StashFlow finds
  more. Vela also puts the results in its own order, by title.
- **It has no saved filters or O-count,** and Groups only as rows of [the Scenes page](#the-scenes-page).
- **A star, rating or playlist made only in Vela keeps a Scene from Ether 0.4.3 on.** With an older Ether, one from before the
  days to import can leave, and lose them. A Scene you play is kept. See [Untouched Scenes leave](#untouched-scenes-leave).

Known limits in Ether's own code:

- A Scene that cannot play does not say why.
- For a Viewer with limits of their own in Ether, the numbers beside filters can be too low, and a rare one can
  be missing.

### The Scenes page

A page in Vela to browse every Scene, also those Ether does not hold. It is a second switch, off as installed: the library's switch
decides whether Vela may show the Scenes at all, and this one which page **Scenes** opens. With this one alone the page is empty. It shows a VR Scene
only when Ether holds it, unless you turn off **Hide VR Scenes from non-VR players**.

1. Show the library in Vela first, as above.
2. In Ether, open the plugin on the **Plugins** page. On its **Overview** tab, under **Placements**, turn on **Vela › Scenes**.

**Scenes** in Vela then opens this page, in place of Ether's own page for the library. Ether's page has filters and collections that this one has
not: turn the switch off to have it back. Links on a Scene's page still open Ether's. An older Vela app keeps Ether's page.

The tabs at the top are:

- **Home:** rows of the Scenes you watched last in StashFlow or Ether's own apps, the latest Scenes, the trending ones, the newest of [your favourites](#favourites-saved-filters-and-groups), those ready to play, and your own files, with and without a match. A row
  shows only when it has Scenes for you. Choose its name to see them all, except for **Recently watched**, which has your last 20. Words typed in the search find Scenes.
- **Scenes:** every Scene, by newest, trending, title or longest. **Available** under the orders leaves only those with something ready to play. It is there for
  a search, and for the Scenes of a Performer, Studio or Tag, too.
- **Performers**, **Studios** and **Tags:** those with most Scenes first, or by name, or your favourites first. Choose one for their Scenes.

Good to know:

- **Vela shows the page's name to every Viewer** whose content rating limit allows XXX, also to one who may not see the
  Scenes library. To keep the name from someone, set a limit for them in Ether.
- **A page can take a few seconds** when it has Scenes Ether does not hold yet. Ether then holds them, and those nobody touches
  [leave Ether again](#untouched-scenes-leave). They stay on this page. A row of Home that is not full fills by itself.
- **Performers and Studios only JAVStash knows have no picture here,** though StashFlow shows one: Ether cannot fetch JAVStash's pictures of them for Vela. Some Studios' logos do not show
  either, and their names stand in for them.
- **"There are no Scenes here for you"** has three causes: the library is not shown in Vela (step 1), the Viewer may not see it, or their Rules hide
  every Scene Ether holds.
- **Rules hide Scenes, not names.** A Performer, Studio or Tag is listed even when a Rule hides all their Scenes, as in StashFlow and Kodi. Choosing one then shows no Scenes.
- **Scenes a Viewer's Rules hide are not shown.** The numbers can still count them, as in StashFlow. When they
  hide the first 100 Scenes the list fetches, it goes on with those Ether holds.
- **"This page could not be loaded"** means that no answer came in time. Press **Try again**, or choose another tab.
- **"Try again" at the end of a list** means that a source did not answer for some Scenes. JAVStash allows few requests a
  minute, so wait a minute first.

### Other Ether apps

Jellyfin, Emby, Plex or DLNA can show the Scenes too, turned on in the same place. This is **not tested or
supported**. Check what each app lets in: one with no sign-in, such as DLNA, shows the Scenes to anyone on
your network. The point above about stars, ratings and playlists applies there too.

## Watching in a VR player

DeoVR Classic and HereSphere can show and play your VR Scenes, on a PC or a headset at home. This is new, and off as
installed. **It has not been tried with the real apps yet,** only with a stand-in that behaves as DeoVR is known to.

**There is no sign-in unless you set one.** Without it, anyone on your home network can list and play what the Viewer you pick may see.
[A name and password](#a-name-and-password) close that. To limit what is shown, make a Viewer for the headset and give it [Rules](#rules). If Ether can be reached from outside your home, read
[Who can reach it](#who-can-reach-it) first.

1. In Ether, open **Apps**, then **Adult VR for DeoVR and HereSphere**, and switch it on. Set-up has a step for this too.
2. Under **Browse as**, pick the Viewer, and save. The page also says to sign in with a viewer account: pass over that.
3. On the PC or headset, install **DeoVR Classic**, from Steam for a PC. DeoVR's new app has no library of this kind.
4. In DeoVR, open its browser and type Ether's home address, such as `http://192.168.1.20:32720`. Make sure that it starts with
   `http`, as DeoVR puts `https` there. If no library opens, type it with `/deovr` after it.
5. Pick a Scene.

**In HereSphere,** type the same address with `/deovr` after it. The address says DeoVR for both, as that is the path both apps ask for.

**On a PC,** install Microsoft's **HEVC Video Extensions**, as many VR Scenes need them. If 8K stutters, turn off **Direct Show** in
DeoVR's settings. If the picture is black, pick another file from the quality menu.

**Other players cannot use it.** SKYBOX, Moon, 4XVR, Pigasus and Whirligig have no library of this kind. PLAY'A has one of its
own, which the plugin does not have.

### What you see

StashFlow and Kodi leave VR Scenes out. To see them there too, turn off **Hide VR Scenes from non-VR players** in the plugin's
settings, under **What to import**.

You get up to 25 lists of VR Scenes: those with a VR Tag, such as Virtual Reality, 180° or JAVStash's VR専用, and Local Scenes whose file's name says so (below).
A list with nothing in it is left out:

- **Ready to play:** Available, or you have a file of it.
- **Continue watching** and **Not watched yet**, by what the Viewer watched in StashFlow or Kodi.
- **Recent**, **Trending** and **Random**, which is new each day.
- **Your Favourites:** the newest with a starred Performer or Studio. **Top rated by you:** the best rated first.
- **Each filter the Viewer saved in StashFlow,** under its name.
- **The ten Studios** with most VR Scenes, as far as there is room.

**To search, save a filter in StashFlow** as the same Viewer: it is a list the next time the player opens the library. One
that cannot be read is left out. Lists have the Scenes Ether holds, 250 in all at most. The first time, there may be few or none: the plugin
fetches more in the background, so look again in a few minutes. It does so at once and then every hour, until 7 days after a VR player last asked. With
**Prepare new Scenes ahead** on, it also prepares the first five of Recent, Your Favourites and Trending. Rules apply as they do in StashFlow.

- **A Scene's files are in the quality menu,** five at most, such as `MP4 HEVC 3840p 9.1 GB`. The first is one your PC most likely plays: MP4 comes before MKV,
  and AV1 last. If the picture is black or stutters, pick another.
- **(not Available yet)** after a title means that nothing is ready for it. Press it, and the plugin searches as it does for a Play in StashFlow.
  If the player shows an error, the search is still going on: press it again after half a minute or so.
- **(nothing found)** means that a search in the last hour found nothing that plays. Pressing it does not search again until that hour is over.
- **If any other Scene does not start, press it again.** The next file is tried.
- **How the picture is wrapped round you (its Projection)** is told to the player when the file's name or shape says it. Most are 180° side by side. Any other
  is in the title: `[360 TB]` is 360° with one eye's picture on top of the other's, `SBS` side by side, `mono` one picture for both eyes, and
  `[MKX200]` or `[FISHEYE190]` the lens it was filmed with.
- **If the picture is doubled, bent or stretched,** pick the Projection in the player's own menu. For a file of your own, put it in the file's name, as in
  `Lake_180_SBS.mp4`, `Lake_360_TB.mp4` or `Lake_MKX200.mp4`. That also makes a Local Scene a VR Scene without a VR Tag.
- **A Local Scene shows its title without a picture,** as DeoVR shows no picture from a plain `http` address.
- **Some Scenes have a preview,** a short clip the player can show in its list: the trailer ThePornDB names. The player loads it from the
  Studio's own server, which so sees your address.
- **"Type this server's name, not its 172 address"** as the only list means just that: Ether does not pass on an address
  from 172.16 to 172.31. Type the computer's name instead, such as `http://my-server:32720`. A proxy that does not pass on
  the address you typed causes it too.
- **If it does not work,** open the plugin's [Diagnostics](upkeep.md#diagnostics) page: once a VR player has reached the plugin, it lists
  what was asked for and what was answered. No **VR players** section there means that no request came through.

What StashFlow does and a VR player does not:

- **No resume, and no plays counted.** The player tells Ether nothing, so a Scene watched there is not in Watch history.
- **No ratings or Favourites,** but those you give in StashFlow make the lists.
- **No search** other than saved filters, and no more than the 250 Scenes listed.

### A name and password

In the plugin's settings, under **VR players**, set a **Name** and a **Password**. DeoVR then shows its own sign-in form: type them there. Use letters
and digits that are easy to type in a headset, and a password you use nowhere else.

- **It is one sign-in for everyone.** All who have it see what the one Viewer sees.
- **It needs both.** Ether does not save one without the other, and says which is missing. Clear both for no sign-in.
- **A Scene goes on without it:** paused at night, it still plays the next day. After two days at most, open the Scene again.
- **To shut everyone out, change the password.** Every player must sign in again, and a Scene being watched stops at its next request, at the latest when it ends.
- **After ten wrong passwords** the plugin takes one more each five seconds or so, from anyone. If the player says "Too many wrong passwords", wait a minute and
  try again. What is playing goes on.
- **It does not make it safe to open to the internet.** Over a plain `http` address, someone on your network with the right tools can read the password on
  its way. VR players still work at home only, and [Who can reach it](#who-can-reach-it) still matters.
- **HereSphere:** whether it can sign in at this address is not known. If it cannot, it shows only "Sign in to see VR Scenes".

### Who can reach it

Ether lets in whoever it takes to be at home, by the address a request comes from. Where something in between hides that
address, it can take the whole internet for home:

| Your Ether | Someone outside |
|---|---|
| On the computer itself, or in Docker on a Linux server | Refused; by IPv6, Docker may let them in |
| In Docker Desktop (Mac or Windows) or rootless Docker, with its port forwarded in your router | **Let in** |
| Behind a proxy Ether trusts | Refused |
| Behind a proxy Ether does not trust | Refused, and so are you at home through that proxy |
| Behind a proxy that does not name who asks, as nginx does not unless told to | **Let in** |
| Behind a proxy Ether trusts, itself in Docker Desktop or rootless Docker | **Let in** |
| Your own devices by Tailscale | Let in, as at home |

**If Ether can be reached from outside, close the path `/deovr` in your proxy,** and at home type the home address, not the public
name. Ether offers to trust a proxy it has seen under **Apps**, **Overview**, **Away from home**.

**Then check it.** On a phone with Wi-Fi and any VPN off, open your public address with `/deovr` after it. It must say *unauthorized*, ask for a name and
password, or not open at all. If you see text that starts with `{"authorized"`, it is open to the internet. With `"1"` after it, anyone can list and play these Scenes; with
`"0"`, only the [name and password](#a-name-and-password) keep them out. Either way,
switch Adult VR off in Apps until the path is closed, or your router no longer forwards Ether's port.

## Searching

This is StashFlow's search of Scenes. Type names, not only title words: `jane doe outdoor` lists Jane Doe's
Scenes tagged Outdoor.

| Type | And you get |
|---|---|
| A Performer's name | Their Scenes. Name several for Scenes with all of them. |
| A Tag, or another name StashDB has for it | Scenes with that Tag. Name several for Scenes with all of them. |
| A Studio | Its Scenes. A parent Studio brings its sub-studios' Scenes. |
| `redhead`, `blonde`, `japanese`, `latina` | Scenes with a Featured Performer of that hair, ethnicity or nationality. |
| `debut` | Scenes from a Performer's first year. |
| `under 30`, `over 40`, `25 to 30`, `25+`, `in her 20s` | Scenes by [age](#ages). |
| `2019` | Scenes released that year. |
| `trending` | What is trending on StashDB and JAVStash, and popular on ThePornDB, as the Group below has it. |
| A full title | That Scene first. |
| A Scene's link on StashDB, ThePornDB or JAVStash, its id, or a file's OSHASH or PHASH | That one Scene, whether Ether holds it or not. |
| A product code, with or without its hyphen | The JAVStash title with that code. |
| Any part of a Japanese title or name | The Scenes that have it. |
| Anything else | A text search of titles, and of Studio, Performer and Tag names. JAVStash's Performers are found by their other names too. |

You can mix them. `recent`, `new` and `latest` mean the normal newest-first order. Once a name is recognised,
words such as `and`, `with` and `scenes` are ignored.

- When a search can be read in more than one way, the longest name wins. A name of several words is a
  Performer before a Studio before a Tag. A single word is a look first, then a Tag. It is a Performer only
  when it is their full name.
- A name no Scene here has is treated as a plain word. A search that finds nothing as read is answered as
  typed. When words read as Tags or looks run out of Scenes (`garden hose`: the Tag Garden), the Scenes with
  the words as typed follow them, and the count grows. A single word that is a Tag lists that Tag alone.
  StashFlow does not show how a search was read.
- A pasted link, id or hash finds the Scene in Kodi too. A hash is not asked of JAVStash. What to import and Rules still apply: a Scene they leave
  out is not found.
- A new phrase asks StashDB once, which takes about a second. The answer is remembered for a day.
- With a language model in Ether, words that were not understood can be [learned](upkeep.md#learned-words).

### Ages

An age is always the **Age in the Scene**: how old a Performer was on the Scene's date, never their age today.
A Scene's page in StashFlow shows it beside each Performer's name.

**With no gender named,** the age is that of the Scene's **Featured Performers**: those whose gender the
Performers screens list. Every one of them must be in range, and none of unknown age. So Scenes whose Featured
Performers have no birth date (about a quarter of StashDB's) are not found. `all` or `both` in front asks the
same thing. `teen` means 18 and 19.

**With a gender directly beside the age,** it is that gender's:

- `women under 30`: there is a woman, and every woman whose age is known is under 30.
- `no men over 50`: no man in the Scene is known to be over 50. Scenes with no men are listed.
- `no men`: no man is credited at all.
- `women under 30 no men over 50`: both apply.

A bare number (`women 28`) names nobody's age. If a gender word stands with neither an age nor `no`, `without`
or `not`, the whole search is read without gender words. The words are woman, girl, female and lady; man, guy
and male; trans woman and trans man; intersex and non-binary; and their plurals. The rarer rules are in
[the ages spec](rules-ages/spec.md), under "Search".

## Filters and sorts

StashFlow's filters work when the Catalogue can answer them. One it cannot answer is refused with a message
that names it, and is never silently ignored.

A list covers every Scene of the [Scene index](#the-scene-index) that What to import keeps, whether or not Ether has it
yet.

- **The count is of the whole list,** and stays the same while you scroll. What arrives meanwhile shows when you
  open the list again. A Rule can hide Scenes that are still counted.
- **A page fetches the Scenes it shows** from their source, so it is slower the first time. While you scroll,
  Background work fetches the next page ahead.
- **A source is also asked for what the index lacks:** any Scene while it fills, and ThePornDB's creator sites' Scenes
  after that. A full page does not wait for it: what it finds shows when you open the list again. A page that is not
  full waits.
- **When you remove a source's key,** lists keep only the Scenes of it that Ether has. Save it again for the rest.
- **When a source is slow or down,** a list shows the Scenes Ether has. Scrolling on, StashFlow may say that the
  page was not found yet: scroll again later. The Scenes left out come first once it answers. A list none of whose
  Scenes Ether has says so at once: press **Retry** later.
- **When Rules hide most Scenes from a Viewer,** a page can take several asks: see [Rules](#rules).
- **Changing What to import** shows at once, and so does turning ThePornDB's JAV titles or movies off. A Scene you played or
  rated, or have a file of, stays listed.

### Filtering Scenes

- **These work:** Performers, Studios and Tags (any of, all of, none of, has none); dates; length; number of
  Performers or Tags; your own rating, plays, O-count and resume point; Favourite Performers; StashDB ID and
  how many it has; and Missing date, production date, Studio, Performers, Tags or StashDB ID.
- **These are refused:** resolution, codecs, path and other file filters; Performer tags; and Missing cover,
  details, studio code, director or URL.
- **Organized** means Available.
- **The Tag Unavailable** has the Scenes whose last search found nothing that plays. It is near the top of the Tag filter: choose it to list them, or
  to leave them out. It goes away once a Release is found. A Scene never searched for does not have it, and one last
  searched for before you updated gets it when you open its page.
- **Performer age** asks about Featured Performers, as [a search does](#ages). Every one must be in range,
  from 18 to 120. "Is set" lists Scenes where one's age is known, and "is empty" those where none is.
- **A Performer filter on Scenes** can use age, hair or eye colour, ethnicity, country or breast type. An
  unknown age does not keep a Scene out here. Each choice is matched on its own: "blonde, brown eyes" also
  finds a blonde with blue eyes beside a brunette with brown eyes.

### Scenes by type

The plugin gives Scenes a Tag for their type, so you can keep JAV, movies and VR together or out of the way. A Scene can have more
than one, and most have none.

| Tag | Has |
| --- | --- |
| **Type: JAV** | JAVStash's Scenes, ThePornDB's JAV titles and Scenes StashDB tags JAV |
| **Type: Movie** | ThePornDB's movies |
| **Type: VR** | Scenes whose Tags say VR. StashFlow and Kodi have it once **Hide VR Scenes from non-VR players** is off |

- **In StashFlow,** open the filter and choose **Tags**: those that have Scenes are at the top, with **Unavailable**. Include one, or exclude it to
  leave that type out. Save the filter to have it at hand.
- **In Kodi,** they are first in the list of Tags, and a filter you saved in StashFlow is listed too.
- **In Vela,** they are first under **Tags** on the **Scenes** page.
- **In a Rule,** choose **Tags** and the type: see [Rules](#rules).

**A library of its own for each type.** In Ether, make a collection of Scenes with the
rule **Genre** is **Type: JAV**, then a library from that collection, and choose its apps as for any library. Know its limits:

- It is a workaround, not yet tested in Vela, Plex, Jellyfin or Emby. Its Scenes stay in the **Scenes** library too.
- It holds the Scenes Ether has already, not the whole Catalogue, and at most 5,000 of them. Movies and VR fit well. A large
  type takes Ether a minute or more to gather, and a very large one may never finish.
- It keeps to the Rules of the **Scenes** library. Hide JAV there and the JAV library is empty too.
- StashFlow, Kodi and VR players show the **Scenes** library only: use the Tags there.

After you update, Scenes Ether has get their type in the background within a few hours. To have it at once, press **Run now** on **Type Tags** on the Status page.

### Sorting Scenes

- **Performer count** and **Tag count** sort both ways. A Scene with no Tags counts as 0.
- **Performer age** goes by the youngest Featured Performer, or by the oldest when reversed. Scenes with no
  known age come last.
- **Random** holds every Scene of the list once. Scenes that arrive while you scroll come at the end.
- **File size, bitrate, frame rate, resolution, path** and the like list by release date.

### Performers, Studios and Tags

Each is one list of every Catalogue source you connected, in every app. A Performer, Studio or Tag that two sources have is there once, with the
Scenes of both, and shows StashDB's details, else JAVStash's, else ThePornDB's.

- **Who is one person:** two sources' Performers are one when a source links them, or when a name and the birthday or a web address agree.
  If only the name agrees, both are listed. A link counts at once; Background work finds out the rest, so someone new can be there twice for up to a day.
- **The lists fill with the [Scene index](#the-scene-index):** someone is listed once it has a Scene of theirs, and the total grows while it fills.
  One with no Scene to list is left out.
- **They need no source to answer.** The details and pictures of the rows you look at come from the sources; while one does not answer, its rows
  show their name and what else the plugin knows.
- **A search** finds any part of a name, or another or former name, in Latin or Japanese letters. A single Latin letter lists the names that begin with it. Whole names come first, then names that begin
  with what you typed, each by number of Scenes. ThePornDB's other names of a Performer are found only once somebody opened that Performer.
- **You can sort** by name, number of Scenes, birth date, career start, date added and random. The date changed, first and last Scene and death
  date are what StashDB says, or JAVStash without StashDB: the others come after. Those a sort knows nothing of are last, and a filter leaves them out.
- **You can filter** by name, other names, gender, birth date, age, number of Scenes, ethnicity, country, hair, eyes, breast type, start of the career and Studio.
  Height, the end of a career, tattoos and piercings filter only your Favourites and the Performers you rated, as no source can filter by them. Measurements filter nobody.
- **Favourites only,** or a filter by your rating, lists newest star first, or best rated first, unless you sort. When it takes the source to tell, only the first 500 are read.
- **Your rating** lists those you rated first, then the rest by number of Scenes.
- **The number of Scenes** on a row is what its page lists: every Scene in the index that What
  to import keeps, and those you played, rated or have a file of. A Studio's has its sub-studios'. Scenes a Rule hides
  are still counted.
- **The order by number of Scenes** is counted once a day while someone uses the list, so a row can stand a place or two from where its number
  puts it. After you change What to import, or turn a source on or off, the total can be a little out until Background work has counted again.
- **"This page took too long to find"** means few rows fit among many, or that a source has not
  answered in time. It is not the end of the list: scroll or try again, and it goes on from there.
- **A Tag that has been renamed** still opens from a Scene that carries the old name. If no source has the Tag
  any more, its page lists its Scenes and says that it cannot be starred.
- **Right after an install,** before the index has its first Scenes, the lists are StashDB's own, or ThePornDB's without it. With JAVStash alone they are empty until then.

## Favourites, saved filters and Groups

**Favourites.** Star a Performer or Studio, and their new Scenes are Prepared ahead, and their Packs are read
ahead, except JAVStash's. Their whole history is imported too, over the next minutes or hours. A starred parent Studio does not star its sub-studios.

**Saved filters.** Use StashFlow's own **Save filter**. New Scenes that a saved filter would list are Prepared
ahead. A Viewer keeps up to 200, each with a name of at most 100 characters and at most 8 KB in size, which is
some two hundred picked names. Three are built in: **Available to play**, **Everything** and **Trending**,
named as the Group below is.

**Groups.** StashFlow hides its Groups tab. Turn it on under **Settings › Interface › Customize Tabs**. The
plugin makes the Groups, and they cannot be edited:

| Group | What it holds |
|---|---|
| **Trending on StashDB**, **Trending on JAVStash**, **Popular on ThePornDB**, or **Trending** with more than one | The trending Scenes of StashDB and JAVStash, and the popular ones of ThePornDB (below), of those you have a key for: with more than one, one of each in turn. A source's leave with its key or its card. They show in Vela only when Ether holds them. |
| **Newly prepared** | Up to 200 Available Scenes made ready lately, by a Play or ahead of one. |
| **Your favourites' newest** | The newest 200 Scenes of your Favourites, once you have one. |
| **Unmatched** | Every Local Scene, once a folder is picked. |
| **Matched files** | Every Scene from a Catalogue source that you have a file of, once a folder is picked. |

**Popular on ThePornDB** is the Scenes that most people have a file of, as ThePornDB has no trending list. Each day's
Scenes are counted once, when they are 8 days old, as newer ones have hardly any files yet. The list is of the last two weeks counted, so
its Scenes came out one to three weeks ago. It begins with one day, some hours after a new install, and grows as the days before are counted.

StashFlow's other filters narrow any Group. The first three keep their own order, except under a sort by your
history. "Not in Matched files" is not offered.

## Choosing a version

Once a Scene has been played or prepared, StashFlow (1.43 or later) lists its Releases in the player's stream
menu, for example "2160p · 4.2 GB · Debrid".

- **Direct** picks for you, and tries the next Release if one fails.
- **A Release you pick** plays alone. If it fails, you are told.
- The words say where it comes from: your debrid service (by name), **Usenet**, **pack** (a file inside a Pack)
  or **torrent** (one no debrid service is known to hold, which Ether may download).

A Usenet Release found broken leaves the menu. A torrent that Play only tries, because Ether may not download it, is not
listed.

DeoVR and HereSphere offer up to five versions as qualities, once the Scene has been searched for. Vela, Jellyfin and Emby list
them for about 15 minutes after a Play.

## Your own files

Pick folders in set-up, or later below the plugin's settings, under **Folders this plugin can read**. The
plugin reads those folders and changes nothing in them. A scan starts within 15 minutes, then every hour.

Each video is matched to its Scene, by its contents first and then by its name. A match plays from disk before
any Release. A video no source knows becomes a **Local Scene**: it plays and keeps Watch history like any
other, and is in the **Unmatched** Group. How a file is matched is under
[Matching your files](upkeep.md#matching-your-files).

- **To leave a folder out,** put an empty file named `.ignore` or `.nomedia` in it.
- **To give a Local Scene its details,** use **Edit** on the [Local library page](#local-library).
- **Do not pick the same folders in Ether's own Local folders.** Ether would list the videos in its own apps
  as well.
- **If files go missing,** their Scenes are hidden at first, not removed. A scan that would lose many files
  waits for you to confirm it on the Local library page. So does a folder you un-pick.
- **Numbered parts of one Scene** become a Local Scene each, titled "(Part 2 of 6)".

## Settings

Open the plugin on Ether's **Plugins** page, then its **Settings** tab. It has seven parts. A setting shows
only when it applies, and a source's settings show once its key is saved.

The keys themselves are on each source's card on Ether's **Integrations** page. Turn a card off to stop
importing and syncing that source and keep its Scenes: lists then show those Ether has. It is still asked a little: to Match new
Releases, Favourites' Packs and your own files to its Scenes, to save a Scene again that Ether was too busy to keep, by
**Test**, and, for StashDB, when somebody opens one of its Performers, Studios or Tags. **Delete** removes the key.

### StashDB

| Setting | As installed | What it does |
|---|---|---|
| **StashDB's days to import** | 30 | The newest days, up to 365. 0 imports none: lists still find every Scene, and **Start importing** says so. |

With more days, the older Scenes are imported at the next sync. With fewer, those left out leave like any other
[untouched Scene](#untouched-scenes-leave).

### ThePornDB

| Setting | As installed | What it does |
|---|---|---|
| **ThePornDB's days to import** | 30 | The newest days, up to 365. 0 imports none. |
| **ThePornDB's creator sites** | Only when looked up | Clip creators' own Scenes, which indexers rarely have. **Only when looked up** keeps those that a search, a page, a Favourite or a Release brings. **Off** adds none, and **On** keeps them all. Those Ether already has stay listed until they [leave](#untouched-scenes-leave). |
| **ThePornDB's JAV titles** | Off | Keeps titles from ThePornDB's JAV list as Scenes. Off, lists leave them out. |
| **ThePornDB's movies** | Off | Keeps whole movies, each as one long Scene. Off, lists leave them out. |

More days mean more waiting: a day is 80 to 150 requests, 3 seconds apart, and older days are the fuller ones. See
[What is imported from ThePornDB](upkeep.md#what-is-imported-from-theporndb).

### JAVStash

| Setting | As installed | What it does |
|---|---|---|
| **JAVStash's days to import** | 30 | The newest days, up to 365. 0 imports none: lists still show every title. |
| **JAVStash's language** | English or Latin letters, where known | How JAVStash's titles, Tags and Performers show, in every app and on Ether's own pages. **As JAVStash has it**: mostly in Japanese. |

**JAVStash's language:** JAVStash's titles and Tags are in Japanese. With the English choice, a title that StashDB has too shows StashDB's title and
Tags; one it lacks shows ThePornDB's, if that has it. A title neither has stays in Japanese, and so does one they have by its product code alone. Now and then
the title you see is Japanese in Latin letters, as that is how they wrote it. Lists sorted by title go by the title shown.

Performers show in Latin letters where JAVStash has such a name for them, and their page lists the other names. JAVStash does not say which of a Performer's Latin names is
the present one: the plugin goes by how the Japanese name reads and by the web addresses JAVStash lists for them, so one who has worked under several names may still show under a former one.

A search, and a Tag's page, find a title by either language, whichever you choose. After a change your apps show the other language at once;
Vela and Ether's own pages follow within minutes of the next Background work, which starts within 15. When StashDB or ThePornDB
changes a title, they follow within some hours. A Rule you wrote with a JAVStash Performer's name, a title or a Tag goes by what shows, so write it again after a change.

Its titles are listed once the [Scene index](#the-scene-index) has read them. A label is shown as the Studio, with its maker as the parent.

What you watched or rated as StashDB's Scene of a title that JAVStash's is now listed for stays with StashDB's: your lists of
watched, half-watched and rated Scenes still have it, and "Not watched yet" leaves the title out.

If What to import leaves out JAVStash's Scene of a title, or it is still to come, you see StashDB's or ThePornDB's instead. A Tag or
Studio you leave out leaves out the title, whichever source gives it.

A title's Releases are found [by its product code](upkeep.md#jav-titles), and so are new Releases and your own files named by one.
When there is none, a Play looks in Packs of its Performers, by their names in Latin letters.

A title's cover comes from the shop that sells it (DMM), so Ether contacts that shop's picture server, and so do Kodi and
VR players. Where the plugin knows no shop's picture, it fetches JAVStash's own and keeps it in Ether. It does the same with pictures of
JAVStash's Performers and Studios.

JAVStash asks that every request says who it is from, so the plugin sends it your JAVStash username, and asks it
at most 54 times a minute, pictures included.

### What to import

These apply to every source, in lists and in what is imported.

| Setting | As installed | What it does |
|---|---|---|
| **Women**, **Men**, **Trans women**, **Trans men**, **Intersex people**, **Non-binary people** | Allowed | **Required:** a Scene needs at least one Performer of a Required gender. **Left out:** it has none of that gender. |
| **Youngest age**, **Oldest age** | 0, no limit | Leaves out a Scene with a Performer outside these ages on its date. Only Required genders count, if there are any. Unknown ages are not judged. |
| **Leave out these Tags**, **Leave out these Studios** | None | Type to search. A parent Studio takes its sub-studios with it. |
| **Shortest length (minutes)** | 0, no limit | Leaves out shorter Scenes, when the length is known. |
| **List Scenes before their release date** | Off | Off, a Scene dated in the future is listed once its date comes. One you have a file of is always listed. |
| **Hide VR Scenes from non-VR players** | On | StashFlow's and Kodi's lists, searches and Scene counts leave VR Scenes out, also those you played or have a file of. DeoVR and HereSphere still list them. One an app has a link to, such as in its own history, still opens. Vela goes on showing those Ether holds: to hide them there, give the Viewer a [Rule](#rules) on their Tags, and pick another Viewer for the headset. |
| **Performers screens list** | Automatic | Who the Performers screens list. Automatic is the Required genders, or everyone. It also decides who is a Featured Performer. |
| **Keep untouched Scenes for (days)** | 30 | From 1 to 365. See [Untouched Scenes leave](#untouched-scenes-leave). |

**Some Performers have no ThePornDB profile of their own,** only a name and a gender given with the Scene. They count
by that gender. Their age stays unknown, so an app's age filter leaves their Scenes out.

**A Scene with a Performer recorded as under 18 on its date is always left out,** and no setting changes that.
Where only a year or a month is known, the Scene is left out when that Performer may have been.
A title that several sources have is left out if any of them says so.
A file of yours that is named by the product code of such a JAVStash title is not listed as a Local Scene either.
The same goes for a Scene with a Tag named exactly Loli, Shota, ロリ or ショタ. Other Tags, titles and names that only hold such a word leave nothing out.

Changing these shows in lists at once. What that does to the Scenes Ether holds is under
[Changing what to import](upkeep.md#changing-what-to-import).

### Playing Scenes

| Setting | As installed | What it does |
|---|---|---|
| **Stremio addons** | None | The manifest links of up to five Stremio addons to ask for Scenes' torrents. See [Adding a Stremio addon](#adding-a-stremio-addon). |
| **Leave out these indexers** | None | This plugin's searches skip them. Ether's own searches still use them. |
| **Away from home, play first** | Up to 1080p | Outside your home network, tries Releases up to this resolution first. |
| **Prepare new Scenes ahead** | On | Looks for new Scenes' Releases before anyone plays them, for at most 40 Scenes a day. See [Prepared ahead](upkeep.md#prepared-ahead). |
| **Read Favourites' Packs ahead of Play** | On | Finds your Favourites' Packs, except JAVStash's, and reads their file lists. See [Favourites' Packs](upkeep.md#favourites-packs). |
| **Usenet Packs read a day** | 40 | Each downloads an NZB, which counts against your indexer's daily limit. 0 reads torrent Packs only. |

#### Adding a Stremio addon

Some Stremio addons already know a Scene's torrents, so Play can start sooner. The plugin comes with none, and works without.
Set-up asks for them too, under **Set up sources**.

1. Under **Stremio addons**, paste the link to the addon's manifest: the one Stremio installs it from, ending in `/manifest.json`. **Add
   an addon** gives another its own box.
2. Save. If the addon's site is then listed further down the same tab, under **Approved addresses**, press **Approve** beside it, as
   Ether 0.4.2 needs. An addon is asked nothing before its site is approved. A link to your own network is never listed: type it there.
3. Press **Test**. It says when an addon does not answer, or has nothing the plugin can read.

A new link is checked as you save it: if no addon is there, or the addon has nothing the plugin can read, its box says so and nothing is
saved. Ether lets the plugin reach a new site only after the save, so a wrong link there shows within a few minutes instead, as the plugin
needing attention and on the **Status** page.

Only an addon that lists Scenes in a way the plugin knows can be read: [Hint providers](upkeep.md#hint-providers) says which. One for
films or TV has nothing to read, and is refused or named the same way.

Use a link without your debrid API key in it. Some addons put it there when you set them up for Stremio: the addon may then give
links this plugin cannot read, and the key would show in these settings. The debrid service set up in Ether plays the torrents. To
stop asking an addon, remove its link.

#### Known working Stremio addons

These three were tried with the plugin on 30 December 2026.

| Addon | Manifest link | What the plugin reads |
|---|---|---|
| TPB 4K Porn | `https://tpb-adult-addon.click/manifest.json` | A StashDB Scene's torrents when you press Play, new releases, and Packs. If you enter only one, enter this. |
| Porn Tube | `https://ptube.ers.pw/manifest.json` | New releases, matched by ThePornDB's Scenes. |
| Adult Stremio Addon | `https://asa.00696900.xyz/manifest.json` | New releases. |

Other people run them. They are not part of this plugin, and one may change or stop at any time: **Test** says when it does.
[What an addon is sent](upkeep.md#hint-providers) is listed too.

### Local files

| Setting | As installed | What it does |
|---|---|---|
| **Scan every (minutes)** | 60 | How often your folders are read, at least 15. |
| **Largest loss without asking (%)** | 10 | A scan that would lose more than this share of a folder's files waits for you. So does one that would lose a whole subfolder of 3 or more. |
| **Keep Missing files (days)** | 7 | Days of healthy scans before a Missing file is removed. |
| **Edit a Local Scene in StashFlow** | Off | Lets one Viewer change a Local Scene's details in StashFlow. |
| **Viewer who may edit** | None | That Viewer, usually yourself. |

### VR players

| Setting | As installed | What it does |
|---|---|---|
| **Name**, **Password** | Empty: no sign-in | What a VR player asks for before it shows anything. See [A name and password](#a-name-and-password). |

## Untouched Scenes leave

Ether holds a Scene from before the days to import only while someone wants it. Once a day, the plugin removes those that
nobody touched, and that nobody looked up or opened, in Vela too, for the days in **Keep untouched Scenes for (days)**. A Scene a
new Release brought is counted from that day. An imported recent Scene is counted from its date. A removed Scene is still
in StashFlow's and Kodi's lists, and comes back when you open it or soon after a list shows it, or when a search in Vela finds it.

**These always stay:**

- a Scene played in any app;
- a Scene rated, starred or put in a playlist in StashFlow or Kodi;
- a Scene with a Local file, or with a file in a Favourite's Pack;
- a Scene of a Favourite Studio (its sub-studios too) or Performer;
- a Local Scene.

> **Stars, ratings and playlists made only in Ether's own apps keep a Scene from Ether 0.4.3 on.** This means Vela, Plex,
> Jellyfin and the like. With an older Ether such a Scene can be removed, and they are lost for good. It matters only if you
> show the Scenes library in those apps. For a Viewer who also uses StashFlow or Kodi, they are read when that
> app is used.

## Rules

A Rule is a show or hide condition on a library in Ether, for everyone or for one Viewer. Write Rules in
Ether's Rules editor, on the **Scenes** library. They apply in StashFlow and Kodi too.

**A Rule hides Scenes and nothing else.** That Viewer still sees every Performer, Studio and Tag, with a count
of all its Scenes, even if every one of them is hidden.

**A new Rule starts with the first Scene Ether has that it hides.** Ether does not tell the plugin of a Rule, so until then
StashFlow and Kodi can show the title and picture of a Scene the Rule is meant to hide. It does not open.

**A Rule that hides most Scenes makes lists slow** the first time. Ether alone knows the Rules, so the plugin has to fetch
a Scene before it can tell whether it shows: about 300 in one go. When those do not fill the page, StashFlow says
**This page took too long to find**. Press **Retry**, or scroll on, and it goes on from there. With 1 Scene in 10 shown
a page takes about 2 goes, with 1 in 50 about 7, and fewer while Background work fetches ahead. The hidden Scenes leave Ether
again within some days. Kodi shows what was found; open the list again for more.

**After 1,000 fetched in a row that a Rule hides,** the list goes on with the Scenes Ether already has. So a Viewer who
sees only Available Scenes gets all of those soon, but one whose Rule shows a Scene in several thousand can miss some that
Ether does not have yet. To see all of one Studio, open its page rather than hiding every other by a Rule. What to import
has no such limit, as lists are asked for it.

**Conditions you can use,** beside Ether's own year, rating and release date:

- **Studio**, **Network** (a parent Studio, with its sub-studios), **Performers**, **Tags**, **Performer
  gender**, **Number of performers**, **Number of tags**, **Production date** and **Scene type** (JAV or Movie,
  for ThePornDB's Scenes; all others, JAVStash's too, have none: use the [type Tags](#scenes-by-type) for those).
- **Youngest woman's age** and **Oldest woman's age**, and the same pair for men, trans women, trans men,
  intersex and non-binary Performers. They count every Performer of that gender whose age is known.
- **Genders with an unknown age**: each gender with a Performer whose age is not known.
- **Length (minutes)**, rounded down.
- **Ages in the Scene**, **Hair colour**, **Eye colour**, **Ethnicity**, **Performer country**, **Breasts** and
  **Debut**, for the Featured Performers only.
- **Available**, **Has a Local file**, **It is a Local Scene** and **Has Guessed details**.
- **Unavailable**: the last search of the Scene found nothing that plays.

### Three Rules, worked

Write a limit as a **hide** Rule.

1. **No man over 50, no woman over 30.** Two Rules: hide when **Oldest man's age** is greater than 50, and hide
   when **Oldest woman's age** is greater than 30.
2. **No man of unknown age either.** Hide when **Genders with an unknown age** has any of Male.
3. **Nothing under 5 minutes.** Hide when **Length (minutes)** is less than 5.

**Why hide, and not "show only"?** A condition matches only a Scene that has a value for it. "Show only when
Oldest man's age is less than 51" would hide every Scene without a man. In the same way, a Scene of unknown
length is left alone by the third Rule.

## Status, Local library and Diagnostics

How to open them is under [The plugin's pages](#the-plugins-pages).

### Status

Until set-up is finished, it leads with a checklist of six steps (the optional Add your own files and Connect a VR player are not in it). Then it shows:

- **One line,** such as "Working: 4,321 of 12,345 Scenes Available, synced 12 minutes ago."
- **Needs attention,** only when something needs you, with a link to where you put it right.
- **Catalogue:** Scenes in Ether and how many each source has, each source's sync, how far the [Scene index](#the-scene-index) is, and what has left and is due to leave. **Sync now** asks for a sync.
- **Playing:** Scenes Available, how many wait to be prepared ahead or tried again, how many were today, and the daily limit.
- **Background work:** each kind of work, what it does and when it last ran. **Run now** runs it next. See
  [Background work](upkeep.md#background-work).

### Local library

- **Scans,** with **Scan now**.
- **Local Scenes,** those with Guessed details first. A Guessed detail was filled in from the file's name,
  folder or length. **Edit** opens a Scene's details.
- **Files matched to Catalogue Scenes,** and whether each was matched by its fingerprint or its name.
- **Remove or restore a file.** A file you remove is Ignored: scans skip it until you restore it. The file
  itself is not touched.
- **When there are any:** held-back scans, Missing files, unreadable videos, Ignored files, and Folds, which are
  Local Scenes that a source came to know and that became part of its Scene.

An **unreadable video** is damaged, or in a format Ether does not know. Try it in another player, then replace
it or convert it to MP4 or MKV.

**Editing from StashFlow.** Turn on **Edit a Local Scene in StashFlow** and choose the **Viewer who may edit**.
That Viewer can then save a Local Scene's title, date, details, Studio, Performers and Tags. The last three are
picked from the Catalogue. StashFlow cannot empty a title, date, details or Studio. A title has at most 200
characters, and details at most 5,000. Nobody can edit a Scene from StashDB, ThePornDB or JAVStash.

**Performer photos** on a Local Scene come from StashDB, so they need its key.

### Diagnostics

You never need this page yourself. It is there to quote from when you ask for help. Each number is explained
under [Diagnostics](upkeep.md#diagnostics).

## When something is wrong

Look at **Needs attention** on the **Status** page first, or press **Test** in the plugin's settings. Test
checks your keys, the Tags and Studios you left out, and the Stremio addons you entered. It names the one problem and its
fix.

| What you see | What to do |
|---|---|
| "App unavailable", or every request answers 404 | Turn **Stash** on in Ether's **Apps**. |
| Every request fails, or the reply is "invalid" | Check that the Stash URL ends in `/stash`, and that the authentication is **Bearer Token**. |
| Scenes browse but nothing plays | Ether needs a working indexer, and a debrid service or Usenet provider. |
| A Scene does not start in StashFlow | Leave the player open: [the first Play can take up to a minute](#when-a-scene-does-not-start). If nothing was found, a short video says so. If an error shows instead, press **Play** again. |
| Play says the indexers could not be searched | Each failed, or Ether paused it. Check them in Ether's **Sources**. A Play two minutes later searches again. |
| StashDB's or JAVStash's newest Scenes are not imported | Press **Start importing** in **Plugin setup**. |
| Lists lack older Scenes | The Scene index is still filling. **Status** says how far it is. |
| A key was rejected | Correct it on Ether's **Integrations** page. JAVStash is asked nothing for a day after that: press **Test connection** on its card if the same key works again. |
| "StashDB's key was removed" | Save it again. Until then ThePornDB adds [very little](upkeep.md#when-stashdbs-key-is-removed). |
| A sync failed | Nothing: it is tried again within the hour. The whole error is on **Diagnostics**. |
| "StashDB's answers arrive slowly" | Nothing: the import goes on, a smaller page at a time, and asks for more again once the connection is quicker. |
| A folder scan is held back | If a disk is not connected, connect it. If you removed the files, press **Mark these files Missing** on the **Local library** page. |
| "The disk Ether keeps its data on is nearly full" | Free some space on that disk. Ether saves nothing more for the plugin with less than about 11 GB free. The Scene index goes on by itself once there is more. |
| Background work "has been due for 2 hours" | Press its **Run now** on the **Status** page. |
| Storage is nearly full | Nothing: the oldest Releases are dropped, and are found again when played. |

For anything else, open an [issue](https://github.com/FizzWhirl/ether-adult-scenes-plugin/issues) with the numbers
from **Diagnostics**. Please leave out titles and names.

## Known limits

- **When StashDB is down,** Scenes still browse and play, and imports wait. Its Performers, Studios and Tags are
  listed without their pictures.
- **Some of JAVStash's pictures come late.** The plugin fetches ahead those of your Favourites, and of the 2,000 Performers and 500 Studios
  with most Scenes: about two hours of Background work once the Scene index is full. JAVStash allows few requests a minute, so of other
  new pictures 45 come in a minute, or some 18 while Background work is asking JAVStash too. Past those a card stays blank until you look again a minute later. On the cards of Scenes, other
  Performers have a picture only once you have opened one of their pages.
- **Some debrid services cannot say what they have cached,** such as Real-Debrid, AllDebrid and Debrid-Link. A Play then
  tries up to five torrents, best seeded first, and plays the one that is there. With Real-Debrid, in StashFlow, Kodi and VR players, each after the first
  takes some 20 seconds, as Ether spaces them, so a Play there may get through only two or three. If none is there, Ether says "No copy is ready to play."
  With such a service alone, a Scene is not marked Available when its torrents are found.
- **Reading a torrent Pack with such a service adds it to your debrid account.** A Play does so for up to three Packs, and only when
  it found nothing else to try for the Scene, or what it found did not play. It can take about a minute. Ether takes a Pack that is not
  there out again, unless you turned that off. One that is there stays in your account, and its list of files is kept,
  so it is not read again. After you connect such a service, it can take up to two hours until Packs are read.
- **Pictures** of StashDB's Scenes load straight from stashdb.org, so the device must reach it. A ThePornDB
  Scene's picture comes through Ether, except in Kodi, and so does a JAVStash title's.
- **Some Studio logos stay blank.** Ether converts StashDB's SVG logos a few at a time, and cannot convert
  about a quarter of them.
- **The Catalogue is read-only.** Scans, scrapers, markers, images and galleries in StashFlow answer empty or
  with an error. Rating a Scene works.
- **Some lengths are worked out.** About a fifth of StashDB's Scenes have none. The plugin then uses the middle
  length of the files people matched to the Scene. For a Scene with none in any Catalogue source, it takes the length two
  different Releases of it agree on, once you have played it. Torrents count only where your debrid service can say what
  it has cached.
- **StashFlow's home counts** of plays, Scenes played and O's cover your whole history, Scenes no longer listed
  included.

## Privacy

Nothing is sent to the plugin's author. What the plugin and your apps ask of other sites:

- **StashDB, ThePornDB and JAVStash** are each asked only once you save a key for them. JAVStash is sent your JAVStash
  username with each request, as it requires.
- **Pictures** come from those sites. Your app loads StashDB's, and some of ThePornDB's, straight from them. A JAVStash
  title's cover comes from the shop that sells it (pics.dmm.co.jp).
- **Your own files,** if you pick folders, are looked up on those sites by fingerprint and name.
- **Trailers** in a VR player come from the Studio's own server.
- **Stremio addons** are asked only if you enter one and approve its site in Ether. None is entered for you.
  [Three are known to work](#known-working-stremio-addons). An addon that knows StashDB's ids
  is sent the id of a Scene being played or Prepared ahead:
  [what an addon is sent](upkeep.md#hint-providers).
- **A language model,** if you set one up in Ether, is sent the search words and the names of files in Packs that the
  plugin cannot read by itself.

## Permissions

Ether shows these when you install.

| Permission | What it lets the plugin do |
|---|---|
| Network: `stashdb.org` | Read Scenes, pictures and lists from StashDB, once you save a key. |
| Network: `api.theporndb.net`, `cdn.theporndb.net`, `thumb.theporndb.net`, `theporndb.net` | The same from ThePornDB, once you save a token. |
| Network: `javstash.org` | The same from JAVStash, once you save a key. |
| Network: sites you approve (`operator`) | Ask the Stremio addons you enter, each once you approve its site. None as installed. |
| Secrets: `stashdbApiKey`, `theporndbApiKey`, `javstashApiKey`, `vrPassword` | Use your keys and token, each sent only to its own site, and the password you may set for VR players, which is sent nowhere. Ether keeps them. |
| Sources: acquire and check | Search Ether's indexers, check what Usenet and your debrid service have, and have your debrid service open a cached torrent for a Play that waits. |
| Media: probe | Read a Release's length and resolution, to tell the Scene from a trailer. |
| Folders: read | Read the folders you pick. Nothing is written there. |
| Language model: complete and search | Optional: work out misspelt searches, and unclear files in Packs. You can revoke the "while a viewer searches" part alone. |
| Storage: durable | Keep the Scene index, and lists of Packs' files, between restarts. |

## Checking a download

Each release has a `.sha256` file beside the package. Run `sha256sum -c adult-scenes-<version>.etherpkg.sha256`, or
`gh attestation verify adult-scenes-<version>.etherpkg -R FizzWhirl/ether-adult-scenes-plugin`.
