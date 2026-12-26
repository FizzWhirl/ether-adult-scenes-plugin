// The prepare job for tests, on a frozen call clock (2026-11-30): a call's own time (`clock`) decides
// whether another slow step may start and where the pack window opens, and on the real clock a
// test at a boundary passed or failed by a few milliseconds of machine speed. Frozen, every call
// runs as on an infinitely fast machine, which is what the tests assume; a test that wants a call
// to take time passes its own clock.

import { prepare as prepareJob } from "../playback/resolve.ts";

/** A call clock that never moves. */
const frozenClock = () => 0;

/** `prepare`, its call clock frozen unless the test passes one. */
export const prepare = (...[host, request, now = Date.now(), clock = frozenClock]: Parameters<typeof prepareJob>) => prepareJob(host, request, now, clock);
