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
7. Status says how far JAVStash's index and import are, and what to do when its key is refused.
8. Nothing changes for an install without a JAVStash key.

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

Both are Tags, so What to import's Tags leave them out. JAVStash's are its own: `ベスト・総集編`, `女優ベスト・総集編`, `※ Compilation`; `VR専用`.

## Measured with a key

119 requests on 2026-12-28: `docs/research/javstash.md`, section 8.

## Not in this feature

- Merging held Scenes across JAVStash and the others (ADR-0012).
- Sending anything to JAVStash: edits, fingerprints or votes.
