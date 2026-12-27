// The plugin as vr-ether.ts installs it on its throwaway Ether: the shipped code, with made-up answers for all it asks outside.
// StashDB is `FakeStashDB` in the guest, a source of Releases finds nothing, and any other request fails, so nothing leaves the machine.
// vr-ether.ts bundles it and states MADE.

import { ENABLED_SETTING } from "../src/catalogue/integration.ts";
import { etherHost, type Host, type HostFetchRequest, type HostFetchResponse } from "../src/host.ts";
import { PREPARE_JOB } from "../src/playback/resolve.ts";
import { handle, type RawRequest } from "../src/plugin.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { FakeStashDB, stashdbFetch } from "../src/testing/fake-stashdb.ts";

/** One made-up VR Scene, and the OSHASH of each of its videos, which are as long as each other. */
export interface MadeScene {
  id: string;
  title: string;
  date: string;
  tags: string[];
  videos?: { oshash: string[]; seconds: number };
}
declare const MADE: MadeScene[];

/** How long a made-up search takes: longer than Ether holds a request, and so than vr-ether.ts has any player wait. */
const SEARCH_MS = 24_000;

const STUDIO = { id: "5b0c2b1e-0000-4000-8003-000000000001", name: "Vale Pictures", aliases: [], parent: null };
const db = new FakeStashDB();
db.scenes = MADE.map(({ id, title, date, tags, videos }, n) => ({
  ...FakeStashDB.scene(n, Date.parse(`${date}T00:00:00Z`)), id, title, release_date: date, duration: videos?.seconds ?? 1800, studio: STUDIO,
  tags: tags.map((name, i) => ({ id: `5b0c2b1e-0000-4000-8004-${String([...name].reduce((h, c) => h * 31 + c.charCodeAt(0), i) % 1e12).padStart(12, "0")}`, name })),
  images: [{ id, url: `https://stashdb.org/images/${id}`, width: 1280, height: 720 }],
  fingerprints: (videos?.oshash ?? []).map((hash) => ({ hash, algorithm: "OSHASH", duration: videos!.seconds })),
})) as unknown as StashScene[];
const stashdb = stashdbFetch(db);

/** `pressed`: the guest was called for a Play. */
function madeUpHost(pressed: boolean): Host {
  const real = etherHost();
  const host = Object.create(real) as Host;
  const fetch = async (request: HostFetchRequest): Promise<HostFetchResponse> => {
    if (!request.url.startsWith("https://stashdb.org/graphql")) throw new Error("no request leaves the throwaway");
    // A file nobody knows is looked for by its name.
    if (String(request.body).includes("searchScenes(")) return { status: 200, headers: {}, body: JSON.stringify({ data: { searchScenes: { count: 0, scenes: [] } } }) } as HostFetchResponse;
    return stashdb!(request);
  };
  const fetchMany = (all: HostFetchRequest[]) =>
    Promise.all(all.map(async (request) => fetch(request).then((response) => ({ response }), (caught: unknown) => ({ error: { code: "made_up", message: String(caught) } }))));
  const stands = {
    http: { ...real.http, fetch, fetchMany, fetchToCache: () => { throw new Error("no request leaves the throwaway"); } },
    secret: { get: (name: string) => { if (name === "stashdbApiKey") return "made-up"; throw new Error(`secret ${name} is not saved`); } },
    settings: { ...real.settings, get: async () => ({ ...(await real.settings?.get()), [ENABLED_SETTING]: true }) },
    // vr-ether.ts counts these lines: only a press may begin a search. Background work's own finds at once that Ether saved no results, as it reaches no indexer.
    sources: {
      resolve: async (asked: { kind?: string; query?: string }) => {
        if (asked.query && pressed) {
          real.log!(`made-up search: ${asked.kind}, ${asked.query}`);
          // The guest has no timer: calls to Ether pass the time.
          for (const end = Date.now() + SEARCH_MS; Date.now() < end; ) await real.kv.get("stand-in/wait");
        }
        return { candidates: [] };
      },
    },
  };
  for (const [name, value] of Object.entries(stands)) Object.defineProperty(host, name, { value });
  return host;
}

(globalThis as unknown as { handle: unknown }).handle = (request: RawRequest) => handle(request, madeUpHost(request.path === PREPARE_JOB));
