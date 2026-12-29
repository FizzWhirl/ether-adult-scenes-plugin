# StashFlow compatibility and Stash parity

Three checks, run by `.github/workflows/compat.yml`:

| Check | What runs | Fails when |
| --- | --- | --- |
| StashFlow against the adapter | StashFlow's own repositories, generated models and mapping code (`stashflow/adapter_compat_test.dart`, dropped into its `test/`), with Bearer auth as StashFlow sends Ether's token | a call throws, or a reply does not become StashFlow's entities |
| StashFlow against Stash | the same test against a real Stash, seeded by [stash-test-server](https://github.com/Alchemist-Aloha/stash-test-server), with its API key | the test itself no longer holds for a real Stash |
| Stash parity | `parity.ts` on both runs' recorded replies (`record.ts`) | a reply has a shape Stash's does not, and the difference is not in `stash-parity-baseline.txt` |

The adapter is `serve-adapter.ts`: the real request handler on a memory host with a small
Catalogue (a recorded StashDB page, StashDB faked from it), standing where Ether's frontend adapter
does. No StashFlow code is kept here: CI checks it out at the pinned tag (StashFlow is GPL-3; this
repository is MIT).

On a pull request that touches the adapter, StashFlow and Stash run at the pins
(`.github/stashflow-release`, `.github/stash-release`). When
`ether-watch.yml`'s daily look finds a newer release, they run at their latest release, and releases newer than the pins get a `client-release` pull request adopting them
(`adopt.sh`: `scripts/client-check.sh <client> <tag> --adopt`, `STASH_VERSION`, `dist/`), a draft
labelled `client-breaks` when something fails. Claude Code then works on its branch with the report
and both recordings (CONTRIBUTING.md, "Stash and StashFlow versions").

Stash's recorded replies are kept in the Actions cache, keyed by both pins and the files that make
them (`stashflow/`, `record.*`, `run-stashflow.sh`, the stash-test-server pin), so a real Stash is seeded (most
of a run's minutes) only for a new key. A pull request can read the caches of main and of the branch it goes to, not
another pull request's, so a push to either that changes the key makes the recording there. `ether-watch.yml` starts a run once a day only when a
release is new and no `client/` pull request adopts it yet, or main has no recording for the pins.

`record.ts` keeps each request's query, so a fix can be checked without Flutter: `replay.ts` sends
StashFlow's recorded calls to the adapter again, and `parity.ts` diffs the replies with Stash's.

The same checks run on your machine with `compat/local.sh` (it needs Flutter): it builds StashFlow
at the pin under `.tmp/clients/`, drives it against the adapter and diffs the shapes with Stash's
recording for the same key (`reference-key.sh`), taken from a compat run's `compat-recordings`
artifact (its `reference-key.txt`). When no run has recorded that key yet,
`gh workflow run compat.yml` on main seeds one. While the repository is private, GitHub skips this
workflow on the Owner's own pull requests, to spend no Actions minutes, and
`scripts/land-branch.sh` runs `compat/local.sh` instead (through `scripts/local-ci.sh`); on a public
repository the workflow runs on every pull request.

By hand (Flutter, and StashFlow built: `flutter pub get`, `dart run build_runner build`):

```bash
compat/serve.sh
```

```bash
compat/record.sh 8795 http://127.0.0.1:8790/stash compat/adapter.jsonl
```

```bash
STASH_SECRET=compat compat/run-stashflow.sh <StashFlow checkout> http://127.0.0.1:8795 bearer
```

The parity baseline lists the known differences, one per line, exactly as `parity.ts` prints them
(`--update` rewrites it). A line it reports as gone comes out of the baseline; a new one is either
fixed in the adapter or, when the plugin has nothing behind the field (Images, galleries, files on
disk), added with the reason in the commit.

## A stand-in for DeoVR

DeoVR shows no error of its own and cannot be scripted, so `vr-player.ts` does what the player is known to do: it asks for a library with DeoVR's `User-Agent`, by HEAD, GET and a posted
name and password; reads it as strictly as DeoVR; asks for every Scene at once, twice, 16 s apart; and starts a version, jumps about in it, gives up and presses again. It then says what went
wrong as a player would show it. Each behaviour names in the code the fact it copies, or says that it is a guess.

**It proves that the plugin keeps to `docs/vr-players/spec.md`, not that DeoVR behaves so.** Only the player itself shows that.

- `npm test` runs it against the plugin's request handler (`test/vr-player.test.ts`).
- Against a real Ether, a throwaway one with made-up Scenes and videos (needs ffmpeg and zip; about two minutes):

```bash
node compat/vr-ether.ts --scenes 40 --videos 6
```

  The Ether is `$ETHER_BIN`, else `~/.ether-test/bin/ether`, else `ether` on the PATH. It gets a free port and a new folder; the script stops that one process at the end and deletes the folder
  (`--keep` leaves it, to look into). No request leaves the machine: StashDB and the indexers are made up in the bundle it installs (`vr-entry.ts`), which is never the released one.
  It also shows who is refused: everyone while the adapter is off or has no Viewer, and a request sent on by a proxy Ether was not told of. That last one needs an address that is not `127.0.0.1`:
  macOS has one nobody else can reach, and elsewhere `--home-address` names one of the machine's own.
- Against an Ether that runs already, as a headset at home would ask it. A press there is a Play, and may start a search:

```bash
node compat/vr-player.ts http://192.168.1.20:32400 --start last
```
