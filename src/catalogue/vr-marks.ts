// The marks in a file's name that players go by: a lens, an angle, a layout. `vr/projection.ts` reads a Projection from them.

/** Lenses whose picture is bent in a way of its own, as their files' names have them. */
const LENSES = ["MKX200", "MKX220", "VRCA220", "RF52", "FISHEYE190", "FISHEYE"] as const;
export type Lens = (typeof LENSES)[number];
export type Layout = "SBS" | "TB" | "mono" | "cuv";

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
export const lensIn = (name: string): Lens | undefined => (wordOf(LENS, name) as Lens | undefined) ?? (FISHEYE.test(name) ? "FISHEYE" : undefined);
export const angleIn = (name: string): 180 | 360 | undefined => (wordOf(ANGLE, name) === undefined ? undefined : /360/.test(wordOf(ANGLE, name)!) ? 360 : 180);
export const layoutIn = (name: string): Layout | undefined => LAYOUTS[wordOf(LAYOUT, name) ?? ""];

/** Whether a file's name says that it is for a headset: by a lens, or an angle with a layout or written `VR180`. A bare number says nothing. */
export function hasPlayersMark(path: string): boolean {
  const name = path.split("/").pop()!;
  return lensIn(name) !== undefined || VR_ANGLE.test(name) || (angleIn(name) !== undefined && layoutIn(name) !== undefined);
}
