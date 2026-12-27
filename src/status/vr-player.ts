// Diagnostics' section on the requests of VR players (`vr/asked.ts`): what to look for in a line each, then the rows, newest first.

import type { Host } from "../host.ts";
import { n } from "../numbers.ts";
import { fromStart, readAsked, type AskedRow } from "../vr/asked.ts";
import { row, table, when, type Row } from "./view.ts";

export interface VrAskedRow {
  key: string;
  when: string;
  asked: string;
  method: string;
  range: string;
  answer: string;
  took: string;
  player: string;
}

const column = (header: string, field: keyof VrAskedRow) => ({ header, cell: { kind: "text", field: { $: field } } });

export const VR_PANEL = {
  kind: "panel",
  title: "$t:diagnosticsVrPanel",
  blocks: [
    table("vrLook"),
    {
      kind: "table",
      variant: "app",
      rows: { $: "vrAsked" },
      rowKey: { $: "key" },
      columns: [
        column("$t:diagnosticsVrWhen", "when"), column("$t:diagnosticsVrAsked", "asked"), column("$t:diagnosticsVrMethod", "method"), column("$t:diagnosticsVrRange", "range"),
        column("$t:diagnosticsVrAnswer", "answer"), column("$t:diagnosticsVrTook", "took"), column("$t:diagnosticsVrPlayer", "player"),
      ],
    },
  ],
};

/** How long Ether may hold a request for a file while its search goes on (`DefaultKindPreparingWait`, v0.4.2-beta.10): a player that waits asks no sooner. */
const HOLD_MS = 18_000;

const NAMES: Record<AskedRow["what"], string> = { library: "Library", scene: "A Scene", file: "File", picture: "A picture", other: "Something else" };

function askedWords(r: AskedRow): string {
  if (r.what === "scene" && r.n > 1) return `At least ${n(r.n)} Scenes`;
  return `${NAMES[r.what]}${r.of ? ` ${r.of}` : ""}${r.n > 1 ? `, at least ${n(r.n)} times` : ""}`;
}

const seconds = (ms: number) => `${n(Math.round(ms / 1000))} s`;

/** The questions the first evening in a real player is to answer (docs/vr-players/spec.md, "The ten unknowns"). */
function whatToLookFor(rows: AskedRow[], now: number): Row[] {
  const library = rows.filter((r) => r.what === "library").at(-1);
  const files = rows.filter((r) => r.what === "file" && fromStart(r));
  // Each press after the first one for the same file, with what came before it.
  const presses = files.flatMap((r, i) => {
    const before = files.slice(0, i).filter((b) => b.of === r.of && b.player === r.player).at(-1);
    return before ? [{ gap: r.at - before.last, alone: before.n === 1 }] : [];
  });
  const again = presses.at(-1);
  // A file read on in pieces was answered: only a request that nothing followed may have been given up.
  const early = presses.filter((p) => p.alone && p.gap < HOLD_MS).at(-1);
  return [
    library
      ? row("library", "The library", `Asked for ${when(library.last, now)}`, "positive")
      : row("library", "The library", "Not asked for in the last week: check the address typed into the player", "warning"),
    files.length === 0
      ? row("again", "A second press", "No file asked for yet", "muted")
      : again
        ? row("again", "A second press", `Seen: a file was asked for from its start again after ${seconds(again.gap)}`, "positive")
        : row("again", "A second press", "Not seen: no file was asked for from its start again", "muted"),
    early
      ? row("early", "A request that ended early", `Perhaps: a file was asked for again after ${seconds(early.gap)}, sooner than the ${seconds(HOLD_MS)} Ether may take to answer`, "warning")
      : row("early", "A request that ended early", `No sign of one: only a file asked for again within ${seconds(HOLD_MS)} shows it here, as Ether does not say when a player hangs up`, "muted"),
  ];
}

/** Empty before a VR player has asked for anything, and then the page has no such section. */
export async function vrPlayerRows(host: Host, keys: string[], now: number): Promise<{ look: Row[]; asked: VrAskedRow[] }> {
  const rows = await readAsked(host, keys, now);
  if (rows.length === 0) return { look: [], asked: [] };
  const asked = rows.map((r) => ({
    key: r.id,
    when: when(r.at, now),
    asked: askedWords(r),
    method: r.method,
    range: `${r.range ?? "None"}${r.lastRange && r.lastRange !== r.range ? ` to ${r.lastRange}` : ""}`,
    answer: r.answer,
    took: `${n(r.ms)} ms${r.n > 1 ? " at most" : ""}`,
    player: r.player || "Not named",
  })).reverse();
  return { look: whatToLookFor(rows, now), asked };
}
