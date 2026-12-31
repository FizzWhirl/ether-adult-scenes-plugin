# VR players: DeoVR first

What it stands on: `docs/research/vr-players.md`. Decision on who is watching: `docs/adr/0011-vr-player-without-sign-in.md`.
The Owner decided on 2026-12-27: DeoVR from Steam on a PC first; no sign-in on the home network is fine, and later the same day a name and password for who wants one (#278); no trial in the
player is possible for now, so what is not known about it is designed round ("The ten unknowns").

## Problem

About 39,500 of StashDB's Scenes are VR Scenes (counted 2026-12-06). Stash apps play them flat, and the players made for them
(DeoVR, HereSphere) cannot use a Stash server: each asks for a library in a form of its own. StashVR does that for a real
Stash, and worked for the Owner; it cannot sit on this plugin, as it asks for Scenes by whole numbers and with a key Ether refuses.

## What a Viewer and an Owner get

1. With Adult VR switched on in Ether's Apps and a Viewer picked, DeoVR Classic on a PC in the home shows the VR Scenes as lists
   after `http://<Ether's address>:<port>` is typed once. Until then `/deovr` answers nobody.
2. The library answers within 5 s (the 95th percentile, live's kind of Mac), with at most 250 Scenes in at most 25 lists.
3. A Scene that is Available plays from one press, and can be sought through hours later. Its address never goes stale; with a name and password set, not for a day.
4. A Scene that is not Available yet says so after its title. Pressing it searches, as a Play in StashFlow does. If it does
   not start, pressing it again within minutes plays what was found, without a second search.
5. Showing the library or a Scene's tile searches nothing and starts no Play, however many tiles DeoVR asks about.
6. The picture is wrapped rightly when the file's name or shape says how. When neither does, nothing is claimed, and the
   Viewer picks the Projection in DeoVR.
7. Of what can start at once, MP4 is tried first and MKV and AV1 last, and each version is named by type, height and size in
   DeoVR's menu, so a Viewer with a black picture can pick another.
8. The picked Viewer's Rules, Favourites, ratings and saved filters decide what is listed. A hidden Scene is not found by its address either.
9. HereSphere shows the same lists at the same address with `/deovr` after it.
10. Diagnostics shows what a VR player last asked for and what it was answered, so the first evening in the real player settles the unknowns.
11. Nothing changes for StashFlow, Kodi and Vela.

## How it works

### The address (`src/vr/routes.ts`, `address.ts`; DeoVR's own shapes alone in `deovr.ts`)

A second frontend adapter: key `vr`, called **Adult VR for DeoVR and HereSphere** in Apps, path `/deovr`, `auth: "none_lan"`. Ether answers it only from the home network, as the
one Viewer the Owner picks, and has it off until then. DeoVR looks for exactly `/deovr`, so no other path would do; HereSphere reads the same at
that path. As built (#262): what a person sees names VR players, not DeoVR alone, as the Owner asked. As built (#291): the name in
Apps says that it is for adult Scenes, and for which players, as Ether shows nothing else of an entry there (v0.4.2).

| Request | Answer |
|---|---|
| `GET /deovr`, with or without a last `/` | the library |
| `GET /deovr/scene/<id>` | one Scene |
| `GET /deovr/scene/<id>/play` | its file, as Play would choose |
| `GET /deovr/scene/<id>/picture` | as built (#255): a Local Scene's picture, where it is sent at all ("Pictures") |
| `GET /deovr/scene/<id>/play/<version>` | that version (`playback/choice.ts`) |

- **`HEAD` and `POST` are answered as `GET`.** DeoVR posts a name and password when it has them; they are read only with "The lock" on.
  As built (#255): Ether itself answers a `POST` for a file 405, as it sends a file to `GET` and `HEAD` alone. Ether's own call log keeps a body posted as JSON, the password blanked and the name not; of a form, which is what DeoVR sends, it keeps nothing.
- **Only documented fields are sent, each with a value of its kind**, never `null`: a field DeoVR did not expect once broke Play for
  XBVR, a bad date crashed it, and one bad picture address emptied the whole library. So no dates, Tags or Performers.
  The library has `authorized` and `scenes`, its lists; a list has `name` and `list`; its Scenes `title`, `videoLength`, `thumbnailUrl`, `video_url`. A Scene has `authorized`, `fullAccess`, `id`,
  `title`, `videoLength`, `is3d`, `screenType`, `stereoMode`, `skipIntro`, `thumbnailUrl`, `encodings`, and `videoPreview` when it has one ("Previews").
- **`id` is a whole number** made from the Scene's id, under 2^31. Both servers known to work send digits; a UUID was never tried.
- **One Scene that cannot be written is left out**, not the library. A library that cannot be made is one empty list whose name says why.
  As built (#255): so is one with nothing to show: "VR Scenes are being fetched: look again in a few minutes" until Background work has gone through the Viewer's lists once, then "No VR Scenes, or this Viewer's Rules hide them".
- **Links** are absolute, from the address DeoVR used (`X-Ether-Origin`). Ether gives none for an address in 172.16.0.0/12; the
  address published for the adapter is used then, and without one the library is a list named "Type this server's name, not its 172 address".
  As built (#255): Ether tells the published address only as the start of a ticket's address, made for a Scene the Viewer may see, so it is asked with the first Scene listed.
  As built (#262): Ether's console has no field for it where an adapter has no sign-in (seen on its page; `canPublishAddresses`, `Apps.tsx`), so the list says what does help: the server's name, which Ether passes on.
- **A second lock:** a request whose own address is a public IP is refused. It stops scanners where Ether takes everyone for
  someone at home (below). It is no wall: a caller can write what they like there. Tailscale's addresses are not public ones; a name is never refused.

### The lock (`src/vr/lock.ts`, #278)

One name and password for all VR players, in the plugin's settings; with neither set, all is as above. One place in `vr/routes.ts`, before anything is looked up, refuses
every request it does not let in, by whatever method and for whatever path. A request is let in by either of two:

- **The name and password it posts.** DeoVR's documentation: when `authorized` is `"0"` or `"-1"` it shows its form, then posts `login` and `password` with each
  request for a list or a Scene. It does not say as which kind of form, so both are read, and JSON with `login` or, HereSphere's own way, `username`.
- **A code in its address,** `?code=…`: files, versions and pictures are asked for bare. A Scene's address has one too, should a player ask for it by `GET`. The library's never has.

What is answered to one not let in, the library and a Scene alike with a 200, as XBVR does, since a 401 is a page error in DeoVR:

| | `authorized` | The one list's name |
|---|---|---|
| Nothing posted, or half | `"0"` | Sign in to see VR Scenes |
| Wrong | `"-1"` | Wrong name or password |
| Too many wrong ones | `"-1"` | Too many wrong passwords: try again in a minute |
| Only a name or only a password in the settings | `"1"`, as no sign-in is right | Closed: the plugin's settings lack a name or a password for VR players |

A file, a picture and any other path are a 401 in plain text.

- **The code** is an HMAC over the path and a last day, 24 to 48 hours on, by a key made of a random one the plugin keeps (`vr/lock-key`), the name and the password. So it opens
  that path alone, a film paused for hours goes on, and a changed name or password ends every code at once; what Ether is already sending on an open connection goes on to its end. It is the same all day, as DeoVR may know a Scene by its address.
- **What Ether shares has no code in it.** Its answer for a Scene is kept 15 minutes for every caller, under the Scene and the source's name; the code is checked before that, on each range.
- **What Ether writes down has none either:** its call log keeps the start of the answers sent, blanks what follows `code=`, and keeps nothing of a posted form. A name in a JSON body's
  `login` would be kept; no player is known to send that.
- **Wrong passwords:** each instance of the plugin (four at most) looks at ten, then one each 5 s. The same wrong one again is not counted, as a player with an old one posts it with every Scene. Ether does not say where a request
  comes from, so all share that. **While someone goes on guessing, the right one is told to wait too:** let through, it would tell the guesser. It works again within seconds of the last guess, and
  codes work all the while. Without this Ether's own limit lets some 10 guesses a second through, and keeps the Owner out just so.
- **A name or password alone** is refused as it is saved, at its field in the settings. Ether takes it unasked while the plugin is off; then nothing opens, and other settings can still be saved.
- **What is posted is unsigned,** so it is read once through, without a pattern that backtracks, and JSON that no sign-in would look like is not read.
- **Settings Ether cannot read** shut it, but an instance goes by what it read last.
- **HereSphere by `/deovr`:** nothing found says how it signs in there. Its own API posts `username` and `password` as JSON to its own address; XBVR asks it for them
  only there. An XBVR user's report names both players' "login prompt" (#1933), not at which address.

### The lists (`src/vr/lists.ts`)

VR Scenes only (`catalogue/vr.ts`: by a VR Tag, or a Local Scene by a player's mark in its file's name), in this order, an empty one left out:
Ready to play (Available, or with a Local file); Continue watching; Recent; Your Favourites; Trending; Top rated by you; Not watched yet; Random, new each day;
each of the Viewer's saved filters, narrowed to VR Scenes; the ten Studios with most VR Scenes.

- **At most 25 lists**, the Studios making room for saved filters first, and as many Scenes in each as makes 250 in all, 50 at
  most. As built (#276): 250, not 500, a Scene in two lists counted twice. Ether allows a Viewer 600 requests at once and then 10 a second
  (`limits.go`, v0.4.2-beta.10), and DeoVR was seen asking for every Scene twice, 16 s apart: of 500 Scenes 242 were refused, of 375 none.
  With 350 a library opened again after 40 s had 242 refused; with 250 none is from 25 s on. Two headsets as one Viewer share the allowance.
- **As built (#259): the request makes the lists itself**, from the Scene index, of the Scenes Ether holds (`listsOf`, `src/vr/viewer-lists.ts`). The plan was for Background
  work to keep each Viewer's ids; the index answers a list in tens of milliseconds, so nothing is kept for a Viewer. What they star, rate, play or save shows
  the next time, with no run after a Play; the first request ever, and one after an update, is as good as any; and a Scene gone, Merged or
  hidden by What to import is never listed. The Scenes are read as the Viewer, so Rules are Ether's own, and what they hide makes room for the next.
  The request asks no source: a saved filter with a name the plugin has not kept is left out until the task has asked for it.
  Where the machine is so busy that 3.5 s have passed, the last lists are left out.
- **One clock for lists and titles** (#258, #259): the library ends its work at 4.5 s. The lists are chosen until 3.5 s and their Scenes read by 4 s; the titles' marks take what is left, half a second as a rule, and
  a Scene not reached has its bare title there.
  As built (#276): so has one whose Releases cannot be read, and a saved filter that cannot be read costs its own list alone.
- **A Local Scene whose file's name has a player's mark** is in every list a Tag would put it in, by its id beside the VR Tags in what each list asks of the index (`vrRows`), as the index knows no file's name.
  256 of them at most. They are among the 250. As built (#276): the Local library keeps their ids in one record (`local/marked-scenes`) as files come and go, and the task makes it anew each day; to go
  through every Scene's files took 10.5 s with 50 ms a read. Before the task's first run a request looks for them itself, for a second at most.
- **Background work fetches what the lists would have with every Scene held** (**VR lists**, `src/vr/lists-task.ts`), for each Viewer a VR player asked as in the
  last 7 days (`vr/viewers`; 30 before #276): hourly, and at once for a new Viewer or one that comes back. With no such Viewer it never runs, so it ends a week after VR players are switched off.
  A step begins no other list once it has 200 ids, as Ether fails a job that carries over 64 KiB to its next step: 25 filters had come to 69 KB (#276).
- **It chooses two things once a day**, for all Viewers alike (`vr/lists`): the random Scenes, as a random order holds only until the index changes; and the ten
  Studios with most VR Scenes. That count goes through every VR Scene: 1.2 s, and 3.4 to 4.1 s on slow cores, too long for a request. No count is kept in the index for it.
- **The first Scenes of Recent, Your Favourites and Trending are Prepared ahead,** five of each, when the Owner has Prepared ahead on and within its
  daily limit, so that more of what is shown plays at one press.
- **The task cannot know a Viewer's Rules:** what they hide is fetched, and may be Prepared ahead, all the same.
- **A saved filter** is read as StashFlow keeps it, which is not as it sends it (`stash/saved-form.ts`). The first 25 are looked at. Its words are read as Tags or names only where Background work asked about
  them within the hour, else as typed.
- **No settings.** Lists cannot be switched off or ordered until someone asks.

### A Scene (`src/vr/scene.ts`)

It is written from what is stored: no search, no request to a source, no write. As built (#255): a height not known is sent as 0, and until there
are versions the one encoding is named "Play". A version the Viewer picked in StashFlow is not what `play` opens: a pick is opened alone, and may be the one a headset cannot show.

**The tile is not a Play.** DeoVR was seen asking StashVR for all seven Scenes of a library in the second it opened, so a search
at this point could be 250 searches. The search starts when the file is asked for, the only sure sign of a press.

**On demand.** `play` answers `media` with the Scene alone, as the Stash stream route does: Ether resolves it, holds the request up to 18 s while the
search and checks go on, then sends the file at that address, each range let in anew. Past 18 s it answers 503, and the search goes on for the next press. As built (#256): where a search ends with nothing, Ether answers 409 and
remembers that for a minute (`ResolutionNegativeCacheTTL`), so a press in that minute is a 409 too, even when a file has come meanwhile. Weighed against:

- *Searching while the Scene is asked for,* so its Projection is known: see above.
- *A short clip saying "press again":* it needs a video in the plugin and a reply that is one file now and another later at an address the player
  reads in pieces. If DeoVR turns out to hang on a 503 this is what to build.
- *A redirect to a stream ticket:* HereSphere was seen not to follow a redirect, DeoVR is not documented to, and a ticket not
  opened in 2 minutes is dead.

**The title says what the player cannot show:** `<title> (not Available yet)`; `(nothing found)` for an hour after a search that found
nothing; else the Projection when it is not 180° side by side, such as `[360 TB]` or `[MKX200]`.
As built (#260): a Scene that is not Available says so even where a Release not checked yet is stored for it, and a press then mostly plays at once. Seen on a test Ether with a slow stand-in for the indexers: a search of 14 s was waited
for and played; one of 24 s was answered 503 after 18 s and went on, and a press 9 s or 75 s after that played in 10 ms with no other search; one whose player left after 3 s went on just so. A press while the search still goes on can be answered
503 at once, without the 18 s; one after nothing was found is 409. After a search that found something the title had lost its mark.

### Projection (`src/vr/projection.ts`)

Names and numbers in, `screenType` and `stereoMode` out; nothing stored. The name is that of the file that would play; the shape is its measured width to height, when known. The first that fits:

1. **A lens in the name:** `MKX200`, `MKX220`, `VRCA220`, `RF52` or `FISHEYE190`, `FISHEYE`. Side by side, but `RF52` with `cuv`, the documented pair.
2. **An angle and a layout in the name:** `180`, `VR180` or `360`, with `SBS`, `LR`, `TB` or `MONO`.
3. **An angle in the name, the layout by shape:** 180° at 2:1 is side by side, at 1:1 top and bottom; 360° at 1:1 is top and bottom, at 2:1 one eye, at 4:1 side by side.
4. **180° in the name and no shape:** side by side, as nearly all are.
5. **Nothing in the name, but a shape:** 2:1 is 180° side by side and 1:1 is 360° top and bottom, as XBVR reads them.
6. **Else** all left empty and `is3d` false, as StashVR sends it: also `360` alone, and any other shape, such as a flat file's. DeoVR then keeps its own button for the
   Projection, which it hides when it is told one.

- **StashDB's Tags never state a Projection.** They describe a Scene, not the file; a fork of StashVR gave up going by such Tags. They only hold rule 5
  back: on a Scene tagged `360°`, `Fisheye` or with a lens's angle, and on one that is a VR Scene by `3D Available` alone.
- **DeoVR keeps the Projection a title was first opened with,** and later answers do not change it. As any but the common one is in the title,
  a corrected answer is a new title. Nothing has to be remembered for that. As built (#276): but for a guess of 180° side by side that is withdrawn
  to "not known": both have the bare title, so DeoVR may keep the old Projection until the person sets it with DeoVR's own button. A mark for "not known" was tried and taken out: it would be on many titles, and tells nobody what to do.
- **Versions that differ in Projection:** all is left empty, as DeoVR takes one for the Scene. XBVR came to the same.
  As built (#258): a version of which nothing is known counts as 180° side by side. Beside such a one it changes nothing; beside any other, all is left empty.
  As built (#276): one of which something is known that is not 180° side by side, though no rule fits it, counts as differing from every other: a file measured flat (1920×1080), or `360` alone. Before, a flat file beside
  `Lake.VR180.2880p.MP4` was wrapped as a dome.
- **As built (#258):** a file's own name is read first, then its Release's. `FISHEYE` without its number is a mark in capitals only, as it may be a word of a title. The marks that make a Local Scene a VR Scene
  are a lens, an angle with a layout, and `VR180` or `VR360`; a bare `180` is none. A title that says the same itself, as a Local Scene's made of its file's name does (`Harbour 360 TB`), gets no mark (#262). The marks in titles are `[MKX200]` and the other lenses, `[360 TB]`, `[360 SBS]`, `[360 mono]`, `[180 TB]` and `[180 mono]`.
- **As built (#258), the library's titles** need the stored Releases of every Scene listed. With every storage key full that took 2.5 s for 500 Scenes, so it ends when the library's time does ("The lists"); a Scene
  not reached by then has its bare title there, and its marks when it is opened.

### Which Release on a PC (`playback/pc-order.ts`, `playback/vr-play.ts`)

The `play` route notes the Scene as asked for by a VR player, as `playback/away.ts` does for a Play from away, and `handOrder`
then sorts inside each tier (ADR-0007), so that what can start at once still comes first: MP4 before other or unknown types before MKV; HEVC before H.264 wider than 4,096; AV1 and 10-bit H.264 last. Only a name can say
the codec, as Ether's probe does not. A Local file still comes first.

**One file for the whole Play.** Ether resolves again for a range asked for more than 15 minutes later, and a better Release found meanwhile would
answer with the bytes of another file. So the note keeps the Release put first, and it stays first until 6 hours after the last range, or until it is put aside.

**As built (#257): the player's Play has a source name of its own, and `handOrder` is not touched.** Ether keeps one answer for a Scene for 15 minutes and gives it to every
app, and is not told who asks: an order made for a VR player would have been StashFlow's too, and a VR player would have been given the MKV StashFlow had just opened. First in the order
was not enough for one file either: Ether may open a higher picture that was found since, or a later Release while the first is slow. So `play` names the source `vr`, which Ether keeps apart from
the Scene's own answer, and `resolve` answers that name with one file and notes it: once for a Play, and again each hour it goes on. A range further in names the file itself
(`vr-r-…`), so that it is that file or nothing, also when the Scene's list has lost it. Put aside, a Release is not started again, but a Play of it is not cut off.

**What it costs: the next Release is tried at the next request.** Ether opens a named source alone, and has no way to ask for a fall-back in an adapter's reply. A press on a file that does not open
gets the next one if Ether asks again in that press, else at the next press; when none opens, the Scene is searched for afresh, as after any Play.

**The versions** are the stored Releases and Local files, five at most, each an encoding of its own with one source and a name such as
`MP4 HEVC 3840p 9.1 GB`. The first of them is what `play` tries, and falls back from as above; a picked one is opened alone.
**That first one is sent first and again last:** XBVR and StashVR do not show which of several DeoVR starts with, and StashVR's author, who
moved the original to where the player starts, put it last for DeoVR and first for HereSphere. With one version there is one encoding.

### Pictures

The source's own https address: DeoVR shows no picture over http from another machine since 13.17. ThePornDB's JPEG or PNG is taken before its WebP.
StashDB gives a JPEG, or WebP for what was uploaded as PNG, and does not say which. A Local Scene that is no Catalogue Scene has a frame or card
only through Ether, so on a plain http address its picture is left empty and its title stands alone; it is sent when DeoVR reached Ether by https or `localhost`.

### Previews

As built (#267): `videoPreview` is the Scene's trailer, an https address of a video file on its Studio's own server, which ThePornDB's REST API gives for about
three Scenes in ten (`theporndb/trailers.ts`). A Scene without one has no such field.

- **In the Scene alone, not in the library.** DeoVR documents it for a Scene written out in full; the library's short form, which is ours, has its four fields and
  `video_url`. StashVR and XBVR send it there too. DeoVR shows it as the cursor is on the Scene in the list, so it has to have asked for the Scene by then, as it was seen to.
- **DeoVR loads it from the Studio's server,** which so sees the Viewer's address. It has no token of the Viewer's to send on (ADR-0011). The plugin neither
  fetches the clip nor tries it, and the library and a Scene ask nobody for one.
- **Kept from ThePornDB's walk** for VR Scenes alone (`hasVrTag`), beside the items, as most of those came by GraphQL, which has no trailers, or are StashDB's. One is
  kept as the StashDB Scene's where the ThePornDB one was Merged into it or the index has one that is surely the same (`IndexView.stashDbTwins`). A twin StashDB adds only after the
  walk read the page has none until the two are Merged.
- **What it takes:** no key more; 2.0 MB for 13,400 trailers, a third of 40,000 VR Scenes, 3 MB at most, of the 50 MB Ether gives. A page of
  25 VR Scenes with nine trailers has nine more reads and nine more writes of storage, beside some 80 reads: 2 ms more on 2 to 4 (Node on a Mac, storage in memory; not timed in Ether's engine). Of the
  walk's 108,000 pages (2.7M Scenes) some 1,600 are of VR Scenes, and the walk asks for one each 3 s.
- **StashFlow is given none** (`paths.preview` stays `null`) until it stops sending its Ether token to other servers: 1.48.0 opens that address with it, whichever server it is on
  (`docs/scene-index/spec.md`, "A Scene's trailer").

### Who can reach it

`none_lan` goes by the address a request comes from (`LocalClientNet`, Ether v0.4.2-beta.10). As tried (#262) with Ether's own image in Docker 29.10, a caller at 203.0.113.9
and one at 192.168.177.30, and nginx in front; what an Owner must be told:

| Ether | A request from outside |
|---|---|
| On the machine itself, or in Docker with host networking | refused (read in Ether's source) |
| In Docker behind a bridge that keeps the caller's address (usual on Linux) | refused, 401; the caller at home 200 |
| In Docker where that is hidden: Docker Desktop, rootless, Docker's own proxy process | **taken for home**. Docker Desktop on a Mac gave everyone's address as 192.168.65.1; rootless, and the proxy process for IPv6 callers of an IPv4 container, as Docker's documentation has them, not tried |
| Behind a proxy Ether was told of, that names the caller | refused; at home let in. A forged `X-Forwarded-For` changes nothing |
| The same, but the proxy itself is where addresses are hidden (Docker Desktop, rootless) | **taken for home**: it names 192.168.65.1, all it sees |
| Behind a proxy Ether was not told of, that names the caller | refused, **and so is everyone at home** through it |
| Behind a proxy that does not name the caller, as nginx does not unless told to | **taken for home**, told of or not |

**Where a Mac is unlike a Linux server:** Docker Desktop hides callers from the Mac and the network behind it, but inside its Linux the bridge works as on any server, so the refusals were seen with callers in that Linux.
A refused browser shows a question for a name and password (`WWW-Authenticate: Basic`), or "unauthorized"; no answer to it lets anyone in (tried with the owner's). Ether's console offers to trust a proxy it has seen, by a button.

Tailscale's addresses count as home. So the guide says, beside the switch: type the home address into DeoVR, not the public name; if Ether is
reachable from outside, close `/deovr` in the proxy, and do not forward Ether's port straight to a Docker that hides addresses; then
open `<public address>/deovr` on a phone with Wi-Fi off, which must be refused. A Viewer made for the headset, with Rules, limits what is shown.

### Diagnostics

The last 50 rows of requests of a VR player: when, what (library, Scene, file), method, player's name (`User-Agent`), the range asked for, the answer and
how long it took. No titles, no addresses of people. Kept for a week.

As built (#261, `vr/asked.ts`): requests alike are one row, with a number that is the least there were, as several instances of the plugin answer and each writes seldom. What Ether refuses before the plugin
(off, no Viewer, not at home, its limit) is not there. **A player that hangs up on a file is not seen either:** the plugin's answer hands the file to Ether at once, and Ether does not say what came of it. So "a request that ended early" is read off
the same file asked for again sooner than the 18 s Ether may take, with nothing read of it in between.

## The ten unknowns

Each is to be read off Diagnostics and the picture on the first evening in the real player. What is still open is a list to go through in issue #254, in the order it is met; 3, 8 and 9's address need no trial.

| | Not known | Chosen, to work either way | What would show it wrong |
|---|---|---|---|
| 1 | Whether a bare http address with a port opens the library | The guide gives the bare address, then the same with `/deovr`; both answer | The page shows text or Ether's console, and Diagnostics has no request for the library |
| 2 | Which pictures show | https from the source, JPEG or PNG before WebP; none over http | Blank tiles: all (the address), or some (WebP) |
| 3 | Whether redirects are followed | None is sent | Cannot be wrong |
| 4 | How long DeoVR waits for a file or a library | A library in 5 s, where XBVR's users lived with 7 to 14; a file as soon as Ether has it, 18 s at most; the search outlives the request | The same file asked for again within 18 s; the end of a request itself is not seen ("Diagnostics") |
| 5 | What a 503 shows, and whether pressing again asks again | The search is kept, so a second press plays at once; the title says the Scene was not Available | No second request in Diagnostics after a second press: then the clip |
| 6 | What a PC decodes (MKV, 10-bit, AV1) | MP4 with HEVC or H.264 first; others last and named | A black picture on the first version and not on another |
| 7 | The best resolution for the PC | No ceiling: Play's tiers as they are, every height in the menu | Dropped frames at 6K or 8K: then a setting, as for away from home |
| 8 | Whether a Projection is still remembered by title | A title carries any but the common one | Only a guess withdrawn to "not known" stays; the marks could go if it is not |
| 9 | Seeking after a long pause; whether the address is kept | An address that holds for good, with nothing in it that lapses; with the lock, for a day at least | A seek after an hour that fails |
| 10 | HereSphere's own API without Ether passing its version header | Only `/deovr` for now | HereSphere shows no library there |

Three more came up in reading: whether DeoVR posts its sign-in as the two servers read it, and keeps it for the next evening ("The lock"; Diagnostics has a `POST` for the library, and its answer); whether DeoVR asks about **every** tile or those in sight (250 in all fits both), and **which version it starts** (first and last are the same).

## Settings, set-up, Status

The plugin's settings are the name and password ("The lock") and, under What to import, **Hide VR Scenes from non-VR players** (the Owner, 2026-12-29 and 30; on as installed): `stash/rows-listed.ts` then leaves out of every
list, search and count of any other app each title with a VR Tag in any of its records, and the Local Scenes whose files' names say VR, whatever else would list them; the VR lists ask for their rows without it.
Vela's own library is Ether's, which has no way to keep an item from one app, so held VR Scenes stay there; its searches and pages bring in no more of them, and the plugin's own Scenes page there does the same (`docs/scene-index/spec.md`, "Vela"). Ether's Apps has the switch and the Viewer; its card also says to sign in with a viewer account, which is wrong here and Ether's own text. The setup wizard has an optional step for it (#291):
the way to the switch, what to type, and the name and password. A library a player is let in to does the step Connect an app, and a file
it asks for does Play a Scene once Ether is handed sources for it, as for Kodi. The user guide has a page's worth:
switching it on, who can reach it, what to type, Microsoft's HEVC extension with "Direct Show" off for 8K, and the titles' marks.

## Out of scope

- **HereSphere's own API** (ratings, Favourites, resume, search): a later ticket. The API asks for a reply header Ether drops. No request to Ether is filed yet.
- **PLAY'A:** a later ticket. It can sign each person in with the Ether we have.
- **A sign-in for each person** in DeoVR or HereSphere: needs a change in Ether. The lock is one for all.
- **Resume, plays and ratings from DeoVR:** it reports nothing, so a Play there is not in Watch history.
- Seek pictures (no source for a Scene not played), previews of our own making for a Scene without a trailer, passthrough, funscripts, subtitles, transcoding, DLNA and WebDAV.
- DeoVR's new app: its staff say it has no library of this kind. If Classic ends, HereSphere is the way on; the lists, Projection and Release order are kept apart from DeoVR's shapes for that.

## Tests

Through the plugin's own requests on `MemoryHost`, as elsewhere; Projection by a table of names and shapes, with the names that nearly fit.
**A stand-in for DeoVR** (`compat/vr-player.ts`) does what the player is known to do: it asks for `/deovr` with DeoVR's `User-Agent`, asks for every Scene at
once, takes a value of the wrong kind or a picture not on https as DeoVR does, starts the first or the last version, reads a file's head and then
ranges, gives up after a time it is told, presses again, and seeks after a pause. It runs against the same `MemoryHost`
in `npm test` and against a throwaway Ether with a stand-in for StashDB and made-up videos. It knows no more than we do: it proves the plugin keeps
to what is written here, not that DeoVR does.
As built (#256): `node compat/vr-ether.ts` is the run against a throwaway Ether, and `node compat/vr-player.ts <address>` asks a running one. In `npm test` Ether is stood in for by
`src/testing/deovr-door.ts`: its limit, the headers it passes on, its 18 s and its ranges.

As built (#278): it signs in as DeoVR is documented to, and `compat/vr-ether.ts` ends with the lock set, changed and cleared in the settings, then looks for the name, the password and the codes in what Ether wrote down.

## Measured

The library (#259), on a throwaway Ether v0.4.2-beta.10 (SQLite) with a copy of a real Scene index: 942,840 Scenes, about 42,000 of them VR Scenes. Everything asked
of StashDB was made up. The Viewer has 400 Scenes watched or rated, 43 Favourites and 10 saved filters, so all 25 lists have Scenes. The titles' marks
were not in it yet: they take what the lists leave of the 4.5 s.

| | Median | 95th percentile | Longest |
|---|---|---|---|
| The first after Ether starts (20) | 3.4 s | 4.0 s | 4.0 s |
| The next ones (120) | 0.8 s | 1.3 s | 1.5 s |

- **The Mac was busy** with other work all the while (load average 24 to 30), so a quiet one is faster. Of the 20 first ones 14 had all 25 lists, and 6 had 16 to 21, as 3.5 s had passed.
- **Before the held VR Scenes were read once** (`MOST_HELD`) 14 of 20 first ones had 4 to 17 lists, though the Mac was busier still (30 to 89), Ether had just started and 500 Scenes were listed: 500 trending ids looked up in the whole index took 0.5 to 0.9 s.
- **The task's first run** found none held and fetched 913 Scenes for this Viewer in under 2 minutes, in steps of 1.5 to 7 s, with sources that answer at once. Real ones take longer.
