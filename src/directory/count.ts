// The Scenes of every Performer, Studio or Tag of the lists' table, counted in the Scene index by Background work (`task.ts`): every value of
// a field has to be gone through (`IndexView.values`; its times are in docs/scene-index/spec.md, "Counts"), which is many steps' work.
//
// - **A number is what the row's page lists** (`stash/index-counts.ts`) but for a Scene that has it under two of its names, counted twice; the one a list shows
//   is asked as its page is.
// - **No Viewer's own:** a Scene listed only because one Viewer touched it moves nothing here.
// - A step goes through what values it has time for, and keeps them as blobs; all of one count is of one state of the index.

import type { NameKind } from "../catalogue/kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { blobText } from "../ascii-json.ts";
import { sceneIndex, type ListedField } from "../index/scene-index.ts";
import { blobRef, LIBRARY_KEY } from "../stash/images.ts";
import { indexCounts, type IndexCounts } from "../stash/index-counts.ts";
import { readJSON } from "../storage.ts";
import { thePornDBNames } from "../theporndb/names.ts";
import { TO_ASK, type Column, type Draft, type Table } from "./table.ts";

/** How far a count is. */
export const COUNTING_KEY = "directory/counting";
/** A step begins no other share of the values past this: on the slow cores a job runs on it is 5 s at most, and other tasks and a Viewer's lookup wait for its end. */
const STEP_MS = 2500;
/** Values a blob of a share holds, under 1 MB of them: a fast step has a hundred thousand, and `cache.open` gives 8 MiB at most on the least grant (`internal/plugins/hosted.go`). */
const VALUES_A_BLOB = 20_000;
const FIELDS: Record<NameKind, ListedField[]> = { performer: ["performerIds"], studio: ["studio", "network"], tag: ["tags"] };

interface Counting {
  kind: NameKind;
  asked: string;
  mark: string;
  size: number;
  walking?: true;
  /** Which field, and from where on. */
  field: number;
  from: number;
  shares: string[];
}
type Share = [values: string[], counts: number[]];

/** The counts as they are for no Viewer in particular, and what they ask of every Scene but the day from which on Scenes are not listed yet, or each would be another question. */
export async function countsNow(host: Host): Promise<{ counts: IndexCounts; asked: string }> {
  const counts = await indexCounts(host, async () => []);
  return { counts, asked: JSON.stringify(counts.ask, (name, value: unknown) => (name === "released" ? "later" : value)) };
}

const readCounting = (host: Host) => readJSON<Counting>(host.kv, COUNTING_KEY, (c) => typeof c?.asked === "string" && Array.isArray(c.shares)).catch(() => null);
export async function forgetCount(host: Host): Promise<void> {
  const counting = await readCounting(host);
  if (!counting) return;
  await host.kv.delete(COUNTING_KEY);
  for (const ref of counting.shares) await Promise.resolve(host.cache?.delete(ref)).catch(() => undefined);
}

export interface Numbers {
  of: Map<string, number>;
  mark: string;
  size: number;
  walking?: true;
}
/** Goes on with the count of a kind, or begins it: its numbers by value once it is over, null before. Throws when Ether's cache does not keep a share. */
export async function countOn(host: Host, kind: NameKind, now: { counts: IndexCounts; asked: string; walking: boolean }): Promise<Numbers | null> {
  const until = Date.now() + STEP_MS;
  const begun = await readCounting(host);
  // Of the state it was begun on; one asked otherwise since, or whose state is no longer kept, begins again.
  let view = begun?.kind === kind && begun.asked === now.asked ? await sceneIndex(host).at(begun.mark) : null;
  const goesOn = begun !== null && view?.mark === begun.mark;
  if (!goesOn) {
    await forgetCount(host);
    view = now.counts.view;
  }
  const counting: Counting = goesOn ? begun : { kind, asked: now.asked, mark: view!.mark, size: view!.size, ...(now.walking ? { walking: true } : {}), field: 0, from: 0, shares: [] };
  const fields = FIELDS[kind];
  if (counting.field < fields.length) {
    do {
      const { next, values, counts } = await view!.values(fields[counting.field]!, now.counts.ask, counting.from, until);
      for (let from = 0; from < values.length; from += VALUES_A_BLOB) {
        const share: Share = [values.slice(from, from + VALUES_A_BLOB), counts.slice(from, from + VALUES_A_BLOB)];
        const ref = await Promise.resolve(host.cache?.put(LIBRARY_KEY, "directory-share.json", { body: JSON.stringify(share) })).then(blobRef, () => undefined);
        if (!ref) throw new Error("the count could not be kept in Ether's cache");
        counting.shares.push(ref);
      }
      if (next === null) counting.field++;
      counting.from = next ?? 0;
    } while (counting.field < fields.length && Date.now() < until);
    await host.kv.put(COUNTING_KEY, JSON.stringify(counting));
    return null;
  }
  const of = new Map<string, number>();
  for (const ref of counting.shares) {
    const [values, counts] = JSON.parse(blobText(await host.cache!.open(ref))) as Share;
    values.forEach((value, i) => of.set(value, (of.get(value) ?? 0) + counts[i]!));
  }
  return { of, mark: counting.mark, size: counting.size, ...(counting.walking ? { walking: true } : {}) };
}

/** Each row's own number, with nothing yet of the rows it is shown for; and rows for what no row is of, which its source is asked of. */
export async function numbered(host: Host, kind: NameKind, table: Table, { of }: Numbers): Promise<{ own: Column; lacking: Draft[] }> {
  const own = new Uint32Array(table.rows);
  const left = new Map(of);
  if (kind === "performer") {
    for (const [id, row] of table.rowsOf([...of.keys()])) {
      own[row] = of.get(id)!;
      left.delete(id);
    }
  } else {
    // A name that several rows have counts for one: they are shown as one.
    table.names().forEach((name, row) => {
      const n = left.get(name);
      if (n === undefined) return;
      own[row] = n;
      left.delete(name);
    });
  }
  const known = kind === "performer" ? await thePornDBNames(host, kind, [...left.keys()].filter((id) => sourceOfId(id) === "theporndb")) : null;
  const lacking = [...left].flatMap(([key, n]): Draft[] => {
    const name = known ? (known.get(key) ?? "") : key;
    if (known && !name && sourceOfId(key) === "theporndb") return [];
    // Without a name it is not listed yet.
    return key ? [{ id: key, name, also: [], note: "", values: { scenes: name ? n : 0, ...(sourceOfId(key) === "theporndb" ? {} : { asked: TO_ASK }) }, words: {}, names: [], links: [] }] : [];
  });
  return { own, lacking };
}

/** What each row shown has with those it is shown for. */
export function together(table: Table, own: Column, lead: Column): Column {
  const out = own.slice();
  table.numbered();
  for (let row = 0; row < lead.length; row++) if (lead[row] !== 0) out[table.rowNumbered(lead[row]!)]! += own[row]!;
  return out;
}
