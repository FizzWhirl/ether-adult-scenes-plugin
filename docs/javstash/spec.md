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

**1. The shop's own jacket picture.** Every title of 300 fetched has a page of the shop it is sold in among its `urls`; 200 have DMM's, whose picture is at a fixed place for each of its ids:

| The page | The picture |
|---|---|
| `video.dmm.co.jp/av/content/?id=<id>`, `r18.dev/videos/vod/movies/detail/-/id=<id>/` | `pics.dmm.co.jp/digital/video/<id>/<id>pl.jpg`: there for 200 of 200, about 800 × 538 and 160 KB, 0.46 s |
| `www.dmm.co.jp/mono/dvd/-/detail/=/cid=<id>/`, when there is none of those | `pics.dmm.co.jp/mono/movie/adult/<id>/<id>pl.jpg`: 40 of 40 |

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
- **A 403, a 429 or a `Retry-After`** rests every request to JAVStash.

**3. Its pictures of Performers and Studios** (`people-pictures.ts`, #324), fetched as the second kind are, by the app's own request, and counted in the same 54 a minute:

- **A row's picture is a link of the plugin's** that names it by JAVStash's id. Its address on JAVStash is dropped as the list is read (`kept-lists.ts`): neither storage, an app nor Ether has it.
- **Where the copy is** is kept with those of StashDB's images (`images/<hex>`), as no item of Ether's is a Performer or Studio. The copy stays while Ether's cache keeps it.
- **A list's pictures stop at 45 in a minute,** so that the page one of its rows is opened on has its own at once: that link says it is for the page. The rest of a list are 504s until there is room.
- **On a Scene's page** its Performers have theirs as on their own pages (`stash/scene-portraits.ts`): one request reads them all, with their birthdays. StashFlow 1.48.0 draws no Studio logo on a Scene.
- **On a card of a list of Scenes** StashFlow draws three (`ScenePerformerAvatarRow`), 120 for a page of 40, which the covers would pay for. So a card has only those whose copy is kept and whose own or
  Scene's page was opened before; they ask JAVStash nothing.
- **None is fetched ahead,** as nobody can tell which of 60,000 will be looked at.
- **A row without a picture says so,** and one with an SVG alone too, which the plugin does not convert. One JAVStash had not, or that cannot be shown, is noted for a week (`javstash/pictures-lacking`), and its rows say it has none.
- **A person surely StashDB's too** has StashDB's picture, when it has one.
- **Kodi's list** fetches those it lacks, six at once, in what is left of the 3 s it gives pictures.

**Background work fetches the covers ahead** for the Scenes Ether holds (`picturesTask`), one a turn of its pace, so that they are seldom waited for, and so that Ether's own pages
and Vela have them: those read only the item, and show the poster Ether draws until then. Never for the titles of the index. It goes through the items once after any was written without a copy. A later write of the Scene keeps its copy (`upsertScenes`).

**What is kept has a limit.** Ether's cache gives a library 2 GiB, or less when the disk is small, and drops what was opened longest ago first; the covers of
Scenes that left go that way. Fetching ahead stops at 512 MB of copies, and never fetches again what Ether has dropped, so it cannot go round in circles. A cover
somebody looks at is always fetched.

### Kept in step (`catalogue/stash-box.ts`, `catalogue/job.ts`, `stashdb/history.ts`; #303)

Recent days, the hourly sync, Favourites' whole histories and Scenes looked up are StashDB's tasks, told which
stash-box they ask. The index's walk is StashDB's, at JAVStash's pace. New Scenes are not in JAVStash's edit stream: they and changed
ones are read by `UPDATED_AT`, and the edit stream says only what was deleted, Merged or renamed.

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

What it asks JAVStash, by the tests with its fake:

| When | Requests |
|---|---|
| An hour in which little changed | 8: one page of changed Scenes, and one of each of 7 edit streams |
| A day | 8 each hour, one for the trending titles, one for those of them to be Prepared ahead, and one for the Scenes whose date has come: 195 |
| The first import of 30 days, at 150 Scenes a day | 9 pages of 500, and once the username: 10, 2.4 s apart |
| A Merge or rename there | One or more besides, to read again the Scenes it touched |

The Scenes a Viewer looks up, covers and Favourites' histories come besides.

### Performers, Studios and Tags (`stash/directory.ts`, `stash/javstash-extras.ts`, `src/javstash/kept-lists.ts`, `performer-pairs.ts`; #324)

**From the Scene index, with nothing asked:** every number of Scenes, the order by number of Scenes, and the Scenes a page of one lists. **From JAVStash:** the
rows themselves, with its own sorts and filters, by `queryPerformers`, `queryStudios` and `queryTags`.

- **With JAVStash alone** its lists are the apps' lists, with what StashDB's have.
- **A Performer's Latin name is found by the index** (`named-performers.ts`). JAVStash has it as an alias, and `queryPerformers` reads no alias: `names` goes by the name and the
  disambiguation. The index has the aliases among each Scene's words, but not whose they are. So a page of 40 Scenes with the words is asked for, whose Performers tell their aliases, then
  one of Scenes without those found, four at most. The words may be in any order. Those found are sorted and filtered here; a sort only JAVStash has goes by number of Scenes.
  A name shared by very many finds those with most Scenes, not all. Words in Japanese go to `queryPerformers`, so a former name in Japanese, an alias, is not found.
  JAVStash reads a Studio's and a Tag's aliases itself.
- **A request reads a hundred rows,** whatever a page holds, and an answer makes six at most. Each answer is kept 10 minutes in Ether's cache, for every Viewer and instance.
  A Viewer's Favourites, and the rows a picker holds, are read a page in one request, never one each.
- **Only a Performer or Tag with a Scene listed is shown,** and none before the index has its first Scenes.
- **A search or filter that finds more than 500** has JAVStash's own order when it is sorted by number of Scenes: to order more would take too much of the minute.
- **Beside StashDB or ThePornDB** a list is the other source's, as ThePornDB's are not in StashDB's lists. A search by name has JAVStash's own after the other's, for the requests of a search.
- **The same person, once:** when JAVStash links to them on StashDB or ThePornDB; or a name or alias agrees, and so do the whole birthday or a web address. A shared name alone
  is not enough, and then both are listed, so that nobody's Scenes are lost. The pairing is kept where ThePornDB's are, and the two are one: their Scenes, their number, and the star.
  It is made when a search lists both. A star on StashDB's or ThePornDB's then brings the JAVStash history too.
- **The same Studio or Tag, once:** when the name is the same letter for letter, or, for a Studio, when a name and the web address agree.
- **Their pictures** are the third kind below ("Pictures").
- **While JAVStash is asked nothing** (it rejected the key, or its card is off), and from the answer on that tells of the rejection, the lists with JAVStash alone are of the Scenes Ether holds
  (`stash/held-lists.ts`): the index says who is in them and how often, and the names are those kept. Performers are then in order of their Scenes whatever the sort, found by the name JAVStash lists
  or the Latin one, and no other alias, and a filter by what only JAVStash knows finds none. The Owner is told of the key where they are told of any (above); no list says it.
- **By which name a Performer shows** is told below ("The language").

What it asks JAVStash, by the tests with its fake, for lists of 25 rows a page:

| What a Viewer does | Requests |
|---|---|
| Opens Performers, Studios or Tags | 1, or 2 in random order |
| Scrolls ten pages | 3 in all |
| Opens it again within 10 minutes | 0 |
| Searches Performers by a Latin name | 2 for a whole name as a rule, 5 at most for up to a hundred found |
| Searches by a Japanese name | 1 |
| The same, sorted by number of Scenes | 1 for each hundred found, and 1 for each hundred shown |
| Opens one Performer, Studio or Tag | 1, and none for the numbers |
| Looks at 25 rows of Performers or Studios for the first time | 25 more, one a picture |
| Looks at them again | 0 |

### In the Scene index (`src/javstash/index-task.ts`)

As built (#302): the walk is StashDB's (`catalogue/index-walk.ts` has what both share), as a task of Background work of its own.

- **A page is 500 Scenes,** and one that is late or too large is asked for in halves, down to 100. Each begins a little before the end of the one before, so all
  402,203 take some 900 requests. At one each 2.4 s, that is some 40 minutes, and what putting them in the index takes besides:
  3,000 made-up Scenes with Japanese titles took 4.3 s in Ether's engine where Latin ones took 1.6 s, so perhaps 40 s for each 1,000 on the slow cores of a busy
  Mac (StashDB's real ones: 15 s). Not measured on an Ether.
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
  each where it was 3.94, and 0.05 for Packs where it was 4.32; no title takes more than it did. A Pack is searched for only by a Performer's name in Latin letters.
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
  its Scenes are such titles; after that 0.3 ms, and after a change 1 to 7. Where What to import leaves the listed row out of 1,500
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
  reads as the kana in the name; not one that reads as another Japanese alias; written as a name and no handle; of as many words as the name has; the name most aliases are spellings of; the
  given name first, by where the kana stand, or the shorter word of a name all in kanji; the shorter spelling. It is always one of the aliases, never made up.
- **How it does:** JAVStash's own aliases were counted, not kept, so it was tried on the 58 Japanese Performers of StashDB's recorded answers, each turned round: the Japanese name given, StashDB's own among
  the Latin aliases, up to some 30 of them. It took StashDB's for 48. Of the other 10, one is the name turned round, three are another spelling or form, one is no name at all, and five are a former or other name
  of the same person: of a name all in kanji, or where two names share the given name in kana. The rule was made with these at hand, so others may do less well. With a single Latin alias there is nothing to choose.
- **Matching tries both names,** a Latin one of a single word too.
- **A change is written into Ether's items** by a task of Background work of its own (`names-task.ts`): JAVStash's Scenes and Local Scenes, a hundred a step, those alone that change. JAVStash is asked
  nothing, and the index is not walked again. A month of titles, some 4,500, is 45 steps: 2 to 3 minutes at the 30 ms an item Ether took of others, not measured with these.
- **Sorted by name,** a Viewer's Favourites and a search go by what shows. The whole list with JAVStash alone is in JAVStash's own order, by the Japanese name.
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
