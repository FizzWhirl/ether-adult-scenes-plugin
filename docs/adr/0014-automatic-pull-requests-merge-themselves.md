---
status: accepted (2026-12-31); follows the Retro Games plugin's ADR-0127
---

# Automatic pull requests merge themselves, and the Owner approves one release a week

Workflows already open a pull request for each new Ether, Stash and StashFlow release, Claude Code works on it, and Dependabot
updates the build's tools. Each then waited for the Owner, and what was merged waited for a release made by hand. The Owner
asked on 2026-12-31 for the Retro Games plugin's way: updates that need no decision land by themselves, and once a week there is one pull
request to approve, the new version.

**A second Claude Code reads each automatic pull request.** It did not write the change, is told to prove it wrong, and may mend it. A
mended change is read again, and after two fixes it is the Owner's. Passing checks are not enough to merge on: in the
Retro Games plugin the first automatic fix passed them all with seven faults, found only by such a reading.

**Fixed rules decide what a review may merge** (`ownersReasons`, `scripts/auto-merge.ts`). They run from main, so a branch cannot change those it is judged by.
They list the paths a review may merge: source, tests, docs, the StashFlow tests, the bundle and the versions checked against. The
Owner's, whatever the review says, are: any other path (workflows, scripts, the manifest, settings, what agents are told); the oldest Ether supported, as
raising it makes every Owner update Ether; a new address, reading the environment or running code; fewer or skipped tests; README words other
than versions; a tool's major version; more than 1,500 lines, those a script writes aside; and a sha256 of Ether's builds that its release does not give.

**The job that runs a branch's code can only read.** Others commit its patch and merge, and run none of it.

**One release pull request, at most once a week,** holds everything merged since the last. It writes no notes of its own: it moves what is under
"Unreleased". Merging it tags and publishes the version; closing it waits a week. A change without which the plugin fails with a current Ether or
StashFlow is offered at once. `scripts/release.sh` still releases by hand, and is the only way to a major version.

**The repository variable `AUTO_MERGE`** turns the merging on (`on`). The release pull request does not wait for it, as it merges nothing.

**`ci` posts its result as a status as well** when a workflow started it. GitHub does not count such a run as a pull request's check; the Retro
Games plugin's were let through by the status.

## Considered options

- **GitHub's own auto-merge.** It merges when checks pass.
- **Releasing by itself too.** An Owner's Ether takes a release without the Owner reading it, and one that is bad cannot be recalled.
- **A token of the Owner's for the tag.** It would be a secret that can do all the Owner can. The `tag creation` ruleset, by which only an administrator makes a
  tag, leaves out `v*` instead (the Owner, 2026-12-31): GitHub takes its own Actions as an exception only in an organization's repository.

## Consequences

- Any workflow that can write contents can make a version tag, those that read other projects' release text among them. It publishes nothing by that: the
  release workflow takes only a tag on main that names the manifest's version, which only the Owner merges, and never replaces a published release. A tag made for a version
  still to come would have to be cleared by the Owner, as the `release tags` ruleset lets nobody move or delete one.
- Each automatic pull request costs one more Claude Code run, and another for each fix.
- Nothing tries a merged change on a running Ether before a release. The release pull request says so.
- The rules read a diff by pattern, so they catch a mistake and not a determined author. What bounds the plugin is its manifest, which no review
  can change.
- Automatic merges are one commit each, as main is kept linear and a branch must hold all of main.
- Updates of workflow actions stay the Owner's, monthly in one pull request: a workflow's token may not change workflows.
- GitHub starts few scheduled runs, hours apart (one of 46 on the first night). So `ci` starts a reading when it ends on a branch a
  workflow started it on, and each reading starts the next. The schedule is for what those miss.
- Ether's Marketplace entry is still updated by hand for each version.
