<p align="center"><img src="assets/icon.svg" alt="Adult Scenes" width="96"></p>

# Adult Scenes for Ether

[![ci](https://github.com/FizzWhirl/ether-adult-scenes-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/FizzWhirl/ether-adult-scenes-plugin/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/FizzWhirl/ether-adult-scenes-plugin?include_prereleases&sort=semver)](https://github.com/FizzWhirl/ether-adult-scenes-plugin/releases)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Ether](https://img.shields.io/badge/Ether-v0.4.2-6e40c9)](https://github.com/braedonsaunders/ether)

> **Adults only (18+, or the age of majority where you live).** This plugin catalogues adult content.

Browse the Scenes of [StashDB](https://stashdb.org), [ThePornDB](https://theporndb.net) and
[JAVStash](https://javstash.org), or any one of them, in a Stash app, and play them through your own
[Ether](https://github.com/braedonsaunders/ether) server.

The plugin makes Ether answer as a [Stash](https://github.com/stashapp/stash) server. Connect
[StashFlow](https://github.com/Alchemist-Aloha/StashFlow) or
[Kodi's Stash add-on](https://github.com/gitgiggety/plugin.video.stash), and browse, search and filter
as you would your own Stash library. Press Play, and the plugin finds a Release of that Scene through
the sources you set up in Ether. Vela, Ether's own app, can show the Scenes too, and so can two VR players,
DeoVR Classic and HereSphere. The plugin has a page of its own in Vela to browse every Scene, once you turn it on.

It hosts and ships no content.

## Features

- **Every Scene, in a small space.** Lists and searches cover all of StashDB and JAVStash, and ThePornDB's studios, from a
  compact index. Ether holds only the newest Scenes, and those someone looks at.
- **Search that reads names.** Type a Performer, a Tag, a Studio, an age or a year, in any mix.
- **The right Scene.** A Release plays only when its name Matches the Scene. If one fails, the next is
  tried. The Scene's file is found inside Packs too.
- **Ready before you press Play.** New Scenes of your Favourite Performers and Studios are Prepared ahead.
- **Your own files.** Pick folders in Ether. Their videos are matched to Scenes and play from disk.
- **Separate for each Viewer.** Watch history, ratings, Favourites and saved filters are kept apart, and
  Ether's Rules hide Scenes in the apps too.

## What you need

| | |
|---|---|
| Ether | **v0.4.2** or later. |
| A Catalogue source | A [StashDB](https://stashdb.org) API key (an invite key can be found in [its guide](https://guidelines.stashdb.org/docs/faq_getting-started/stashdb/accessing-stashdb/)), a [ThePornDB](https://theporndb.net) API token (a free account), a [JAVStash](https://javstash.org) API key (an invite key can be found on [its Discord](https://discord.gg/jq2anJbxDb)), or more than one. |
| Sources in Ether | An indexer that covers adult releases, and a debrid service or a Usenet provider. Without them Scenes browse but only your own files play. |
| An app | [StashFlow](https://github.com/Alchemist-Aloha/StashFlow) for Android, iOS or desktop (tested with 1.48.0), [Kodi's Stash add-on](https://github.com/gitgiggety/plugin.video.stash) (tested with 0.0.10 in Kodi 21), or Vela (tested with 0.3.28). For VR Scenes, DeoVR Classic or HereSphere: new, and not tried with the real apps yet. |
| Disk space | Up to 1 GB for the index of all three sources, and some 30 MB for each 1,000 Scenes Ether holds. |

## Install

1. Download `adult-scenes-<version>.etherpkg` from the
   [latest release](https://github.com/FizzWhirl/ether-adult-scenes-plugin/releases/latest).
2. In Ether, open **Plugins**, press **Add**, then **Upload a file**. Choose the package and approve the
   [permissions](#permissions).
3. Press **Run setup** and follow its steps. They take about fifteen minutes.

**Updating from 1.0,** "Adult scene apps (Stash)"? That needs a reinstall, which loses your settings and history: read
[Moving from 1.0](docs/user-guide.md#moving-from-10) first.

To check a download, run `sha256sum -c adult-scenes-<version>.etherpkg.sha256`, or
`gh attestation verify adult-scenes-<version>.etherpkg -R FizzWhirl/ether-adult-scenes-plugin`.

## Documentation

- **[User guide](docs/user-guide.md):** set-up, the apps, search, every setting, Rules, and
  [what to do when something is wrong](docs/user-guide.md#when-something-is-wrong).
- **[Upkeep](docs/upkeep.md):** how the plugin imports, finds, checks and stores things.
- **[Changelog](CHANGELOG.md):** what each version changed.

## Privacy

The plugin asks stashdb.org only when you save a StashDB key, theporndb.net only when you save a
ThePornDB token, and javstash.org only when you save a JAVStash key, with your JAVStash username in each request. A JAVStash title's cover is loaded from the shop that sells it (pics.dmm.co.jp). Your app loads StashDB's pictures, and some of ThePornDB's, straight from those sites. A VR
player also loads a Scene's trailer, where it has one, from the Studio's own server.

It asks a Stremio addon for torrents only when you enter the link to its manifest, in set-up or in the settings, and
approve its site in Ether. None is entered for you; the user guide lists
[three known to work](docs/user-guide.md#known-working-stremio-addons). An addon that knows StashDB's ids is sent the
id of a Scene being played or Prepared ahead. [What an addon is sent](docs/upkeep.md#hint-providers).

You are responsible for what you access through your sources, and for the law where you live.

## Permissions

Ether shows these when you install.

| Permission | What for |
|---|---|
| Network: `stashdb.org` | StashDB: the Catalogue, images and lists. |
| Network: `api.theporndb.net`, `cdn.theporndb.net`, `thumb.theporndb.net`, `theporndb.net` | ThePornDB, when you give it a token. |
| Network: `javstash.org` | JAVStash, when you give it a key. |
| Network: sites you approve (`operator`) | The Stremio addons you enter, each once you approve it. None as installed. |
| Secrets: `stashdbApiKey`, `theporndbApiKey`, `javstashApiKey`, `vrPassword` | Your keys and token, each sent only to its own source, and the password you may set for VR players, which is sent nowhere. Ether keeps them. |
| Sources: search and check | Searching Ether's indexers, and checking Usenet and debrid. |
| Media: probe | Reading a Release's length and resolution, to tell the Scene from a trailer. |
| Folders: read | Reading the folders you pick. Nothing is written there. |
| Language model: complete and search | Optional: misspelt search words, and unclear files in Packs. You can revoke the "while a viewer searches" part alone. |
| Storage: durable | The Scene index, and lists of Packs' files, kept between restarts. |

## Contributing

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Report security
problems privately, as [SECURITY.md](SECURITY.md) describes.

## Licence

[MIT](LICENSE). The logos of Stash, StashDB, ThePornDB, JAVStash and DeoVR in `assets/` belong to their
owners, and only name them: see [NOTICE](NOTICE). This plugin is not affiliated with or endorsed by Stash, StashDB, ThePornDB, JAVStash,
DeoVR, StashFlow, Kodi or Ether.
