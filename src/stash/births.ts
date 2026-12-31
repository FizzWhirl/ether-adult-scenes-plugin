// Performers' birth dates for a Scene's page (2026-11-23).
//
// StashFlow shows each Performer's age on the Scene's date beside their name, on the Scene's own
// page (`scene_performer_title.dart`, `ageAtSceneYear`), worked out from the Performer's
// `birthdate` on the Scene. The stored item keeps only the Performers' ids and names, so the dates
// are read when a Scene is opened, each from the Performer's own source, and remembered for a
// week. A lookup that fails leaves that Performer's date empty: the name still shows, without an age.
// A remembered date that leaves the Scene out is asked for again each time, as it may have been corrected.
//
// - **StashDB's Performers:** each one's page, together, in one host call (`http.fetchMany`
//   through the StashDB client).
// - **ThePornDB's Performers** (#39): ThePornDB's record of the Scene, one request at once
//   (`getNow`: a Viewer is waiting), names each Performer with their birthday
//   (`birthDateOf`). A Performer paired with StashDB's is named on the Scene by StashDB's id, so
//   StashDB's birth date is theirs.
// - **JAVStash's Performers:** all of them in one request, ahead of what nobody waits for. A Local Scene's Performers have none.
//
// These are newer than the Scene's row, and ThePornDB's record has the site's own birthdays, which a Scene that came by GraphQL was
// kept without. One they show to have a Performer under 18 in it (`catalogue/adults-only.ts`) is `"left out"`: not shown, and ThePornDB's
// out of Ether at once. A stash-box's goes as its edits are read, the birth date's among them.

import { leftOutByAge } from "../catalogue/adults-only.ts";
import { sourceOfId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import type { StashDB } from "../stashdb/client.ts";
import { instanceMemory } from "../instance-memory.ts";
import { javStashOf } from "./known-names.ts";
import type { TpdbScene } from "../theporndb/client.ts";
import { keptListOf } from "../theporndb/keep.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import { thePornDBFor } from "../theporndb/key.ts";
import { scenesAnswered } from "../theporndb/source.ts";
import { noteTrailers } from "../theporndb/trailers.ts";

/** How long a birth date (or its absence) is remembered. */
export const BIRTH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const knownOf = instanceMemory(() => new Map<string, { at: number; birth: string | null }>());

/**
 * Each id's birth date (`YYYY`, `YYYY-MM` or `YYYY-MM-DD`), or null when unknown: StashDB's ids
 * asked of `db` (none without it), JAVStash's of JAVStash unless `javStashRows` were just read there, ThePornDB's read from the record of the Scene, which is `date`'s.
 */
export async function birthDates(host: Host, db: StashDB | null, { id: sceneId, date }: { id: string; date: string | null }, ids: string[], now = Date.now(), javStashRows?: ReadonlyMap<string, { birth_date: string | null }>): Promise<Map<string, string | null> | "left out"> {
  const known = knownOf(host);
  const out = new Map<string, string | null>();
  const ask: string[] = [];
  const leavesOut = (births: Iterable<string | null>) => leftOutByAge({ release_date: date, production_date: null, performers: [...births].map((birth_date) => ({ performer: { birth_date } })) });
  // One that leaves the Scene out may have been corrected since: the Scene can be listed again by now. It holds while its source does not answer.
  const doubted = new Map<string, string | null>();
  for (const id of ids) {
    const kept = known.get(id);
    const isKept = kept !== undefined && now - kept.at < BIRTH_TTL_MS;
    if (isKept && !leavesOut([kept.birth])) {
      out.set(id, kept.birth);
      continue;
    }
    ask.push(id);
    if (isKept) doubted.set(id, kept.birth);
  }
  const remember = (id: string, birth: string | null) => {
    known.set(id, { at: now, birth });
    out.set(id, birth);
  };
  const fromStashDb = db ? ask.filter((id) => sourceOfId(id) === "stashdb") : [];
  const answers = await Promise.all(fromStashDb.map((id) => db!.performer(id).catch(() => undefined)));
  // A failed lookup is not remembered: asked again next time.
  fromStashDb.forEach((id, i) => answers[i] !== undefined && remember(id, answers[i]?.birth_date ?? null));
  const fromJavStash = ask.filter((id) => sourceOfId(id) === "javstash");
  if (javStashRows) {
    for (const id of fromJavStash) if (javStashRows.has(id)) remember(id, javStashRows.get(id)!.birth_date);
  } else if (fromJavStash.length > 0) {
    const found = await javStashOf(host).then((site) => site?.performersListed(fromJavStash)).catch(() => undefined);
    if (found) fromJavStash.forEach((id, i) => remember(id, found[i]?.birth_date ?? null));
  }
  if (ask.some((id) => sourceOfId(id) === "theporndb") && sourceOfId(sceneId) === "theporndb") {
    const scene = await thePornDBSceneNow(host, sceneId);
    if (scene && leftOutByAge(scene)) return "left out";
    // One that came by GraphQL has no trailer: this answer has it, so it is kept (`theporndb/trailers.ts`).
    if (scene?.trailer) await noteTrailers(host.kv, [{ id: sceneId, trailer: scene.trailer }]);
    for (const { performer } of scene?.performers ?? []) {
      if (sourceOfId(performer.id) === "theporndb" && ask.includes(performer.id)) remember(performer.id, performer.birth_date ?? null);
    }
  }
  if (known.size > 5000) known.clear();
  for (const [id, birth] of doubted) if (!out.has(id)) out.set(id, birth);
  return leavesOut(out.values()) ? "left out" : out;
}

/** ThePornDB's record of a kept Scene, asked at once; null while ThePornDB is not asked, or when it fails. */
async function thePornDBSceneNow(host: Host, sceneId: string) {
  try {
    const token = await keyWhileAsked(host, "theporndb");
    if (!token) return null;
    const tpdb = thePornDBFor(host, token);
    const found = await tpdb.getNow<{ data?: TpdbScene }>(`/${await keptListOf(host, sceneId)}/${thePornDBUuidOf(sceneId)}`);
    return found?.data?.id ? (await scenesAnswered(tpdb, [found.data]))[0]! : null;
  } catch {
    return null;
  }
}
