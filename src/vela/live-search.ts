// A search in Vela, Ether's own app, answered from the Scene index (#252): Ether searches the Scenes it
// holds and asks the plugin for more beside it (`browse.liveSearch`, `upstream/contract.md`).
//
// - **The words are read as a Stash app's** (`stash/scene-finder.ts`), but for what takes long: StashDB is asked what new words
//   name for `READ_MS` at most, else they are looked for as typed, and no model is asked.
// - **The newest `MOST_SCENES` Scenes found** are answered, those not held fetched by id and kept as any Scene looked up. So Ether has each stored
//   as it is answered, writes nothing itself, and the Scene leaves as others do (`rolling-window/removal.ts`).
// - **Nothing is asked but that:** no source is searched beside the index, and nothing fetched ahead.
// - **Rules** are Ether's: it shows a Viewer those of these Scenes that they may see, in an order of its own.
// - **In time:** Vela asks again for some 4 s, then shows what there is. What comes later is held by then, for the next search.
//   An answer that found nothing because a source did not answer is an error, which Ether
//   keeps two minutes, and an answer ten.

import { sourceAsked } from "../catalogue/source-asked.ts";
import type { Host } from "../host.ts";
import { json, pluginError, type Response } from "../http.ts";
import { boundedBy } from "../lookups/answer-time.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";
import { searchReader } from "../stash/name-reader.ts";
import { sceneFinder } from "../stash/scene-finder.ts";
import { readingOf } from "../stash/search-words.ts";
import { readingWithoutViewer } from "./held.ts";

/** Scenes one search brings: what can be fetched and written in its time. */
const MOST_SCENES = 40;
/** What StashDB has to say what the words name. */
const READ_MS = 1_500;
/** When the Scenes must be written: a list keeps 1.5 s of it back (`REST_MS`, `stash/index-list.ts`). */
const ANSWER_MS = 4_500;

/** Whether any source is asked: with none, only what Ether holds can be shown, which it finds itself. */
export const anySourceAsked = async (host: Host): Promise<boolean> => (await sourceAsked(host, "stashdb")) || (await sourceAsked(host, "theporndb")) || sourceAsked(host, "javstash");

export async function liveSearch(host: Host, asked: Record<string, unknown>, now = Date.now()): Promise<Response> {
  const q = typeof asked.query === "string" ? asked.query.trim() : "";
  if (q === "" || !(await anySourceAsked(host))) return json(200, { items: [] });
  const reads = readingWithoutViewer(host);
  const { reader, words } = readingOf(boundedBy(reads, now + READ_MS), q, undefined, true);
  const finder = sceneFinder(reads, { names: async () => [], understand: searchReader(reads, undefined, reader), answerBy: now + ANSWER_MS });
  try {
    const size = Math.min(Number(asked.limit) || MOST_SCENES, MOST_SCENES);
    const { items } = await finder.find({ q, per_page: size, sort: "date", direction: "DESC" }, {}, { words, alone: true });
    return json(200, { items });
  } catch (caught) {
    if (caught instanceof PageNotFoundYet) return pluginError(502, "not_answered", "The Catalogue sources did not answer in time");
    throw caught;
  }
}
