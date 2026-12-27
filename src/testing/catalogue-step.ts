// One call of StashDB's sync, for the tests that step it themselves.

import { syncStep } from "../catalogue/job.ts";
import { STASHDB } from "../catalogue/stash-box.ts";
import type { Host } from "../host.ts";

export const catalogueStep = (host: Host, options: Parameters<typeof syncStep>[2] = {}): ReturnType<typeof syncStep> => syncStep(STASHDB, host, options);
