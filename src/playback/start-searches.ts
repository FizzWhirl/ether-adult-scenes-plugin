// Searches made side by side.
//
// Ether makes a plugin's host calls one at a time, however they are awaited (`internal/plugins/wasm/js.go`
// at v0.4.2), so six searches awaited together took the time of all six. But it goes on with a search nobody
// waits for, and the same search made after joins it, or is answered from what it kept
// (`searchClientCoalesced`, `internal/newznab/search_options.go`). So each is started first and waited for after: the same
// requests to the indexers, in about the time of the slowest.

import type { Host } from "../host.ts";

/** Starts these searches without waiting for an answer. One that fails says so when it is made again and waited for. */
export async function startSearches(host: Host, queries: string[], skip: string[]): Promise<void> {
  // One alone is waited for at once.
  if (queries.length < 2) return;
  for (const query of queries) {
    await Promise.resolve(host.sources?.resolve({ kind: "indexer_search", query, category: "adult", timeoutMs: 1, ...(skip.length > 0 ? { skipIndexers: skip } : {}) })).catch(() => undefined);
  }
}
