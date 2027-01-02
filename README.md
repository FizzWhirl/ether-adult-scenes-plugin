<p align="center"><img src="assets/icon.svg" alt="Adult Scenes" width="96"></p>

# Adult Scenes for Ether

[![ci](https://github.com/FizzWhirl/ether-adult-scenes-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/FizzWhirl/ether-adult-scenes-plugin/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/FizzWhirl/ether-adult-scenes-plugin?include_prereleases&sort=semver)](https://github.com/FizzWhirl/ether-adult-scenes-plugin/releases)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Ether](https://img.shields.io/badge/Ether-v0.4.2-6e40c9)](https://github.com/braedonsaunders/ether)

> **Adults only (18+, or the age of majority where you live).** This plugin catalogues adult content.

Browse StashDB, ThePornDB and JAVStash in the app you already use, and press Play. Your own
[Ether](https://github.com/braedonsaunders/ether) server finds the scene and plays it.

## What you get

- Browse over 1.5 million scenes from all three sites in one place
- Press Play, and if one copy doesn't work, the next is tried for you
- See which scenes have nothing to play, and filter them out
- Filter by type: JAV, movies or VR
- Search by performer, studio, tag, age or year, in any mix
- Star the performers and studios you like, and their new scenes start sooner
- Watch your own videos too, matched to their scenes
- Give everyone their own watch history, ratings, favourites and filters
- Hide what you don't want to see, by gender, age, tag, studio or length

## Where you can watch

| App | Runs on | Good to know |
|---|---|---|
| [StashFlow](https://github.com/Alchemist-Aloha/StashFlow) | Android, iOS and desktop | Has the most features. The first play of a scene [can take 20 seconds or more](docs/user-guide.md#when-a-scene-does-not-start) to start, so leave the player open. Tested with 1.49.1. |
| [Kodi's Stash add-on](https://github.com/gitgiggety/plugin.video.stash) | Kodi | Search is simpler than in StashFlow. Plays the version you picked there. Tested with 0.0.10 in Kodi 21. |
| Vela, Ether's own app | Wherever you use Vela | [Turn it on](docs/user-guide.md#watching-in-vela) first. Tested with 0.3.28. |
| DeoVR Classic and HereSphere | PCs and VR headsets, at home | For VR scenes. [Turn it on](docs/user-guide.md#watching-in-a-vr-player) first. New, and not yet tested with the real apps. |

StashFlow and Kodi are made for [Stash](https://github.com/stashapp/stash). With this plugin they connect to Ether, so you
don't need Stash.

## What you need

| What | Details |
|---|---|
| Ether | **v0.4.2** or later. |
| A key for at least one site | [StashDB](https://stashdb.org): an API key. An invite key can be found in [its guide](https://guidelines.stashdb.org/docs/faq_getting-started/stashdb/accessing-stashdb/).<br>[ThePornDB](https://theporndb.net): an API token, with a free account.<br>[JAVStash](https://javstash.org): an API key. An invite key can be found on [its Discord](https://discord.gg/jq2anJbxDb). |
| Something to play from | An indexer that covers adult releases, and a debrid service or a Usenet provider, set up in Ether. Without them you can browse, and play your own videos. |
| Disk space | Up to 1 GB, and some 30 MB more for every 1,000 scenes kept in Ether. The last 30 days are a few thousand. |

## Install

Adult Scenes is in Ether's Marketplace.

1. In Ether, open **Plugins**, then **Marketplace**, and turn on **Show adult content**.
2. Find **Adult Scenes**, press **Install** and approve the [permissions](docs/user-guide.md#permissions).
3. Press **Run setup** and follow its steps. It takes about fifteen minutes.

You can start browsing straight away. The newest scenes come first, and the rest arrive over the next few days.

To install from a file instead, download `adult-scenes-<version>.etherpkg` from the
[latest release](https://github.com/FizzWhirl/ether-adult-scenes-plugin/releases/latest). In **Plugins**, press **Add**, then
**Upload a file**.

If you have version 1.0, "Adult scene apps (Stash)", you need to reinstall, and you lose your settings and history. Read
[Moving from 1.0](docs/user-guide.md#moving-from-10) first.

## Help

The [user guide](docs/user-guide.md) covers set-up, each app, search and every setting. If something isn't working, start
with [When something is wrong](docs/user-guide.md#when-something-is-wrong). The [changelog](CHANGELOG.md) lists what each
version changed.

## Privacy

The plugin hosts and ships no content, and sends nothing to its author. The user guide lists
[every site it contacts, and what each is sent](docs/user-guide.md#privacy).

You are responsible for what you access through your sources, and for the law where you live.

## Contributing

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as
[SECURITY.md](SECURITY.md) describes.

## Licence

[MIT](LICENSE). The logos of Stash, StashDB, ThePornDB, JAVStash and DeoVR in `assets/` belong to their owners, and only
name them: see [NOTICE](NOTICE). This plugin is not affiliated with or endorsed by Stash, StashDB, ThePornDB, JAVStash,
DeoVR, StashFlow, Kodi or Ether.
