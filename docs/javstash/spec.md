# JAVStash as a Catalogue source

Decision: `docs/adr/0012-javstash-catalogue-source.md`. What it stands on: `docs/research/javstash.md`. The Owner
decided most of it on 2026-12-25 and asked for the build on 2026-12-28.

## Problem

A Viewer who looks for JAV finds little: StashDB holds about 22,000 titles, and ThePornDB's come only by the day or a
search. A Release or Local file named by a product code is often a title neither knows.

## What a Viewer and an Owner get

1. An Owner with a JAVStash key saves it beside the others in set-up, alone or with any of them, and is told whether JAVStash accepts it.
2. JAVStash has the options StashDB has: how many recent days Ether holds ahead, and What to import. ThePornDB's JAV switch stays its own.
3. Lists, searches, filters and sorts cover every JAVStash title, by title, code, Performer, maker or Tag, in Japanese or Latin letters.
4. A title several sources hold is listed once, as JAVStash has it.
5. The Owner chooses the language: English titles and Tags where StashDB or ThePornDB has them and names in Latin letters, or all as JAVStash has it. A search finds either.
6. A Release or Local file named by a product code is Matched to JAVStash's title.
7. What is trending on JAVStash is in the Trending Group, beside StashDB's.
8. Status says how far JAVStash's index and import are, and what to do when its key is refused.
9. Nothing changes for an install without a JAVStash key.

## JAVStash's rules, and how each is kept

From JAVStash's Discord, 2026-12-28. Breaking one loses access at once, so the client keeps them (`src/javstash/client.ts`): no caller can go round it.

| Rule | Kept by |
|---|---|
| Name yourself in `User-Agent`, as `myscript/0.6.7 (user: your_javstash_username)` | Every request carries the plugin's name and version and the Owner's username, read once with the key (`me { name }`) and kept |
| No commercial use | The plugin is free |
| No `searchPerformers`, no `searchScenes` | A request whose query names either, or the older `searchPerformer` and `searchScene`, is refused before it is sent. Words are answered by the Scene index, a code by `queryScenes(code:)`, a Performer's Japanese name by `queryPerformers(names:)`, their Latin one by the index too. `queryStudios` and `queryTags` are not barred |
| At most 60 requests a minute | Each request is counted before it goes, over the whole pool (`src/javstash/minute.ts`), and there are never more than 54 in any minute. What somebody waits on goes at once; Background work's go one each 2.4 s (`src/pace.ts`), and none while the minute has 27 |

Filling the index takes about 900 requests of 500 Scenes, some 40 minutes, once an install; then only what changed.

**A key JAVStash rejected is not sent again for a day,** as asking on and on with one could cost the Owner their access (`src/javstash/rejected-key.ts`). The client itself
refuses every request, pictures too, whoever asks and on whichever instance. Till then JAVStash counts as not asked, as with its card off: lists have the Scenes Ether holds, and the sync, the histories and the walk wait where they are. Only the Owner's test (the card's,
set-up's, the plugin's) is sent all the same; one that is accepted ends it, and another key is asked with at once. What counts is a 401 to a query, "not authorized" in its answer, or no user of the key. A
picture's 401 does not: it is asked for without the key. That the key is rejected is said until JAVStash accepts one or another is saved, however long ago
it was: one record (`isRejected`), read by `sourceKeys` (`status/setup.ts`) for set-up, Status, Test, health and Needs attention, in one sentence (`JAVSTASH_KEY_REJECTED`). An import the key stopped goes on once one is
accepted, from the page it was at. Three days with the first import, a Favourite's history and the walk under way, 40 covers looked at each minute, new Releases, files and
lookups: 3 requests, where each finding out for itself made 503.

Its pictures are on its own host, so they keep the same rules: the few that are asked for are fetched by the plugin, named and counted, and kept ("Pictures", below).

## How it works

### Asking (`src/javstash/client.ts`)

JAVStash runs stash-box, so `createStashDB` asks it, told its address and its name for messages, over a fetch that counts each
request and names the plugin. A 429 or `Retry-After` rests every instance, as ThePornDB's does.

### Ids and the source (`src/javstash/source.ts`, `catalogue/`)

`javs-` before every Scene, Studio, Performer and Tag id coming in, taken off going out. `CatalogueSourceName`,
`sourceOfId`, `catalogueSources` and `index/ids.ts` learn the third.

As built (#301):

- **The prefix is put on and taken off around the whole client** (`withJavStashIds`), so `rowsByDate`, `edits` and every other method speak the plugin's ids.
- **JAVStash answers for its ids** (`CatalogueSources.forId`), and since #305 is in `CatalogueSources.list`, which the feed and the folder scan ask.
- **A looked-up Scene is a `held` row of the Scene index** until the index walks JAVStash. The index's packed ids have a shape of their own for `javs-`, and an index written before is read as it is.
- **Its Performers' and Studios' own pictures show in the apps' lists and pages of them** and on a Scene's page (#324, "Pictures"), not in Ether's Performers tab.
- **A file's hash is not asked of it.**

### Pictures (`src/javstash/shop.ts`, `cover.ts`, `covers.ts`, `covers-task.ts`; #310)

**A title's cover shows on the first look,** as StashDB's does (the Owner, 2026-12-28: nobody comes back to look again). There are two kinds.

**1. The shop's own jacket picture.** Most titles have a page of DMM among their `urls`, 276 of 300 (2026-12-29). Its picture is at a fixed place for each of its ids; the first of these pages it has counts:

| The page | The picture |
|---|---|
| `www.dmm.co.jp/mono/dvd/-/detail/=/cid=<id>/` | `pics.dmm.co.jp/mono/movie/adult/<id>/<id>pl.jpg`: there for 176 of 176, about 800 × 538 |
| `video.dmm.co.jp/av/content/?id=<id>` | `pics.dmm.co.jp/digital/video/<id>/<id>pl.jpg`: 212 of 216, the same size |
| `video.dmm.co.jp/amateur/content/?id=<id>` | `pics.dmm.co.jp/digital/amateur/<id>/<id>jp.jpg`: 54 of 54, 300 × 300 |
| `r18.dev/videos/vod/movies/detail/-/id=<id>/` | as the second, a guess: its id may be of any of the three |

The database's page counted first at the beginning, as the download's, and 64 of the 300 showed "Now printing": all 54 of the amateur ones, and those sold as a disc alone, whose id there is the disc's.

It goes into the item's `art` as an address, as StashDB's and ThePornDB's pictures do, with the size of JAVStash's own picture, which is of the same jacket. Ether fetches,
caches and serves it, to its own pages, Vela and StashFlow; Kodi and VR players load it from the shop, as they do ThePornDB's. JAVStash is asked for nothing. It needs no network permission: Ether
fetches an item's artwork from any public host (`ArtworkNetworkPolicy`, `plugins/host.go`, v0.4.2).

- **MGS's picture** has the maker's folder in its address, which no field gives: never guessed. Its titles, and those of sites that sell their own (some 3% of titles by their codes), are the second kind.
- **For a title without a picture yet** the shop redirects to one that says so (`now_printing.jpg`), and Ether keeps it under the title's address. It asks again
  at the first look 30 days later (`urlCachePolicy`, `artwork/provider_cache.go`, v0.4.2); that look still shows the old one, the next the cover. StashFlow keeps what it was given for a week besides.

**2. JAVStash's own picture,** where no shop's is known. Only the plugin asks for it, by its name, counted, with no key: only `https://javstash.org/images/<uuid>`, at a width of 600.
The item holds no address of it, as Ether would fetch that itself, under its own name and uncounted. Its hints name the picture (its id and size), and its `art` is a `blobRef`, the plugin's copy in Ether's cache, once there is one.

**The app's own request for the picture fetches it** (`coverReply`), keeps it and answers with it:

- **It waits 8 seconds at most.** Ether answers apps on at most three instances and gives a request 30 s, the wait for one included. So a request that waited 15 s for its instance
  asks nothing, and after a picture that did not come none is asked for during a minute.
- **Several requests for one picture are one of JAVStash's:** the others wait for its copy.
- **40 at once fit in a free minute.** While the index is being read some 27 do; Background work then stands back, and the other 13 fit within half a minute.
- **One that cannot be had now is an error that says not to keep it** (504, `no-store`), and the app shows its own blank card. Not a plain picture: StashFlow keeps any picture it is given for a week by its address,
  whatever the headers say, and asks again after an error when it next draws the card, 30 s later at the soonest. So the address never changes.
- **Kodi asks the plugin for no picture,** so its list fetches those it lacks, six at once, within the 3 s it gives pictures: 18 when six take 0.9 s. The next list has the rest.
- **An answer that is no JPEG, PNG, WebP or GIF, or is over 2 MB,** is noted on the item as none, and not asked for again for a week.
- **A 403, a 429 or a `Retry-After`** rests every request to JAVStash. Each rest is a KV key of its own, never written again (`pace.ts`), so an answer to a request sent beside the refused one cannot end it, on any instance. Of requests
  sent side by side the refusals are heard first, and nothing is sent after them but what was on its way.

**3. Its pictures of Performers and Studios** (`people-pictures.ts`, #324), fetched as the second kind are, by the app's own request, and counted in the same 54 a minute:

- **A row's picture is a link of the plugin's** that names it by JAVStash's id. Its address on JAVStash is dropped as the list is read (`kept-lists.ts`): neither storage, an app nor Ether has it.
- **Where the copy is** is kept with those of StashDB's images (`images/<hex>`), as no item of Ether's is a Performer or Studio. The copy stays while Ether's cache keeps it.
- **A list's pictures stop at 45 in a minute,** so that the page one of its rows is opened on has its own at once: that link says it is for the page. The rest of a list are 504s until there is room.
- **On a Scene's page** its Performers have theirs as on their own pages (`stash/scene-portraits.ts`): one request reads them all, with their birthdays. StashFlow 1.48.0 draws no Studio logo on a Scene.
- **On a card of a list of Scenes** StashFlow draws three (`ScenePerformerAvatarRow`), 120 for a page of 40, which the covers would pay for. So a card has only those whose copy is kept: of a Performer whose
  own or Scene's page was opened before, or whose picture was fetched ahead. They ask JAVStash nothing. Where the copy is stands beside whose it is (`javstash/portraits/<hex>`), so a list reads 16 keys at most for them.
- **Those most looked at are fetched ahead,** below.
- **A row without a picture says so,** and one with an SVG alone too, which the plugin does not convert. One JAVStash had not, or that cannot be shown, is noted for a week (`javstash/pictures-lacking`), and its rows say it has none.
- **A person surely StashDB's too** has StashDB's picture, when it has one.
- **Kodi's list** fetches those it lacks, six at once, in what is left of the 3 s it gives pictures.

**Background work fetches the covers ahead** for the Scenes Ether holds (`picturesTask`), one a turn of its pace, so that they are seldom waited for, and so that Ether's own pages
and Vela have them: those read only the item, and show the poster Ether draws until then. Never for the titles of the index. It goes through the items once after any was written without a copy. A later write of the Scene keeps its copy (`upsertScenes`).

**It fetches ahead the pictures of the Performers and Studios most looked at too** (`people-task.ts`, #342), one a turn of the same pace. An app that opens a second new list within the minute is past
the 45, and without this every card of it would be blank.

- **Who they are** the lists' own table says, once a day, from when JAVStash's walk is over and the lists are counted: the Viewers' Favourites, up to 300 of a kind, then the 2,000 Performers and 500 Studios
  with most Scenes, a hundred of each in turn. One StashDB has too is passed over, as its row shows StashDB's picture; where StashDB has none, JAVStash's comes at the first look.
- **How many:** the 500 Performers with most Scenes are 36% of all appearances on JAVStash's Scenes (2026-12-28, by their counts); from how the counts fall, 2,000 are about 60%, and 1,000 more would add 7%.
  In the sample of 5,000 Scenes 250 Studios have 98%.
- **Which picture is whose** is asked for a hundred at once, and each person once (`javstash/people/asked`): the table has no pictures, and the task that fills it is not touched.
- **At first** 25 requests and up to 2,500 pictures, about 1 h 45 min at 25 a minute. **Then** each day those new among them: a request or two and their pictures, and none when nobody is new.
- **Their limit is 192 MB,** beside the covers' 512 MB: 2,500 of 60 KB, by estimate, are 150 MB. A picture Ether's cache has dropped is never fetched ahead again, only when somebody looks.
- **The covers of Scenes go first:** while one is to be fetched, no person's is. A refusal rests this task as it does the covers'.
- **Nobody is lost to an outage:** a picture that did not come (a 403, a 5xx, no answer) is put behind the others and tried again after six hours, until it comes. While the site rests (429) it keeps its place.
- **A list has the minute while it is scrolled:** for two minutes after a page with a new picture was opened, only that list's are fetched. Before the first such page this task may have had its 27 of the minute, so of that page as few as
  18 new pictures come at once, not 45.
- **Where nothing is lacking** a page of a list writes nothing: whose picture was fetched ahead is one read an instance a minute.
- **A list somebody opens goes before the rest of these** (`noteLooked`): the rows of the other pages in the same hundred, and, once the last of those pages is opened, the next hundred rows, each time one request
  whose answer those pages are then given from; and the pictures of them all. So it is at most some 100 pictures ahead. Tags have no pictures, and their rows are asked for so too. The 27 a minute of Background work count what the apps were sent, so in the minute of a page of 40 new pictures it fetches none.
- **Who scrolls fast past what is kept** sees blank cards from the 46th new picture in a minute on. StashFlow 1.48.0 (`stash_image.dart`) asks for a refused one three times within half a second, shows its placeholder, and asks again
  only when it draws the card again, 30 s later at the soonest: after scrolling away and back, or opening the list anew. Nothing on a card that stays on screen asks by itself.

**What is kept has a limit.** Ether's cache gives a library 2 GiB, or less when the disk is small, and drops what was opened longest ago first; the covers of
Scenes that left go that way. Fetching ahead stops at 512 MB of copies, and never fetches again what Ether has dropped, so it cannot go round in circles. A cover
somebody looks at is always fetched.

### Kept in step (`catalogue/stash-box.ts`, `catalogue/job.ts`, `stashdb/history.ts`; #303)

Recent days, the hourly sync, Favourites' whole histories and Scenes looked up are StashDB's tasks, told which
stash-box they ask. The index's walk is StashDB's, at JAVStash's pace. New Scenes are not among JAVStash's edits: they and changed
ones are read by `UPDATED_AT`, and the edits say only what was deleted, Merged or renamed.

As built:

- **`StashBox` is what differs:** the key, the card, the client, the page sizes, the pace, and how the walk stands. The rest is one
  implementation. Each source has a task, a run and a state of its own, so one that rests or refuses its key holds up nothing of the other.
- **The first import waits for Start importing,** one button for StashDB and JAVStash. A JAVStash key added to an install that runs fills the index at once;
  its days wait until the button is pressed again.
- **What changed is read once,** by the sync, for the index and for Ether: into the index every Scene, into Ether those of the days to import and those held.
  Each sync reads on from the start of the one before, a little earlier, and not from the newest Scene seen as StashDB's does: JAVStash adds many at once and
  then none for hours, and those would be read and written again every hour. The index's task only walks, and asks for the trending titles. With 0 days to import, or before the button, the sync begins once the walk has finished.
- **A Scene dated after today is kept as its id and date** (#333), and asked for by id once its date has come, 40 in a request and only when one is due. JAVStash dates about a third of its new titles
  ahead: 901 of 2,726 on 2026-12-28. It is written as a page's Scenes are, so the under-18 rule and the English words count as they stand that day. Turning on "List Scenes before their release date" asks for all of them, a request a step: about 23.
- **A Scene JAVStash deletes leaves Ether too.** One with a Local file becomes a Local Scene, as StashDB's do.
- **A Favourite's history** is of a Studio, its makers' labels among it, or a Performer, by JAVStash's ids. The Packs of JAVStash's Favourites are not looked for.
- **Removal** counts a Scene by JAVStash's days to import or the Rolling window, the longer. The Tags and Studios left out reach JAVStash's older Scenes as they do StashDB's.
- **The sync asks no names of sister Studios** (`withoutSisters`): they would be requests more, for what only Matching by Studio reads.
- **A request whose turn has not come is no failure:** the step comes back at its turn, and no retry is counted.
- **The edits are read in one walk, of every kind, with no count** (both sources, `stashdb/sync.ts`). Asked for seven kinds one after the other, each with its count, StashDB read through all its edits for
  each: it has an index of when an edit was closed and none of its kind. On 2026-12-29 its merged Tags did not come within 30 s for hours. Measured that day: the 500 newest edits of every kind 0.8 to 1.6 s;
  500 merged Tags 3.2 to 3.9 s, and with their count 4.2 to 15.8 s. StashDB closes about 1,000 edits a day, JAVStash 100 in 3.5 days, so an hour's are one page.
- **Edits, or one re-fetch, that are not answered for are left to the next sync** (both sources, `catalogue/left-for-next.ts`): the sync that waited for the merged Tags brought in no new Scene. After five retries it asks whether the source answers at all: if so the run goes on without
  them; edits keep the time they are to be read from, and are tried once each sync, by the smallest page. If not, the run waits as before. The changed Scenes are never left.
  A re-fetch left takes the run's others with it, unasked and ahead of it: a sync spends itself on one, and the next begins with another.

What it asks JAVStash, by the tests with its fake:

| When | Requests |
|---|---|
| An hour in which little changed | 2: one page of changed Scenes, and one of edits |
| A day | 2 each hour, one for the trending titles, one for those of them to be Prepared ahead, and one for the Scenes whose date has come: 51 |
| The first import of 30 days, at 150 Scenes a day | 9 pages of 500, and once the username: 10, 2.4 s apart |
| A Merge or rename there | One or more besides, to read again the Scenes it touched |

The Scenes a Viewer looks up, covers and Favourites' histories come besides.

### Performers, Studios and Tags (`src/directory/`, `stash/directory.ts`; #324, #326)

They are in the one list of every source (`docs/scene-index/spec.md`, "The lists"), alone or beside the others: who is in it, the order, the search, the filters and every number come from the
plugin's own table, and JAVStash is asked only for the details of the rows a page shows, in one request.

- **A page asks for its own rows alone** (#354): stash-box looks them up one after another, some 40 ms each, so a page of 25 that asked for the hundred about it waited for a hundred: 1.3 to 4.6 s of JAVStash's. Background work asks for
  the rest ahead ("Pictures"). Nothing that is counted is asked for, as the table has the numbers: a Performer's count of Scenes was half of such an answer's time. A Studio's number of Performers is 0 in a list, as ThePornDB's is, for which no
  app has a place there.

- **A name is found** in Japanese or Latin letters, and so are a Performer's other and former names: every Scene JAVStash gives tells its Performers' aliases. Of a Studio and a Tag the walk tells the name
  alone: Background work asks for a Tag's others (100 in a request), and a Studio's come when it is opened.
- **The same person, once:** when JAVStash links to them on StashDB or ThePornDB; or a name or alias agrees, and so do the whole birthday or a web address. A shared name alone
  is not enough, and then both are listed, so that nobody's Scenes are lost. It is decided for everybody in Background work, and a star then brings the history of both.
- **The same Studio or Tag, once:** when the name is the same letter for letter, or, for a Studio, when a name and the web address agree. The walk brings no
  web address, so where one alone would tell, JAVStash is asked for those Studios by name, 25 in a request, each once.
- **Sorted by the name shown** ("The language"): a change of the setting puts the table in the other order in one step, with nothing asked.
- **Their pictures** are the third kind below ("Pictures").
- **While JAVStash rejects the key, or its card is off,** the lists are of the Scenes that are still listed: of JAVStash's those Ether holds. The rows show what the table has.

What it asks JAVStash, by the tests with its fake, for lists of 25 rows a page:

| What a Viewer does | Requests |
|---|---|
| Opens Performers, Studios or Tags, in any order | 1 |
| Scrolls ten pages | 1 and 2 to 3 by Background work, or 10 when it comes to none of them |
| Opens it again within 10 minutes | 0 |
| Searches by a name in any letters, sorted or not | 1 for each hundred shown |
| Sorts by what only JAVStash can tell, with no StashDB key | 1 more for each hundred gone through |
| Opens one Performer, Studio or Tag | 1, and none for the numbers |
| Looks at 25 rows of Performers or Studios for the first time | 25 more, one a picture |
| Looks at them again, or at those fetched ahead | 0 |
| Opens the first page of a hundred rows | 1 more, by Background work, for the rest of them: opening those pages then asks none |
| Opens the last page of a hundred rows | 1 more, by Background work, for the next hundred |

### What a page asks (`src/lookups/by-id.ts`, `javstash/stretch.ts`, `stash/source-lists.ts`; #341, #354)

The Scene index says which Scenes a page has, and those Ether does not hold are asked of JAVStash by id, 10 in a request, side by side, or 40 in one by Background work. stash-box looks up each `findScene` of a request by itself, and
the Scenes of a list together. Measured on 2026-12-28, for 25 Scenes with every field: by id 2.2 to 3.8 s; as a list by Studio 0.9 to 1.3 s, by Tag 1.1 to 1.5 s, by date alone 0.9 to 1.1 s, by Performer 0.7 to 1.9 s.

- **Scenes that lie together in a list of JAVStash's are asked for as a stretch of it** (`queryScenes`, newest first, from the day after the newest of them). The lists are those the page is of, by a Performer, a Studio or a Tag,
  and all of JAVStash's by date. The index says how many Scenes the stretch has: it is asked for only when at least 5 of the page's are in it, and it has at most one and a half times as many Scenes as those: at twice as many it took longer than by id.
- **The others go by id side by side with it:** those with no date, or that the list lacks. A random page, a search, the newest of all JAVStash's (some 150 a day) and a Studio that brought out dozens of titles on one day go by id, as before.
- **The page is the index's either way.** Of a stretch only the Scenes asked for are taken, by their ids, so the order, the total and what is left out are not JAVStash's to change.
  Each Scene passes the same under-18 rule as one asked for by id.
- **A Performer or Studio shown as StashDB's** is asked for by the id JAVStash has for them, where the two are known to be one. A Tag of StashDB's is not: its name alone is known on both, so such a page goes by date or by id.
- **A stretch is waited for 5 s, and never at the price of the page.** Those of 40 Scenes took 1.0 to 4.4 s; once under load one did not come in 50 s. One is asked for only when what it would leave is time enough for the same Scenes by id
  (1 s and 75 ms a Scene), and with 2.5 s of its own at least. After one that is late or fails where those by id then all come, the lists are asked for nothing for 10 minutes, on every instance (`javstash/lists-rest` in KV, written at no
  other time). Where those by id are late as well JAVStash itself is slow, and the lists are not to blame. At 3 s a healthy list of 40 Scenes set that rest, and for 10 minutes each page went by id, which took 13 s and failed at 17.
- **What comes in time is kept, whatever the rest does.** So those by id go ten to a request: forty in one came all at once after 5.8 s, four times ten after 1.5 to 4.0. A page that is out of time leaves the Scenes it
  lacks to Background work, before those of the page after, and the next ask has them or goes on with them; so do a search in Vela, which waits for 4 s, and a Performer or Studio opened there.
- **More requests than before in three cases:** a page by id is one for each ten of its Scenes, up to 4 for 40, but takes no more than a quarter of the room its minute has left, so that with room for few it is one of 40; a stretch that did not come is asked for again by id, which the 10 minutes keep from repeating; and so is what a stretch lacks that the index has there.
  The last is a Scene with a production date and no release date, which the index goes by and JAVStash's list by date has not, or one whose date has changed since. None with only a production date was seen on 2026-12-28.
- **No page has a hole.** Where JAVStash answers for some of a page's Scenes and not for others (a request failed, or its minute was full), the page stops at the first that did not come and says that it is not found yet, as when the time runs out;
  the next ask goes on from there. After two asks that get no further it goes on without them, and they are owed to the pages after, which begin with them
  as soon as they come. While JAVStash answers nothing at all, the Scenes held are shown, as of every source. Of what did not come Background work is left no more than the next page needs.
- **A Scene that always fails does not end the list.** Those given up on are noted for ten minutes (`scene-index/failing`): no page waits for them again, each asks for those it is owed in a request of their own, beside those of the Scenes it needs without them,
  and that they fail says nothing of JAVStash. Background work asks for them by themselves too. So one that always fails keeps from the list those asked for in one request with it, ten at most as a rule.
- **Vela's search and Kodi show what came,** the first as no page follows it, the second as it takes a page that is not full and asks no second time. Kodi's next page begins with what did not come, so that each Scene is there once, though those come after some that follow them.
- **The Studios beside one named after its parent** are asked for once a page.
- **A title with more than 256 Performers** has 256 in its item (`fitList`, `catalogue/item.ts`): with more Ether refuses it and every item written with it, so that a page with such a title never opened. The Scene index has them all, so the plugin's own lists and the under-18 rule go by everyone. Ether goes by
  the item: a Rule on a Performer, and Vela's Performer list, do not see the 257th.

On the test Ether with all of JAVStash's index and its key alone, 2026-12-28 (JAVStash's own speed varies twofold within minutes; "the rest" is the plugin's work, the index and the writes):

| First look at | Before | Now | JAVStash's part, the rest now |
|---|---|---|---|
| 25 Performers | 8.4 to 9.1 s | 1.5 to 2.2 s | 1.0 to 1.8, 0.4 s; 0.8 s on an instance new to them |
| 25 Studios | 4.7 s | 1.3 to 2.5 s | 0.8 to 1.7, 0.4 to 0.8 s |
| 25 Tags | 1.8 s | 1.8 to 2.8 s | 1.3 to 2.4, 0.4 to 0.5 s |
| A Performer's newest 25 | 8.3 to 9.5 s | 4.4 s | 2.0, 2.3 s |
| A Performer's newest 40 | 7.8 to 12.3 s | 4.2 s | 1.7, 2.5 s |
| The same, collections with hundreds of Performers | never | 8.4 s | 3.0, 5.4 s |
| A Studio's newest 25; 40 | 2.0; 3.0 s | 1.8; 2.5 s | 0.8, 1.0 s; 1.1, 1.4 s |
| By id, as while the lists rest: 25; 40 | 40: 13.0 s, or failed at 17 | 3.7 to 5.5; 5.6 to 8.6 s | 2.5 to 3.5; 4.1 to 5.0 s |

### In the Scene index (`src/javstash/index-task.ts`)

As built (#302): the walk is StashDB's (`catalogue/index-walk.ts` has what both share), as a task of Background work of its own.

- **A page is 500 Scenes,** and one that is late or too large is asked for in halves, down to 100. Each begins a little before the end of the one before, so all
  402,203 take some 900 requests. At one each 2.4 s, that is some 40 minutes, and what putting them in the index takes besides:
  5.5 s for each 1,000 at a request's priority and 1.9 s for their merge, three to five times that on the slow cores of a Mac (#336; `docs/scene-index/spec.md`, "JAVStash's walk").
- **It goes before StashDB's walk,** which waits while this one is getting on (`javStashWalking`, `catalogue/index-keeping.ts`), as ThePornDB's waits for
  StashDB's. Beside each other, StashDB's pages of a minute or more left it some 4,500 Scenes a quarter hour: 20 hours for all (the Owner's
  Ether, 2026-12-29). StashDB is still asked beside the lists till its own is over. One that stands still is not waited for.
- **Five pages are gathered in memory for one put,** so that a Scene is written to disk twice, as StashDB's is. A restart, or another instance taking the
  next step, reads again only what came since the last put; an instance that finds a gathering begun by another gathers half as much.
- **After the walk** the hourly sync keeps it in step ("Kept in step", above).
- **A row has what StashDB's has,** each Performer's birth date and so the ages among it, and two things to be found by: the product code, whole or
  without its hyphen (`sone718`), and the Performers' aliases, which is where their Latin names are. A search for a Performer StashDB knows
  also lists the JAVStash Scenes with that name among them. A Performer's own page lists those of them that StashDB has too, by its record of the title (below, "One title, once").
- **Japanese has no spaces,** so a run of its letters is kept as each two that stand together, and any part of a title, name or Tag is found (`index/cut-words.ts`).
  That goes by the letters and not by the source. A title that has all the pairs apart is found too.
- **Its size,** of made-up Scenes with titles of 48 Japanese letters (Node on a Mac): 427 B a Scene, 19 of them the aliases and 100 the pairs, or some 170 MB
  in all. The same with Latin titles is 159 B. Real titles share more of their pairs, so they should take less.
- **With StashDB's 200 MB and ThePornDB's 530 MB** that is about 900 MB of the 939 (896 MiB) the index may use of Ether's quota as installed (#313). Past it each walk stops, and Status says where the Owner
  raises the quota: a plugin cannot raise its own.

### By product code (`matching/jav-name.ts`, `javstash/by-code.ts`)

As built (#305). A JAV title is one of JAVStash's or of ThePornDB's JAV list (`SceneFacts.jav`). StashDB's Tag does not make one: Studios
that number Scenes their own way have it too. Of 5,000 of JAVStash's codes 4,999 are read (4,669 before); the last is `4017-238`.

- **A Play searches for the code,** and for a second spelling where that is other words to an indexer: without a shop's three digits
  (`259LUXU-1234`), without zeros beyond three digits, `FC2PPV-` for `FC2-PPV-`. A date and number go without the site's ending. Over the 5,000 titles that is 1.01 searches
  each where it was 3.94. A Pack is searched for only by a Performer's name in Latin letters,
  JAVStash's own or the one chosen of their aliases, of the title's first three, and not one word alone: six searches at most, after the code found nothing that starts at once, their answers kept a day. Played from a real Pack with
  Real-Debrid (2026-12-29): 15 s to find, add and read it, 6 s for the next titles in it. A title whose Pack has it as two files is refused for its length, as nothing plays the two as one.
- **A name is the title's when it has the code** and no other: any case, padding or joining, with a subtitle ending (`-C`, `ch`). Not a neighbour's, a part's (`-A`, `-2`, `CD1`),
  a range's, nor one with a second code. `LUXU-1234` is `259LUXU-1234`'s; `259LUXU-1234` is not that of a title written `LUXU-1234`.
- **A date and number** need the site beside them, by the code's own ending or a word it begins (`10musume` for `10mu`), or the Studio's Japanese name. With another site named, or none, it is no Match.
- **Without a code in the name,** a title in Japanese letters is never Matched; one in Latin letters (ThePornDB's) is judged by rule (f).
- **A new Release or a Local file with a code** is looked up in the Scene index, then by `queryScenes(code:)`: up to 20 codes and ids in a request, those of the
  names behind it among them, one a turn of the pace. A code JAVStash lacks is asked for again after a day. The rules above, and for a file the length, decide on what is found. A file is
  asked of StashDB by fingerprint and name first, a Release of ThePornDB's JAV list last.
- **The index is asked for whole words** (`ALSO_NAMED`), so `SIRO-1230` is no answer for `SIRO-123`. Where it has only titles that mention the code, JAVStash is asked for the code itself.
- **After a failure** (`javstash/at-rest.ts`) the feed and the scan go by one note of it. With a rejected key (above) all goes on as without a
  key. Out of reach or refused as too many: 20 minutes, from the fourth failure on an hour, or as long as JAVStash says. Releases with a code then wait in a list of their own, a day at most, and one is tried
  first; files whose name is surely a code, or whose code the index has, wait for a later scan, a day at most. Three days of failure, ten code names a half hour: 3 requests with a rejected key, 74
  without a connection, 145 when all is well.
- **Not found:** a new Release or file named `LUXU-1234`, as the index and JAVStash have only `259LUXU-1234` (a Play Matches it); a date and number the index lacks, as JAVStash is
  asked for whole codes; a code without a dash that is not at the name's start.
- **Not confirmed on JAVStash:** that `EQUALS` on `code` answers whatever the case, and what 20 in one request cost it.

### Trending (`catalogue/trending.ts`)

As built (#314):

- **One request a day** asks JAVStash for its 500 most trending titles, as StashDB is asked for its own. It is a step of the index's task, so JAVStash's key alone
  is enough, and it runs without room for the walk too.
- **A list for each source, put together as it is read:** one of each in turn, StashDB's first, of the sources whose key is saved and card on. The Group, the
  built-in saved filter, the word `trending`, the VR list and the ten Scenes a day Prepared ahead all read that one list.
- **The Group and the filter** are "Trending on StashDB", "Trending on JAVStash", or "Trending" with both, always with the id `trending`. With no key they are not there.
- **ThePornDB's popular Scenes** are a third list, after JAVStash's in turn (#317; docs/theporndb-catalogue/spec.md, "Popular on ThePornDB").
- **An error or an empty answer** leaves the last list, is tried again within the hour, and is said in the log alone. JAVStash has not been asked for this order yet (its schema has it).
- **A title in both lists shows once,** as the row that lists have of it (below), at the better of its two places (#304).

### One title, once (`index/twins.ts`, `titles.ts`, `chosen.ts`, `carried.ts`)

As built (#304): the index settles it from its own rows as they are put, taken away or marked, whichever source came first, as it does for StashDB's and ThePornDB's.

- **Two rows are one title** when their product codes read the same and their dates are at most 62 days apart (228 of 229 measured). Every JAVStash title is JAV, so a row
  that pairs with one is: no list says which Studios or words are.
- **A code is compared whole** (`pairingCode`), letter case, the dash, leading zeros and a shop's spelling aside (`sone00718` is `SONE-718`). A site's ending stays in it
  (`021415_01-10mu`), and so does whatever else could tell two titles apart. A bare number, or a name in place of a code, pairs nothing.
- **A code two rows of one source share within those dates pairs nothing,** nor do three rows of which two are further apart than 62 days: which of them are one cannot be told.
- **JAVStash's row is listed, else StashDB's, else ThePornDB's.** Three rows are one title too when ThePornDB's is StashDB's by name and only one of them has JAVStash's code.
  One Available or with a Local file is listed all the same. Without JAVStash's key, or with its card off, the others' rows are back, beside those of its Scenes that Ether holds.
- **The first that passes is listed** (`chosen.ts`): one that What to import leaves out, or that is still to come, gives way to the next in that order that passes. One source's record may
  name no Performer (368 of 5,000 of JAVStash's), or have another length or date, and says no more of the title by that.
- **But a Tag or Studio left out leaves the title out,** whichever row has it: one record says what the title is, and another that does not say so takes nothing back. The two are told apart
  by the field asked: what What to import leaves out by Tag or Studio counts for all of the title's rows; a gender, a length, an age or a date counts for the row that has it. One Available, with
  a Local file, or that the Viewer watched or rated is listed by its own.
- **Found by what either row says:** a title is found by the English title, the Performers, the Studio and the Tags StashDB gives it, and counts in their numbers. What else a list or
  a search asks (a date, a length, an age, a mark, what the search itself leaves out) is asked of the row listed.
- **A Scene asked for by its own id or link** is that Scene. One in a Group or a saved list is so too, unless the title's other row is there as well. The Trending list has the row listed.
- **Watched, rated and Favourite Scenes** stay with their own Scene: a title watched as StashDB's is not marked watched as JAVStash's. Lists of what was watched
  or rated, in StashFlow and in a VR player, have StashDB's Scene, and lists of unwatched Scenes leave the title out.
- **A Performer under 18 leaves out the whole title** (ADR-0013), whichever row says it: no row of it is listed in place of another, whatever What to import leaves out, is Available or is held.
  Any row with the same code within the 62 days goes with it, also where the codes cannot tell which are one title, but not one of the same source and another Studio, unless that source is JAVStash.
  A Local Scene whose file is named by that code goes too, if the code is JAVStash's. Performers with no birth date known leave nothing out.
  It holds for the days to import, a Scene kept back until its date, a Favourite's history, and a Release or file found by its code.
- **Its cost,** with 1,150,000 made-up Scenes of StashDB's, 402,000 of JAVStash's and 18,000 titles in both (Node on a Mac): 6 bytes a row with a code, 1.3% of the index.
  A put of 1,000 Scenes takes 28 ms where it took 22, and a list 0.6 ms as before. The first list by a Tag or word in a new instance takes 10 to 60 ms where it took 5, by how many of
  its Scenes are such titles; after that 0.3 ms, and after a change 1 to 7. In Ether's engine, on a copy of live's index of 1.7 million rows (2026-12-30), the titles What to import has shown
  by another row, or by none, were most of an instance's first list: 21 s, now 12 for the first ever and 3 for each instance after, as one stores what it found for the others (`kept-chosen.ts`). Where What to import leaves the listed row out of 1,500
  titles, an instance's first list takes 32 ms, and with a Tag left out that a sixth of all Scenes have 100 ms; the lists after it, and after a change, take what they do without.
  An index with no such title pays nothing. Not measured on an Ether.
- **Of real titles:** StashDB's 280 measured and 5,000 of JAVStash's have 8 titles in common, and all 8 pair. All 5,000 codes of JAVStash's could be read, and 257 of StashDB's.
- **An index filled by an earlier build** has no codes for StashDB's and ThePornDB's rows: they get them as each is put again. The key is kept with no JAVStash key too, so one added later pairs at once.

### The language

A setting, **JAVStash's language**: English or Latin letters, where known (as installed), or as JAVStash has it. A search finds either.
It changes Performers (96% of appearances have a Latin form), and the title and Tags of a title that StashDB or ThePornDB has too.

**Titles and Tags,** as built (#330). JAVStash has them in Japanese alone, so the English ones are another source's:

- **Whose:** of a title's other rows (above, "One title, once") StashDB's goes first, then ThePornDB's, for the title and for the Tags each by itself. The title must be in Latin letters and more
  than a product code (`isEnglish`): of StashDB's 12 JAV titles among the recorded answers 9 are the code alone. Letters do not tell English from romanised Japanese, which is taken too:
  2 of the other 3 are that. A title nobody has so stays as it is.
- **The Scene index says whose, and no more** (`index/shown-titles.ts`): it has a title only as the key it is sorted by. The words are the other source's record's, read from its item where Ether holds
  that one, else asked for by id with the Scenes of the page (`fetchToKeep`): one request a source. They are kept in the item's hints (`stash.english`), JAVStash's own beside them, with a mark of the record they are of.
- **One function gives what shows** (`wordsShown`, `src/javstash/names.ts`): to an app as its answer is made, to Ether as an item is written. The index, Matching, pairing, What to import and whether
  it is a VR Scene go by JAVStash's own, so no Release's Match changes. The number of Tags a list can ask for is JAVStash's too.
- **A list by title goes by the title shown.** The index puts a JAVStash row where the other row's title stands, with no second key kept: some 15 ms for a page of 400,000 Scenes with 18,000 such titles, where it took 3 (Node on a Mac).
- **As a title is imported** it is written with its English words at once where it pairs already and Ether holds the other record, for no request. A title that the under-18 rule leaves out lends none and shows none.
- **When the other record or the pairing changes,** a list that has the Scene sees that its mark is another and has the new words in the same round. For the rest the task below goes through the held
  Scenes once an hour if the index changed, asks for those records alone, and writes those alone whose words change. Where a source does not answer, what shows stays, and the next hour tries again.

**Performers,** as built (#306):

- **Everything inside goes by JAVStash's own name,** whatever the setting: the Scene index, Matching, pairing, filters, counts and the names kept. The choice is
  made as a name goes out (`src/javstash/names.ts`): to an app as its answer is made, so a change shows at once; to Ether as an item is written (`upsertScenes`), as
  its own pages, Vela and Rules read the item and ask the plugin nothing. An item's hints have both names, and what reads its people takes JAVStash's (`ownNamed`).
- **Which alias is the Latin name** (`latin-name.ts`): JAVStash does not say, and lists former names and other spellings beside it. It goes by how names are built, in this order: the alias that
  reads as the kana in the name; written as a name and no handle; the one most of the web addresses JAVStash lists for them have (#340); not one that reads as another Japanese alias; of as many words as the
  name has; the name most aliases are spellings of; the given name first, by where the kana stand, or the shorter word of a name all in kanji; the shorter spelling. It is always one of the aliases, never made up.
- **An address has a name** when the path or the query has its words together, in either order and any romanising (`minaduki-yuu`, `YuMinazuki0412`); a name of one word only as a whole part, and only of a Performer whose Japanese name is of one word: it may be an account, or a given name alone. An address counts once, and all sites alike:
  the common ones are right seven to nine times in ten, and none has a form that says which. They come after the kana, as some are of a former name. Before or after the sign of the other Japanese aliases made no difference.
- **How it does:** tried on the 500 Performers with most Scenes (2026-12-28), split in two halves before the rule was made. Which alias the Japanese name reads as was settled first, by macOS's own reading of it where that is one of the
  aliases and by hand for the others. 56 have one Latin alias or none, 10 none that is theirs.

  | Shown by their name now | By the names alone | With the addresses |
  |---|---|---|
  | The half the rule was made on, 221 | 177 (80%) | 200 (90%) |
  | The other half, 213 | 161 (76%) | 188 (88%) |

  It put 62 right and 11 wrong. What stays wrong is mostly somebody whose addresses are all of a former name, or who has none that says.
- **The addresses are asked wherever the aliases are,** in the same requests: the fake of the tests refuses a query that asks a JAVStash Performer's aliases without them. The index's walk asked them already. A whole Scene is some 1.1 to 1.6 KB
  larger by them, by the 5,000 titles sampled: at most 0.8 MB a page of 500 of the days to import, and 4 MB a day for the sync's hourly pages if each were full.
- **One name in every place:** every answer has the same aliases and addresses, and one rule reads them. The lists' table keeps the name an answer with addresses told, and one without leaves it (`Facts.latin`). A Scene Ether holds has the
  name of when it was read; the task below puts the table's in its place, within about an hour of a page or a Scene that told of a new address.
- **Matching tries both names,** a Latin one of a single word too, and the one the aliases alone would give, where the addresses tell another. Searches go by the product code and JAVStash's own name, so none changes.
- **A change is written into Ether's items** by a task of Background work of its own (`names-task.ts`): JAVStash's Scenes and Local Scenes, a hundred a step, those alone that change. JAVStash is asked
  nothing, and the index is not walked again. A month of titles, some 4,500, is 45 steps: 2 to 3 minutes at the 30 ms an item Ether took of others, not measured with these.
- **Sorted by name,** every list goes by what shows ("Performers, Studios and Tags").
- **A Performer's page in Vela** is asked for by the name in Ether's items. The index finds held Scenes with it, whose hints say whose it is (`vela/expand.ts`).
- **What keeps JAVStash's own name:** the Performers of a compilation past the 100 or so there is room for in an item's hints, in Ether's pages. A Performer paired with StashDB's shows there under StashDB's name.

### Studio

The label is the Studio and its maker the parent, as JAVStash has them (the Owner, 2026-12-28).

### Compilations and VR

Both are Tags, so What to import's Tags leave them out. JAVStash's are its own: `ベスト・総集編`, `女優ベスト・総集編`, `※ Compilation`; `VR専用`. A title with `VR専用` is a VR Scene as one with StashDB's Virtual Reality is (`catalogue/vr.ts`): it is in the VR lists, and its 3D Releases play.

## Measured with a key

119 requests on 2026-12-28: `docs/research/javstash.md`, section 8.

## Not in this feature

- Merging held Scenes across JAVStash and the others (ADR-0012).
- Sending anything to JAVStash: edits, fingerprints or votes.
