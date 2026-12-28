// The Latin names of the Performers of JAVStash's Scenes that somebody waits for, as the lists' tables have them: to choose one of many aliases takes Ether's
// engine some milliseconds (`latin-name.ts`), and a page of compilations names hundreds. Only for a Performer with the very names the tables have.
// Background work chooses each anew: what it writes is what the tables have.

import { isBackgroundWork } from "../call-kind.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import { namesChosen } from "../directory/state.ts";
import type { Host } from "../host.ts";
import type { StashScene } from "../stashdb/client.ts";
import { noteLatin } from "./names.ts";

export async function takeNamesChosen(host: Host, scenes: readonly StashScene[]): Promise<void> {
  if (isBackgroundWork(host)) return;
  const people = new Set(scenes.filter((s) => sourceOfId(s.id) === "javstash").flatMap((s) => s.performers.map((p) => p.performer)).filter((p) => p.urls && (p.aliases?.length ?? 0) > 1));
  if (people.size === 0) return;
  const chosen = await namesChosen(host, [...people].map((p) => p.id));
  for (const person of people) {
    const had = chosen.get(person.id);
    const aliases = new Set(person.aliases!.map((a) => a.trim()).filter((a) => a !== "" && a !== person.name));
    if (had?.name === person.name && had.also.length === aliases.size && had.also.every((a) => aliases.has(a))) noteLatin(person, had.latin);
  }
}
