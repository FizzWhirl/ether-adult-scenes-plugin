// Apart from the fake itself, which is bundled for a real Ether too (`compat/vr-entry.ts`), where `node:test` is not to be had.

import { mock } from "node:test";

import type { FakeStashDB } from "./fake-stashdb.ts";

/** From now on each Scene of this StashDB's pages takes so many milliseconds to arrive, by the mocked clock. */
export function arriveSlowly(db: FakeStashDB, msAScene: number): void {
  db.arrival = { msAScene, pass: (ms) => mock.timers.setTime(Date.now() + ms) };
}
