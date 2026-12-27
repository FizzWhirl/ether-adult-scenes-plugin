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

Filling the index takes about 4,000 requests of 100 Scenes, some 80 minutes, once an install; then only what changed.

## How it works

### Asking (`src/javstash/client.ts`)

JAVStash runs stash-box, so `createStashDB` asks it, told its address and its name for messages, over a fetch that takes a
turn of the pace and names the plugin. A 429 or `Retry-After` rests every instance, as ThePornDB's does.

### Ids and the source (`src/javstash/source.ts`, `catalogue/`)

`javs-` before every Scene, Studio, Performer and Tag id coming in, taken off going out. `CatalogueSourceName`,
`sourceOfId`, `catalogueSources` and `index/ids.ts` learn the third. Pictures come through Ether's `art` reply, as ThePornDB's do.

As built (#301):

- **The prefix is put on and taken off around the whole client** (`withJavStashIds`), so `rowsByDate`, `edits` and every other method speak the plugin's ids.
- **JAVStash answers for its ids** (`CatalogueSources.forId`), but is not in `CatalogueSources.list`, which the feed, the folder scan and Packs ask by name, until files are Matched by product code.
- **A looked-up Scene is a `held` row of the Scene index** until the index walks JAVStash. The index's packed ids have a shape of their own for `javs-`, and an index written before is read as it is.
- **Its Performers' and Studios' own pictures show nowhere,** and Kodi shows none of its Scenes': an app would load them from JAVStash itself.
- **Its Scenes have no days to import yet:** an untouched one leaves by the Rolling window from when it was looked up.
- **A file's hash is not asked of it.**

### Bringing Scenes in

Recent days, the hourly sync from the edit stream, Favourites' whole histories and Scenes looked up are StashDB's tasks, told which
stash-box they ask. The index's walk is StashDB's, at JAVStash's pace.

### One title, once (`index/twins.ts`)

Two rows are the same title when their product codes are equal (letters, then number, leading zeros aside) and both are JAV. What else must
agree, and what a shared code does, is settled by the measurement below. JAVStash's row is listed, else StashDB's, else ThePornDB's.
One Available or with a Local file is listed all the same.

### Names

A setting, **JAVStash's names**: Latin letters where there are any (as installed), or as JAVStash has them. Both are kept for searching.

## To be measured with a key, on a throwaway Ether

Each settles a choice above; about 200 requests, within the rules.

1. Does a Scene name its label as well as its maker, and how? (Studio: maker or label. The Owner wants to see it first.)
2. How many titles share a code; how many have none; which code shapes there are.
3. How compilations and VR are marked.
4. How many titles and Performers have a name in Latin letters, and where.
5. How many of StashDB's JAV titles, by code, JAVStash holds, and whether their lengths and dates agree.
6. The largest page it answers, how long a page takes, and whether deleted Scenes are in lists.
7. Whether fingerprints are answered with everything else.

## Not in this feature

- Merging held Scenes across JAVStash and the others (ADR-0012).
- Sending anything to JAVStash: edits, fingerprints or votes.
