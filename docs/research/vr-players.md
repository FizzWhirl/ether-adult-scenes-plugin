# VR players: what is known of DeoVR, HereSphere and PLAY'A

Researched 2026-12-27 for `docs/vr-players/spec.md`, by reading only: nobody had a headset or DeoVR at hand. Sources: DeoVR's own documentation and forum;
[StashVR](https://github.com/o-fl0w/stash-vr) (`14da6ee`), which the Owner ran with DeoVR on a PC and which worked; its fork
[skeel-x/stash-vr](https://github.com/skeel-x/stash-vr) (`8b47989`); [XBVR](https://github.com/xbapps/xbvr), a second server with more users;
Ether at `v0.4.2-beta.10`. "Unverified" marks what only a trial can settle.

**Licence:** GitHub recognises none in any of the three servers, so all rights are reserved. How they and the players behave may be used; none of their code or text is.

StashVR cannot sit on this plugin: it asks for Scenes by whole numbers (ours are UUIDs), most operations it sends are not answered, and it signs in with an `ApiKey` header Ether refuses.

## DeoVR on a PC

| Question | Answer |
|---|---|
| Which app | "DeoVR Classic" on [Steam](https://store.steampowered.com/app/837380/), v15.9 in [October 2026](https://forum.deovr.com/d/11046-thumbstick-not-work-steam-pcvr-app-quest-3-steam-frame). Its new app [has no library API](https://forum.deovr.com/d/11055-xbvr-support) (staff, 2026-10-28); a PC version was ["in development"](https://deovr.com/blog/240-deovr-hyper-now-live-on-apple-vision-pro-and-meta-quest-store) in December 2025. |
| Opening a server | [Documented](https://deovr.com/app/doc): type its address, and DeoVR asks that server for `/deovr`. In practice the bare address does not always open the library (StashVR [#11](https://github.com/o-fl0w/stash-vr/issues/11), [#20](https://github.com/o-fl0w/stash-vr/issues/20), [#67](https://github.com/o-fl0w/stash-vr/issues/67), [#93](https://github.com/o-fl0w/stash-vr/issues/93)); typing `http://host:port/deovr` is the advice that worked. |
| Plain http | Works for the library and the file. The browser starts at https; click it to change. |
| Pictures over http | Blank since 13.17 unless from `localhost`, on Steam too ([XBVR #1705](https://github.com/xbapps/xbvr/issues/1705), [StashVR #53](https://github.com/o-fl0w/stash-vr/issues/53)). https pictures show. `data:` ones are [blank](https://github.com/xbapps/xbvr/issues/2180). |
| https | Needs TLS 1.2; with 1.3 only [the library request fails](https://forum.deovr.com/d/3278-requests-to-devor-fail-if-only-tls13-is-offered-more-comments-on-the-json) (2024). |
| Sign-in | When the JSON says `authorized` is `"0"` or `"-1"`, it POSTs `login` and `password` as form fields, then with each later request for a list or a Scene ([documented](https://deovr.com/app/doc)). `"0"` is "without an account" and shows the form, `"-1"` says "Invalid login or password!"; XBVR sent `"-1"` at once until [#2047](https://github.com/xbapps/xbvr/pull/2047), and was [reported](https://github.com/xbapps/xbvr/issues/1933) to show no form. XBVR answers every `/deovr` address so, Scenes too, with a 200 and one empty list, and leaves files and pictures open. A 401 gives [a page error](https://github.com/xbapps/xbvr/issues/1933). Not documented: the kind of form, whether it is kept between evenings. |
| Types of file on Windows | Listed: AVI, MPEG, MP4, MOV, MPG, M4V, M3U8. MKV is listed for Quest and Pico only; StashVR sends MKV files all the same. Unverified. |
| Codecs on Windows | HEVC, H.264, VP9 and others, **not AV1**. HEVC needs Microsoft's extension or LAV Filters; [8K is reported smooth](https://steamcommunity.com/app/837380/discussions/0/3059618578279861506) with the first and "Direct Show" off (about 2021). XBVR's users: 5K 10-bit HEVC [stuttered](https://github.com/xbapps/xbvr/issues/609) (2021), H.264 above 4096×2048 [a bad idea](https://github.com/xbapps/xbvr/issues/1051). |
| Projection by title | Once opened, a title keeps its Projection and [a corrected JSON is ignored](https://forum.deovr.com/d/729-problem-with-some-magic-keywords-overriding-json-values) until the title changes (staff, 2022; XBVR [#726](https://github.com/xbapps/xbvr/issues/726), [#1343](https://github.com/xbapps/xbvr/issues/1343)). |
| Stated or not | A Projection in the JSON hides DeoVR's own button for it (StashVR [#42](https://github.com/o-fl0w/stash-vr/issues/42), XBVR #1343). |
| A failing file | "Error playing video file. Unsupported format", and the app goes on (StashVR #11). What a 503 shows is unverified. |
| What it reports | Nothing: no position, play or rating. |
| Redirects, how long it waits | Not documented. XBVR redirects one kind of file; nobody says whether DeoVR follows. |

### The JSON both servers send

The library, `/deovr`: `{authorized, scenes: [{name, list: [{title, videoLength, thumbnailUrl, video_url}]}]}`.
A Scene, at its `video_url`: `authorized`, `fullAccess`, `id`, `title`, `videoLength` (whole seconds), `is3d`, `screenType`, `stereoMode`, `skipIntro`,
`thumbnailUrl`, `videoPreview`, `timeStamps: [{ts, name}]`, `encodings: [{name, videoSources: [{resolution, url}]}]`.

| | StashVR | XBVR |
|---|---|---|
| `authorized` | `"1"` | `"1"` in the library, the number `1` in a Scene |
| `id` | digits as text | a number |
| Methods | `GET` | `HEAD`, `GET`, `POST` (form or JSON) |
| Unknown Projection | `screenType` and `stereoMode` `""`, `is3d` false | 180° side by side, or 360° top and bottom when square, unless the name says otherwise |
| Files that differ in Projection | one file only | none stated ([#718](https://github.com/xbapps/xbvr/pull/718)), as DeoVR takes one for the Scene |
| Encodings | "transcoding", then "direct" **last**; for HereSphere "direct" first | one a file, any name: `File 1/2 2160p - 8.1 GB` |
| Address of the file | Stash's `/scene/<id>/stream`: no type in the name | `/api/dms/file/<id>`: none either |
| `screenType` | `flat`, `dome` (180°), `sphere` (360°), `fisheye`, `mkx200`, `rf52` | also `mkx220`, `vrca220`, `fisheye190` |
| `stereoMode` | `sbs`, `tb`, `cuv` (with `rf52`), `off` | `sbs`, `tb`, `off` |

StashVR's author changed the order of encodings on 2025-06-03 to make the file itself "default for respective players" (`8aa12bd`), so takes DeoVR to start with the last.

### What their users' reports teach

- **DeoVR may ask about every Scene as the library opens.** The log in StashVR [#32](https://github.com/o-fl0w/stash-vr/issues/32) shows all seven Scenes of a library asked for in one second, twice,
  with nothing played. Whether it does so for hundreds is unverified.
- **One bad record empties the library or stops Play:** a `file:///` picture ([XBVR #1379](https://github.com/xbapps/xbvr/issues/1379)), a bad date ([#1071](https://github.com/xbapps/xbvr/pull/1071), a crash),
  a `null` list, and after an update the undocumented field `categories` ([#425](https://github.com/xbapps/xbvr/pull/425)). A Scene without a file broke StashVR's whole library (fork, `12be8ae`).
- **It lives with a slow library:** 7 to 8 s for 2,300 Scenes in 17 lists (XBVR #1705), about 14 s before [#1383](https://github.com/xbapps/xbvr/pull/1383). Thousands of Scenes make both players "struggle/crash" (StashVR's README).
- **It keeps a library for a long time:** the fork had to make links outlive Stash's four hours.
- **Links must use the address the player can reach** (StashVR #13, #32, #55).
- **Updates break it:** 15.1 and 15.2 in [November 2025](https://forum.deovr.com/d/10491-deovr-app-v152-release).
- **Its `User-Agent`:** `… Chrome/40.0.2214.111 Safari/537.36 HMD/0 [DEO13.17]` for JSON, `UnityPlayer/… (UnityWebRequest/1.0, …)` for pictures (XBVR #1705).

## HereSphere

[Steam](https://store.steampowered.com/app/1234730/) and Quest. **It reads DeoVR's API too** (its Steam page); an address ending in `/deovr` or `/heresphere` typed by hand
[picks the API](https://heresphere.itch.io/heresphere-vr-video-player-quest-2/devlog/426164/update-v072-released) (0.7.2, 2022). It shows no WebP pictures and was seen not to follow an http to https
redirect of its JSON requests ([StashVR #2](https://github.com/o-fl0w/stash-vr/issues/2)).

Its own API ([a copy of version 1](https://github.com/schwordd/vrScraper); [a community reference](https://github.com/abla7e/com.cove.heresphere/blob/main/docs/HERESPHERE_API_REFERENCE.md), August 2026):

| Request | Reply |
|---|---|
| `POST /heresphere` | `{access, banner, library: [{name, list: [addresses]}]}` |
| `POST /heresphere/auth` | `{"auth-token", access}`, then sent as the header `auth-token` |
| `POST /heresphere/scan` | the whole library in one reply: `{scanData: [{link, title, duration, rating, isFavorite, tags…}]}` |
| `POST` a Scene, `needsMediaSource: false` | what to show |
| the same, `true` or left out | also `media`, `projection`, `stereo`, `fov`, `lens`, `eventServer`: only when it is being played |
| `POST` a Scene with `isFavorite`, `rating`, `tags`, `hsp` or `deleteFile` | written back, if the reply allowed it |
| `POST` the `eventServer` | `{id, event: 0 open, 1 play, 2 pause, 3 close, time, speed}` |

Every reply must carry the header `HereSphere-JSON-Version: 1`; the document says the app changes to its library view on seeing it.

## PLAY'A and the rest

PLAY'A asks `/api/playa/v2/` for `config`, `videos` (paged, with search, sort, Studio and Performer), `video/{id}` and `auth/sign-in-password`, then sends `Authorization: Bearer`. It writes nothing back, and cannot start Stash's
MP4 transcode. Known only from an [old document](https://web.archive.org/web/20220522084130/https://www.playavr.com/api) and [two](https://github.com/michal-repo/playavr-api-v2) [servers](https://github.com/scottbuckley/pyStashPlayaVR).

SKYBOX, Moon, 4XVR, Pigasus and Whirligig have no library API: only DLNA, SMB or WebDAV. By ratings on Meta's store ([VRDB](https://vrdb.app/genre/media), 2026-12-26), of the players with one: DeoVR Classic 1,711, PLAY'A 626, HereSphere 143.

## What Ether gives an adapter (v0.4.2-beta.10)

- `/deovr`, `/heresphere` and `/api/playa/v2` may be prefixes. `auth: "none_lan"` serves the home network as the Viewer picked in Apps, 401 until one is.
- Request and reply headers are fixed lists (`internal/plugins/frontendadapter/headers.go`): `auth-token` never arrives, `HereSphere-JSON-Version` is dropped.
- A `media` reply serves the file at the adapter's own address, with ranges; nothing in it lapses. A stream ticket not opened in 2 minutes is dead.
- An open waits 18 s for a Scene being prepared (`kindresolver_wait.go`), then answers 503 with `Retry-After`; the preparation goes on.
- 600 requests a minute for a Viewer and adapter, then 429.
- `X-Ether-Origin` is empty when the app used an address in 172.16.0.0/12.

### Who counts as home

`LocalClientNet` (`internal/frontend/kit/clientnet/clientnet.go`); what was tried is in the spec, "Who can reach it":

- **By the address the connection comes from:** loopback, private, link-local, 100.64.0.0/10 (Tailscale), or a subnet of Ether's own machine. In a container that includes the bridge's gateway, 172.x.
- **Docker on Linux** keeps the caller's address in the usual set-up, so an outside request is refused. **Where Docker hides it** the connection comes from the gateway and counts as home:
  Docker Desktop, [rootless Docker](https://docs.docker.com/engine/security/rootless/troubleshoot/) as installed, and Docker's own proxy process (IPv6 outside to IPv4 inside).
  Ether's `docs/install.md` says the same: a "proxy or NAT that hides the client address" can make a remote request look local.
- **A proxy Ether was told of** (Apps › Overview, or `ETHER_TRUSTED_PROXIES`; one on loopback always is): judged by the caller it names, and every hop must be local.
- **A proxy it was not told of** that sends `X-Forwarded-For` or the like: refused, for those at home too. One that sends none: everybody counts as home.
- Ether's own console is guarded by the same rule.

## VR Scenes and their files

- By StashDB's nine VR Tags: 39,497 of live's 995,987 Scenes (2026-12-06), 37,584 of them tagged Virtual Reality (`src/catalogue/vr.ts`). ThePornDB's were not counted.
- No Tag says side by side or top and bottom. Of the names recorded in our fixtures 17 are VR Releases; all say `VR180`, none a lens or a layout. A small sample.
- A probe gives width and height, no codec. 2:1 is two eyes side by side at 180°, or one at 360°; 1:1 is 360° top and bottom; 4:1 is 360° side by side.
- StashDB makes a JPEG of a picture asked for at a size, but WebP when the upload was PNG (`internal/image/resize_unix.go` in stash-box). ThePornDB's are JPEG, PNG or WebP by their name.
