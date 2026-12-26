// Whether the call an instance answers is a step of Background work, which waits for others to finish what
// it needs, or somebody's request (a Viewer's page, a Play, an Owner's button), which does not wait
// for long. An instance answers its calls in turn, so this is one note, made as each begins (`handle`,
// `plugin.ts`) and read deep down (`catalogue/index-writes.ts`), where no caller is told of it.

import type { Host } from "./host.ts";
import { instanceMemory } from "./instance-memory.ts";
import { RUN_NOW_JOB, WORK_JOB } from "./work/routes.ts";

const call = instanceMemory(() => ({ isWork: true, hasWaited: false }));

export function noteCall(host: Host, path: string): Host {
  // The job of a Play (`playback/prepare.ts`) is waited for by who pressed it.
  Object.assign(call(host), { isWork: path === WORK_JOB || path === RUN_NOW_JOB, hasWaited: false });
  return host;
}

/** Outside `handle` (a test's step of a task) it is. */
export const isBackgroundWork = (host: Host): boolean => call(host).isWork;

/** The request has waited for others once, in vain: it writes several times, and does not wait again. */
export const hasWaited = (host: Host): boolean => call(host).hasWaited;
export const noteWaited = (host: Host): void => void (call(host).hasWaited = true);
