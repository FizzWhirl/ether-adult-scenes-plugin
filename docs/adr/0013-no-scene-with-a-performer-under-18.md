---
status: accepted (2026-12-28, issue 309); takes the place of the choice of 2026-11-25 to keep every age
---

# A Scene with a Performer under 18 on its date is left out, always

The plugin kept every Age in the Scene as its source has it, under 18 too (the Owner's choice, 2026-11-25), and left it to
What to import's Youngest age to leave such a Scene out. A protection that has to be switched on, and that some lists do not
ask, is none. Ether's Marketplace asks of a plugin for adults that content involving minors is always left out, for every
source, with no setting and with a test. The Owner decided on this rule on 2026-12-28.

**A Scene is left out when any Performer in it, of any gender or none, was under 18 on its date** by the birth date and the date
recorded. A recorded age of 0 and a birth after the Scene count: a wrong date leaves the Scene out rather than in. **There is no
setting**, and nothing else the Owner chose bears on it. An unknown age leaves nothing out. Where a date is a year or a month
alone, the Scene is left out only when the Performer would be under 18 even if born on its first day and the Scene of its last.

One function says it (`leftOutByAge`, `src/catalogue/adults-only.ts`). It is asked where the sources answer, where a Scene is
written to Ether, and of every row by every question of the Scene index.

## Considered options

- **A setting, on as installed.** It could be turned off.
- **The Scene's row out of the index too,** as for one its source deleted. Its ThePornDB twin, which may have no birth date,
  would then be listed in its place. The row stays, in no list, search or count, and keeps the twin out.
- **A list of words or names as well.** The Owner chose the age alone for now.

## Consequences

- A Scene with a wrong date in StashDB or ThePornDB is missing until it is corrected there.
- Those written before the rule are out of every list from the first request, and Background work removes them from Ether
  at once, whatever Touched them.
- A Local file of such a Scene stays known as its file, and is shown nowhere: as a Local Scene it would be in the library again.
- A new source has to give its Scenes through `marked`, with their Performers' birth dates.
