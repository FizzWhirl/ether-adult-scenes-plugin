// Three Stremio addons of the kinds tried (docs/research/tpb-addon.md, porn-tube-addon.md,
// adult-stremio-addon.md), at made-up addresses: their manifests as read on 2026-12-29, cut to what
// `hints/providers.ts` goes by. Tests answer the rest of their URLs themselves.

import { addressSetting, COUNT_SETTING, providerOf, type HintProvider } from "../hints/providers.ts";

interface FakeAddon {
  base: string;
  manifest: Record<string, unknown>;
}

/** Answers for a Scene by StashDB id, has curated Packs, lists it does not say it has, and three it does. */
export const SCENES_ADDON: FakeAddon = {
  base: "https://scenes.example",
  manifest: {
    id: "example.scenes",
    name: "Scenes Addon",
    types: ["Porn"],
    resources: ["catalog", "meta", "stream", "subtitles"],
    idPrefixes: ["jstrm:", "porndb:", "stash:", "javstash:", "mp-"],
    catalogs: ["xxx_recent", "xxx_fhd_recent", "stashdb_cat", "some_studio"].map((id) => ({ type: "Porn", id })),
  },
};

/** Lists its newest by ThePornDB's numbers. */
export const NUMBERS_ADDON: FakeAddon = {
  base: "https://numbers.example",
  manifest: { id: "example.numbers", name: "Numbers Addon", types: ["movie"], resources: ["catalog", "meta", "stream"], idPrefixes: ["pt", "porndb"], catalogs: [{ type: "movie", id: "tpdb_catalog" }] },
};

/** Lists its newest by release name, and has its streams under another type than its list. */
export const NAMES_ADDON: FakeAddon = {
  base: "https://names.example",
  manifest: {
    id: "example.names",
    name: "Names Addon",
    types: ["porn"],
    resources: [{ name: "catalog", types: ["porn"] }, { name: "stream", types: ["movie"], idPrefixes: ["pornrips:", "knaben:"] }],
    catalogs: [{ type: "porn", id: "recent" }],
  },
};

export const ADDONS = [SCENES_ADDON, NUMBERS_ADDON, NAMES_ADDON];

/** The settings with these addons' addresses, as an Owner copies them. */
export const addressesOf = (...addons: Pick<FakeAddon, "base">[]): Record<string, unknown> => ({
  [COUNT_SETTING]: `${addons.length}`,
  ...Object.fromEntries(addons.map(({ base }, i) => [addressSetting(i + 1), `${base}/manifest.json`])),
});

/** The body of an addon's manifest, when the URL is one's. */
export function manifestAt(url: string): string | undefined {
  const addon = ADDONS.find(({ base }) => url === `${base}/manifest.json`);
  return addon && JSON.stringify(addon.manifest);
}

export const providerOfAddon = ({ base, manifest }: FakeAddon): HintProvider => providerOf(base, manifest)!;
