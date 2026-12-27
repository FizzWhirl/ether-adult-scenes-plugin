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
5. The Owner chooses which names show: Latin letters where there are any, or as JAVStash has them. A search finds either.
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
| No `searchPerformers`, no `searchScenes` | A request whose query names either, or the older `searchPerformer` and `searchScene`, is refused before it is sent. Words are answered by the Scene index, a code by `queryScenes(code:)`, a name by `queryPerformers(names:)` |
| At most 60 requests a minute | One pace for the whole pool: a request each 1.2 s, 50 a minute, a Viewer's ahead of Background work (`src/pace.ts`, ThePornDB's pace made general) |

Filling the index takes about 800 requests of 500 Scenes, some 20 minutes, once an install; then only what changed.

Its pictures are on its own host, so they keep the same rules: they are fetched by the plugin, named and paced, and kept (ticket #310).

## How it works

### Asking (`src/javstash/client.ts`)

JAVStash runs stash-box, so `createStashDB` asks it, told its address and its name for messages, over a fetch that takes a
turn of the pace and names the plugin. A 429 or `Retry-After` rests every instance, as ThePornDB's does.

### Ids and the source (`src/javstash/source.ts`, `catalogue/`)

`javs-` before every Scene, Studio, Performer and Tag id coming in, taken off going out. `CatalogueSourceName`,
`sourceOfId`, `catalogueSources` and `index/ids.ts` learn the third.

As built (#301):

- **The prefix is put on and taken off around the whole client** (`withJavStashIds`), so `rowsByDate`, `edits` and every other method speak the plugin's ids.
- **JAVStash answers for its ids** (`CatalogueSources.forId`), but is not in `CatalogueSources.list`, which the feed, the folder scan and Packs ask by name, until files are Matched by product code.
- **A looked-up Scene is a `held` row of the Scene index** until the index walks JAVStash. The index's packed ids have a shape of their own for `javs-`, and an index written before is read as it is.
- **Its Performers' and Studios' own pictures show nowhere,** and Kodi shows none of its Scenes': an app would load them from JAVStash itself.
- **Its Scenes have no days to import yet:** an untouched one leaves by the Rolling window from when it was looked up.
- **A file's hash is not asked of it.**

### Bringing Scenes in

Recent days, the hourly sync, Favourites' whole histories and Scenes looked up are StashDB's tasks, told which
stash-box they ask. The index's walk is StashDB's, at JAVStash's pace. New Scenes are not in JAVStash's edit stream: they and changed
ones are read by `UPDATED_AT`, and the edit stream says only what was deleted or merged.

### In the Scene index (`src/javstash/index-task.ts`)

As built (#302): the walk is StashDB's (`catalogue/index-walk.ts` has what both share), as a task of Background work of its own.

- **A page is 500 Scenes,** and one that is late or too large is asked for in halves, down to 100. Each begins a little before the end of the one before, so all
  402,203 take some 900 requests. At one each 1.2 s or as long as JAVStash takes, that is 20 to 30 minutes, and what putting them in the index takes besides:
  3,000 made-up Scenes with Japanese titles took 4.3 s in Ether's engine where Latin ones took 1.6 s, so perhaps 40 s for each 1,000 on the slow cores of a busy
  Mac (StashDB's real ones: 15 s). Not measured on an Ether.
- **Five pages are gathered in memory for one put,** so that a Scene is written to disk twice, as StashDB's is. A restart, or another instance taking the
  next step, reads again only what came since the last put; an instance that finds a gathering begun by another gathers half as much.
- **Each hour, after the walk:** the Scenes last updated since the run before, new ones among them; then the edits, for what was deleted, Merged or renamed; then
  the Scenes of what was Merged or renamed, read again.
- **A row has what StashDB's has,** each Performer's birth date and so the ages among it, and two things to be found by: the product code, whole or
  without its hyphen (`sone718`), and the Performers' aliases, which is where their Latin names are. A search for a Performer StashDB knows
  also lists the JAVStash Scenes with that name among them. A Performer's own page does not: whose it is, is for the pairing to say.
- **Japanese has no spaces,** so a run of its letters is kept as each two that stand together, and any part of a title, name or Tag is found (`index/cut-words.ts`).
  That goes by the letters and not by the source. A title that has all the pairs apart is found too.
- **Its size,** of made-up Scenes with titles of 48 Japanese letters (Node on a Mac): 427 B a Scene, 19 of them the aliases and 100 the pairs, or some 170 MB
  in all. The same with Latin titles is 159 B. Real titles share more of their pairs, so they should take less.
- **With StashDB's 200 MB and ThePornDB's 530 MB** that is about 900 MB of the 939 (896 MiB) the index may use of Ether's quota as installed (#313). Past it each walk stops, and Status says where the Owner
  raises the quota: a plugin cannot raise its own.

### Trending (`catalogue/trending.ts`)

As built (#314):

- **One request a day** asks JAVStash for its 500 most trending titles, as StashDB is asked for its own. It is a step of the index's task, so JAVStash's key alone
  is enough, and it runs without room for the walk too.
- **A list for each source, put together as it is read:** one of each in turn, StashDB's first, of the sources whose key is saved and card on. The Group, the
  built-in saved filter, the word `trending`, the VR list and the ten Scenes a day Prepared ahead all read that one list.
- **The Group and the filter** are "Trending on StashDB", "Trending on JAVStash", or "Trending" with both, always with the id `trending`. With neither key they are not there.
- **An error or an empty answer** leaves the last list, is tried again within the hour, and is said in the log alone. JAVStash has not been asked for this order yet (its schema has it).
- **A title in both lists shows once when the pairing below is in,** and is then to stand at the better of its two places: until it is joined here, the row that is hidden just drops out.

### One title, once (`index/twins.ts`)

Two rows are the same title when both are JAV, their product codes are equal and their dates are not more than two months apart
(228 of 229 measured). A code is compared whole, leading zeros and a shop's spelling aside (`sone00718` is `SONE-718`), and a
site's ending stays in it (`021415_01-10mu`). A code two rows of one source share pairs nothing. JAVStash's row is listed, else StashDB's,
else ThePornDB's. One Available or with a Local file is listed all the same.

### Names

A setting, **JAVStash's names**: Latin letters where there are any (as installed), or as JAVStash has them. Both are kept for searching.
It changes Performers (96% of appearances have a Latin form). Titles and Tags are Japanese either way: JAVStash has no others.

### Studio

The label is the Studio and its maker the parent, as JAVStash has them. **For the Owner to confirm.**

### Compilations and VR

Both are Tags, so What to import's Tags leave them out. JAVStash's are its own: `ベスト・総集編`, `女優ベスト・総集編`, `※ Compilation`; `VR専用`. A title with `VR専用` is a VR Scene as one with StashDB's Virtual Reality is (`catalogue/vr.ts`): it is in the VR lists, and its 3D Releases play.

## Measured with a key

119 requests on 2026-12-28: `docs/research/javstash.md`, section 8.

## Not in this feature

- Merging held Scenes across JAVStash and the others (ADR-0012).
- Sending anything to JAVStash: edits, fingerprints or votes.
