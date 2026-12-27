// The host as a job may use it, for every job that is handed a host able to do more.

import type { Host, KindsService } from "./host.ts";
import { sameInstance } from "./instance-memory.ts";

/** Ether's answer to `kinds.browse` and `kinds.visible` outside a frontend adapter request. */
const ADAPTER_ONLY = "requires an authenticated frontend adapter viewer";

/**
 * The host as Ether serves it to a job: `kinds.browse` and `kinds.visible` refused, as Ether
 * refuses them without a frontend adapter viewer (`host_kinds.go` `KindBrowse`/`KindVisible`,
 * v0.3.17). Ether would refuse them anyway; refusing them here too means a test host that allows
 * them (MemoryHost with a browse attached) cannot hide a job that relies on them.
 */
export function asJobHost(host: Host): Host {
  const kinds = host.kinds;
  if (!kinds || (!kinds.browse && !kinds.visible)) return host;
  const refuse = (what: string) => () => {
    throw new Error(`${what} ${ADAPTER_ONLY}`);
  };
  const job = Object.create(host) as Host;
  const asJob = Object.assign(Object.create(kinds) as KindsService, { browse: refuse("kinds.browse"), visible: refuse("kinds.visible") });
  sameInstance(asJob, kinds);
  Object.defineProperty(job, "kinds", { value: asJob });
  return job;
}
