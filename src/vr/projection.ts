// The Projection of a VR Scene's file, read from its names and its picture's shape (docs/vr-players/spec.md, "Projection"). Nothing is
// stored, and nothing is said where neither tells: a player then leaves the choice to whoever wears the headset.

import type { FileFacts } from "../playback/pc-order.ts";

/** Lenses whose picture is bent in a way of its own, as their files' names have them. */
const LENSES = ["MKX200", "MKX220", "VRCA220", "RF52", "FISHEYE190", "FISHEYE"] as const;
type Lens = (typeof LENSES)[number];
type Layout = "SBS" | "TB" | "mono" | "cuv";

export type Projection = { lens: Lens; layout: Layout } | { angle: 180 | 360; layout: Layout };

/** What nearly every file is, and what a player does when it is told nothing more. */
const USUAL: Projection = { angle: 180, layout: "SBS" };

/** `words` standing alone in a name, between its spaces, dots, dashes, underscores and brackets. */
const alone = (words: string, flags = "i") => new RegExp(`(?:^|[^a-z0-9])(${words})(?![a-z0-9])`, flags);
const LENS = alone("MKX200|MKX220|VRCA220|RF52|FISHEYE190");
/** In capitals, as players' marks are: "Fisheye" may be a word of a title. */
const FISHEYE = /(?:^|[^A-Za-z0-9])FISHEYE(?![A-Za-z0-9])/;
const ANGLE = alone("(?:VR)?(?:180(?:x180)?|360)");
const VR_ANGLE = alone("VR(?:180|360)");
const LAYOUT = alone("SBS|LR|TB|MONO");
const LAYOUTS: Record<string, Layout> = { SBS: "SBS", LR: "SBS", TB: "TB", MONO: "mono" };

const wordOf = (re: RegExp, name: string) => re.exec(name)?.[1]?.toUpperCase();
const lensIn = (name: string) => (wordOf(LENS, name) as Lens | undefined) ?? (FISHEYE.test(name) ? "FISHEYE" : undefined);
const angleIn = (name: string) => (wordOf(ANGLE, name) === undefined ? undefined : /360/.test(wordOf(ANGLE, name)!) ? 360 : 180);
const layoutIn = (name: string) => LAYOUTS[wordOf(LAYOUT, name) ?? ""];

/** Whether a file's name has a mark that players go by: a lens, or an angle with a layout or written `VR180`. A bare number is no mark. */
export const hasPlayersMark = (name: string): boolean => lensIn(name) !== undefined || VR_ANGLE.test(name) || (angleIn(name) !== undefined && layoutIn(name) !== undefined);

/** Pictures are cropped by a few lines at times. */
const isAbout = (shape: number, wanted: number) => Math.abs(shape / wanted - 1) <= 0.05;

/** The first rule that fits, null when none does. `noGuess`: the Scene's Tags speak against going by the shape alone (`noGuessOf`). */
export function projectionOf({ names, width, height }: Pick<FileFacts, "names" | "width" | "height">, noGuess: boolean): Projection | null {
  const shape = width && height ? width / height : undefined;
  const is = (wanted: number) => shape !== undefined && isAbout(shape, wanted);
  const lens = names.map(lensIn).find((l) => l !== undefined);
  if (lens) return { lens, layout: lens === "RF52" ? "cuv" : "SBS" };
  const angle = names.map(angleIn).find((a) => a !== undefined);
  if (angle) {
    const layout = names.map(layoutIn).find((l) => l !== undefined);
    if (layout) return { angle, layout };
    if (angle === 180) return shape === undefined || is(2) ? USUAL : is(1) ? { angle, layout: "TB" } : null;
    return is(1) ? { angle, layout: "TB" } : is(2) ? { angle, layout: "mono" } : is(4) ? { angle, layout: "SBS" } : null;
  }
  if (noGuess) return null;
  return is(2) ? USUAL : is(1) ? { angle: 360, layout: "TB" } : null;
}

/** StashDB's Tags for what is not the usual Projection. They describe a Scene, not its file, so they state none. */
const UNUSUAL_TAGS = new Set(["360°", "Fisheye", "190°", "200°", "220°"]);

/** Whether the shape alone says nothing for a Scene with these VR Tags: one that is unusual, or that is only in 3D and may well be flat. */
export const noGuessOf = (vrTags: string[]): boolean => vrTags.some((t) => UNUSUAL_TAGS.has(t)) || (vrTags.length > 0 && vrTags.every((t) => t === "3D Available"));

const isUsual = (p: Projection) => "angle" in p && p.angle === 180 && p.layout === "SBS";

/**
 * The one Projection of a Scene's versions, as a player takes one for all: null when they differ. A version that says nothing is
 * taken for the usual one, and speaks against any other: told a wrong one, DeoVR hides the button that would put it right.
 */
export function oneProjection(versions: (Projection | null)[]): Projection | null {
  const [first, ...others] = versions.some((p) => p !== null && isUsual(p)) ? versions.map((p) => p ?? USUAL) : versions;
  return first && others.every((p) => p !== null && markOf(p) === markOf(first)) ? first : null;
}

/** A Projection as a title shows it, such as `360 TB`; "" for the usual one. */
export function markOf(p: Projection): string {
  if ("lens" in p) return p.lens;
  return isUsual(p) ? "" : `${p.angle} ${p.layout}`;
}
