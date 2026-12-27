// DeoVR's shapes and nothing else (https://deovr.com/app/doc). Only the fields it documents are sent, each with a value of its kind and
// never null: a field it did not expect, a bad date and a bad picture address have each broken the whole library for the servers before
// this one (docs/research/vr-players.md).

import { fnv1a } from "../fnv.ts";
import type { Projection } from "./projection.ts";
import type { VrScene, VrTile } from "./scene.ts";

/** Said to every player, as nobody signs in. */
const AUTHORIZED = "1";

export const deovrLibrary = (lists: { name: string; scenes: VrTile[] }[]) => ({
  authorized: AUTHORIZED,
  scenes: lists.map(({ name, scenes }) => ({
    name,
    list: scenes.map((s) => ({ title: s.title, videoLength: s.seconds, thumbnailUrl: s.picture, video_url: s.link })),
  })),
});

/** A library that says one thing: DeoVR shows a list's name whether or not it has Scenes. */
export const deovrNotice = (words: string) => deovrLibrary([{ name: words, scenes: [] }]);

export const deovrScene = (s: VrScene) => ({
  authorized: AUTHORIZED,
  fullAccess: true,
  id: numberOf(s.id),
  title: s.title,
  videoLength: s.seconds,
  ...projectionFields(s.projection),
  skipIntro: 0,
  thumbnailUrl: s.picture,
  // Shown as the cursor is on the Scene's tile. The library's short form has no field for it: DeoVR asks for each Scene shown.
  ...(s.trailer ? { videoPreview: s.trailer } : {}),
  encodings: startEitherWay(s.versions).map((v) => ({ name: v.name, videoSources: [{ resolution: v.height, url: v.link }] })),
});

/** Unknown is sent as StashVR sends it: DeoVR then keeps its own button for the Projection, which it hides when it is told one. */
const projectionFields = (p: Projection | null) =>
  p === null
    ? { is3d: false, screenType: "", stereoMode: "" }
    : { is3d: p.layout !== "mono", screenType: "lens" in p ? p.lens.toLowerCase() : p.angle === 180 ? "dome" : "sphere", stereoMode: p.layout === "mono" ? "off" : p.layout.toLowerCase() };

/** The first version first and again last: which of several DeoVR starts with is not known, and either way it is the one Play would open. */
const startEitherWay = <T>(versions: T[]): T[] => (versions.length > 1 ? [...versions, versions[0]!] : versions);

/** A Scene's number, from 1 to 2^31 - 1 and always the same: the servers known to work send digits. */
const numberOf = (id: string): number => fnv1a(id) >>> 1 || 1;
