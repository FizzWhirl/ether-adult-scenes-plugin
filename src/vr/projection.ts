// The Projection of a VR Scene's file, read from its names and its picture's shape (docs/vr-players/spec.md, "Projection"). Nothing is
// stored, and nothing is said where neither tells: a player then leaves the choice to whoever wears the headset.

import { angleIn, type Layout, layoutIn, type Lens, lensIn } from "../catalogue/vr-marks.ts";
import type { FileFacts } from "../playback/pc-order.ts";

export type Projection = { lens: Lens; layout: Layout } | { angle: 180 | 360; layout: Layout };

/** What nearly every file is, and what a player does when it is told nothing more. */
const USUAL: Projection = { angle: 180, layout: "SBS" };

/** Pictures are cropped by a few lines at times. */
const isAbout = (shape: number, wanted: number) => Math.abs(shape / wanted - 1) <= 0.05;

/**
 * The first rule that fits. `noGuess`: the Scene's Tags speak against going by the shape alone (`noGuessOf`). Where none fits, null when
 * nothing is known, and "unusual" when what is known is not the usual one's, as of a flat file's shape or a name that says 360 alone.
 */
export function projectionOf({ names, width, height }: Pick<FileFacts, "names" | "width" | "height">, noGuess: boolean): Projection | "unusual" | null {
  const shape = width && height ? width / height : undefined;
  const is = (wanted: number) => shape !== undefined && isAbout(shape, wanted);
  const lens = names.map(lensIn).find((l) => l !== undefined);
  if (lens) return { lens, layout: lens === "RF52" ? "cuv" : "SBS" };
  const angle = names.map(angleIn).find((a) => a !== undefined);
  if (angle) {
    const layout = names.map(layoutIn).find((l) => l !== undefined);
    if (layout) return { angle, layout };
    if (angle === 180) return shape === undefined || is(2) ? USUAL : is(1) ? { angle, layout: "TB" } : "unusual";
    return is(1) ? { angle, layout: "TB" } : is(2) ? { angle, layout: "mono" } : is(4) ? { angle, layout: "SBS" } : "unusual";
  }
  if (shape === undefined) return null;
  if (is(2)) return noGuess ? null : USUAL;
  return is(1) && !noGuess ? { angle: 360, layout: "TB" } : "unusual";
}

/** StashDB's Tags for what is not the usual Projection. They describe a Scene, not its file, so they state none. */
const UNUSUAL_TAGS = new Set(["360°", "Fisheye", "190°", "200°", "220°"]);

/** Whether the shape alone says nothing for a Scene with these VR Tags: one that is unusual, or that is only in 3D and may well be flat. */
export const noGuessOf = (vrTags: string[]): boolean => vrTags.some((t) => UNUSUAL_TAGS.has(t)) || (vrTags.length > 0 && vrTags.every((t) => t === "3D Available"));

const isUsual = (p: Projection) => "angle" in p && p.angle === 180 && p.layout === "SBS";

/**
 * The one Projection of a Scene's versions, as a player takes one for all: null when they differ. A version of which nothing is known is
 * taken for the usual one, and speaks against any other: told a wrong one, DeoVR hides the button that would put it right.
 */
export function oneProjection(versions: ReturnType<typeof projectionOf>[]): Projection | null {
  const known = versions.filter((p) => p !== "unusual");
  if (known.length < versions.length) return null;
  const [first, ...others] = known.some((p) => p !== null && isUsual(p)) ? known.map((p) => p ?? USUAL) : known;
  return first && others.every((p) => p !== null && markOf(p) === markOf(first)) ? first : null;
}

/** A Projection as a title shows it, such as `360 TB`; "" for the usual one. */
export function markOf(p: Projection): string {
  if ("lens" in p) return p.lens;
  return isUsual(p) ? "" : `${p.angle} ${p.layout}`;
}
