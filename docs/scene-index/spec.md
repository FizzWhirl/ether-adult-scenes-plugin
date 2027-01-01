# The Scene index

Decision: `docs/adr/0010-scene-index.md`. The Owner asked for it on 2026-12-26 ("build out the feature
now"), after the speed test, the ThePornDB arrival test and the site test under "Measured".

## Problem

A Viewer who searches, or opens a Studio, Performer or Tag not held yet, waits 6 to 12 s a page while
the plugin asks StashDB and ThePornDB. Some pages fail, dates jump, counts move, sorts and filters
cover only what was fetched, and an Owner must first choose how much of StashDB to bring in.

## What a Viewer and an Owner get

1. A search, or a Studio's, Performer's or Tag's list, in any supported sort and filter, covers every
   StashDB Scene, and every ThePornDB studio Scene walked so far, with a count that does not move while scrolling.
2. A page never opened before answers in 3 s, one opened before in 1 s (the 95th percentile, live's kind of Mac).
3. No page fails because a source is slow or down: what is held is shown, and the page says so.
4. Changing What to import shows in lists at once.
5. Nothing to choose about StashDB's Scope. The days to import say how many recent days Ether holds ahead.
6. Studios, Performers and Tags show their exact number of Scenes, and sort by it, past 500 matches.
7. New Releases are Matched against every indexed Scene, not only those held.
8. Status says how far each source's index is, in one line, with what is left.

## How it works

### The index (`src/index/`)

One module, one interface (`scene-index.ts`): add or replace Scenes, change the marks an item alone has, remove
Scenes, answer a `KindBrowseQuery` with ids in order and the count, count Scenes by groups of values, list a
field's values, and one step of its own upkeep.

- **A row** is what `sceneItem` (`catalogue/item.ts`) gives a Scene to be filtered, searched and sorted by. No
  picture or detail is kept. As built: values are hashed; words are kept as text, once a part, as a search finds
  what starts with a word; so is each title's sort key; and the values of `studio`, `network`, `tags` and
  `performerIds` once, so they can be listed with their counts. A value that depends on a setting (the genders
  listed, for `featured`, `ages` and the looks) is stored by gender, and put together as the list is asked.
- **The same answers as Ether.** For any query both can answer, the index and `kinds.browse` give the same
  Scenes in the same order. `src/testing/ether-browse.ts` is the reference; a test compares them on random queries.
  As built, but for: a text search takes the sort it is asked, and finds every match where Ether's stops at its best
  1,000; any part of a run of Japanese or Chinese letters is found, where Ether finds its beginning (`index/cut-words.ts`); a JAVStash Scene is found by its code and
  its Performers' aliases too; `added` is when the source recorded the Scene; and `field:youngest` and `field:oldest` sort by the genders listed.
- **Stored** in durable blobs. As built, a part has up to 65,536 rows of one source, newest first, and parts
  overlap in date (this said each a range of dates): a list is asked of every part and put together, so a Scene is
  put without rewriting what lies around its date. What is put is a small part of its own, which also says which rows
  of older parts are gone or have other marks. Upkeep makes one part of 32 of the smallest or 8 larger ones, or of as many of the walk's pages as fill one, from
  their own lists, and writes a part anew once a quarter of it is gone, or
  the one with most rows gone or marked once those of all parts are over 100,000. A part is never changed: the list of parts
  is switched in one KV write, and the old blobs are deleted half an hour later. To stay small, a part leaves out what
  can be told: a word that rows have by a Tag's name alone is found through the Tag (`index/tag-words.ts`); a title's
  common letters are written as one byte (`index/letters.ts`); a name is kept by one large part, not by each.
- **A crash at any point** leaves the last whole state. It can leave files that nothing names: the rows of one change, about 0.6 MB for a
  page of the walk. A change that fails without a crash deletes its own (#243).
- **Its size** stays under what Ether's quota (`cache.usage({durable: true})`, which the Owner may change)
  leaves after 128 MiB for Packs and the rest (256 until 2026-12-28; they had 1.3 MiB on the Owner's Ether). Past it the oldest of ThePornDB's
  and JAVStash's are left out, and Status says so.
- **Memory:** no step or request holds the whole index; an instance stays under the manifest's 256 MiB.

### Filling it

- **StashDB:** a task of Background work walks every Scene newest first, then keeps in step with the daily sync
  (changes, merges, deletions). It resumes after a restart. It keeps nothing in Ether.
  As built (#228): the sync that keeps it in step is the Catalogue's hourly one, begun at once when the walk ends and
  reading StashDB's changes from the walk's start on. It runs so before the Owner has pressed Start importing too, and then writes
  nothing to Ether (#231). StashDB is asked beside the index until that sync is done (`stashDbToAsk`). Each page begins a little before the end of the one
  before, so a deletion under the walk makes it miss none. With no StashDB key, what is held is enough.
  As built (#238): the walk asks only for what a row is made of (`rowsByDate`), 3,000 Scenes a page, and by their ids for the
  fingerprints of those without a length. The row is the one the whole Scene gives, so the sync does not write it again.
  As built (#274, `stashdb/sync.ts`, the sync's walks too): a page that does not arrive within Ether's 30 s is asked again a second later at half the size, down to 100, and
  only then is StashDB taken for one that does not answer. A page within 12 s doubles the next, up to the size before. Status says that
  StashDB's answers arrive slowly. What was slow is the way from StashDB (below, "Measured"), so a smaller page is no quicker by the Scene; it is one that arrives.
  As built (2026-12-30): the walk, and JAVStash's before it, also runs in the job **Start importing** and **Sync now** start, to its end and at a
  request's priority (`background-work/spec.md`, "Run now"): of a page's 87 s on live StashDB's answer took 5, and on macOS the schedule's job has the slow cores alone.
- **ThePornDB:** the list of sites is read (100 a page). A site is a creator's when the rules in `theporndb/keep.ts`
  and `single-creator.ts` say so; with every site known, a platform is a parent most of whose many sites carry
  `<its name>: `, not one with two such (Dorcel's series are not creators' pages). Sites under one studio network are
  walked as one list. The walk is by rounds: every list's first page (its newest 25), then every list's second, and so
  on, so the newest Scenes of all sites come first. A list past ThePornDB's 10,000 is split by date.
  As built (#224): a platform is a parent or network that 10 sites or more are named after with a colon, and more than half of
  all its sites; every site under one is left out, however it is named. A network with one of those under it is asked for by parent, else
  site by site. A site under nobody and with nobody under it is judged by its first page. A Scene whose Studio is named after one of its
  Performers is left out wherever it is. The walk's rounds wait for StashDB's (the list of sites and the changes do not, #242), which has the storage first, but not for one that stands still (a rejected key, no answer). On the 5,500 sites sampled the code
  finds the four platforms and no other, and leaves out 3,301 sites (60%); the other 2,199 are 629 lists.
- **ThePornDB's changes** are read hourly (as built, #242; this said daily), and their Scenes fetched 100 a request by GraphQL
  (`https://theporndb.net/graphql`, `findScene` under aliases; `ApiKey` header). As built (#309): one with a Performer without a birth
  date is asked of REST by itself too, as only REST has the site's own birthday of them (ADR-0013).
  As built (#224): a request that fails is asked again for half as many, down to one Scene, which is then left out and tried a day
  later. GraphQL gives a Scene's site without what it is under, so the list of sites is kept, compactly, as a directory (about 1 MB): a
  changed Scene's network and whether it is a creator's come from there, and a site not in it is asked for by itself, once. After a gap of more than 13 days, or of more changes than ThePornDB lists (10,000, about two days'), the sites and rounds are walked
  again, each list as far back as two weeks before the gap; an older Scene edited or deleted in the gap stays as it was.
- **Each of ThePornDB's Scenes is asked for once** (#242), for the index and for Ether:
  - **The changes have one reader,** the index's (`theporndb/index-changes.ts`). From the same answer the Scenes held in Ether are
    kept again, and those of the days to import not held are kept as new ones, however late they were added (`changed-scenes.ts`).
    ThePornDB's sync keeps what the index has no business with: Performers' names, JAV titles and movies, Favourites, pairings.
  - **The days to import are paged through once, on a new install** (`widening.ts`): today and what is dated later in one, then each day back.
    Their Scenes go into the index from the same page. The changes are followed from the moment this begins, so from then on the index has every
    Scene of those days, and what it has and Ether lacks is chosen from it and fetched 100 a request: a Scene listed ahead of its date, what a wider What to
    import lets in, days added once the walk is finished. Days added before that are paged through. With creator sites "On" only the days followed
    count, as the index has no creator's Scene. JAV titles and movies, which are not in the index, are read a day at a time, and again at 7 and 30 days, as before.
  - **What is a creator's is asked of the directory** made of the list of sites, by one rule. In the first hours, before that is read, any Studio named
    after what it is under with a colon is taken for a creator's; a studio's series among them (Dorcel's) come when the walk ends. A site under nobody counts
    as a studio until the walk has read its first page: of a real day's 499 Scenes 24 were one creator's own, and leave with the Rolling window.
  - **The list of sites is read beside the days and not before them:** before, an Owner would see nothing for 55 minutes; the requests are the same.
- **Both:** a ThePornDB Scene that is surely a StashDB one (`strictTwin`) is not listed beside it.
  As built (#224): the index settles it from its rows (`src/index/twins.ts`), in the same write as either comes, goes or is marked, so no request is made and it does not matter which came
  first: the same day, title and Studio's name, a Performer's name in common, and one such StashDB Scene only. One Available or with a
  Local file is listed all the same, as the Merge settles those. A JAV title is told by its product code, and JAVStash's row comes first (#304, `docs/javstash/spec.md`, "One title, once").
  As built (#309, 2026-12-28): no list, search or count has a row with a Performer under 18 on its date (ADR-0013), nor any other row of its title. They stay in the index.
- **The pace** (one request each 3 s) is ThePornDB's as before: a Viewer first, then what keeps lists right, the walk last. As built (#242,
  `index-task.ts`): a Viewer; the hour's changes and the sync, by turns; the days to import and the walk, every other turn each while days are
  left; the walk alone, when nothing else asks. Beside StashDB's walk or sync (#280, `work/chooser.ts`, rule 6): after a page of theirs, when those take 10 s or more, half as long again is
  for the short steps of others, ThePornDB's among them, so it is asked at its pace for a third of the time (below, "Measured").
- **Everything held** goes in where it is written to Ether (`catalogue/write-scenes.ts`) and leaves where it is
  deleted, unless its source's walk holds it.

### A list

`sceneQuery` turns a request into a `KindBrowseQuery` as before. Then:

1. A query that asks only what the index knows is answered by it. One that asks for a Viewer's history, rating or
   Favourites as ids is, too, and so is one that asks what a held Scene alone has (Available, a Local file, a Group), by its marks.
2. What to import is added to the query for each source's rows; a Scene the Viewer touched, or with a Local file, is
   listed whatever it says, as now.
3. StashFlow and Kodi are shown the page's Scenes not held as their source gives them, and each is kept once it is opened or by
   Background work (since 2027-01-02). Elsewhere, and for a Viewer with Rules, they are fetched by id, kept (`keepScene` is not asked again) and read back with the
   others through the Viewer's request. One a Rule hides, or its source no longer has, is passed over, and the page is
   filled from the next, so StashFlow gets a page short only at the list's end, or page 1 while a source is down.
4. The pages of one scroll are cut from the same state of the index: what comes in meanwhile is shown the next
   time the list is opened. A Scene is never shown twice or passed over in a scroll.
5. The next page's Scenes are fetched ahead by Background work, once a page past the first is asked, or a random list
   opened from Scenes fetched ahead (#272).
6. ThePornDB is asked live for a search or a page only while its walk is not finished, or when creator sites are kept
   "Only when looked up"; after the answer, by Background work, unless the index does not fill the page.
7. Until StashDB's walk has finished, a list has what is held and what was walked, and StashDB is asked as ThePornDB is in 6 (this said:
   answered as before this feature; changed by #231, so that the old lists could go).
8. A search that is one Scene's link, id, OSHASH or PHASH is that Scene (#251, `lookups/pasted.ts`): by the index when it knows it, else
   StashDB is asked, then ThePornDB. What to import and Rules hold; its words are read by nothing.

A Viewer's request is due in 13 s (`viewerAnswerBy`). A source that does not answer in time leaves out the Scenes not
held: the page shows the held ones, and the next look asks again.

As built (#229 and #231, `src/stash/index-list.ts`):

- **Every list is the index's.** Ether is asked for Scenes by their ids alone (`stash/scene-browse.ts`), through the Viewer's request.
- **Groups and Trending** are lists of ids in an order of their own; a Group's count is asked of the index each time.
- **Before every held Scene is in the index** (its first minutes on an install that holds some) lists have those that are.
- **Touched** is the Viewer's own plays, ratings and the like, and Ether's of the same Viewer. A Favourite's Scenes that What to
  import leaves out are not listed for it.
- **A search** read as a Tag or a look, and its words as typed, are one list in the sort asked. The Scene whose title is
  typed comes first when it is among the ten the index finds best: the index keeps no titles, so those ten are fetched.
- **The count** is the index's, taken on page 1. A Scene a Rule hides or StashDB no longer has is still in it.
- **A scroll** is one KV record a list: the state of the index, the question, and how many places were passed over before a
  page, noted only where that number changes. Two scrolls of a list are kept, and 64 lists. After 30 minutes without a page
  the scroll goes on in the index as it is then.
- **While StashDB does not answer,** a page goes on for held Scenes at most 1,000 places, and the next pages show the ones left
  out first. A page past the first that is still not full is "not found yet" in StashFlow, whose scroll ends for good at a short
  page; Kodi, which pages by the count, gets it short. A Studio's or Tag's list needs its name, which is kept (#244, below).

As built (#244, a Viewer whose Rules hide most Scenes; `test/lists-with-rules.test.ts`):

- **Ether tells a plugin nothing of a Rule,** and `kinds.visible` and `kinds.browse` judge stored items alone (v0.4.2-beta.10). So a
  Scene must be fetched and written before it is known to show, and an answer has time for about 300.
- **A page not filled in that time is "not found yet", page 1 too,** and what it got is kept with the scroll (`Scroll.part`): the next ask
  goes on from there, and no Scene is fetched or written twice. A random list is found again though StashFlow's Retry changes its
  seed. A first page with nothing to show because its source is down is "not found yet" as well. Kodi gets the page short.
- **After 1,000 fetched in a row with none shown** the list goes on with the Scenes held alone (`heldRest`), as a Rule that shows only
  Available Scenes hides everything Ether does not hold. The Viewer's other lists that day try 100. A Rule that shows
  fewer than about 1 in 1,000 can so miss Scenes that are not held.
- **Hidden Scenes leave Ether again:** only those shown are noted as looked up, so the removal's next passes take the others.
- **Measured** on the mocked clock (1 s a request, 30 ms a write), 3,000 Scenes, none held, a page of 40, no Background work:

| The Rule shows | Asks for page 1 | Scenes written for it |
|---|---|---|
| 1 in 5 | 1 (9 s) | 200 |
| 1 in 10 | 2 | 400 |
| 1 in 20 | 3 | 800 |
| 1 in 50 | 7 | 2,000 |

- **Background work fetches ahead** as many Scenes as the next page is likely to need, 500 at most.
- **A Scene opened by its id** that the index has and Ether does not hold is fetched (`holdAgain`).

As built (#272, random order; `test/lists-from-index.test.ts`, "a random list asked again"):

- **A random list asked again opens from Scenes fetched already:** under another seed, from those fetched ahead for the list before that nobody was
  shown. They were drawn at random themselves, each is used once, and none was on a page before. Such a page 1 asks no source, and has the next page
  fetched ahead in its place, so the list after it opens as fast and the requests are as many as before. A page 1 that was fetched itself leaves nothing ahead, as
  before: the first list with a filter, and those after it until somebody scrolls to its second page, wait for the source.
- **The same seed gives the same page 1 for an hour,** less what the list no longer has. The shuffle is over places in the index, and writing the Scenes
  a page fetched moves them, so a scroll notes the page. The pages after may come in another order, each Scene once.
- **The scrolls of a random list** are kept together whatever the seed, the last eight. StashFlow's Random Scene button notes none and uses none.
- **The shuffle was not even:** the Scene at the first place of a list of 5,000 was on a first page six times as often as the others, twice in a list of 60. It is now.
- **Studios' logos come with the Scenes** a page fetches, for any list; they were a request of their own after it.

As built (#244, names; `test/names-held.test.ts`):

- **A Studio's, Performer's or Tag's page needs no StashDB** (`keptNames`, `stash/known-names.ts`): a Performer's name comes from a Scene Ether
  holds, a Tag's from its kept ids, a Studio's from a small store of names written with its Scenes, as nothing held or
  indexed can be asked for by a Studio's id. The page has the name and the number of Scenes alone. The names follow StashDB's renames with the sync.
- **The Studios, Performers and Tags tabs** still need the source: the order kept of them (#225) has names or ids alone, and
  neither pictures nor the ids of Studios and Tags.
- **JAV titles and movies** held from when their switch was on leave lists as it goes off (`typesLeftOut`). **A creator site's**
  Scenes stay listed while held: a row says neither its source nor that its Studio is a creator's, and a platform can have the
  name of one of StashDB's Studios.

As built (#230, both sources):

- **ThePornDB's Scenes of a page** are one GraphQL request (100 at most), sent beside StashDB's. The item kept is the one REST
  gives, but for the site's own picture (`backdrop`), which GraphQL does not give: the daily sync adds it when the Scene
  changes. They are kept without asking StashDB about each, as a listed one was not found to be StashDB's.
- **A Scene's trailer** (#266, `theporndb/trailers.ts`): the address of a video file on the Studio's own server, which ThePornDB's REST API gives for three
  Scenes in ten and its GraphQL never does. It is kept, not asked for by itself:
  - On the item (`hints.trailer`) of a Scene kept from REST: the days paged through on a new install, a Favourite's history, a search or pasted link, the
    recent-release feed. Kept again from GraphQL, the Scene keeps it.
  - Beside the items, for a StashDB Scene whose ThePornDB twin a REST answer held or was Merged into it, and for a Scene opened in a Stash app when that asks ThePornDB for
    its Performers' birthdays anyway.
  - A Scene that comes by GraphQL alone (what a page shows, what the hourly changes bring) and is never opened so has none, but a VR Scene (#267). The walk reads every trailer in
    passing and drops all but the VR Scenes', which it keeps beside the items for the VR players: a row holds nothing a Scene is shown with.
  - **StashFlow is not given it,** which the ticket asked for: 1.48.0's Scene info page opens `paths.preview` with the Viewer's Ether token, on
    whatever server it is. No address of ours gets round that. Ether drops an adapter's redirect to another server, and ffmpeg sends the
    headers on through a redirect and to a playlist's files (tried with 8.1); Ether reads a source's address only on the hosts the manifest names, so it cannot
    pass the video through either. For the same reason no request is made as a Scene is opened: nobody would see what it brings.
- **A source without a key,** or with its card off, has only its held Scenes listed. The others are back with the key.
- **What ThePornDB is asked** (`thePornDBBesideIndex` in `lookups/found-scenes.ts`): anything while its walk is not finished; after it,
  a search, a Performer, a Tag or a creator's Studio while creator sites are kept at all ("On" too: the walk leaves them out whatever
  the setting), and a search while JAV titles or movies are kept. A Studio the walk read whole is not asked for.
- **A first page the index fills** leaves that to Background work, the look whether ThePornDB has more of a StashDB
  Studio or Performer than StashDB included. **A page it does not fill** waits, within the Viewer's time. Page 1 is then cut
  anew. A later page shows what came since page 1 after the list's end, as no Scene shown may move; opened again, the list has them in order.
- **A looked-up Scene the walk has** is not kept for being looked up, so StashDB is not asked about it. It is kept when a page shows it.
- **A ThePornDB Scene Merged into StashDB's** is taken out of the index.
- **The Merge run goes by StashDB's answers alone, as before.** Its rule needs exactly one StashDB Scene of the paired Studio that
  day that Matches, by aliases too. The index has no aliases, and its hashes tell only that two titles are equal, so it can
  neither prove that nor rule it out; a Merge cannot be undone.
- **With StashDB's key removed,** its Scenes not held are not listed, so a ThePornDB Scene whose twin is one of them is (#231): the
  index marks beside a twin whether StashDB's Scene is held (`TWIN_HELD`), and a list says which sources are asked nothing (`IndexAsk.heldOnly`).
- **Beside StashDB's walk** (#231) the same mechanism asks StashDB: a search, or a Studio's, Performer's or Tag's page, until the walk has
  caught up. What a source gives while a Viewer scrolls comes first on the next page. With a source down, a list's end is "not found
  yet" twice, then the end.
- **A page's calls to Ether** run one after another, so they are few whatever the page: none of 40 held costs 2 browses, 1 write,
  1 request, about 14 reads and 3 writes of storage. For that a row says whether Ether holds its Scene (`held`,
  `catalogue/index-held.ts`; whoever puts a walk's rows carries it over), the Release and Local file stores are asked only of
  Scenes that may be in them, and a page's looked-up records are written together. A Scene said to be held that the Viewer is not
  shown is asked of Ether by itself, so a wrong mark loses none.
- **The next page** is fetched when Background work next looks, within a minute while it runs and within 15 when it does not. From then
  on it looks every 3 s until two minutes after the last page.

### Counts

As built (#225, #250, #326, `src/stash/index-counts.ts`, `src/directory/count.ts`):

- **A number** asks the index what the row's page asks (`sceneQuery`), of the rows a list shows (`rowsAsked`): sub-studios,
  a ThePornDB or JAVStash twin's Scenes and a Tag's old names are in it. It is the asking Viewer's, exact as the page is read.
- **A request counts about a page's worth** of rows in the index, 100 at most at once ("The index as built").
- **What a list is sorted and filtered by** is counted by Background work for all rows, as that needs every value of a field (9 to 28 s in a job on a Mac,
  "The index as built"): some shares of the values a step (`IndexView.values`), all of one state of the index. It is no Viewer's own, and up to a day behind,
  so a row can stand a little off the place its number gives it.
- **When** (`src/directory/task.ts`): soon after an install; at once when What to import, a source's key or its card changes; when the index has half as many Scenes again, and once a
  walk ends; then once a day at most, if someone used the list in the last week and the index changed.
- **While a walk goes on** the numbers are what the index has, and grow (#231).

### The lists

As built (#326, `src/directory/`, `src/stash/directory.ts`). The Performers, Studios and Tags of every Catalogue source are one list each, for one source as for
three, and for every app:

- **A table of the plugin's own** says who is in a list, in which order and how many. No source is asked for that. A row has its id, name, other names, gender, birthday, day added,
  looks as far as told, number of Scenes, and whom it is shown for. It is columns in durable blobs beside the index, read whole into memory: a list looks at every row.
- **It is filled by what is read anyway** (`collect.ts`): whatever is put in the index tells of its Performers, Studio and Tags first, so whoever has a Scene there is in the lists, and no
  request is made for it. While somebody waits, a Scene whose own source's row says just what it says now tells nothing: whoever wrote that row told of it. A page that is opened tells more: ThePornDB's other names of a Performer come only so, as its walk does not have them.
- **What is new waits beside the table,** and every reader has it all, so a Performer is found as soon as a Scene of theirs is read: first as notes in storage, and from 1,000 rows on in a **small table**, whose rows say where they
  come in the large one, so nothing is sorted anew for a page. Fifty rows told more than 10 minutes ago go there too: an instance puts the notes beside the table for itself, some 5 ms a row, and 630 of them made its first page 3 s longer. Background work puts the small one in the large one at an eighth of its rows, at 20,000, or after a day: a quiet hour writes only its few notes.
- **Who is new is one with those there are at once** (`beside.ts`) where that takes no look at everybody: a Performer their source links to another, or whom StashDB or JAVStash Merged into another; and a Studio or Tag of a name,
  letter for letter, that another source has. The number is of all their Scenes, and the page of any of them lists the same. After StashDB's Merge every pairing goes to the Performer that is left, whichever other sources are on.
- **Nobody vanishes between two tables:** the new one names the notes that are in it, and those stay with the table before it until the next. A list being scrolled stays with the
  table and notes its first page was of, for 10 minutes after its last page, but for a change of the Owner's, which the next page shows. With Ether's quota full the table there is stays, and the notes go on beside it.
- **One person, Studio or Tag is one row** (`pairs.ts`), joined as the table is made, by the rules there were: a source's own link; a name or other name in common and the same whole birthday, or a web address in
  common. A name alone joins no Performer, and one who would fit two is joined to neither. A Studio is joined by its name letter for letter, or by name and web address; a Tag by its name, or one StashDB had for it.
  Where a web address alone would tell, StashDB or JAVStash is asked for those Performers, 40 or so in a request, each once.
- **The row shows** StashDB's details and picture, else JAVStash's, else ThePornDB's (`directory-details.ts`), and is opened, starred and rated as that one. Each source is asked once for the rows of a page, and the answer is kept 10
  minutes. While a source is not asked or does not answer, the row shows what the table has.
- **Order, search and total are of the whole.** A search is for parts of any name in any letters: whole names first, then names that begin with the words, then the rest, each by number of Scenes.
  A sort puts those it knows nothing of last, and a criterion leaves them out.
- **What only StashDB or JAVStash can judge** (a sort by date changed, last Scene, first Scene or death date; a Performer's Studio) is asked of StashDB, or of JAVStash without it. The others come after, or are left out.
- **Nobody is listed with no Scene.** Between a change and the next count a row whose number comes out 0 is left out of that list while it is scrolled and while the index stands still, and the page is cut again; the total is right once it is counted.
  No row is marked for it: the lists are told of a Scene just before it is in the index, so a read in between finds 0, and a count then leaves alone whoever was told of in the last 10 minutes.
- **When a source is asked no more** (its card off, its key gone or rejected) those it alone has stay while Ether holds a Scene of theirs. Each is looked at until 200 were left out of a list; then all of that source's go at once, by a test of the
  table, until the count that is due at once, which has those with a held Scene again.
- **A page of Scenes** reads the tables' heads alone, never the notes (`rowsStored`).
- **Before anybody is known,** while the first page of a walk comes in, StashDB's or ThePornDB's own list answers.
- **When Ether loses a blob** of the tables, those before them and the notes have everybody.
- **Lists that are not there though the index is filled** (an index from before them, or both tables lost) mend themselves (`task.ts`), with no walk: a count lists whom the index has, Studios and Tags by name at once, and the sources are asked who
  the ids are, each Performer listed once named. StashDB and JAVStash name 50 ids a request: some 2,400 and 530 requests. ThePornDB names nobody by id, so it is asked for a hundred Scenes of Performers not named yet, and tells of all in them: with 200,000 to
  400,000 reckoned at 2 to 6 hours of its pace of a request each 3 seconds, or 7 to 20 at the one each 10 seconds it gets beside its walk, which takes some four days. What one source answers is kept whatever another does: one that
  refuses or fails rests (its own pace, 5 minutes when silent, else an hour) while the others go on, and the rows only it can tell of wait.
- **A walk goes before the asking.** A first list lacks no name, in either language: whoever the walk brings in comes with it, and only a web address that would tell two are one is asked for. Names are lacking where the index was there
  before the lists, and those Performers are in none until asked for, so the asking does not wait for the walk's end. While a source's Scenes come in that source is asked once in 10 seconds (one in four turns of JAVStash's pace), and after an answer of
  another the walk is stepped. Reckoned with the job's own rules (`work/chooser.ts`), a page of 5 s and a put of 45 s after each five: 1,800 Scenes a minute without asking, 1,680 beside the source's own, 1,730 beside another's; 820 with the 19 s a request
  took before (#339); and next to none with cheap steps that take every turn there is.
- **An asking costs about what its request does:** the rows to ask for are read off two columns of the tables (who is to be asked for, and whose they are), and the notes since say who was asked. No row is made of a note for it, and ids are made
  of those asked for alone. A source that answered rests until its pace has a turn, so no step is spent on being refused one. A name alone
  that several sources may have is asked of StashDB, then of JAVStash, then for a Studio of ThePornDB, and what one tells ends the asking. So while the next in that order only waits for its turn the name waits too; one that refused or failed is passed over.
  Until when a source whose Scenes come in is left alone is in storage: Ether gives a job's calls to whichever of the plugin's four instances is free.
- **Rows that cannot be put in** (a fault of the plugin's own) never stop the work, nor a list being read: what came since the large table was made is given up, and a count finds whom the index has of those anew. The large table itself is never given up
  for it: a fault that comes with nothing beside the table ends the run each hour, saying why, and the lists stay as they were.

**Measured** (2026-12-28; Ether v0.4.2-beta.10's own plugin engine on an M-series Mac with a host in memory, one instance of 256 MiB; made-up Performers: StashDB's 121,574, JAVStash's 26,222, and of
ThePornDB, whose number is not known, two guesses). The time of the plugin alone: a page's numbers and its sources' answers come besides. These are fast cores; there a million turns of a loop take 0.5 s.

| | ThePornDB 200,000 | ThePornDB 400,000 |
|---|---|---|
| Rows | 347,796 | 547,796 |
| The table | 31.2 MB | 45.6 MB |
| First page by number of Scenes, nothing in memory; by name; any next page | 0.05 s; 0.16 s; 0.01 s | 0.08 s; 0.26 s; 0.01 s |
| By birthday, nothing in memory; with a gender | 0.3 s; 0.4 s | 0.4 s; 0.6 s |
| Random, nothing in memory; with a gender | 0.6 s; 0.7 s | 0.8 s; 1.0 s |
| First search, nothing in memory; the next ones | 1.9 s; 0.6 to 0.7 s | 2.3 s; 0.7 to 0.9 s |
| A search of one letter, nothing in memory | 0.3 s | 0.4 s |
| First page with 2,000 rows in the small table, nothing in memory; another order | 0.2 s; 0.3 to 0.4 s | 0.2 s; 0.4 to 0.5 s |
| The same with 19,000 there and 900 in notes; another order | 3.0 s; 0.4 to 1.0 s | 3.4 s; 0.6 to 1.1 s |
| A list without one source's own, at its first page | 1.5 s | 2.2 s |
| 3,000 Performers told of by a walk's page | 3.7 s | 4.3 s |
| 4,250 more put in the small table | 6 to 7 s, 0.4 to 1.3 MB written | 7 s, the same |
| 20,100 put in the large table and joined | 37 s, 34 MB written | 50 s, 49 MB written |

- **On a Mac a job runs on the slow cores,** three to five times slower ("The index as built"): the large table made is then some 2 to 3 minutes, 4 at worst of the larger guess, reckoned and not measured, of the 5 a step may take. So
  at most 20,000 rows wait for it. About half is encoding the bytes for Ether; the names go as text, which costs nothing.
- **Asking JAVStash of all its 26,222 Performers** (525 requests, none of its Scenes coming in, no ThePornDB in the table) takes some 35 minutes on the slow cores, where the pace alone takes 21. Reckoned from the first 9,000, measured there with 0.7 s a
  request: 75 s a thousand, of which 12 to 25 s put them in the small table, and once the large table is made. A step takes 1.4 s there, and 0.8 to 0.9 s on the fast cores, the request in it.
- **Notes are what a cold instance takes longest over:** 2,000 of them make a first page 3.0 s, or 3.3. So 1,000 go in the small table.
- **Writes:** a day in which something is new writes the large table once and the numbers once, 36 MB; an hour writes only notes, 140 bytes a new row. A first import, reckoned from these sizes: 0.1 GB for StashDB alone, 0.5 GB for all
  three with 200,000 of ThePornDB's (51 large tables, 314 small), 1.0 GB with 400,000.
- **Its room:** with Studios (120,000 at most, reckoned 10 MB), Tags (under 1 MB) and the small tables (1.4 MB) all are 44 MB, or 58, and twice that while the ones before are kept: 87, or 116, of the 134 MB that are
  not the index's.
- **Not measured:** the lists with the whole index in a running Ether, and finding pictures of a page's ThePornDB rows there, which looks up five Scenes of each in the index and then asks ThePornDB once.

### New Releases

As built (#226, `src/playback/feed-scenes.ts`), once StashDB's walk has caught up (`indexHasAllOf`) and while its card is on (`sourceAsked`); else StashDB is asked about each:

- **The index proposes** the Scenes of exactly the day in a Release's name that credit the Performer it starts with, by
  name: the ones StashDB was asked for before. Those of up to 40 Releases are asked of it at once and fetched by id
  together (`fetchById`), and the Matching rule, unchanged, decides on the Scenes fetched.
- **StashDB is still asked about a Release by itself** when its name fits two Scenes of the day, or has a word the title
  lacks (`noOthers`), as the index can lack a Scene StashDB added since the last sync; and when the Scenes were not
  fetched. Of 6,307 recorded names 115 were such, and the other 6,192 Matched as by asking StashDB about each. With half the
  Scenes missing from the index none Matched a wrong one.
- **A Release that Matches none** is looked for in the index once more after 90 minutes, when a sync has run.
- **A StashDB Scene not held** is held once its Release is stored, whether or not that starts at once, and noted looked up, so
  its Rolling window begins. What to import applies, whatever the Scene's date. One dated tomorrow or later is held only when its Release starts at once.
- **ThePornDB's Scenes** are proposed so once its walk has finished (`thePornDBWalked`), and fetched in one request, at a
  Viewer's place in its pace (`fetchById`). A Release the index has none for is still asked of ThePornDB: it may be a
  creator site's.
- **Questions to the index:** one of each source for up to 40 new Releases, by day and Performer, sorted by `released`, with no text
  search: 7 for 250 Releases with StashDB alone. More are asked only when over 120 Scenes are proposed (the 40 are
  asked in halves). What was found is kept in memory for the steps that store it, so another instance alone asks again.

### Settings, set-up, Status

StashDB's Scope and its year are gone, with the walk that wrote the whole of StashDB to Ether (#231). **StashDB's days to import** and
**ThePornDB's days to import** stay (30 as installed): what Ether holds ahead, for Vela and for preparing Scenes. The Rolling
window, Favourites' histories, creator sites, JAV, movies and What to import stay. Set-up asks for a key and What to import. The index
fills once a key is saved; StashDB's days are imported, and a Favourite's history on StashDB is walked, only once the Owner presses **Start importing**. No
migration: only this unreleased feature line wrote those settings (`CONTRIBUTING.md`, "Compatibility").
As built (#244): Status says how far each source's part is once a key is saved, and that a walk waits when its key is removed or its card
is off. With StashDB's days to import at 0, Start importing says that none of its newest Scenes are imported into Ether.

### Vela

Ether's own app shows the Scenes Ether holds, and asks the plugin for more in two places (#252, `src/vela/`). It was out of scope until then.

- **A search** (`browse.liveSearch`): the words are read as a Stash app's, a pasted link too, but StashDB has 1.5 s to say what new
  ones name, and no model is asked. The newest 40 Scenes of the index that What to import lists are answered, those not held fetched by id: one
  request to each source, and none beside the index while a walk goes on. Ether answers a Viewer at once with what it
  holds, and Vela asks again for some 4 s. Ether adds what came, by its own order (titles that fit first), and by the Viewer's Rules.
- **A Studio's or Performer's page** (`browse.expand`): the newest 200 of theirs, 20 first, then 100 a request. Ether waits 1.8 s for the first
  page, asks again after 24 hours at the soonest, and after an error 15 minutes. Not for Tags: a page of one would bring 200 Scenes of
  no one's choice. A Studio's page has the Scenes that name it, not its sub-studios'.
- **They are kept as any Scene looked up,** so the Rolling window removes them, whether Ether pinned them or not: `pinned` keeps an item
  from the end of a walk of Ether's own, which a kind that is pushed has none of, and not from `kinds.delete`.
- **With no source answering** what is held is the answer, and nothing held an error (502), as Ether keeps an answer ten minutes and an error two.
- **With no source asked** (no key, or its card off) both answer nothing.

#### The Scenes page

The plugin's own screen in Vela (`src/vela/`, `screens/`): the whole index to browse, whether Ether holds a Scene or not. It takes the place of Ether's page for the library in
Vela's navigation (`libraryKind`), under the library's name, once the Owner turns it on; off as installed, Ether's page is there. Ether's page still opens by its address and from a Scene's page.

| Page | Has | Source |
|---|---|---|
| Home | a search, and rows: Latest Scenes; the Groups Trending (by its own name), New from your favourites and Ready to play; Your files with a match, Your files without a match | `row`, one for each; `browse` once words are typed |
| Scenes | every Scene: search, Newest, Trending, Title, Longest | `browse` |
| Performers, Studios, Tags | name, picture and number of Scenes: search, Most Scenes, Name, Favourites first (with any) | `browse` |
| A list opened | all of a row, or the Scenes of a Performer, Studio or Tag: name and picture, search, the same orders but for a Group with its own | `scenes`, `head` |

- **The first five are one page of the screen**, told apart by a param (`view`): Vela opens any other page of a screen over the one before, without its navigation bar, so tabs from
  page to page would pile up. A list opened is such a page, and going back finds the one beneath as it was.
- **The answer says which view it is of,** and the page goes by that: Vela knows no param nobody has chosen, whatever its default. While the view asked for is not there yet, a skeleton is; when it fails, "Try again". The tabs are of a source of their own (`views`), so they stay then.
- **The five have no heading:** the tabs stand under Vela's own "Scenes". A list opened has one, with the Performer's or Studio's picture beside it. A card has the title, then the Studio and the date; Ether's card gives no Performers' names.
- **A row is a list's first 16 Scenes** (`PageAsked.alone`), as Vela does not page a row. It has 2.5 s, answers with what is there, leaves the rest of the 16 to Background work, and is asked for
  again after 10 s until it is full. One whose Scenes are all held asks no source. A row without a Scene is not drawn, name and all.
- **Performers, Studios and Tags** are the lists of a Stash app (`stash/directory.ts`), 48 a page. A search has the best first.
- **Pictures** are fetched by Ether from their source, which it does only for hosts of the manifest: StashDB's and ThePornDB's, SVG logos drawn by Ether. JAVStash's are not shown: its rules ask for
  the plugin's own name with each request and allow few a minute, and the plugin's copies have no address Ether would take. So JAVStash is asked nothing for these pages. One that StashDB or ThePornDB has too shows theirs. A row without a picture shows its initials, or its name.

A list of Scenes:

- **It is a list as a Stash app's** ("A list" above): cut from the index as it was at the first page, with the same rules for a source that is down, a Scene that
  always fails, a Rule that hides most, and an index not filled. Its scrolls are its own.
- **Piecemeal, 12 Scenes at most at a time** (`Piecemeal`, `src/stash/index-list.ts`). Ether gives a source 4 s, and draws a card only for a Scene it holds, so those not held
  are fetched by id and kept first. Unlike StashFlow, Vela goes on for as long as it is given a new cursor. So what is there is shown, few or none, and the next ask begins
  where it ended. When some did not come, StashDB is asked for half as many a request, down to one, which finds the one that fails; an ask that got further asks for twice as many again. Background work has what did not
  come and the three pages after.
- **A list goes on with the Scenes held alone** once a Rule hid the first 100 it fetched: a Stash app's does after 1,000, which would take many answers of 4 s.
- **It fails (502), and Vela offers "Try again",** after eight asks in a row that got no further: with Scenes left whose source is down, or JAVStash's minute is full. It never
  ends there as if it were whole. It does end when all that is left are Scenes that fail when asked for alone.
- **Without a Scene** the page says why (`whyNone`): they are still to come, no source is asked for any as no key is saved, or none is listed.
- **To whom** (ADR-0004). Off as installed (`default: false`). Once on, Ether shows its name to every Viewer whose rating limit allows XXX and asks nothing else.
  - A Viewer whom Ether shows no Scene (no access to the library, or Rules that hide all it holds) is answered the same empty page whatever they ask,
    without names or counts, and nothing is fetched for them.
  - With the library not shown in Vela, Ether drops every Scene from the answer, and does not tell the plugin. The screen then draws neither names nor
    a count, and says that the Owner can show it. Home does so too when Ether held nothing yet: its first row then comes without the Scenes it had. They are in the answer Vela gets all the same.
- **VR Scenes** are as on Ether's page for the library while they are for VR players alone: those Ether holds are listed, and no others are brought in (`rowsInVela`).
- **The count** is of the first page's answer, and is left out when a Rule hid a Scene of that page, or the page did not come whole. A Rule that hides only later ones is
  still counted, and so are the Scenes beside each name, as in StashFlow.
- **Nobody is named** whom the lists have no Scene of, in the head of a list opened by an old link either, so nobody left out for their age is. A source that refuses or is late takes away its
  pictures alone.
- **They are kept as any Scene looked up,** noted when shown, and the Rolling window removes them. Nothing is pinned.

## Out of scope

"More like this"; filtering every Performer by looks; a shared ready-made index; JAVStash; Vela's Library tab, filters and Tags over
Scenes Ether does not hold (Ether browses only what it holds; the plugin's own Scenes page has them).

## Measured (2026-12-26)

- **Speed, 1.1M made-up rows** on a throwaway Ether: pages 0.05 to 0.5 s, 0.7 s at worst; after a restart up to 1.5 s;
  198 MB; a build of 10 minutes; a day's changes 17 s; 400 MB of extra memory while building, which must come down.
  The prototype is `~/.ether-test/index-test/prototype-code/src` (its row holds names and titles; this one need not).
- **ThePornDB,** 129 requests: `/sites` has 108,406 (100 a page; 1,000 is a 422); of 5,500 sampled 60% are creators' by
  their platform (ManyVids, I Want Clips, FansDB, Yourvids); Dorcel has four `Dorcel: ` series and is none. Many of the
  other 43,000 are one amateur's page under a studio network, or a JAV label with no Scene on `/scenes`. `/scenes` gives 25 a page
  at most. GraphQL's `queryScenes` answers nothing and `searchScene` 25; `findScene` under 100 aliases gives 100 Scenes in
  2.1 s, 100 KB (25 in 1.3 s); its `studio.parent` was null for all 8 Scenes compared, each under a parent by `/scenes`. `/changes/scenes` had 9,850 for two days, and goes back two weeks at most.
- **StashDB:** `queryScenes` answers 1,000 Scenes and more a page, deep pages as fast (`docs/research/stashdb-api.md`).
- ThePornDB's studio Scenes: 2.7M (2.1 to 3.3M; ADR-0009).

### Requests to ThePornDB, before and after #242

From a trial on a real day (2026-12-26: ThePornDB alone, 1 day to import) and ThePornDB's own counts: about 5,000 changes a day, 85 to 155 pages a day to
import, 1,085 pages of sites. One request each 3 s is 28,800 a day. "After" is counted from the code and its tests, not yet on a real Ether.
#309 adds a request for each new studio Scene with a Performer without a birth date: at most some 1,000 a day, not measured.

| | Before | After |
|---|---|---|
| **Each day** | **about 1,000 to 1,200** | **about 160** |
| Pages of changed Scenes | 72 by the sync, 50 by the index | 72 (3 an hour) |
| Changed Scenes | about 600 held ones, one a request; 50 by the index | 72 |
| The new day | 95 to 155 pages | 1 or 2 |
| Days read again, at 7 and 30 days old | 100 to 150 pages | none |
| Whether a Studio is one creator's | 10 to 146 | up to 2 for each site added that day |
| **A new install, a day to import** | **about 1,900** | **about 1,250** |
| The day's pages | 95 | 95, and up to as many for today |
| Whether a Studio is one creator's | 146 | none |
| The sync's first run | 44 pages, and about 500 Scenes one by one | none |
| The list of sites | 1,085, after all of those | 1,085, beside them |

Thirty days are some 3,500 pages of a new install either way: 3 hours with all of ThePornDB's turns, about 6 with every other.

### The index as built (2026-12-27)

A throwaway Ether v0.4.2-beta.10 on an M-series Mac, 1.1M made-up StashDB Scenes and 2.7M of ThePornDB, spread as recorded
searches have them; the times are of a request as the client sees it. 89,000 more were put as a walk does before the pages were timed.

| What | Limit | Measured |
|---|---|---|
| A page, 27 kinds of list, pages 1, 6 and 100 (486 asked) | 1 s, 95th percentile | 0.96 s; median 0.30 s; worst 2.05 s |
| The first after a restart, nothing of the files in memory | 2 s | median 1.5 s; 4 of the 27 kinds over 2 s, 2.9 s at worst; Ether starting the plugin is 0.57 s of each |
| Size | 750 MB | 733 MB (193 B a Scene), and up to 45 MB more for half an hour after a busy walk |
| Memory of one instance | 256 MiB | 49 MB for a merge of 41,000 rows (below); all of Ether grew by 285 MB with one instance timed |

- **What is slow** is text: a word that is a Tag's name finds a tenth of all Scenes (0.6 to 1.3 s, 2 s when new to the instance), as
  best first needs those with it in the title apart. Filters alone take 0.04 to 0.9 s, 1.1 s for page 100 under ThePornDB's What to import.
  A turn of a loop in Ether's engine is 0.7 µs and a read of a blob 0.2 ms, and a list is asked of some 70 parts.
- **A put** of 25 Scenes took 0.21 s, of 1,000 5.9 s, before #238 (below); a put writes what it holds and no more. **Upkeep** makes one part of eight of 1,000 in
  13 s, of 65,536 rows in 68 s, so it is for Background work only. Marks: 40 in 0.06 s, 300 in 0.4 s, 1,000 in 1.2 s.
- **A walk** of 25 Scenes each 3 s writes about 1.2 GB a day, parts made anew counted. With 62 small parts waiting, twice what upkeep leaves,
  the 95th percentile of a page was 1.06 s, the median 0.35 s.
- **A Viewer's request tidies nothing** (#248): it adds its small part, and past 80 of them the index's task is wanted at once (`SceneIndex.crowded`)
  and not at its hour. With no Background work at all they stop at 1,000 (`MOST_TINY`), some hundreds of pages looked up or Scenes played: what a request
  would add then is noted, as when the turn is taken, and put in by the task once it runs; of such notes the newest 100 are kept. A list's time grows in
  step with their number (a part 2 µs in Node on a Mac, 2 to 3 ms in Ether's engine by the line above), so 1,000 add 2 to 3 s; not measured on an Ether.
- **A Scene put again as it is** but for its marks, as each of a page's that comes to be held, has its marks set and its row left where it is (#341): no new row, and none gone for upkeep to clear.
- **Of ids:** the 40 on a page in 0.2 s, 300 in 0.8 s, 1,000 in 2.2 s, right after marks changed.
- **Counts** of 40 groups 0.45 s, of 300 2.2 s. **Every value** of a field with its count is for Background work.
- **The three orders** (#250, 2026-12-27; a real index of 943,000 of StashDB's Scenes in 48 parts, Ether's engine outside an Ether, on a Mac in use; what a
  step takes on the slow cores a job runs on swings with what else runs there):

  | | before, slow cores | now, slow cores | before, fast cores | now, fast cores |
  |---|---|---|---|---|
  | Studios (11,749) | 71 s, 21 steps | 9.1 s, 4 steps | 11.1 s | 2.3 s |
  | Tags (2,910) | 69 s, 21 steps | 9.3 s, 4 steps | 12.9 s | 2.2 s |
  | Performers (79,417) | 154 s, 34 steps | 28.5 s, 8 steps | 22.7 s | 6.0 s |
  | All | 294 s | 47 s | 47 s | 10.5 s |

  A step was up to 10.5 s and is up to 5.2 s; memory stays under 20 MB. The numbers are the same, row for row, under three settings of What to import.
  Going through the values in 64 shares cost most: each read every part's names again, and lists shared by two terms one by one. There is now a share for
  each 131,072 rows; a list is added up by a byte a row (`Tally`), or is its length when all of a part is listed; a dense one is what it has less those
  not listed. **Counts are not kept by part:** the length of a list is that already, and a part of any size has rows replaced each day.

**StashDB's real walk** (#238, 1,147,564 Scenes; the same Ether and Mac). It was five times slower than the made-up Scenes had been, and not for
their content: a real Scene took a put 6 ms at a request's priority, as a made-up one had. Ether runs a job's steps at a lower priority, which on
macOS leaves them the efficiency cores alone, shared with all else in the background, and there the same work takes three to five times as long.
Nothing in the plugin can ask otherwise, so the work itself was cut.

| Of one real page, 1,419 Scenes, in Ether's engine | Before | Now |
|---|---|---|
| Asked and read, at a request's priority (without StashDB's own time) | 3.1 to 3.4 s, 7.4 MB | 0.65 s, 1.4 MB |
| Put, at a request's priority | 8.1 to 8.6 s | 4.5 s; 3.2 s when the instance knows the page's names |
| Put, at a job's | 28.7 s | 11.6 to 17.2 s |

| Of the walk itself, a job on that Mac | Before | Now |
|---|---|---|
| A page | about 1,400 Scenes: 54 s, of them StashDB and reading its answer 12, the index 42 | about 2,600 Scenes: 45 to 50 s, of them StashDB and reading its answer 6, the index 39 |
| For each 1,000 Scenes brought in | 41 s, and each row merged twice | 18 s, and each row merged once |
| All of StashDB | about 16 h (78 pages in 5,264 s, merges among them) | about 7.5 h by these pages and one merge; not walked to its end so |

- **On that Mac again, 2026-12-29:** a page of some 2,800 took 71 s, StashDB's answer 4 of them. So which source answers quickest does not decide
  how long the walks take together, and the shortest walk goes first (`javStashWalking`).
- **A page of 1,500 would still take about 25 s there, not 15.** What is left is spread thin: of a put the terms, words and twin keys are half, writing
  the part a third, looking up what the index has a tenth. At a request's priority such a page should take
  about 10 s, StashDB's 4 to 5 s among them. On Linux a job is only less preferred (nice 10), so it should take about that; that is not measured.
- **What was done:** the walk asks for a fifth of the Scene; a value's hash, words and folded name are worked out once a put and kept for the next;
  one pass over a Scene's Performers; ids are looked for from where the last one was; a store's keys are listed before 256 of them are
  read; blobs are encoded six bytes at a time; and pages of 3,000 go straight into a full part (about 61,000 rows, 6 minutes on that Mac with other
  work beside it, 66 s at a request's priority).
- **Memory** of the instance: 23 MB for a put of 1,419, 49 MB for a merge of 41,000 rows.
- **Size:** the bytes written for that page are the same as before.

**JAVStash's walk** (#336, 2026-12-28; made-up Scenes with titles of some 48 Japanese letters, Ether's engine outside an Ether, on the same Mac at a request's
priority). In the first real one each fifth step, the put of 2,200 Scenes, took 63 to 77 s at a job's priority, and one, a merge, 522 s. Such a Scene has some 93 words,
nearly all of them pairs of letters: a put has 58,000 different ones, 24 puts 290,000.

| Scenes in the index | A page alone | Put, before | Put, now | Merge, before (24 puts) | Merge, now (13 puts) |
|---|---|---|---|---|---|
| 50,000 | 0.25 s | 21.4 s | 12.1 s | 207 s | 57 s |
| 200,000 | 0.25 s | 21.5 s | 12.2 s | 219 s | 57 s |
| 380,000 | 0.25 s | 25.0 s, the instance's first | 13.6 s, the instance's first | 207 s | 57 s |

By these a walk of 400,000 is 93 minutes of work before and 53 now, besides JAVStash's own time and the slow cores a job has.

- **What took the time:** `split` and `matchAll`, which make their regular expression anew at each call (0.4 ms there), for each title and name; an `await` and a call of Ether's
  encoder for each word; and in a merge a read for every 32 words of every part (45,000 in all), and a look through all 24 parts for each next word.
  Neither the size of the index nor the pairing of titles did, with the marks of #309 and #330 that it settles: that is 0.4 s of a put.
- **What was done:** a title is cut in one loop, letter by letter; a pair of letters is a number, and numbers are put in order by the engine itself (`index/pairs.ts`); a merge
  gathers the rows of all parts so, some 260,000 at a time (`index/part-gather.ts`). A merge of the same 24 puts took 94 s so, in 1,100 reads.
- **A merge takes at most 24 MB of parts** (`MERGE_BYTES`), whatever their rows. JAVStash's parts are then of some 29,000 rows, about 15 in all and not 8: the newest Scenes and a search
  of an index of 400,000 took 0.12 and 0.42 s, the first in an instance, and take 0.14 and 0.48 s; 1 to 4 ms more after that. Each row is still merged once.
- **A put and a merge of the same parts write the same as before,** byte for byte, and an index already built stays as it is. A walk of 400,000 writes 539 MB and not 528, as smaller parts share fewer words.
- **An hour's changes** do not pay that price: a put of 25 Scenes into an index of 400,000 took 0.39 s and takes 0.24 s; each 32nd is followed by a merge of the small parts, 11.0 s before and 3.9 s now.
- **StashDB's and ThePornDB's Scenes** take a put as long as before (made-up ones: 2,600 in 10.0 s, 1,000 in 5.6 s), and a merge no longer.
- **At a job's priority**, beside another Ether's walk on the same two slow cores: a put, the instance's first, 101 s before and 68 s now; a merge 270 s now; one of 24 puts, even in the new way, took 510 s.
- **Memory** of the instance: 60 MB for such a merge, 73 MB before.

**The whole real index** (2026-12-27; all 1,147,573 of StashDB's Scenes, 200 MB of blobs and 0.9 MB of KV; an Ether v0.4.2-beta.10 on the same Mac, at a load of
8 to 10). The walk took 13 h on the Mac busy with other work, with an older build for its first two thirds. A page of 40, as the client sees it:

| List | First | Again |
|---|---|---|
| Newest | 1.3 s | 1.1 s |
| Its page 2; page 10 | 1.05 s; 0.71 s | 0.28 s; 0.24 s |
| Oldest, its 40 Scenes all fetched | 6.2 s | 0.28 s |
| Random, before #272 (now: below) | 7.5 s | 7.1 s |
| Longest | 2.8 s | 0.39 s |
| By title | 1.7 s | 0.84 s |
| A Studio's; a Performer's | 0.84 s; 0.73 s | 0.34 s; 0.34 s |
| A Tag's (376,276 Scenes); two Tags less one | 0.80 s; 0.73 s | 0.32 s; 0.25 s |
| Searches: "yoga"; "massage" | 1.7 s; 1.8 s | 0.46 s; 0.47 s |
| "blonde pool"; "step mom kitchen" | 3.5 s; 3.2 s | 0.59 s; 0.76 s |
| The same two at a load of 5 to 6 | 2.7 s; 2.2 s | 0.55 s; 0.77 s |
| Studios by Scenes; Tags by Scenes | 1.4 s; 1.8 s | |
| Performers by Scenes, at a load of 5 to 6 | 2.0 s | 1.2 to 1.9 s |
| The first list after Ether starts | 3.9 s | 0.3 to 1.1 s, the next lists |

- **Performers by Scenes took 5.8 s once,** just after a new build was put on: its count, 121,574, is that of StashDB's own list, which stands in until
  Background work has made the plugin's order (101,419 with a Scene listed).
- **The first list after Ether starts** took 4.1 to 4.7 s at a load of 5 to 6 when asked within seconds, and 2.3 s when asked 45 s later.
- **Random order** (#272; a load of 5 to 8):

  | | Before | Now |
  |---|---|---|
  | Another seed, once a page was fetched ahead | 4.3 to 9.2 s | 1.0 s three times, 2.4 s once |
  | The same seed again | 4.3 to 9.2 s, other Scenes | 0.6 to 1.0 s, the same Scenes |
  | A first page whose 40 Scenes are all fetched | 4.3 to 9.2 s | 4.2 to 10.4 s |

- **Where a page of 40 fetched goes** (35 pages; the median, and the range): StashDB's one request 2.9 s (1.3 to 7.3); Ether writing the 40 items 0.9 s
  (0.8 to 1.0); the index's rows 0.4 s (0.3 to 0.6); the question to the index 0.3 s (0.2 to 1.1); the rest 0.3 s. The Studios' logos were 0.3 to 0.8 s more, once 2 s,
  and are nothing now. So such a page is not within 3 s: StashDB alone takes that long for 40 Scenes from all over its years. Only marking the rows whose Scene had not changed saved
  0.05 s and is not done.

**StashDB's pages over a slow connection** (#274; 2026-12-27; one packet in ten lost on the way to StashDB, and 300 ms there and back; one request
at a time, asked through Ether with 60 s to answer):

| Page | Time | Size, unpacked |
|---|---|---|
| 3,000 ids alone | 3.7 s | 0.1 MB |
| 750 rows; 1,500; 3,000 | 15 and 18 s; 27 s; 59 s, and once over 60 s | 1.0; 2.0; 3.9 MB |
| 375 whole Scenes; 750; 1,500 | 55 and 56 s; over 60 s; over 60 s | 2.1 MB; |
| 3,000 rows and 1,500 whole Scenes at once | both over 60 s | |

- **StashDB was not slow:** the bytes came at about 14 KB/s, packed, from soon after the request to its end. Half a page takes half the time, so the Scenes a minute stay as
  they were: some 3,000 rows, or 400 whole Scenes.
- **Two pages at once share that,** and make each other late. Background work asks for one at a time; only a Run now pressed meanwhile adds another.

**Both sites' work at once** (#280; 2026-12-27; a new install with both keys on the same slow connection, from Ether's log of the job's calls):

| | Turns by step, 28 min | After a long step, half as long for short ones, 13 min | The same but after any step of 10 s, 26 min |
|---|---|---|---|
| ThePornDB's steps answered a minute (20 is the pace) | 1.2 | 4.8 | 4.0 |
| Pages of the list of Studios; of the days to import | 8; 23 | 26; 34 | 51; 54 |
| The walk's share of the time | 84% | 58% | 47% |
| Scenes the walk read, an hour | 54,200 | 58,300 | 49,900 |

- **What the walk read an hour is not to be compared as it stands:** its pages had grown from about 1,000 Scenes to 1,700 as the connection got better. Its share of the time is: a third less.
- **The last column** had an hour's sync, and eight answers of ThePornDB that took 19 to 121 s, each of which gave ThePornDB's other task a rest too. So only a task whose steps are usually long is followed by one.
- **ThePornDB is not asked at its whole pace:** a page of 45 to 65 s cannot be interrupted, and turns not used meanwhile are not saved up. In a rest it is asked every 3 s.

**Several instances at once** (#243):

- **A change is worked out and its rows are stored before the writing turn is taken.** In the turn it stores one small file (what it says of
  other parts, and the head) and writes the state. When another change came first, only the parts that one brought are looked at. A put of
  3,000 Scenes held the turn for 63 of 178 ms; now for 0.4 of 187 ms, and for 7 of 195 ms when another came first (Node on a Mac, storage in memory; not
  timed in Ether's engine).
- **A Viewer's page or a Play waits for the turn for 2 s at most** in all, however many changes it makes. What it could not write is noted, a key for
  each miss, and the index's task puts it right from what Ether holds. Background work waits for as long as it takes.
- **A writer that died** holds the others up for 10 s, not 30: a change that needs longer renews its turn. Storage has no write on a condition, so
  this rests on a write of the state landing within the turn it was made in: one that hung for some 7 s or more while others' went through could undo a
  change.
- **A walk's or a sync's page** takes the marks of its Scenes (held, Available, a Local file) from the plugin's stores, unless a row's marks
  changed since it began to read them: then the row's are kept.
- **A merge** changes nothing once its parts are gone or another took its turn, and deletes the files it stored. Names that others count on a part for
  stay with it when it has no row left.
- **A file of the index, or its list of parts, gone from Ether's storage:** whoever asks next finds it out. The index begins again, empty, under a new name (`IndexStatus.begun`);
  the state of either walk is of one name, so Ether's own Scenes are put in again and both walks start again. Lists ask the sources
  beside the index meanwhile, as in a first walk. A list during that has the Scenes held and what the sources answer.

## Tests

Through the plugin's own requests on `MemoryHost` with the fake sources, as elsewhere. The index's interface has a test of its
own against the reference browse, with random Scenes and queries. Speed, size and memory are measured on a throwaway Ether with
3.8M made-up rows, before lists are built on it: a page in 1 s (the 95th percentile; 2 s for the first after a restart), 750 MB,
256 MiB of memory. Past those, ThePornDB's part is cut to what fits.
