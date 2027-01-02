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

/** What Ether counts for a read of a blob, whatever its size, and for a millisecond in which the plugin itself is at work: it charges no time it takes to answer a call (`dispatch`). */
const [UNITS_A_READ, UNITS_A_MS] = [20, 10];

/** What every call of the plugin to Ether goes by (`internal/plugins/wasm/js.go`, v0.4.2): it returns when Ether has answered. None outside Ether. */
type Call = (name: string, args: string) => unknown;
const calls = globalThis as unknown as Partial<Record<"__ether_host" | "__ether_host_binary", Call>>;

interface Spending {
  most: number;
  until: number;
  since: number;
  /** Of the time since, what Ether took to answer (ms). */
  waited: number;
  reads: number;
}
/** Of the request an instance answers: it answers one at a time. */
const spendingOf = instanceMemory<{ now?: Spending; isTimed?: true }>(() => ({}));

/** Has what Ether takes to answer counted from now on. */
function timeCalls(host: Host): void {
  const spending = spendingOf(host);
  if (spending.isTimed) return;
  spending.isTimed = true;
  for (const way of ["__ether_host", "__ether_host_binary"] as const) {
    const call = calls[way];
    if (!call) continue;
    calls[way] = (name, args) => {
      const from = Date.now();
      try {
        return call(name, args);
      } finally {
        if (spending.now) spending.now.waited += Date.now() - from;
      }
    };
  }
}

/**
 * Does this with at most so many units for the time it takes and the index's reads, and none of those after `until`: the read past either throws
 * `PageNotFoundYet`.
 */
export async function withinUnits<T>(host: Host, { units, until = Infinity }: { units: number; until?: number }, work: () => Promise<T>): Promise<T> {
  timeCalls(host);
  const spending = spendingOf(host);
  spending.now = { most: units, until, since: Date.now(), waited: 0, reads: 0 };
  try {
    return await work();
  } finally {
    delete spending.now;
  }
}

/** Whether whoever asks has units for a part of a long answer alone, and is to keep what it found of it. */
export const isShortOfUnits = (host: Host): boolean => (spendingOf(host).now?.most ?? Infinity) < Infinity;

/** Stops one whose time is over: for work that is long without a read. */
export function stopIfLate(host: Host): void {
  if (Date.now() > (spendingOf(host).now?.until ?? Infinity)) throw new PageNotFoundYet("further");
}

/** Counts a read about to be made. */
export function spendRead(host: Host): void {
  const at = Date.now();
  const { now } = spendingOf(host);
  if (now && (at > now.until || ++now.reads * UNITS_A_READ + (at - now.since - now.waited) * UNITS_A_MS > now.most)) throw new PageNotFoundYet("further");
}
