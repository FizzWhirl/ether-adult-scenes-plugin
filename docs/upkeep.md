# Upkeep

How the plugin imports, finds, checks and stores things, for an Owner who wants to know why it does what it
does. You need none of this to use it: start with the [user guide](user-guide.md).

**Importing:** [StashDB](#what-is-imported-from-stashdb) · [ThePornDB](#what-is-imported-from-theporndb) ·
[JAVStash](#what-is-imported-from-javstash) · [Looking Scenes up](#looking-scenes-up) · [The hourly sync](#the-hourly-sync) ·
[Two sources together](#two-sources-together) · [Which Scenes leave](#which-scenes-leave) ·
[Changing what to import](#changing-what-to-import)

**Playing:** [Finding a Release](#finding-a-release) · [Packs](#packs) · [Hint providers](#hint-providers) ·
[Prepared ahead](#prepared-ahead) · [Favourites' Packs](#favourites-packs) ·
[JAV titles](#jav-titles) · [Matching your files](#matching-your-files) · [Learned words](#learned-words)

**Watching over it:** [Background work](#background-work) · [Needs attention](#needs-attention) ·
[Diagnostics](#diagnostics) · [Storage](#storage)

## What is imported from StashDB

Two things come from StashDB, each newest first:

- **Every Scene, into the Scene index,** which lists and searches are answered from. It begins once the key is saved, takes
  a few hours, and puts nothing into Ether.
- **The days in StashDB's days to import, into Ether,** once you press **Start importing**. They go by the date StashDB
  gives a Scene, and take some minutes.

The hourly sync then keeps both up to date.

Once you have pressed **Start importing**, a StashDB Studio or Performer that a Viewer favourites brings their whole StashDB history into Ether, whatever its dates,
within minutes. When no Viewer favourites them any more, the import stops. What it brought then leaves like any other
untouched Scene. A new Release brings the Scene it is Matched to, whatever its date.

What to import applies to all of it, except the index: that has every Scene, and lists leave out what you do.

A Scene with a Performer recorded as under 18 on its date is never imported, listed, counted or played, whatever its source.
Nor is one with a Tag named exactly Loli, Shota, ロリ or ショタ.

## What is imported from ThePornDB

- **The days in ThePornDB's days to import,** and today, the newest first. After that a new Scene comes within an hour or
  so of ThePornDB listing it, also one listed late.
- **A Favourite's whole history,** newest first. This is the only way a whole Studio is imported.
- **A Scene a new Release is Matched to:** that Scene alone, never its Studio.
- **What Viewers look up.**

**The pace.** ThePornDB is asked at most once every 3 seconds, by the whole plugin, and more slowly after it
refuses. A Viewer's request goes ahead of Background work. A day takes a request for every 25 Scenes
ThePornDB lists for it, creator sites' included: about 85 when it is new, and about 150 a month later, when some 3,900
are listed. The Scene index is filled beside them, every other request, so 30 days take 4 to 8 hours, and on a new install a day or more while StashDB's Scenes are read too. With ThePornDB alone they go ahead of
most Background work. With both sources they take turns with it, after StashDB's days. Each day is read once.

**JAV titles and movies** come a day at a time, once the day is over. ThePornDB fills a day in over weeks,
so they are read again when the day is 7 days old, and at 30 days, keeping only what is new. The read at 30 days is
skipped unless **ThePornDB's days to import** or **Keep untouched Scenes for (days)** is more than 30.

**The most there is room for** is 2,000,000 Scenes, Ether's limit for one plugin.

### Creator sites

Most of ThePornDB's new Scenes come from clip creators, and indexers rarely have them. Measured in December 2026,
they had about 1 in 70, against 2 in 5 of studios' Scenes. A creator site is any of these:

- a creator's own page on a clip platform;
- a Studio named after a Performer of the Scene;
- a Studio with no parent or network, that has one person in at least 80% of its newest 25 Scenes.

The plugin tells them apart as it fills the Scene index. In the first hours it does not know every Studio yet: a few
creators' Scenes are kept as a studio's, and a studio's own series may come later.

### JAV titles and movies

With their switches on, they come in the same ways as Scenes do.

- **A JAV title's** label is its Studio, and its product code is its code. A Release named by that code is Matched
  to it. ThePornDB lists some JAV titles again among its movies: those copies are left out.
- **A movie** is one long Scene, not linked to the Scenes inside it. Its Releases are Matched by title and volume,
  with the Studio or the year, never by a Performer. If a volume's Release names neither, its running time decides.
  A Release cut into the movie's scenes is not taken, and Packs are not searched.

## What is imported from JAVStash

The same as from StashDB: every title into the Scene index once the key is saved, and the days in **JAVStash's days to import** into Ether
once you press **Start importing**. A Favourite maker or Performer brings their whole JAVStash history.

**The pace.** Background work asks JAVStash once every 2.4 seconds, and all of the plugin at most 54 times a minute, as JAVStash allows 60. Thirty days are
about 10 requests, of 500 titles each, and some minutes for Ether to save them. After that a quiet hour is 2 requests, and a day about 50.

## Looking Scenes up

Two kinds of Scene are fetched as a Viewer reaches them, and kept until they are [untouched for long](#which-scenes-leave):

- **A Scene of the index that Ether does not hold** is fetched by its id when a list shows it, all of a page in one request to
  each source.
- **A Scene the index does not have** is found by asking the source for the search, or for the Studio's, Performer's or
  Tag's page: any Scene while the index still fills, and on ThePornDB creator sites' Scenes after that. What to import still applies.

For the second kind:

- **A page the index fills does not wait.** Background work asks the source, and the Scenes it finds show when the list
  is opened again. A page that is not full waits, and fetches more as the Viewer scrolls.
- **When a source is slow or down,** the page shows what is held, and Background work fetches the rest. The same
  search a little later shows it. ThePornDB has 4 seconds to answer.
- **With both keys,** a new search asks both at once while StashDB's part of the index still fills. A ThePornDB Scene shows once StashDB is known not to have it.
  While the page is not full and ThePornDB has more, the page waits longer, up to 11 seconds in all.
- **The same search again** asks ThePornDB nothing for a day, unless you let more in meanwhile, such as a Tag put back.
- **Scrolling** shows each Scene once. Scenes fetched on the way that belong further up come first on the next page, and the
  list opened again has them in their place.
- **Opening a ThePornDB Studio or Performer** also brings their newest 250 Scenes in Background work.
- **In Kodi,** a Studio, Performer or Tag opened shows the Scenes that arrive in time, and Background work fetches
  the rest.

## The hourly sync

**StashDB's sync** applies its edits, Merges, renames and deletions to the index and to every Scene held, whatever its date,
and adds new Scenes: to the index every one, to Ether those in the days to import. An edit to a Scene not held brings
nothing into Ether. Once a day it also reads StashDB's 500 trending Scenes.

**JAVStash's sync** does the same with JAVStash, on its own: when one does not answer, the other goes on. Its 500 trending titles are read once a day too.

A Scene StashDB or JAVStash deletes leaves the Catalogue. If you have a file of it, the file becomes a Local Scene with the old
details as Guessed, and everyone's plays and ratings move to it.

**ThePornDB's changes** are read each hour, as StashDB's are: into the index every studio Scene, to Ether those it holds and those of the
days to import. **ThePornDB's sync** renames Performers, keeps JAV titles and movies current, and brings in Favourites' new Scenes.
It checks at most 40 Favourites an hour, in turn. ThePornDB lists 10,000 changes at most, and two weeks back. If there were more, the
Scenes of the days to import are read again, and older changes are passed over.

**ThePornDB's popular Scenes** are counted once a day, from the Scenes that came out 8 days before: some 145 requests, or 7 minutes. The first
time, the two weeks before are counted too, an hour apart while the Scene index is still being filled. On a new install the import of
the last 30 days reads those same Scenes, and they are counted from it.

A Scene, page or search ThePornDB always fails on is left out and tried again later, so it holds up nothing else.
Remove the token, or turn ThePornDB's card off, and the sync, the import, the histories and the look-ups stop. Its Scenes stay and still play.

## Two sources together

StashDB is the record. A ThePornDB Scene is kept only when StashDB has no Scene of the same Studio, on the same day,
with a Performer in common. When no Performers are listed, the title decides. In the index, one that has the day, title,
Studio and a Performer of exactly one StashDB Scene is not listed beside it.

- **In a search that asks the sources,** StashDB is asked first, and ThePornDB in the time left. A result StashDB holds is shown as
  StashDB's Scene. Checking takes about 6 seconds at most, so a new search usually answers within 8. What was not
  checked in time shows when you search again 10 seconds later.
- **On a StashDB Studio's or Performer's page,** ThePornDB's extra Scenes are added where it clearly has more: at
  least 20 more, and a tenth more. This is asked once a month for each. A Studio with 10,000 Scenes or more on
  ThePornDB is left as StashDB's.
- **A Release** is looked for on StashDB first, and on ThePornDB only if StashDB has no Scene for it.

### When two names are one

- **A Studio** is the same on both when its name and web site agree, or its name alone when ThePornDB has no web
  site for it. When only the names agree, a Scene counts as StashDB's only if its title is the same too, with a
  Performer in common.
- **A Performer** is the same when the name or an alias agrees, and one more thing does: the birthday, a web address,
  or a Scene both hold. A link from ThePornDB to StashDB's Performer is enough by itself. Otherwise they stay two.
- **A Tag** is StashDB's when its name or an alias agrees, whatever the case or punctuation. Other Tags stay
  ThePornDB's. StashDB's list of Tags is read once a week for this.

A ThePornDB Scene then shows StashDB's Performers and Tags, and keeps them each time it is saved again. A Favourite
Studio or Performer that is the same on both brings the Scenes of both.

### Merging a Scene both sources hold

A ThePornDB Scene kept earlier may turn out to be StashDB's too: you added a StashDB key, or StashDB added the Scene
since. The task **ThePornDB Scenes into StashDB** then **Merges** it into StashDB's Scene, if it is surely the same:

- the same day and the same title;
- the same Studio, or one of the same name;
- both name Performers, with one in common;
- exactly one Scene on each side fits.

Anything less sure is left alone. A Scene shown twice is better than two Scenes made one, which cannot be undone. A
Scene whose StashDB twin What to import leaves out is not Merged either.

If Ether does not save StashDB's Scene, or StashDB fails on it, the others are Merged without it. It stays as it
is, with its files and Releases, and is tried again on the next two days. Then it is named in the plugin's log and
tried again after 30 days. The same goes for a day of a Studio StashDB always fails on: its Scenes stay as they are,
and are asked about again each day. New Scenes of that day are imported too, so one may show twice until StashDB answers. If Ether does not hide the old Scene after a Merge, you see both until it does,
and either opens as StashDB's.

**What moves.** Local files and Releases move at once. Each Viewer's plays, resume point, O-count, rating, chosen
version, Ether favourite and playlist entries move on their next StashFlow request. In a playlist, StashDB's Scene
goes at the end; the old entry stays where it was, and plays StashDB's Scene. Old links reach it too. What a Viewer
gives the old Scene in Ether's own apps after that stays on it.

**How long it takes.** After you add a StashDB key, an hour or two for a large Catalogue. After that, the ThePornDB
Scenes of the last 30 days are looked at once a day.

### When StashDB's key is removed

StashDB's Scenes that Ether holds stay, and lists show only those of StashDB's. But nothing can say which ThePornDB Scenes StashDB holds, so ThePornDB adds only what Viewers
look up, and only from Studios StashDB was found not to hold. Favourites' histories and ThePornDB's days wait. Save
the key again, and all of it carries on.

## Scenes Ether was too slow to save

A Scene Ether does not save in time does not hold up the others that came with it. The task **Scenes to save again**
fetches and saves it on its own, an hour later, then 4 and 12 hours after that. If Ether is still too slow, the
Scene is given up and named in the plugin's log. While Ether saves nothing at all, the tasks wait and nothing is
given up.

## Which Scenes leave

The user guide lists [what always stays](user-guide.md#untouched-scenes-leave). In more detail:

- The task **Removing untouched Scenes** runs once a day.
- It is a removal from Ether only: the Scene stays in the index, and in StashFlow's and Kodi's lists.
- A Scene fetched for a list that one of the Viewer's Rules hides is not counted as looked up: it goes with the next removals.
- An imported recent Scene is counted from its date, by the longer of **Keep untouched Scenes for (days)** and its
  source's days to import. Any other Scene is counted from when it was last looked up or opened in StashFlow or Kodi.
- A Scene with a Performer recorded as under 18 on its date, or with one of the four Tags that are always left out, leaves at the next run, whatever Viewers did with it. A video file
  of it stays on your disk, and the plugin shows it nowhere.
- A Missing file that is still waiting keeps its Scene. So does what Viewers did with a ThePornDB Scene that was
  Merged into it.
- Ether tells the plugin of every play. It tells it nothing of a Scene opened, starred, rated or put in a playlist in
  Ether's own apps. For a Viewer who uses StashFlow or Kodi, stars and playlists are read once a day, and ratings of
  the Scenes about to go.

- Each Viewer who used StashFlow or Kodi in the last week must have opened the app since a Scene was listed to go, so that
  what they keep is known. Up to 50,000 go in a day.

## Changing what to import

Lists leave out, or show again, what you changed at once. This is what follows for the Scenes Ether holds.

**Leaving more out.**

- The next sync reads the days to import again, and removes the Scenes now left out from Ether. One with a Local file stays.
  One that was played or rated goes too, but stays in that Viewer's StashFlow and Kodi lists, which fetch it again.
- An older StashDB or JAVStash Scene held with a Tag or Studio you now leave out goes at least 24 hours after you save, unless somebody
  touched it. Put the Tag or Studio back before then and it stays. A gender, age or length you leave out does not reach
  the older Scenes. They leave as they age.
- ThePornDB Scenes are checked as they are kept or synced. One kept before the change stays until then.

**Wanting more.** The days to import are read again, and so are Favourites' histories, so older Scenes come in too.

A change made while an import or a sync is running begins it again. Turning **List Scenes before their release date** off
hides those not out yet.

## Finding a Release

On Play, the plugin searches Ether's indexers and keeps only the Releases whose name Matches the Scene. It hands them
to Ether in three groups, each in the order of your quality profile:

1. those that start at once: torrents your debrid service holds, and Usenet Releases found complete or that could not
   be checked;
2. Usenet Releases not checked yet;
3. torrents no debrid service is known to hold. Ether may download one if you allow it. If you allow cached torrents only,
   it tries them, as some services cannot say what they have cached. None is tried beside a Release known to play, and
   two at most beside other Usenet Releases. The best seeded are tried first. Seeders count roughly, so 40 and
   120 are alike, and among those your quality profile decides, then the number of seeders, then the larger file.

Play waits only when nothing is stored for the Scene, and then only until something can be handed over. If you allow
cached torrents only, a Scene with none known is searched again an hour after its last search. A torrent Ether
says was not there is left out for 30 minutes.

**Checks.**

- A Usenet Release is checked straight after it is found. One with missing articles, or a running time far from the
  Scene's, is not offered again. One whose running time Ether cannot read stays.
- A Scene with no length in any Catalogue source is searched for and played the same way, by names, date and title. Its
  running time goes unchecked until two different copies run as long as each other, five minutes or more. They may be Usenet
  Releases or torrents your debrid service holds, up to three of which are read. That is then the Scene's length, shown on
  the Scene and kept through syncs, and a copy that does not fit is left out. A length from a source takes its place.
- A Release that fails to play is not offered again for that Scene. A Usenet Release that passed its check and was the
  only one that could play gets one more try, found by a Play an hour or more later.
- The first cached torrent has its running time read too.
- A Scene left with nothing that starts at once is no longer Available.
- **Recheck** asks your debrid service again, once a week, about each Available Scene.

**New releases** reads your indexers' newest Releases every 30 minutes and Matches them to Scenes. A Release ThePornDB
answers with an error is tried again after 5 minutes, then about hourly. It is given up if it still fails more than a
day later. A Release is Matched against every Scene in the Scene index, and StashDB is asked too while the index still fills with its
Scenes. The Scene is brought into Ether with its Release, unless What to import leaves it out, and leaves again after your
days for untouched Scenes. A Release that Matches none is looked for once more 90 minutes later or a little after, as
StashDB may have added its Scene.

**What is never taken for a Scene:** a set of photos (`IMAGESET`), and, for a Scene dated by year or month alone, a
Release of that time under another title.

## Packs

When nothing that starts at once is found for the Scene itself, the plugin looks for a Pack that holds it: first the
Hint providers', then those of its Performers and Studio. It reads the Pack's list of files, and Ether plays the one
file that Matches. For one Scene it makes at most 12 searches and reads 16 Packs. The Play's note says how many were
found, and why any were not read.

- **Torrent Packs** are read only if your debrid service says that it holds them. A service that cannot say is asked by
  adding the Pack to your account, by a Play alone and last of all: at most three Packs a Play, and a second or third only
  within 20 seconds. One found not to be there is not added again for a week. If the Scene has torrents of its own to try, they go first,
  and its Packs are read when you press Play again a quarter of an hour later or more.
- **RAR archives** are matched by the videos stored in them. Compressed archives cannot be.
- **When a file's name is unclear,** and Ether has a language model, the model picks. Its pick must pass the same
  checks as a name, and is remembered.
- **A file of the wrong length** is left out for that Scene alone, and the next file that Matches is tried. The Pack is
  left out only when none fits. A file in an archive is left out for 30 minutes only, because it is checked with the
  whole archive.

## Hint providers

These are the Stremio addons you entered under [Stremio addons](user-guide.md#adding-a-stremio-addon); the plugin has none of its
own. They suggest torrents. Each torrent must still Match the Scene, and plays through your own debrid service. An addon that
fails is skipped for 5 minutes, then 15, then an hour.

Once a day the plugin reads what an addon says it has, and asks for nothing else:

| What it has | What it is asked, and sent |
|---|---|
| Scenes by StashDB id (`stash:`) | The StashDB id of a Scene with nothing ready to play, when it is played or Prepared ahead, at most once an hour for one Scene. So it can tell which Scenes your Ether looks for. It is never asked about a Scene of ThePornDB or JAVStash alone, or a Local Scene. |
| Packs with a list of their videos (`mp-`) | Its list of Packs once a day, and those named after a Scene's Performers or Studio. |
| A list of new releases (`stashdb_cat`, `xxx_recent`, `xxx_fhd_recent`, `tpdb_catalog` or `recent`) | The list, and the torrents of entries on it. It is sent nothing of yours. |

Lists are read every 30 minutes, or 5 minutes later when no indexer could answer. No addon is sent a Viewer, a key or
a Scene's name. Each sees the internet address your Ether asks from, as any server does.

## Prepared ahead

A Scene Prepared ahead has its Releases looked for before anyone presses Play. These are:

- **New Scenes** of anyone's Favourite Performers and Studios, or that anyone's saved filter lists. New means released
  in the last 90 days. For ThePornDB, it means added there in the last two days.
- **The first 10 Scenes of the Trending Group,** once a day, whichever sources they are of.
- **Up to 10 Scenes of a Group page** that StashFlow lists.
- **The first five of a VR player's Recent, Your Favourites and Trending,** once an hour while
  [one](user-guide.md#watching-in-a-vr-player) is used.

It reads only the results Ether already saved, and asks your indexers nothing. So many Scenes have nothing found this
way. Pressing Play on one searches your indexers then.

At most 30 new Scenes are added at each sync, and 40 are prepared in a day, retries included. Reaching the limit is
normal. A Scene with nothing found is looked for again after 12 hours, 1 day and 3 days.

## Favourites' Packs

The Packs of anyone's Favourite Studios and Performers, except JAVStash's, are looked for in the same saved results, newly starred ones
first. The lists of files are kept, and matched to the Favourite's Scenes, so a Play goes straight to the right Pack.
Nothing is downloaded but the NZBs whose lists are read.

- **A file in a cached torrent** makes its Scene Available at once. A torrent no longer cached does not.
- **A file in an NZB** is checked on Usenet first. These checks spend Ether's daily background Usenet checks (20, set
  under **Sources › Indexers › Daily budgets**), after new Releases. The rest wait for the next day. If a check cannot be
  made after three tries, the file is offered as it is.
- **A Usenet Pack of RAR sets** is checked only when its Scenes are played.
- **A parent Studio's Packs** are matched to its sub-studios' Scenes too.
- **Torrent Packs your debrid service cannot say it holds** are not read here, nor by a Run now: that would add them to your
  account with nobody watching. A Play reads them.
- **A file two Scenes match equally** is left for Play to decide.

Each Favourite is looked at again every 7 days, for at most 60 Packs at a time.

## JAV titles

JAVStash's titles, and those from ThePornDB's JAV list, are found by product code. A Play searches your indexers for the code,
twice at most as a rule: `259LUXU-1234` is searched as `LUXU-1234` too. When nothing found so starts at once, it looks for Packs
of the title's first three Performers, by their names in Latin letters: six searches at most, their answers kept a day. A name of one word is not searched for, as others have it too. A file in a
Pack must have the title's code.

- **Read as the same code:** `SONE-718`, `sone718`, `sone00718`, `HD-SONE-718`, and `SONE-718-C` or `SONE-718ch`, which have subtitles.
  So are `FC2-PPV-1234567`, `FC2PPV-1234567` and `FC2 PPV 1234567`. Play also takes `FC2-1234567`.
- **Not a Match:** another number, one part of a title (`SONE-718-A`, `021415_01-CD2`), or a name with several codes.
- **A date and a number** (`021415_01`) are used by several sites, so the name must say the site too, beside them: `10musume 021415_01`.
  A site and its premium one are told apart.
- **A title without a code,** or with one of another shape, is found as any other Scene is.

A new Release or a file with a code is looked for in the Scene index, then on JAVStash. A code JAVStash does not know is
asked for again after a day. A file that is a Local Scene already is not looked up by code.

**When JAVStash does not answer,** it is asked a few times an hour at most. New Releases with a code, and files named by one, wait
for it for up to a day; nothing else does.

**When JAVStash rejects your key,** it is asked nothing more with that key for a day: no titles, pictures or codes, and no
import, sync or Favourite's history. Lists then have only the JAVStash titles that are in Ether, and their Performers, Studios and Tags. **Status** says so under **Needs
attention** until JAVStash accepts a key. Correct the key, or press **Test connection** on its card once it works again: an import or sync
goes on from where it stopped, without a restart.

## Matching your files

A video is matched to its Scene in this order:

1. **By its fingerprint on StashDB.** The scan reads the first and last 64 KiB of the file, and a few frames if StashDB
   does not know that.
2. **By its fingerprint on ThePornDB,** from the frames, when a token is saved. With both keys, the file goes to
   StashDB's Scene when StashDB surely holds the same one.
3. **By its name, on StashDB.** The name must hold a Performer's full name and the title, fit exactly one Scene, and the
   video's length must be within about 5% of the Scene's. A date in the name is used, with the Performers or the Studio.
4. **By a product code in its name, on JAVStash,** with a key saved: `SONE-718.mp4`, or the folder `SONE-718`. The length must
   agree here too. [How codes are read](#jav-titles).

Otherwise it is read whole, once, and becomes a Local Scene. Each week, Local Scenes are looked up again. One a source
has come to know is **folded** into its Scene, with its files and everyone's Watch history. Links to it work for another
30 days. A file whose ThePornDB Scene is left out by What to import stays a Local Scene.

**Files still being copied** are left alone, and looked at again a few minutes later. **Files of other kinds,** such as
pictures and subtitles, are passed over. A name such as `.plexignore` is not read.

**Numbered files of one Scene,** in one folder and of one type, are either parts or copies:

- `Part 2`, `pt3`, `cd1` or `01w` says parts, whatever their lengths. Each becomes a Local Scene of its own, with the
  Scene's details. The Scene itself keeps none of them.
- A number alone (`Title-1`, `Title-2`) says parts only when each file is shorter than the Scene, and together they are
  no longer than it. Otherwise they are copies, and stay as versions of the Scene.
- A resolution or the day of a date is not a part number.

## Learned words

When a StashFlow search leaves words unread and finds fewer than 10 Scenes, the plugin asks your language model what they
mean. It may choose only from the Tags, looks, Performers and Studios in your Catalogue. The search waits at most 8
seconds. If the answer comes in time, you see the better list at once. If not, Background work asks later. At most 8
questions are asked a minute.

A learned word is forgotten after 30 days without use. **Clear learned words,** on **Diagnostics**, forgets them all.

Ether lists the model as two permissions: **Uses your configured language model,** and **Uses your language model while a
viewer searches**. Revoke the second alone, and searches no longer wait for it.

## Background work

Ether's **Background jobs** shows two jobs of the plugin. One is named after the Scene being played ("Finding Releases:
…"). The other, **Background work**, does one kind of work at a time:

| Work | What it does |
|---|---|
| **StashDB sync**, **JAVStash sync**, **ThePornDB sync** | The hourly syncs. |
| **Scene index** | Reads every StashDB Scene, newest first, into the plugin's own small record of Scenes, and takes in those Ether holds. All of StashDB takes a few hours. It adds nothing to Ether, gives way to other work, and carries on after a restart. |
| **Scene index: ThePornDB** | Reads ThePornDB's studio Scenes into the same record, with a ThePornDB token: the newest of every Studio first, then the older ones, about four days in all at the pace ThePornDB allows. Creators' own pages on clip platforms are left out, as are JAV titles and movies. The Scenes come after StashDB's, and wait while most else asks ThePornDB. What changed on ThePornDB is read each hour, for the index and for Ether. When Ether's storage for the plugin has no room for more, the oldest stay out, and the Status page says so. |
| **Scene index: JAVStash** | Reads every JAVStash title into the same record, newest first: about 900 requests, an hour or more. StashDB's wait for it. Its trending titles are read here too. |
| **What Viewers look up on StashDB**, **… on ThePornDB** | The rest of what a search or page asked for. |
| **The next page of lists** | The Scenes of the page after the one a Viewer scrolled to, those Ether does not hold. |
| **Whole histories from StashDB**, **… from JAVStash**, **… from ThePornDB** | Every Scene of each Favourite. |
| **New Scenes from ThePornDB** | ThePornDB's days to import, once each. |
| **ThePornDB Scenes into StashDB** | [Merging](#merging-a-scene-both-sources-hold). |
| **Removing untouched Scenes** | [Which Scenes leave](#which-scenes-leave). |
| **Order by Scenes** | Puts Studios, Performers and Tags in order of their number of Scenes, from the Scene index: when What to import changes, daily, and hourly while someone sorts by it. |
| **VR lists** | The Scenes of the lists a VR player shows, those Ether does not hold: hourly, for each Viewer one asked as in the last 7 days. |
| **New releases**, **Recheck** | [Finding a Release](#finding-a-release). |
| **Folder scan** | Your own files. |
| **Prepared ahead**, **Favourites' Packs**, **Learned words** | As above. |

Work for a source with no key is not listed until it has run once. **Run now** puts a kind of work first. A long one,
such as Favourites' Scenes, gets about 2 minutes and then takes its turn again. Reading StashDB or JAVStash into the Scene index goes on to its
end, at full speed, and lets anything else you press go first.

## Needs attention

Ether checks the plugin often, and shows it as needing attention when:

- no key is saved, a source rejected its key, or StashDB's key was removed from an install with both;
- Ether cannot read a saved key or the settings;
- a StashDB or JAVStash key was added later, and its newest Scenes were not imported yet;
- a source's last sync failed;
- a Stremio addon's link has no addon behind it, did not answer twice since it was entered, or has nothing the plugin can read;
- the plugin's storage is 90% full;
- a folder scan is held back;
- a kind of Background work has waited more than twice its usual wait.

On the **Status** page, Scenes in Ether is Ether's own count, taken as the page opens. Looked up by Viewers is from
the last removal pass, and says when that was. Scenes Available is counted as each sync ends.

## Diagnostics

- **VR players:** what a player such as DeoVR or HereSphere asked for: when, by which method, which part of the file, the plugin's
  answer, how long it took, and the player's name for itself. The last 50 rows are kept, for a week. Requests alike share a
  row, whose number is the least there were. No title, address or password is kept.
  - "Handed to Ether" is no proof that a file played, as Ether sends it after that.
  - **A request that ended early** can only be guessed, as Ether does not say when a player hangs up: the same file was asked
    for again within 18 seconds, the longest Ether may take to answer.
  - **No such section** after a try with a player means that Ether let no request through: Adult VR is off or has no
    Viewer in Ether's Apps, the player is not on the home network, or it was given another address.
- **Catalogue:** each source's last sync error in full, or that its card is off, and how far each is synced. **Not answered for by StashDB**, or JAVStash, names what it
  left unanswered at the last sync, such as its deletions, merges and renames: that is asked for again each sync, and the rest comes in. **ThePornDB and StashDB failures** names what either always fails on. Until that is
  settled, Scenes with that title or day are not Merged, for 30 days at most. **ThePornDB changes passed over** says when
  there were more changes than ThePornDB lists.
- **Playback:** Scenes searched and Available, how full the store of Releases is, Packs listed, Favourites' Packs, and the
  model's remembered answers. Press **Count Releases now** to count them.
- **Prepared ahead:** retries, totals, and the last read of the newest Releases.
- **Language model:** calls in the last minute, any pause Ether asked for, and learned words.
- **Scans:** what the last scan of your folders counted.
- **Storage:** what is used of Ether's two allowances, the second for the Scene index, the lists of Packs' files, and those of Performers, Studios and Tags, then the kinds with most keys. Only some kinds
  are measured, by **Count Releases now**.

## Storage

Ether gives a plugin 50 MiB and 10,000 keys, besides the Catalogue itself, which is in Ether's database. The plugin
keeps Releases, image references, each Viewer's history and Favourites, and its progress there. Releases have at most 32
MiB. When they or the image references are full, the oldest are dropped, and are found again when needed. A Viewer's own
data is never dropped. The Scene index, the lists of Packs' files, and those of Performers, Studios and Tags are kept apart from these, in up to 1 GiB.

In a test with 50,000 Scenes searched, and 10 Viewers with 2,000 watched Scenes each, it used about 42 MiB.
