// Digest and ZIP helpers for the in-memory host.
//
// Nothing here runs in the guest. It exists so `MemoryHost` can answer
// `fetchToCache` and `archive.open` the way Ether does, which is the only way a
// test can prove the plugin compares the right bytes.
//
// Node is the right place for this: the guest has no crypto module, which is
// exactly why the plugin no longer hashes anything it downloads.

import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC32 IEEE, lowercase 8 hex digits — the width No-Intro and Redump use. */
export function crc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

export function md5(bytes: Uint8Array): string {
  return createHash("md5").update(bytes).digest("hex");
}

export function sha1(bytes: Uint8Array): string {
  return createHash("sha1").update(bytes).digest("hex");
}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

interface CentralRecord {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

/** Parse the central directory. Store and Deflate only, as Ether allows. */
export function zipDirectory(bytes: Uint8Array): CentralRecord[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIG && i + 22 + view.getUint16(i + 20, true) === bytes.length) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip: no end-of-central-directory record");
  const count = view.getUint16(eocd + 10, true);
  const dirOffset = view.getUint32(eocd + 16, true);
  const records: CentralRecord[] = [];
  let pos = dirOffset;
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(pos, true) !== CENTRAL_SIG) throw new Error("zip: bad central directory header");
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    records.push({ name, method, compressedSize, uncompressedSize, localOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return records;
}

/** One member's uncompressed bytes, inflated from its local record. */
export function zipMemberBytes(bytes: Uint8Array, index: number): Uint8Array {
  const records = zipDirectory(bytes);
  const record = records[index];
  if (!record) throw new Error(`zip: member ${index} out of range`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(record.localOffset, true) !== LOCAL_SIG) throw new Error("zip: bad local header");
  const nameLen = view.getUint16(record.localOffset + 26, true);
  const extraLen = view.getUint16(record.localOffset + 28, true);
  const start = record.localOffset + 30 + nameLen + extraLen;
  const stored = bytes.subarray(start, start + record.compressedSize);
  if (record.method === 0) return stored;
  if (record.method === 8) return new Uint8Array(inflateRawSync(stored));
  throw new Error(`zip: unsupported method ${record.method}`);
}
