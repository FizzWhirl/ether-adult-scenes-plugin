# Adult Scenes

An Ether plugin that holds a catalogue of adult scenes, finds them through Ether's own
sources, and presents them to Stash client apps as if it were a Stash server.

## Language

### Catalogue

**Catalogue**:
Everything known to exist, whether or not anyone has found a file for it. Drawn from its
Catalogue sources: StashDB, ThePornDB and JAVStash, whichever have a key (StashDB first).
_Avoid_: library, database, index

**Catalogue source**:
StashDB, ThePornDB or JAVStash, each used when the Owner has given its key. With the first two, StashDB is the
record and ThePornDB adds only Scenes StashDB does not hold. All three are in the Scene index. Ether holds of
each its Recent days, the whole history of each Favourite Studio or Performer (a Favourite is how a
Studio is always imported), the Scenes the recent-release feed Matches, and those Looked up. No Studio is
imported from its Releases alone (the Owner's decision, 2026-12-19).
_Avoid_: provider, backend, metadata source

**Held**:
A Scene that is an item in Ether, in full. Ether's own pages show held Scenes alone; a list in a Stash app,
and on the plugin's Scenes page in Vela, shows any Scene of the Scene index. Vela's page holds what it shows; StashFlow's and
Kodi's show it first, and it is held once it is opened, once its picture is asked for where Ether serves that (ThePornDB's
and JAVStash's) or, but for a random list's, by Background work soon after.
_Avoid_: stored, cached, imported (as a state)

**Scene index**:
The plugin's own compact record of every Scene a list can show: what a list is filtered, searched and sorted
by, and nothing a Scene is shown with. It has all of StashDB and JAVStash, and ThePornDB's studio Scenes, each as far as its Walk
has come, and every Scene held. A Scene in it alone is fetched when a page first shows it or a
new Release Matches it (ADR-0010).
_Avoid_: cache, database, local copy, Catalogue (everything known to exist)

**Walk**:
Reading a Catalogue source from end to end into the Scene index, as Background work.
_Avoid_: crawl, scrape, full sync

**Recent days**:
The last N days ("StashDB's days to import" for StashDB, "ThePornDB's days to import" for
ThePornDB, "JAVStash's days to import" for JAVStash; each 30 as installed) whose Scenes are imported into Ether ahead of any Viewer asking.
_Avoid_: new releases (a Release is a file), backfill, new days

**Looked up**:
A Scene fetched from its Catalogue source because a list showed it, or a Viewer searched for or opened what the
Scene index lacks, within that Viewer's request (or kept by Background work when the request need not wait or ran out of
time). A Scene a new Release brought counts as Looked up that day. Kept like any other Scene until
the Rolling window passes with it untouched.
_Avoid_: on demand (as a state), cached, lazy-loaded, fetched

**Touched**:
A Scene some Viewer has done something lasting with: played, rated, starred, put in a playlist, of
a Favourite Studio or Performer, with a Local file, or with a Pack file Matched to it. A Touched
Scene is never removed. Opening a Scene is not touching it: it only restarts its Rolling window.
_Avoid_: used, active, engaged, watched (that is Watch history)

**Rolling window**:
How long a Scene stays untouched before it is removed ("Keep untouched Scenes for N days", 30
as installed): counted from its date for a Recent days Scene, and from when it was
last Looked up or opened for any other Scene. A removed Scene stays in the Scene index, and is Looked up again
when a Viewer next reaches it.
_Avoid_: TTL, expiry, cache lifetime, retention

**Scene**:
One piece of content: a single release by a studio, with its performers and date. The unit a
person browses and plays. Either recorded by a Catalogue source (StashDB, ThePornDB or JAVStash), or a Local Scene.
_Avoid_: video, movie (but for the Scene type Movie), item, torrent

**Scene type**:
What a ThePornDB Scene is besides a Scene, from ThePornDB's own lists: a JAV title (its label the
Studio, its product code the code) or a Movie (a whole film as one long Scene, not linked to the
Scenes inside it). "Movie" names this type only, never a Scene in general. Kept only when the Owner
switches that type on; a Scene has none.
_Avoid_: format, category, film

**Local Scene**:
A Scene made from a Local file that no Catalogue source knows. It belongs to this plugin, plays and
keeps Watch history like any other Scene, and is in the Unmatched Group until a Catalogue source
recognises its file. Its Studio, Performers and Tags, when set, come from the Catalogue.
_Avoid_: unknown scene, orphan, custom scene

**VR Scene**:
A Scene made to be watched in a headset: one with any of the VR Tags StashDB uses, or a Local Scene whose file's name
carries a player's mark for it. Most have a Projection other than flat.
_Avoid_: 3D scene, immersive scene

**Projection**:
How a VR Scene's picture is wrapped round the Viewer and split between the eyes, such as 180° side by side or 360° top and
bottom. It belongs to the file that plays, not to the Scene: two Releases of one Scene may differ.
_Avoid_: format, screen type, stereo mode (but for a player's own fields)

**VR player**:
An app that plays VR Scenes in a headset and asks this plugin for a library in a form of its own, such as DeoVR or HereSphere.
It is not a Stash app. The one switch for them in Ether's Apps is called "Adult VR for DeoVR and HereSphere".
_Avoid_: headset (that is the device), VR client, DeoVR (for any but that player)

**Guessed**:
A detail of a Local Scene that the plugin filled in from the file's name, folder or length,
and that the owner has not yet confirmed or changed.
_Avoid_: auto, suggested, draft

**Group**:
A list of Scenes that this plugin makes and keeps, such as Trending or Unmatched (a Viewer's saved
filter is not one: it lists in StashFlow's saved filters). A Scene can
be in any number of Groups, whatever its Studio.
_Avoid_: collection, playlist, movie

**Unmatched**:
The Group holding every Local Scene, whatever details it has been given.
_Avoid_: unsorted, misc, other, an "Unmatched" Studio

**Performer**:
A person who appears in Scenes, as a Catalogue source records them (StashDB's when both hold them).
_Avoid_: actor, model, cast

**Featured Performer**:
A Performer in a Scene whose gender the Performers screens list. A Scene's looks (hair, ethnicity
and the like) and the app's Performer age filter describe its Featured Performers only.
_Avoid_: main performer, star, lead

**Age in the Scene**:
How old a Performer was on the Scene's date, worked out from the birth date their Catalogue source,
StashDB, JAVStash or ThePornDB, has and the Scene's date. Never the Performer's age today; that is asked as the year they were born.
A Scene with a Performer whose Age in it is under 18, or may be by a date known only in part, is in no
part of the Catalogue (ADR-0013). Nor is one with a Tag named exactly Loli, Shota, ロリ or ショタ.
A bare "age" is fine where what is beside it says whose and when: "Youngest woman's age" on a
Scene, "under 30" in a search.
_Avoid_: performer age, current age, age (alone, where it could be the Performer's age today)

**Studio**:
The producer or channel a Scene was released under, as its Catalogue source records it.
_Avoid_: site, network, label

**Tag**:
A descriptive label StashDB attaches to a Scene or Performer. A ThePornDB Tag StashDB holds by name
or alias is shown as StashDB's; one StashDB lacks stays ThePornDB's own.
_Avoid_: genre, category, keyword

**Merge**:
StashDB deciding that two Performers, Tags or Studios were one all along. The surviving id
takes over the other's Favourites, and the Scenes that named the other are re-fetched (StashDB
does not update them itself). StashDB allows Scene merges but has never applied one. Also a
ThePornDB Scene that a StashDB Scene Matches becoming that StashDB Scene, with what Viewers did
with it, once the install has a StashDB key.
_Avoid_: dedupe, combine, link

### People

**Viewer**:
A person as Ether knows them, with their own visible libraries. Everything personal in this
plugin belongs to a Viewer.
_Avoid_: user, account, profile

**Owner**:
The person who runs the Ether and installs this plugin. They choose its settings and the folders
it may read, and are also a Viewer.
_Avoid_: admin, operator, user

**Rule**:
A show or hide condition the Owner sets on a library in Ether, applied to everyone or to one
Viewer, on top of anything a Viewer filters in the app.
_Avoid_: filter (that is a Viewer's, in the app), restriction, policy

**Favourite**:
A Performer or Studio a Viewer has starred. Favourites decide what is searched for first.
_Avoid_: follow, subscription, watchlist

**Watch history**:
What a Viewer has done with each Scene: plays, last played, resume position and O-count.
Together with Favourites, it decides what is searched for first.
_Avoid_: activity, progress, stats

### Playback

**Release**:
A file that Ether's indexers found and that may be a given Scene: a torrent or a Usenet post.
One Scene can have many Releases, or none.
_Avoid_: stream, source, torrent (as a synonym for Scene)

**Pack**:
A Release that holds many Scenes in one torrent or Usenet post, such as a Performer's collected
Scenes or everything a Studio released. A Scene inside one plays as that single file.
_Avoid_: site rip, MegaPack, bundle, collection

**Put aside**:
A Release, or one file of a Pack, that a Scene no longer offers because it failed to play, was found incomplete, or is the wrong length. Some lapse after Ether's 30 minutes, when Ether may have forgotten its verdict, among them the last copy that could play, once; the rest are for good. Put aside for one Scene only: another Scene may still Match the same Pack.
_Avoid_: excluded, blacklisted, banned, failed (as a state)

**Release hint**:
A release name supplied by an outside source, attached to a Scene by the same Match rule a
Release must pass, whatever id the source itself used. It sharpens the search Ether's
indexers are asked to do. It is not itself a Release.
_Avoid_: known release, mapping, source

**Hint provider**:
An outside source of Release hints: a Stremio addon whose address the Owner entered, and whose site they approved.
The plugin names none, and works with none. In settings and messages it is called a Stremio addon.
_Avoid_: addon (as a role), plugin

**Match**:
The decision that a Release is a particular Scene, made from the Release's name alone. A
Release that does not Match any Scene is ignored, never guessed. The same rule matches a Local
file by its filename, read with its folder names when the filename alone matches nothing.
_Avoid_: link, identify, verify (a Match never checks the file's bytes)

**Same-day Scenes**:
The Scenes one Studio released on one day with the same Performer. Their Releases carry the same
Studio, Performer and date, and differ only by title, so a Release of that day is Matched to the
one whose title it carries.
_Avoid_: siblings, duplicates, parts (a Part is one file of a Scene cut in several)

**Part**:
One of a Scene's Local files that are numbered pieces of it (`Vacation Sex 01w.wmv` to `06w.wmv`),
each matched to the whole Scene by its fingerprint: files of one Scene, in one folder and of one
type, whose names differ only by a trailing number: one with a part word or a letter (`Part 2`,
`01w`), or a bare one (`Title-1`) on files shorter than the Scene and together no longer than it.
Each Part becomes a Local Scene of its own, titled "(Part n of N)" with the Scene's details; the
Scene keeps none. Not a version: versions are whole copies of a Scene, as files numbered plainly
and each about as long as the Scene are (`Title-1`, `Title-2`).
_Avoid_: segment, chunk, clip, stacked file

**Fingerprint match**:
The decision that a Local file is a particular Scene because StashDB holds a fingerprint of that
Scene equal to the file's own, confirmed by the file's duration. Tried before a Match on the
file's name. Uses the oshash and phash Ether gives (v0.3.24 on): StashDB takes no MD5.
_Avoid_: hash match, identify, scan

**Local file**:
A video file in one of the owner's own directories that has been identified as a particular
Scene. It is played before any Release, but Releases are still looked for, so a Viewer can
choose another version.
_Avoid_: download, copy, library file

**Missing**:
A Local file that a healthy scan of its directory no longer finds. A Local Scene whose only
file is Missing is hidden but kept, with its details and Watch history, and returns if the file
does. A StashDB Scene simply stops counting that file. A Local file that stays Missing long
enough is removed.
_Avoid_: deleted, gone, orphaned

**Ignored**:
A file the owner has removed from the library. Scans skip it wherever it moves, until the owner
restores it.

**Available**:
A Scene for which at least one Release or Local file has been found. A Scene that is not Available is still
in the Catalogue; it just has nothing to play yet.
_Avoid_: playable, downloadable, in stock

**Type Tag**:
A Tag the plugin itself gives a Scene for what it is: "Type: JAV", "Type: Movie" or "Type: VR". A Scene can
have several or none. No Catalogue source has them, so they cannot be starred.
_Avoid_: category, format, kind

**Unavailable**:
A Scene whose last search found nothing that plays, until a Release or a Local file is found. A Scene never
searched for, or whose last search failed, is neither Available nor Unavailable. StashFlow shows it as a Tag.
_Avoid_: missing, dead, broken

**Hinted**:
A Scene for which a Hint provider has supplied at least one Release hint. Says nothing about
whether a file can be found. A Scene can be Hinted, Available, both, or neither.
_Avoid_: probably available, likely, expected

**Prepared ahead**:
A Scene whose Releases were looked for before any Viewer played it, so that Play starts at once.
_Avoid_: prewarm, pre-cache, pre-fetch

**Check pass**:
One round of asking Ether whether a Scene's NZBs still hold their articles, up to a limit of
checks and time: at a Play, when the Scene is Prepared ahead, or for a Favourite's Pack. An NZB
it finds good is good; one a finished pass did not reach is *couldn't be checked*; a pass Ether
cannot run at all (the day's checks spent) leaves each NZB as it was.
_Avoid_: verification round
