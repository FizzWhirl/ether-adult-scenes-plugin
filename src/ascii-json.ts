/** JSON in ASCII alone (`\uXXXX` escapes), so Ether's `cache.open` answers it as text and no UTF-8 decoder is needed. */
export const asciiJson = (value: unknown) => JSON.stringify(value).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** Such a blob's bytes as text. */
export function asciiOf(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}
