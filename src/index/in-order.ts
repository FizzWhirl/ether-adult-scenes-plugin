// Lists put in order, and the place of something in a list that is.

import { SPAN } from "./ids.ts";

/** Rows of a field in the order of a number: `value * 65536 + place by id`, sorted natively. */
export function sortedBy(values: Float64Array, byId: Uint16Array): Uint16Array {
  const n = byId.length;
  const keys = new Float64Array(n);
  let count = 0;
  let whole = true;
  for (let place = 0; place < n; place++) {
    const v = values[byId[place]!]!;
    if (v !== v) continue;
    if (whole && !Number.isSafeInteger(v * 65_536)) whole = false;
    keys[count++] = v * 65_536 + place;
  }
  const out = new Uint16Array(count);
  if (!whole) {
    const rows = [...byId].filter((r) => !Number.isNaN(values[r]!));
    out.set(rows.sort((a, b) => values[a]! - values[b]!));
    return out;
  }
  const own = keys.subarray(0, count).sort();
  for (let i = 0; i < count; i++) {
    const k = own[i]!;
    out[i] = byId[k - Math.floor(k / 65_536) * 65_536]!;
  }
  return out;
}

/** The rows of a part in the order of their ids: by `idKey`, and by the text of those with one key. */
export function sortedById(keys: Float64Array, idAt: (row: number) => string): Uint16Array {
  const n = keys.length;
  const sort = new Float64Array(n);
  for (let r = 0; r < n; r++) sort[r] = keys[r]! * 65_536 + r;
  sort.sort();
  const out = new Uint16Array(n);
  for (let i = 0; i < n; i++) out[i] = sort[i]! % 65_536;
  for (let i = 1, from = 0; i <= n; i++) {
    if (i < n && keys[out[i]!] === keys[out[from]!]) continue;
    if (i - from > 1) out.set([...out.subarray(from, i)].map((r) => [idAt(r), r] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, r]) => r), from);
    from = i;
  }
  return out;
}

/** The first place from `lo` to `hi` that is not before what is looked for. */
export function firstNot(lo: number, hi: number, before: (at: number) => boolean): number {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (before(mid)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** `lowerBound` for numbers of 32 bits spread evenly, as hashes are: looked for around where it would be. */
export function lowerBoundOfSpread(list: Uint32Array, want: number): number {
  const end = list.length;
  if (end === 0) return 0;
  let [a, b] = [0, end];
  let at = Math.min(end - 1, Math.floor((end * want) / SPAN));
  for (let step = 8; ; step *= 4) {
    if (list[at]! < want) {
      a = at + 1;
      if (b < end || a === end) break;
      at = Math.min(end - 1, at + step);
    } else {
      b = at;
      if (a > 0 || b === 0) break;
      at = Math.max(0, at - step);
    }
  }
  return lowerBound(list, want, a, b);
}

/** `lowerBound` from a place on, near which it is likely to be. */
export function lowerBoundFrom(list: Uint32Array, v: number, from: number): number {
  const end = list.length;
  let [lo, at] = [from, from];
  for (let step = 1; at < end && list[at]! < v; step *= 2) {
    lo = at + 1;
    at += step;
  }
  return lowerBound(list, v, lo, Math.min(at, end));
}

/** The first place in a list in order whose number is `v` or more. Asked for each of many terms and ids: a loop of its own, without a call a step. */
export function lowerBound(list: Float64Array | Uint32Array | Uint16Array, v: number, from = 0, to = list.length): number {
  let [lo, hi] = [from, to];
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
