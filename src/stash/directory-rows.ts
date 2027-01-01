// StashDB's Performers, Studios and Tags as the rows Stash answers, and which of their pictures an app can draw.

import { stashImageId } from "../catalogue/item.ts";
import type { Host } from "../host.ts";
import { otherNames } from "../javstash/names.ts";
import type { StashDB, StashPerformer, StashStudio, StashTag, StudioRef } from "../stashdb/client.ts";
import { logoState } from "./images.ts";
import { imageLink, logoLink, portraitLink } from "./stash-scene.ts";
import { instanceMemory } from "../instance-memory.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";

/** The first image Flutter can draw: StashDB marks SVGs (most Studio logos) with width -1. */
function rasterImage(images: { url: string; width: number }[] | undefined): string | undefined {
  return stashImageId(images?.find((i) => i.width !== -1)?.url);
}

type StudioImages = Omit<StudioRef, "name">;

/** A Studio's SVG logo id, when StashDB has no raster image for it. */
const svgOnly = (s: StudioImages) => (rasterImage(s.images) ? undefined : stashImageId(s.images?.find((i) => i.width === -1)?.url));

/**
 * Logos not yet converted that one answer links, at most. Each costs one adapter call on first
 * view (an SVG download of up to 5 s, then Ether's rasteriser, bounded at 2 s), and StashFlow asks
 * for a whole grid at once: a list of 25 Studios has about three, but a network's page can list
 * dozens of sub-studios. The rest show no logo until a later answer links them; converted ones
 * are always linked.
 */
export const NEW_LOGOS_PER_ANSWER = 6;

/** Which Studios' SVG logos this answer links: converted ones, and a few new ones (see above). */
type LogoChoice = (s: StudioImages) => boolean;

export async function chooseLogos(host: Host, studios: StudioImages[], most = NEW_LOGOS_PER_ANSWER): Promise<LogoChoice> {
  const linked = new Set<string>();
  let fresh = 0;
  for (const s of studios) {
    const svg = svgOnly(s);
    if (!svg || linked.has(svg)) continue;
    const state = await logoState(host, svg);
    if (state === "ready" || (state === "unknown" && fresh++ < most)) linked.add(svg);
  }
  return (s) => linked.has(svgOnly(s) ?? "");
}

/** Every Studio an answer shows: each one, its parent and its sub-studios. */
export const withRelatives = (list: StashStudio[]): StudioImages[] =>
  list.flatMap((s) => [s, ...(s.parent ? [s.parent] : []), ...(s.sub_studios?.studios ?? [])]);

/** `HAIR_COLOR` enum values as Stash's free text: "Blonde", "Middle eastern". */
const words = (v: string | null | undefined) => (v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, " ") : null);

const BREASTS: Record<string, string> = { NATURAL: "Natural", FAKE: "Augmented" };

/** "34C-24-34", as Stash shows measurements; null when StashDB has none. */
function measurements(p: StashPerformer): string | null {
  const bust = p.band_size || p.cup_size ? `${p.band_size ?? ""}${p.cup_size ?? ""}` : "";
  const parts = [bust, p.waist_size ?? "", p.hip_size ?? ""].map(String);
  return parts.some((x) => x !== "") ? parts.join("-") : null;
}

const mods = (list: StashPerformer["tattoos"]) =>
  list && list.length > 0 ? list.map((m) => (m.description ? `${m.location}: ${m.description}` : m.location)).join("; ") : null;

/** "Studios: Brazzers (42), Vixen (12)", most Scenes first; null when StashDB lists none. */
export function studiosText(studios: StashPerformer["studios"]): string | null {
  if (!studios || studios.length === 0) return null;
  const list = [...studios].sort((a, b) => b.scene_count - a.scene_count || a.studio.name.localeCompare(b.studio.name));
  return `Studios: ${list.map((s) => `${s.studio.name} (${s.scene_count})`).join(", ")}`;
}

export function toStashPerformer(p: StashPerformer, sceneCount: number, favorite = false, rating: number | null = null) {
  return {
    __typename: "Performer",
    id: p.id,
    name: p.shownAs ?? p.name,
    // StashDB's own times: Stash has these as `Time!`, and StashFlow fails on a null one.
    created_at: p.created ?? p.updated ?? null,
    updated_at: p.updated ?? p.created ?? null,
    disambiguation: p.disambiguation,
    alias_list: otherNames(p, p.shownAs ?? p.name),
    gender: p.gender,
    birthdate: p.birth_date,
    death_date: p.death_date,
    country: p.country,
    ethnicity: words(p.ethnicity),
    eye_color: words(p.eye_color),
    hair_color: words(p.hair_color),
    height_cm: p.height,
    weight: null,
    measurements: measurements(p),
    fake_tits: p.breast_type ? (BREASTS[p.breast_type] ?? null) : null,
    penis_length: null,
    circumcised: null,
    // Stash keeps a date here; StashDB knows only the year.
    career_start: p.career_start_year ? String(p.career_start_year) : null,
    career_end: p.career_end_year ? String(p.career_end_year) : null,
    tattoos: mods(p.tattoos),
    piercings: mods(p.piercings),
    // StashDB has no biography; a Performer's page shows the Studios they worked for here.
    details: studiosText(p.studios),
    url: p.urls[0]?.url ?? null,
    urls: p.urls.map((u) => u.url),
    image_path: p.picture ? portraitLink("performer", p.id, p.picture) : imageLink("performer", p.id, rasterImage(p.images)),
    favorite,
    rating100: rating,
    tags: [],
    scene_count: sceneCount,
    image_count: 0,
    gallery_count: 0,
    group_count: 0,
  };
}

/**
 * A Studio's logo: the plugin's copy of JAVStash's; its first raster image, straight from StashDB; else, when `logos` chooses it,
 * its SVG converted to PNG by Ether (`logoLink`); else none.
 */
function studioImage(s: StudioImages, logos: LogoChoice): string | null {
  if (s.picture) return portraitLink("studio", s.id, s.picture);
  const raster = rasterImage(s.images);
  if (raster) return imageLink("studio", s.id, raster);
  const svg = svgOnly(s);
  return svg && logos(s) ? logoLink(s.id, svg) : null;
}

/** A Studio's logo for Scene answers, remembered a day (null: StashDB has none to show); `kept`: when it was last kept for every instance. */
interface SceneLogo {
  at: number;
  path: string | null;
}
type SceneLogos = Record<string, SceneLogo>;
const sceneLogosOf = instanceMemory(() => new Map<string, SceneLogo & { kept?: number }>());
const SCENE_LOGO_TTL_MS = 24 * 60 * 60 * 1000;
/** The same, kept for every instance and for a week: 16 keys by the id's first digit, so that a page of Scenes asks StashDB for no logo it knew. */
const keptLogos = kvRecords<SceneLogos>(isKeyed, () => ({}));
const logoKey = (id: string) => `stash/logos/${id[0]!.toLowerCase()}`;
const KEPT_LOGO_TTL_MS = 7 * SCENE_LOGO_TTL_MS;
/** One as old as this is kept anew when StashDB gives it again, so that it never runs out while its Studio is shown. */
const KEEP_LOGO_ANEW_MS = KEPT_LOGO_TTL_MS / 2;

/**
 * The logos of these Studios, for the Studio on a Scene's card and page (2026-11-23: StashFlow asks
 * `studio.image_path` there and got none). Studios not seen in the last day are read from StashDB
 * together (one host call), and an SVG-only logo is linked as on a Studio's page (`chooseLogos`).
 * A Studio whose read fails is left without a logo and asked again next time.
 */
export async function studioLogos(host: Host, db: StashDB, ids: string[], now = Date.now()): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const sceneLogos = sceneLogosOf(host);
  let ask = [...new Set(ids)].filter((id) => {
    const kept = sceneLogos.get(id);
    if (kept && now - kept.at < SCENE_LOGO_TTL_MS) {
      out.set(id, kept.path);
      return false;
    }
    return true;
  });
  const kept = new Map(await Promise.all([...new Set(ask.map(logoKey))].map(async (key) => [key, await keptLogos.read(host.kv, key).catch((): SceneLogos => ({}))] as const)));
  ask = ask.filter((id) => {
    const logo = kept.get(logoKey(id))?.[id];
    if (!logo || now - logo.at >= KEPT_LOGO_TTL_MS) return true;
    sceneLogos.set(id, { at: now, path: logo.path, kept: logo.at });
    out.set(id, logo.path);
    return false;
  });
  if (ask.length === 0) return out;
  // One small request for all of them.
  const read: (StudioImages | null | undefined)[] = await db.studioImages(ask).catch(() => ask.map(() => undefined));
  for (const [id, path] of await noteStudioLogos(host, new Map(ask.map((id, i) => [id, read[i]])), now)) out.set(id, path);
  return out;
}

/** Remembers the logos of these Studios by their images, as StashDB just gave them (null: it has no such Studio; undefined: not read), and answers them. */
export async function noteStudioLogos(host: Host, studios: ReadonlyMap<string, StudioImages | null | undefined>, now = Date.now()): Promise<Map<string, string | null>> {
  const sceneLogos = sceneLogosOf(host);
  const logos = await chooseLogos(host, [...studios.values()].filter((s) => !!s)).catch(() => (() => false) as LogoChoice);
  const out = new Map<string, string | null>();
  for (const [id, s] of studios) if (s !== undefined) out.set(id, s ? studioImage(s, logos) : null);
  if (sceneLogos.size > 5000) sceneLogos.clear();
  const changed = new Map<string, SceneLogos>();
  for (const [id, path] of out) {
    // An SVG not linked in this answer may be in the next (`chooseLogos`).
    const studio = studios.get(id);
    const settled = path !== null || !studio || !svgOnly(studio);
    const had = sceneLogos.get(id);
    const isKept = had?.path === path && had.kept !== undefined && now - had.kept < KEEP_LOGO_ANEW_MS;
    if (settled && !isKept) changed.set(logoKey(id), { ...changed.get(logoKey(id)), [id]: { at: now, path } });
    sceneLogos.set(id, { at: now, path, kept: isKept ? had.kept : settled ? now : undefined });
  }
  for (const [key, logos] of changed) {
    const fresh = (had: SceneLogos): SceneLogos => Object.fromEntries(Object.entries(had).filter(([, l]) => now - l.at < KEPT_LOGO_TTL_MS));
    await keptLogos.change(host.kv, key, (had) => ({ ...fresh(had), ...logos })).catch(() => undefined);
  }
  return out;
}

const studioRef = (s: StudioImages & { name: string }, logos: LogoChoice) => ({
  __typename: "Studio",
  id: s.id,
  name: s.name,
  image_path: studioImage(s, logos),
});

export function toStashStudio(s: StashStudio, sceneCount: number, favorite = false, rating: number | null = null, logos: LogoChoice = () => true) {
  return {
    ...studioRef(s, logos),
    created_at: s.created ?? s.updated ?? null,
    updated_at: s.updated ?? s.created ?? null,
    details: null,
    url: s.urls[0]?.url ?? null,
    urls: s.urls.map((u) => u.url),
    aliases: s.aliases ?? [],
    favorite,
    rating100: rating,
    scene_count: sceneCount,
    performer_count: s.performers.count,
    image_count: 0,
    gallery_count: 0,
    parent_studio: s.parent ? studioRef(s.parent, logos) : null,
    child_studios: (s.sub_studios?.studios ?? []).map((c) => studioRef(c, logos)),
  };
}

export function toStashTag(t: StashTag, sceneCount: number, favorite = false) {
  return {
    __typename: "Tag",
    id: t.id,
    name: t.name,
    aliases: t.aliases ?? [],
    description: t.description,
    created_at: t.created ?? t.updated ?? null,
    updated_at: t.updated ?? t.created ?? null,
    image_path: null,
    favorite,
    scene_count: sceneCount,
    performer_count: 0,
    image_count: 0,
    gallery_count: 0,
  };
}
