# Ether's library is a flat list of Scenes, hidden from other apps by default

The `scene` kind has one level. Studio, Performers and Tags are indexed **fields** on each Scene,
not parent items, and the kind is shown in no other app at install (`present`, below), so the library is
served only by the Stash adapter and appears in no other Ether app.

## Why not a hierarchy, like TV shows

Ether gives each item exactly one parent (`parentId`). That fits TV (an episode is in one season
of one show) and would fit *Studio → Scene*, since a Scene has one Studio. It cannot fit
*Performer → Scene*: a Scene usually has several Performers, so it would be stored once per
Performer or filed under one arbitrarily. A Studio hierarchy would also split the Catalogue so
that a filter across studios (by Tag or Performer) no longer runs over one flat list.

Browsing by Studio and Performer happens in StashFlow, whose Performers and Studios screens the
plugin answers from its own data, independent of the shape of Ether's library. Ether's library
exists for what Ether does with it: Available and Hinted state, filters, Rules, and resolving
playback.

## Other apps: off until the owner turns them on

The manifest names every app Ether has, each with `default: false` (`present`). At install the library is in none of them, and the
owner turns each on by itself in the library's Show in apps. An app then shows a Scene as a movie. Which Viewers see the library is
Ether's per-Viewer library visibility, which applies across every app. An app that a newer Ether adds has to be named in the
manifest, or it is on (`upstream/contract.md`).

Until 2026-12-31 the manifest declared `adapterOnly`, as Ether v0.3.15 could not hold an app as available but off. On v0.4.2 an owner
who then turned off "Only in its own app" and turned Vela on had the library in Plex, Jellyfin, Stremio, Xtream and Silo too, though
the console showed them off.

This matters because the content is adult and other apps are often shared: declaring Plex or
Jellyfin in the manifest without `default: false`, or not naming them, would put the library in them the moment the plugin is installed.

## Presentation in other apps (2026-11-20)

The kind declares what an app shows once the owner turns it on: landscape cards, since StashDB's
Scene images are 16:9 screenshots, and five tabs: Recommended, Library, Studios and Tags as
collections ordered by Scene count, and Performers as a people tab. `performers` is a `people`
field for that tab. Its values are the same plain names; Ether derives a person id from each
name, so two Performers with the same name share one entry, as they already shared a filter
value. StashFlow is unaffected: the adapter draws its own screens.

Changing a field's type later needs an uninstall (Ether exposes no way to agree to replace a
library's contents on upgrade), so the type was changed before any real install.

## Vela is a supported app (2026-12-24)

The Owner decided that Vela, Ether's own app, is supported beside StashFlow and Kodi (#151). The
library stays off in it until the owner opts in, for the reason above. The kind's declarations are
now judged by Vela's screens too: each Scene page's facts (Studio, Scene type), sorts with names, no
sort by a rating no Scene has, and one Performer filter (`featured` feeds the Performers tab and is
hidden from filters and new Rules).

The plugin's own screen there, Scenes, is a second switch for the owner, off as installed (#252, 2026-12-29). On, it takes the place of Ether's
page for the library. Ether does not
tie a screen to its library's Show in apps: once on, its name shows to every Viewer whose rating limit allows XXX, and
the plugin gives nothing away to one Ether shows no Scene (`docs/scene-index/spec.md`, "Vela").

## Rules and StashFlow

Ether's library Rules filter what Ether's console and other apps show. Up to v0.3.15 they do not
filter StashFlow, because the plugin answers StashFlow from its own data and a plugin cannot read
its library's Rules (decided 2026-11-20; upstream ask [ether#615](https://github.com/braedonsaunders/ether/issues/615), plan §4.3). Per-Viewer
library visibility does reach StashFlow, through the adapter's `X-Ether-Libraries` header.

**#615 is fixed on Ether `main` for v0.3.16** (2026-11-20): `ether.kinds.visible(kind, ids)` returns
the ids the library's Rules and the Viewer's content safety allow, in order, at most 500 per call,
and `ether.kinds.browse(kind, query)` runs the console's browse and search with the policy applied.
Both work only on a request made through a frontend adapter, for the Viewer Ether bound to it. So
from v0.3.16 the adapter filters every list it answers through `kinds.visible`, and Rules reach
StashFlow (Phase 3). Until then, the limitation above holds.

## Considered options

- **Studio → Scene (two levels).** Rejected: it splits the Catalogue for cross-studio filtering,
  and gains nothing in StashFlow. Changing it later means re-publishing every item.
- **Performer → Scene.** Not representable: one parent per item.
- **Declare Plex, Jellyfin and other presentations as on.** Rejected: they would be on at install.

## Reconsidered 2026-11-22

Asked again, with the full library (886,527 Scenes) in place: should Scenes sit under Performers or
Studios, the way a show holds its episodes? **Kept flat.** Nothing changed the reasons above:
an item still has one parent (Ether's `parentId`), so most Scenes (2–4 Performers) could not sit
under every Performer; StashFlow and Kodi see Stash's own flat model either way; a Studio parent
would mean rewriting and re-indexing every item; and the count problems that prompted the
question come from the field tally, not the shape. Mirroring every Scene (rather than expanding a
Studio's or Performer's Scenes on demand) also stays, because library-wide filters and search
need them all. If Ether's own apps should get first-class Performer or Studio pages later, add
them as **separate item kinds beside Scenes**, linked by name, not as parents.
