// Numbers and blobs as the Scene index keeps them: columns as narrow as their values, and a file of
// sections written as blobs of a bounded size and read by ranges.

import { reasonOf } from "../ether-error.ts";
import { utf8Encode } from "../sources/bytes.ts";
import type { Host } from "../host.ts";
import { blobRef } from "../stash/images.ts";
import { spendRead } from "./units.ts";

/** A durable blob's place in the index's storage. */
export type BlobRef = string;

/** What a blob holds of a file, before the mark at its start: a small body goes to Ether as base64 without much memory. */
const CHUNK = 2 << 20;
/** Each blob starts with a number of its own, so no two are the same bytes, and so the same ref: one can be deleted without a look at the others. */
const MARK_BYTES = 8;
/** The most one read asks: the least any Ether grants. */
const MOST = 1 << 20;

interface Guest {
  __ether_host_binary?: (name: string, args: string) => ArrayBuffer;
  __ether_text_decode?: (bytes: Uint8Array) => string;
}
const guest = globalThis as unknown as Guest;

const decoder = (() => {
  let made: { decode(b: Uint8Array): string } | undefined;
  return (bytes: Uint8Array): string => (guest.__ether_text_decode ? guest.__ether_text_decode(bytes) : (made ??= new (globalThis as unknown as { TextDecoder: new () => { decode(b: Uint8Array): string } }).TextDecoder()).decode(bytes));
})();
export const textOf = (bytes: Uint8Array): string => (bytes.length === 0 ? "" : decoder(bytes));

/** Ether has no such blob: no failure that passes. */
export class BlobGone extends Error {
  /** Which, for whoever has more files than the index's. */
  readonly ref?: BlobRef;
  constructor(why: string, ref?: BlobRef) {
    super(why);
    if (ref) this.ref = ref;
  }
}
/** Ether's words for it (`blobcache.ErrNotFound`, `internal/blobcache/blobcache.go`; `plugins.ErrNotFound`, v0.4.2-beta.10). */
const NOT_THERE = /\bnot found\b/;

/** Bytes of a durable blob, in a buffer of their own. At once, not awaited: a page reads hundreds of ranges. */
function readBlob(host: Host, ref: BlobRef, offset: number, length: number): Uint8Array {
  spendRead(host);
  try {
    if (guest.__ether_host_binary) return new Uint8Array(guest.__ether_host_binary("cache.read", `["${ref}",{"offset":${offset},"length":${length}}]`));
    return (host.cache!.read(ref, { offset, length }) as Uint8Array).slice();
  } catch (caught) {
    throw NOT_THERE.test(reasonOf(caught)) ? new BlobGone(`a file is gone: ${reasonOf(caught)}`, ref) : caught;
  }
}
/** Whether Ether still has a blob. */
export function hasBlob(host: Host, ref: BlobRef): boolean {
  try {
    readBlob(host, ref, 0, 1);
    return true;
  } catch (caught) {
    if (caught instanceof BlobGone) return false;
    throw caught;
  }
}

/** Blobs stored and in no state yet: deleted if they come to be in none. */
export class Unnamed {
  private refs: BlobRef[] = [];
  readonly add = async (ref: BlobRef): Promise<void> => void this.refs.push(ref);
  /** They are the index's now. */
  keep(): void {
    this.refs = [];
  }
  async drop(host: Host): Promise<void> {
    const refs = this.refs;
    this.refs = [];
    for (const ref of refs) {
      try {
        await host.cache!.delete(ref);
      } catch {
        // It stays for good, which costs its bytes and nothing else.
      }
    }
  }
}

const B64 = (() => {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const pairs = new Uint16Array(4096);
  for (let i = 0; i < 4096; i++) pairs[i] = letters.charCodeAt(i >> 6) | (letters.charCodeAt(i & 63) << 8);
  return pairs;
})();
/** Of two bytes as one number, the first twelve bits' letters, and the last twelve's. Made by the first who writes: 0.1 s. */
let tables: { first: Uint16Array; last: Uint16Array } | undefined;
function tablesOfTwo(): { first: Uint16Array; last: Uint16Array } {
  if (tables) return tables;
  const [first, last] = [new Uint16Array(65_536), new Uint16Array(65_536)];
  for (let v = 0; v < 65_536; v++) {
    first[v] = B64[((v & 255) << 4) | (v >>> 12)]!;
    last[v] = B64[((v & 15) << 8) | (v >>> 8)]!;
  }
  return (tables = { first, last });
}
/** Six bytes and eight letters at a time, decoded natively: a letter at a time is minutes for a large part in Ether's engine. */
export function base64Of(b: Uint8Array): string {
  const whole = b.length - (b.length % 3);
  const out = new Uint16Array(Math.ceil(b.length / 3) * 2);
  const pairs = B64;
  const { first, last } = tablesOfTwo();
  let j = 0;
  const even = b.byteOffset % 2 === 0 ? b.length - (b.length % 6) : 0;
  const halves = new Uint16Array(b.buffer, even === 0 ? 0 : b.byteOffset, even / 2);
  const four = new Uint32Array(out.buffer, 0, even / 3);
  for (let i = 0; i < halves.length; i += 3) {
    const x = halves[i]!;
    const y = halves[i + 1]!;
    const z = halves[i + 2]!;
    four[j] = first[x]! | (pairs[(x & 3840) | (y & 255)]! << 16);
    four[j + 1] = pairs[((y >>> 8) << 4) | ((z >>> 4) & 15)]! | (last[z]! << 16);
    j += 2;
  }
  j *= 2;
  for (let i = even; i < whole; i += 3) {
    const v = (b[i]! << 16) | (b[i + 1]! << 8) | b[i + 2]!;
    out[j++] = pairs[v >> 12]!;
    out[j++] = pairs[v & 4095]!;
  }
  if (whole < b.length) {
    const two = whole + 1 < b.length;
    const v = (b[whole]! << 16) | ((two ? b[whole + 1]! : 0) << 8);
    out[j++] = pairs[v >> 12]!;
    out[j++] = two ? (pairs[v & 4095]! & 255) | (61 << 8) : 61 | (61 << 8);
  }
  return textOf(new Uint8Array(out.buffer));
}

/** Where a file's blobs are: every one but the last holds `CHUNK` bytes of it. */
interface FileRef {
  blobs: BlobRef[];
  size: number;
}

/** A file being written, a blob at a time. `made` is told of each blob once it is stored. */
export class FileWriter {
  private chunk: Uint8Array;
  private used = MARK_BYTES;
  private readonly blobs: BlobRef[] = [];
  private readonly host: Host;
  private readonly made: (ref: BlobRef) => Promise<void>;
  size = 0;

  private readonly isAscii: boolean;

  /** `isAscii`: every byte is a letter below 128, which goes to Ether as text: in its engine a megabyte of any other takes most of a second to encode. */
  constructor(host: Host, made: (ref: BlobRef) => Promise<void>, isAscii = false) {
    this.host = host;
    this.made = made;
    this.isAscii = isAscii;
    this.chunk = new Uint8Array(4096);
  }
  /** What is written so far, while it is in no blob yet. */
  get unstored(): Uint8Array {
    return this.chunk.subarray(MARK_BYTES, this.used);
  }
  async write(data: ArrayBufferView): Promise<void> {
    let bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    while (bytes.length > 0) {
      const room = CHUNK + MARK_BYTES - this.used;
      const now = bytes.length > room ? bytes.subarray(0, room) : bytes;
      this.grow(this.used + now.length);
      this.chunk.set(now, this.used);
      this.used += now.length;
      this.size += now.length;
      bytes = bytes.subarray(now.length);
      if (this.used === CHUNK + MARK_BYTES) await this.flush();
    }
  }
  /** The next section starts at a number any typed array can start at. */
  async align(): Promise<number> {
    if (this.size % 8 !== 0) await this.write(new Uint8Array(8 - (this.size % 8)));
    return this.size;
  }
  async end(): Promise<FileRef> {
    if (this.used > MARK_BYTES || this.blobs.length === 0) await this.flush();
    return { blobs: this.blobs, size: this.size };
  }
  private grow(to: number): void {
    if (to <= this.chunk.length) return;
    const larger = new Uint8Array(Math.min(CHUNK + MARK_BYTES, Math.max(to, this.chunk.length * 2)));
    larger.set(this.chunk.subarray(0, this.used));
    this.chunk = larger;
  }
  private async flush(): Promise<void> {
    const mark = new Uint32Array(this.chunk.buffer, 0, 2);
    mark.set([Math.random() * 2 ** 32, Date.now() % 2 ** 32]);
    if (this.isAscii) for (let i = 0; i < 2; i++) mark[i] = (mark[i]! & 0x3f3f3f3f) | 0x40404040;
    const bytes = this.chunk.subarray(0, this.used);
    const ref = blobRef(await this.host.cache!.put("", "scene-index", this.isAscii ? { body: textOf(bytes) } : { bodyBase64: base64Of(bytes) }, { durable: true }));
    if (!ref) throw new Error("the Scene index's blob was not stored");
    this.blobs.push(ref);
    this.used = MARK_BYTES;
    await this.made(ref);
  }
}

/** What lies at most this many bytes apart is read at once: a read costs as much as 20 KB more of one. */
export const NEAR = 16_384;

export class FileReader {
  private readonly host: Host;
  private readonly file: FileRef;
  constructor(host: Host, file: FileRef) {
    this.host = host;
    this.file = file;
  }
  /** Bytes of the file, in a buffer that starts with them. */
  read(offset: number, length: number): Uint8Array {
    if (length === 0) return new Uint8Array(0);
    const at = offset % CHUNK;
    if (length <= MOST && at + length <= CHUNK) return readBlob(this.host, this.file.blobs[(offset - at) / CHUNK]!, at + MARK_BYTES, length);
    const out = new Uint8Array(length);
    for (let got = 0; got < length; ) {
      const inside = (offset + got) % CHUNK;
      const now = Math.min(length - got, CHUNK - inside, MOST);
      out.set(readBlob(this.host, this.file.blobs[Math.floor((offset + got) / CHUNK)]!, inside + MARK_BYTES, now), got);
      got += now;
    }
    return out;
  }
}

type Raw = Uint8Array | Uint16Array | Uint32Array | Float64Array;
const RAW = { 0: Uint8Array, 1: Uint8Array, 2: Uint16Array, 4: Uint32Array, 8: Float64Array } as const;
type Width = keyof typeof RAW;

/** A column as a part's head names it: where it is, its width in bytes, and what its numbers are counted from and in. Width 0: `base` in every row. */
export type ColumnAt = [offset: number, rows: number, width: number, base: number, unit: number];

/** Whole numbers in as few bytes as their range needs. `missing`: a row without a number is NaN, kept as 0. */
export async function writeColumn(file: FileWriter, values: Float64Array | Uint32Array | Uint16Array | Uint8Array, count = values.length, missing = false): Promise<ColumnAt> {
  let lo = Infinity;
  let hi = -Infinity;
  let days = true;
  let whole = true;
  for (let i = 0; i < count; i++) {
    const v = values[i]!;
    if (v !== v) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
    if (days && v % 86_400 !== 0) days = false;
    if (whole && !Number.isInteger(v)) whole = false;
  }
  const at = await file.align();
  if (lo === Infinity) lo = hi = 0;
  if (lo === hi && !missing) return [at, count, 0, lo, 1];
  const unit = days && hi - lo >= 86_400 ? 86_400 : 1;
  const base = missing ? lo - unit : lo;
  const top = (hi - base) / unit;
  const width: Width = !whole ? 8 : top < 256 ? 1 : top < 65_536 ? 2 : top < 4_294_967_296 ? 4 : 8;
  const raw: Raw = new RAW[width](count);
  for (let i = 0; i < count; i++) {
    const v = values[i]!;
    raw[i] = v !== v ? 0 : (v - base) / unit;
  }
  await file.write(raw);
  return [at, count, width, base, unit];
}

/** A column read: the number of row `i` is `raw[i] * unit + base`; with `missing`, a raw 0 is none. */
export interface Column {
  raw: Raw;
  base: number;
  unit: number;
}
export function readColumn(file: FileReader, [offset, rows, width, base, unit]: ColumnAt, from = 0, to = rows): Column {
  if (width === 0) return { raw: new Uint8Array(to - from), base, unit };
  const bytes = file.read(offset + from * width, (to - from) * width);
  return { raw: new RAW[width as Width](bytes.buffer as ArrayBuffer, 0, to - from), base, unit };
}

/** Text that may hold any letter, as JSON in ASCII alone. */
export const jsonBytes = (value: unknown): Uint8Array => utf8Encode(JSON.stringify(value));
