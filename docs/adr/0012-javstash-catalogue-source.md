---
status: accepted (2026-12-28, feature javstash, spec docs/javstash); amends ADR-0008 (two Catalogue sources become three)
---

# JAVStash is a third Catalogue source, and its record is the one shown for a JAV title

ADR-0008 fixed two sources: StashDB, the Catalogue of record, and ThePornDB for what it lacks. JAV is where
both are thin: about 22,000 of StashDB's 1.15 million Scenes, and ThePornDB's list only by the day. JAVStash
holds some 401,000, with codes, covers and Performers. The Owner asked for it as a full source with the
options StashDB has (2026-12-25), and for its record first where several hold a title.

**So JAVStash joins as a source of its own:** a key, days to import, a sync, and every Scene of it in the
Scene index. It is a stash-box, as StashDB is, so the StashDB client asks it, by JAVStash's own rules.

- **An id names its source:** JAVStash's ids are bare UUIDs as StashDB's are, so the plugin keeps them as `javs-<uuid>`.
- **The same title is listed once, and nothing is Merged.** Titles are paired by product code as a list is
  asked, in the Scene index, as a ThePornDB Scene that is surely a StashDB one already is (`index/twins.ts`).
  JAVStash's is the one listed. A Merge cannot be undone and moves plays and ratings one way only; a pairing
  found wrong is put right by the next build.
- **JAVStash's rules are kept by the client itself,** not by each caller, as breaking one loses the Owner's access.

## Considered options

- **Details only, for titles held already.** Small, but live held under 100 of them: nothing new to watch.
- **On demand only.** Most of the work of a full source, without its shelves of new titles.
- **StashDB's record first.** Its titles are in English, but it holds one JAV title in twenty.
- **Merging into one held Scene.** The riskiest code of the plugin, written for one direction, made three-way.

## Consequences

- With JAVStash and another source, a title played or rated under the other source's Scene keeps that there: the two stay two Scenes, and one Available or with a Local file is listed all the same.
- A title without a code, or whose code is shared, can be listed twice.
- One source more in every place that asks "StashDB, ThePornDB or both".
