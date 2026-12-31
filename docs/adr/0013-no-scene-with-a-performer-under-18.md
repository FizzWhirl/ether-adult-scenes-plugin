---
status: accepted (2026-12-28, issue 309; four Tags added 2026-12-29); takes the place of the choice of 2026-11-25 to keep every age
---

# A Scene with a Performer under 18 on its date is left out, always

The plugin kept every Age in the Scene as its source has it, under 18 too (the Owner's choice, 2026-11-25), and left it to
What to import's Youngest age to leave such a Scene out. A protection that has to be switched on, and that some lists do not
ask, is none. Ether's Marketplace asks of a plugin for adults that content involving minors is always left out, for every
source, with no setting and with a test. The Owner decided on this rule on 2026-12-28.

**A Scene is left out when any Performer in it, of any gender or none, was under 18 on its date** by the birth date and the date
recorded. A recorded age of 0 and a birth after the Scene count: a wrong date leaves the Scene out rather than in. **There is no
setting**, and nothing else the Owner chose bears on it. An unknown age leaves nothing out.

**In doubt a Scene is out.** Where the dates known allow that a Performer was under 18, they count as under 18: a birth date that is a
year or a month alone is taken as its last day, and a Scene's as its first; of a release and a production date the earlier counts.
Born in 2002 and in a Scene of 2020-01-02 is out, born in 2001 is in. The ages shown, sorted and filtered by are as they were,
so such a Scene could say 18.

**The same title on any other source is out too,** whichever of them has the birth date, and so are its items: of StashDB's, JAVStash's and
ThePornDB's rows of a title one is enough, also where two of them are one only through the third. To share a day, title,
Studio and Performer with such a Scene is enough here, or its product code within the dates in which that is one title; not to list a title twice takes that it can be told which
Scenes are one. Two Scenes of one source with the same code and different Studios are different titles: a western Studio numbers its own. Not so JAVStash's, whose codes are one title's each.

**What any source says counts from the moment it says it,** whatever the plugin then does with that Scene: one that is Merged into
another, or is not kept at all, still says it of the title. Not one its source has deleted: that record may have been the wrong one, nothing would
correct it, and a stash-box says of no Scene which one it was merged into.

**A Local Scene whose file is named by such a title's code** is in no list either, when the code is JAVStash's, where each is one title's.
Its length is not asked. It stays in Ether, hidden, as the file is still the Owner's.

**Four Tags leave their Scene out as well** (2026-12-29): Loli and Shota, which the Owner named, and ロリ and ショタ, the same two as JAVStash
writes them, as it has no Latin ones. All of the above goes for them too. Only a Tag's whole name
counts, in any case and with spaces around it ignored, as the source gives it, before the language setting changes what is shown; an English Tag shown of another record counts too.
"Lolita", "ロリ系" and "ゴスロリ" leave nothing out, nor does a title, a description, or a Studio's or Performer's name: many of those are of
legitimate releases. The four are in no list of Tags and no picker.

One function says it (`leftOutByAge`, `src/catalogue/adults-only.ts`). It is asked where the sources answer, where a Scene is
written to Ether, and of every row by every question of the Scene index.

## Considered options

- **A setting, on as installed.** It could be turned off.
- **The Scene's row out of the index too,** as for one its source deleted. The same title of another source, which may have no birth date,
  would then be listed in its place. The row stays, in no list, search or count, and keeps the others out.
- **A list of words or names as well.** The Owner chose the age alone (2026-12-28), and a day later the four Tags above as the one narrow exception.

## Consequences

- A Scene with a wrong date in StashDB, JAVStash or ThePornDB is missing until it is corrected there.
- Those written before the rule are out of every list from the first request by what their own rows and items say, and Background
  work removes them from Ether at once, whatever Touched them. **Some of it only a row written since says:** a year or a month alone,
  a production date, a ThePornDB site's own birthday, and that another source's copy is under the rule. A Scene that is out by one of
  these alone is listed until its row, or its copy's, is written again. Only builds that were never released filled an index without
  them. Such an index is filled again once; there is no migration. A release before this has no index, and fills its first one with all of it.
- ThePornDB's GraphQL does not say what birthday a site itself has of a Performer; its REST API does. A changed Scene with a Performer
  without a birth date is so asked of REST too, one request each, before it is listed or kept.
- A Performer's birth date corrected at any source has their Scenes asked for again, once for each date: they leave, or come back.
- A Local file of such a Scene stays known as its file, and is shown nowhere: as a Local Scene it would be in the library again.
- **A Scene no walk reads is noted too:** a JAV title of ThePornDB that a look or a Release finds, and that is left out, has a row from then on, so that JAVStash's of the same code goes with it.
- A Scene Ether holds is removed by the next Background work after a row of its title says so, whichever source's.
- A row written before the four Tags counted holds its Tags, and is judged by them, so no source is walked again. The rows of the same title on other sources
  are marked once, with the index's next hourly upkeep (`SceneIndex.settleTagged`).
- A Tag taken off at its source brings the Scene back as that source tells of the change.
- A Local Scene that the Owner gave one of the four is hidden too, and stays in Ether.
- A new source has to give its Scenes through `marked`, with their Performers' birth dates and their Tags.
