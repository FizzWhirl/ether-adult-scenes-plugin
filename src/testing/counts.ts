// What a request gives the directory's lists besides the question: the Viewer's stars and ratings, and the
// Scene index's counts, or counts told by a test that is not about them.

import type { Host } from "../host.ts";
import type { Mine } from "../stash/directory-details.ts";
import { indexCounts, type IndexCounts } from "../stash/index-counts.ts";

/** The counts of this host's Scene index. */
const countsOf = (host: Host): Promise<IndexCounts> => indexCounts(host, async () => []);

/** These counts, by a row's id or name; 0 of any other. */
const countsTold = async (host: Host, told: Record<string, number>): Promise<IndexCounts> => ({ ...(await countsOf(host)), of: async (_, rows) => rows.map((row) => [row].flat().map((r) => told[r.id] ?? told[r.name]).find((n) => n !== undefined) ?? 0) });

/** A Viewer with these stars and ratings, and none unless said. */
export const mineOf = async (host: Host, { starred = [], ratings, told }: { starred?: string[]; ratings?: Record<string, number>; told?: Record<string, number> } = {}): Promise<Mine> => ({
  starred,
  ...(ratings ? { ratings } : {}),
  indexed: await (told ? countsTold(host, told) : countsOf(host)),
});
