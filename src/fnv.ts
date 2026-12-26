// The one hash the keys of storage are spread by.

/** 32-bit FNV-1a of a string's UTF-16 code units, unsigned. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** One of 256 buckets (two hex digits) by FNV-1a. */
export const fnvBucket = (text: string): string => (fnv1a(text) & 0xff).toString(16).padStart(2, "0");
