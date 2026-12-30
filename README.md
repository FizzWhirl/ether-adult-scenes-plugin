<p align="center"><img src="assets/icon.svg" alt="Adult Scenes" width="96"></p>

# Adult Scenes for Ether

[![ci](https://github.com/FizzWhirl/ether-adult-scenes-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/FizzWhirl/ether-adult-scenes-plugin/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/FizzWhirl/ether-adult-scenes-plugin?include_prereleases&sort=semver)](https://github.com/FizzWhirl/ether-adult-scenes-plugin/releases)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Ether](https://img.shields.io/badge/Ether-v0.4.2-6e40c9)](https://github.com/braedonsaunders/ether)

> **Adults only (18+, or the age of majority where you live).** This plugin catalogues adult content.

**Browse StashDB, ThePornDB and JAVStash in the app you already use, and press Play.** Your own
[Ether](https://github.com/braedonsaunders/ether) server finds the scene through your indexers, debrid service or
Usenet provider, and plays it.

There is no library to build first, and a key for one of the three sites is enough. The plugin hosts and ships no
content.

## What you get

- **A huge catalogue, with no import to wait for.** Browse more than 1.5 million scenes from StashDB and JAVStash, and
  those of ThePornDB's studios. The plugin keeps a small index of them all, not the videos.
- **The scene you picked.** A release plays only when its name matches the scene. If one fails, the next is tried.
  Scenes inside large packs are found too.
- **Search the way you remember it.** Type a performer, studio, tag, age or year, in any mix, or paste a scene's link.
- **Less waiting for your favourites.** Star a performer or studio, and their new scenes are looked for before you
  press Play.
- **Your own files in the same place.** Pick your folders, and your videos are matched to their scenes and play from
  disk. The files are never changed.
- **A place of their own for everyone.** Each viewer has their own watch history, ratings, favourites and saved
  filters, and Ether's Rules decide what each of them sees.
- **Only what you want to see.** Leave out genders, ages, tags, studios or short scenes. A scene with a performer recorded
  as under 18 on its date is always left out.

## Where you can watch

| App | Runs on | Good to know |
|---|---|---|
| [StashFlow](https://github.com/Alchemist-Aloha/StashFlow) | Android, iOS and desktop | Has the most features. Tested with 1.48.0. |
| [Kodi's Stash add-on](https://github.com/gitgiggety/plugin.video.stash) | Kodi | Its search does not read names and ages as StashFlow's does. Tested with 0.0.10 in Kodi 21. |
| Vela | Wherever you use Ether's own app | Off until you turn it on. A page to browse every scene has a switch of its own. Tested with 0.3.28. |
| DeoVR Classic and HereSphere | PCs and VR headsets, at home | For VR scenes. Off until you turn it on. New, and not tried with the real apps yet. |

StashFlow and Kodi connect to Ether as they would to a [Stash](https://github.com/stashapp/stash) server. You do not
need Stash itself.

## What you need

| What | Details |
|---|---|
| Ether | **v0.4.2** or later. |
| A key for one site or more | [StashDB](https://stashdb.org): an API key. An invite key can be found in [its guide](https://guidelines.stashdb.org/docs/faq_getting-started/stashdb/accessing-stashdb/).<br>[ThePornDB](https://theporndb.net): an API token, with a free account.<br>[JAVStash](https://javstash.org): an API key. An invite key can be found on [its Discord](https://discord.gg/jq2anJbxDb). |
| Sources in Ether | An indexer that covers adult releases, and a debrid service or a Usenet provider. Without them you can browse, but only your own files play. |
| Disk space | Up to 1 GB for the plugin's index of all three sites, and some 30 MB for each 1,000 scenes Ether holds. The last 30 days are a few thousand. |

## Install

1. Download `adult-scenes-<version>.etherpkg` from the
   [latest release](https://github.com/FizzWhirl/ether-adult-scenes-plugin/releases/latest).
2. In Ether, open **Plugins**, press **Add**, then **Upload a file**. Choose the package and approve the
   [permissions](#permissions).
3. Press **Run setup** and follow its steps. They take about fifteen minutes.

You can browse and search straight away. The index fills by itself, newest scenes first: from a few hours to a day or
more for JAVStash and StashDB, then about four days for ThePornDB.

**Moving from 1.0,** "Adult scene apps (Stash)"? That needs a reinstall, and you lose your settings and history. Read
[Moving from 1.0](docs/user-guide.md#moving-from-10) first.

To check a download, run `sha256sum -c adult-scenes-<version>.etherpkg.sha256`, or
`gh attestation verify adult-scenes-<version>.etherpkg -R FizzWhirl/ether-adult-scenes-plugin`.

## Documentation

- **[User guide](docs/user-guide.md):** set up, connect your apps, search, change settings, and
  [put things right](docs/user-guide.md#when-something-is-wrong).
- **[Changelog](CHANGELOG.md):** what each version changed.
- **[Upkeep](docs/upkeep.md):** how the plugin works underneath.

## Privacy

Nothing is sent to the plugin's author. What the plugin and your apps ask of other sites:

- **StashDB, ThePornDB and JAVStash** are each asked only once you save a key for them. JAVStash is sent your JAVStash
  username with each request, as it requires.
- **Pictures** come from those sites. Your app loads StashDB's, and some of ThePornDB's, straight from them. A JAVStash
  title's cover comes from the shop that sells it (pics.dmm.co.jp).
- **Your own files,** if you pick folders, are looked up on those sites by fingerprint and name.
- **Trailers** in a VR player come from the studio's own server.
- **Stremio addons** are asked only if you enter one and approve its site in Ether. None is entered for you, and the user
  guide lists [three known to work](docs/user-guide.md#known-working-stremio-addons). An addon that knows StashDB's ids
  is sent the id of a scene being played or looked for ahead:
  [what an addon is sent](docs/upkeep.md#hint-providers).
- **A language model,** if you set one up in Ether, is sent the search words and the names of files in packs that the
  plugin cannot read by itself.

You are responsible for what you access through your sources, and for the law where you live.

## Permissions

Ether shows these when you install.

| Permission | What it lets the plugin do |
|---|---|
| Network: `stashdb.org` | Read scenes, pictures and lists from StashDB, once you save a key. |
| Network: `api.theporndb.net`, `cdn.theporndb.net`, `thumb.theporndb.net`, `theporndb.net` | The same from ThePornDB, once you save a token. |
| Network: `javstash.org` | The same from JAVStash, once you save a key. |
| Network: sites you approve (`operator`) | Ask the Stremio addons you enter, each once you approve its site. None as installed. |
| Secrets: `stashdbApiKey`, `theporndbApiKey`, `javstashApiKey`, `vrPassword` | Use your keys and token, each sent only to its own site, and the password you may set for VR players, which is sent nowhere. Ether keeps them. |
| Sources: search and check | Search Ether's indexers, and check what Usenet and your debrid service have. |
| Media: probe | Read a release's length and resolution, to tell the scene from a trailer. |
| Folders: read | Read the folders you pick. Nothing is written there. |
| Language model: complete and search | Optional: work out misspelt searches, and unclear files in packs. You can revoke the "while a viewer searches" part alone. |
| Storage: durable | Keep the index, and lists of packs' files, between restarts. |

## Contributing

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as
[SECURITY.md](SECURITY.md) describes.

## Licence

[MIT](LICENSE). The logos of Stash, StashDB, ThePornDB, JAVStash and DeoVR in `assets/` belong to their owners, and only
name them: see [NOTICE](NOTICE). This plugin is not affiliated with or endorsed by Stash, StashDB, ThePornDB, JAVStash,
DeoVR, StashFlow, Kodi or Ether.
