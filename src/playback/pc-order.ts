// What is known of a file that may play, and which of a Scene's files a PC can decode (docs/vr-players/spec.md, "Which Release on a
// PC"). A probe says its type, size and shape; only a name can say its codec, as Ether's probe does not.

import { containerOf, type LocalSource } from "../local/sources.ts";
import { humanSize } from "./choice.ts";
import type { Candidate } from "./search.ts";

/** What a file's name and probe say of it. What neither says is left out. */
export interface FileFacts {
  /** Its own name first, then its Release's. */
  names: string[];
  /** `MP4`, `MKV`, `WMV`… */
  type?: string;
  codec?: "HEVC" | "H.264" | "AV1" | "VP9";
  tenBit?: boolean;
  width?: number;
  height?: number;
  size?: number;
}

const TYPES = "mp4|m4v|mkv|webm|avi|wmv|mov|ts|m2ts|flv|mpg|mpeg";
const ENDING = new RegExp(`\\.(${TYPES})$`, "i");
/** A word of a Release's name (`XXX.VR180.2700p.MP4-GROUP`). */
const TYPE_WORD = /(?:^|[^a-z0-9])(mp4|mkv|wmv|avi)(?![a-z0-9])/i;
const CODECS: [NonNullable<FileFacts["codec"]>, RegExp][] = [
  ["HEVC", /(?:^|[^a-z0-9])(?:hevc|[xh][ .]?265)(?![0-9])/i],
  ["H.264", /(?:^|[^a-z0-9])(?:avc|[xh][ .]?264)(?![0-9])/i],
  ["AV1", /(?:^|[^a-z0-9])av1(?![a-z0-9])/i],
  ["VP9", /(?:^|[^a-z0-9])vp9(?![a-z0-9])/i],
];
const TEN_BIT = /(?:^|[^a-z0-9])(?:10[ ._-]?bits?|hi10p?)(?![a-z0-9])/i;
const HEIGHT = /(?:^|[^a-z0-9])(\d{3,4})p(?![a-z0-9])/i;
const SHAPE = /(?:^|[^a-z0-9])(\d{3,5})x(\d{3,5})(?![a-z0-9])/i;

const typeName = (ending: string | undefined) => (ending ? { m4v: "MP4", mpeg: "MPG", m2ts: "TS" }[ending.toLowerCase()] ?? ending.toUpperCase() : undefined);

/** The facts in these names, the first that says one winning: a file's own name speaks before its Pack's. */
function named(names: string[]): Pick<FileFacts, "codec" | "tenBit" | "width" | "height"> {
  const first = (re: RegExp) => names.map((n) => re.exec(n)).find((m) => m !== null);
  const shape = first(SHAPE);
  const height = Number(first(HEIGHT)?.[1] ?? shape?.[2] ?? 0);
  const codec = names.map((n) => CODECS.find(([, re]) => re.test(n))?.[0]).find((c) => c !== undefined);
  return { ...(codec ? { codec } : {}), ...(first(TEN_BIT) ? { tenBit: true } : {}), ...(shape ? { width: Number(shape[1]) } : {}), ...(height ? { height } : {}) };
}

/** `facts` less what is not known. */
const known = (facts: { [K in keyof FileFacts]: FileFacts[K] | undefined }): FileFacts => Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined)) as unknown as FileFacts;

export function releaseFacts(c: Candidate): FileFacts {
  const file = c.file?.split(/[\\/]/).pop();
  const name = file ?? c.title ?? "";
  const names = [file, c.title].filter((n) => n !== undefined);
  const said = named(names);
  const probe = c.probe ?? {};
  const container = /matroska|mkv/i.test(probe.container ?? "") ? "mkv" : /mp4/i.test(probe.container ?? "") ? "mp4" : undefined;
  return known({
    ...said,
    names,
    type: typeName(container ?? ENDING.exec(name)?.[1] ?? TYPE_WORD.exec(name)?.[1]),
    width: probe.width ?? said.width,
    height: probe.height ?? said.height ?? (c.resolution || undefined),
    size: probe.sizeBytes ?? (c.file ? c.fileSize : c.size),
  });
}

export function localFacts(l: LocalSource): FileFacts {
  const name = l.path.split("/").pop() ?? l.path;
  const said = named([name]);
  // A type nobody knows is played as MP4 (`mimeOf`), so an MP4 is one its name says is.
  const type = typeName(ENDING.exec(name)?.[1]) ?? (l.mime === "video/mp4" ? undefined : containerOf(l.mime).toUpperCase());
  return known({ ...said, names: [name], type: l.mime === "video/x-matroska" ? "MKV" : type, width: l.width ?? said.width, height: l.height ?? said.height, size: l.size });
}

/** A version's name in a player's menu, such as `MP4 HEVC 3840p 9.1 GB`: what is known and nothing else, so it may be "". */
export const versionName = (f: FileFacts): string => [f.type, f.codec, f.tenBit ? "10-bit" : "", f.height ? `${f.height}p` : "", f.size ? humanSize(f.size) : ""].filter(Boolean).join(" ");

/** The widest H.264 picture a PC's own decoder takes. */
const H264_WIDEST = 4096;

/** How far down its tier a PC's player wants a file: AV1 and 10-bit H.264 last, then MP4, other and unknown types, MKV; in each of those H.264 too wide last. */
function pcRank(f: FileFacts): number {
  const last = f.codec === "AV1" || (f.codec === "H.264" && f.tenBit === true);
  const type = f.type === "MP4" ? 0 : f.type === "MKV" ? 2 : 1;
  // Not measured, a VR Scene's picture is taken to be two squares side by side, as nearly all are.
  const tooWide = f.codec === "H.264" && (f.width ?? 2 * (f.height ?? 0)) > H264_WIDEST;
  return (last ? 10 : 0) + type * 2 + (tooWide ? 1 : 0);
}

/** Those a PC decodes first, and otherwise in the order given. */
export const pcFirst = <T>(files: readonly T[], factsOf: (file: T) => FileFacts): T[] =>
  files.map((file) => ({ file, rank: pcRank(factsOf(file)) })).sort((a, b) => a.rank - b.rank).map(({ file }) => file);
