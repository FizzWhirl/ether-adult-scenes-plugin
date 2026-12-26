// Ether runs several instances of the plugin over one storage. Another of them, for a test in which two
// write at once: it has its own memory (`instance-memory.ts` goes by `kinds`) and the host's storage.

import type { Host } from "../host.ts";
import type { MemoryHost } from "./memory-host.ts";

/** Told of a call this instance is about to make of the host's storage; the call is made once it has ended. */
export type BeforeCall = (call: "get" | "put" | "delete" | "list" | "blob", key: string) => Promise<void> | void;

export function anotherInstance(host: MemoryHost, before: BeforeCall = () => {}): Host {
  const waiting = (service: object, calls: Record<string, Parameters<BeforeCall>[0]>): object => {
    const own = Object.create(service) as Record<string, unknown>;
    const real = service as Record<string, (...args: unknown[]) => unknown>;
    for (const [name, call] of Object.entries(calls))
      own[name] = async (...args: unknown[]) => {
        await before(call, String(args[0]));
        return real[name]!(...args);
      };
    return own;
  };
  const other = Object.create(host) as Record<string, unknown>;
  Object.defineProperty(other, "kinds", { value: Object.create(host.kinds!) });
  Object.defineProperty(other, "kv", { value: waiting(host.kv, { get: "get", put: "put", delete: "delete", list: "list" }) });
  Object.defineProperty(other, "cache", { value: waiting(host.cache, { put: "blob", delete: "delete" }) });
  return other as unknown as Host;
}
