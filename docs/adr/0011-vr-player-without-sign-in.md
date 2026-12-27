---
status: accepted (2026-12-27, spec docs/vr-players); an exception to ADR-0002 for one adapter
---

# A VR player has no sign-in: it is one Viewer the Owner picks, on the home network

ADR-0002 gives each person their own Ether token, and rejected `none_lan` for Stash apps. DeoVR and HereSphere cannot send
one: they put a name and password in a form or in JSON, or a token in a header of their own, and Ether reads neither
(`internal/plugins/frontendadapter/auth.go`, v0.4.2-beta.10). When a request has no sign-in, Ether answers 401 itself, which these
players show as a broken page.

**So the VR players' adapter, at `/deovr`, is declared `none_lan`:** Ether answers it only from the home network, as the Viewer the Owner picks
in Apps, and not at all until they do. The Owner agreed on 2026-12-27.

**The Owner may lock it with one name and password** (#278, the same day; `src/vr/lock.ts`). It is a lock on the door and no sign-in for each person: whoever has it is
the one Viewer. DeoVR has a form for it, so the plugin can ask without a broken page. It is off until set, and does not make VR players fit for the internet: most
use plain http, on which it can be read.

## Considered options

- **Wait for Ether to read these players' own sign-in.** Nothing could be built, for a request not yet filed. When it comes,
  the adapter can move to it: everything is kept by Viewer already, as it was when Stash apps moved from `none_lan` to tokens.
- **A secret in the address** (`/deovr/<secret>`). DeoVR looks for `/deovr` alone, and the address is shown on its screen and kept in its history.
- **The plugin's own names and passwords, to tell people apart.** Rejected in ADR-0002, and Ether would still need a Viewer for the request. The one lock above
  tells nobody apart.

## Consequences

- Without the lock, anyone on the home network can list and play what that Viewer may see. A Viewer made for the headset, with Rules, limits it.
- **To play is more than to read:** a request for a file, with nothing else, starts a search of the Owner's indexers where nothing is stored, and opens a Release at their debrid or Usenet service. A web page open
  at home can make such a request too, for a Scene whose id it knows, though it cannot read the answer. Ether passes on neither `Origin` nor `Sec-Fetch-Site` (`forwardedRequestHeaders`,
  `internal/plugins/frontendadapter/headers.go`, v0.4.2-beta.10), so the plugin cannot tell it from a player's. The lock stops both.
- Two people with one headset are one Viewer.
- With the lock, a player asks for files without the name and password, so their addresses carry a code that opens one thing for a day or two.
- Home is judged by the address a request comes from. A Docker or a proxy that hides it makes the whole internet home, where Ether's port is open to it.
  The plugin refuses a request made to a public IP, and the guide says how to check.
- Stash apps keep their tokens. No other adapter may be `none_lan` for ease alone.
