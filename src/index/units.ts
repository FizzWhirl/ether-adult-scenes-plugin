// What a request may spend on reading the Scene index, of the units Ether gives it.
//
// Ether counts each call's units and stops one that spends more than its deadline is worth: 4 s, so 40,000, for a source of the
// plugin's screen (`UnitsForDeadline`, `DefaultCosts`, internal/plugins/wasm, v0.4.2). It is not stopped alone: every instance is closed, with
// what it held in memory and whatever else it was answering, and after five in ten minutes the plugin is switched off. An instance with nothing in memory reads some twenty
// ranges of each part for its first list, which is too much from about sixty parts on. So such a request stops in time and is
// asked again: what it read stays in memory, and the next ask goes on from there.

import type { Host } from "../host.ts";
import { instanceMemory } from "../instance-memory.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";

/** What Ether counts for a read of a blob, whatever its size, and for a millisecond. */
const [UNITS_A_READ, UNITS_A_MS] = [20, 10];

interface Spending {
  most: number;
  since: number;
  reads: number;
}
/** Of the request an instance answers: it answers one at a time. */
const spendingOf = instanceMemory<{ now?: Spending }>(() => ({}));

/** Does this with at most so many units for the time it takes and the index's reads: the read past them throws `PageNotFoundYet`. */
export async function withinUnits<T>(host: Host, most: number, work: () => Promise<T>): Promise<T> {
  const spending = spendingOf(host);
  spending.now = { most, since: Date.now(), reads: 0 };
  try {
    return await work();
  } finally {
    delete spending.now;
  }
}

/** Counts a read about to be made. */
export function spendRead(host: Host): void {
  const { now } = spendingOf(host);
  if (now && ++now.reads * UNITS_A_READ + (Date.now() - now.since) * UNITS_A_MS > now.most) throw new PageNotFoundYet("further");
}
