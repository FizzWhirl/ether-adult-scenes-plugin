// The Status page's rows on the removal task (#70): the Scenes Viewers looked up, those removed in the
// last pass, those due to leave (what the next pass removes, and how many more go later), and a
// pass's progress while one runs. The removal task counts them as it walks (`removal.ts`); the page
// reads `rolling-window/state` alone (one small key).

import type { Host } from "../host.ts";
import { count, n } from "../numbers.ts";
import { relative, row, type Row } from "../status/view.ts";
import { readRemovalState } from "./removal.ts";

const scenes = (k: number) => count(k, "Scene");
const untouched = (k: number) => count(k, "untouched Scene");

/** The figures of the last pass and of the one under way. `inEther`, the Scenes held, sizes a first pass. */
export async function removalRows(host: Host, inEther: number | undefined, now: number): Promise<Row[]> {
  const state = await readRemovalState(host).catch(() => null);
  const rows: Row[] = [];
  const pass = state?.pass;
  const last = state?.last;
  if (pass) {
    const total = last?.read ?? inEther;
    const read = `${n(pass.read)}${total !== undefined && total > pass.read ? ` of about ${n(total)}` : ""} read`;
    rows.push(row("pass", "Removing untouched Scenes", `Under way: ${read}, ${pass.removed > 0 ? `${scenes(pass.removed)} removed` : "none removed yet"}`));
  }
  if (last) {
    if (last.lookedUp !== undefined) rows.push(row("looked-up", "Looked up by Viewers", `${n(last.lookedUp)} (counted ${relative(last.endedAt, now)})`));
    rows.push(row("removed", "Removed in the last pass", `${last.removed > 0 ? scenes(last.removed) : "None"} (${relative(last.endedAt, now)})`));
    const due = last.due ?? 0;
    // What the next pass removes: listed and past its last day by then; it waits for each Viewer
    // whose app was used this week to have read it (`ether-touches.ts`). The rest go later.
    const next = last.next ?? 0;
    if (due > 0) {
      const later = due - next;
      const value = next > 0 ? `${untouched(next)} at the next pass, after each recent Viewer's next visit${later > 0 ? `; ${n(later)} more later` : ""}` : `${untouched(due)}, after the next pass`;
      rows.push(row("due", "Due to leave", value));
    }
  }
  return rows;
}
