// ThePornDB's Performers a Scene is left out for (`catalogue/adults-only.ts`), each by id with the birthday
// that said so. ThePornDB tells only that a Performer changed, not that their Scenes did, and nobody asks after
// one whose every Scene is hidden: by this the sync (`sync.ts`) knows one whose birthday is another now, asks
// for their Scenes again, and so gives back those that were left out for a wrong one.
//
// - **Noted as their Scenes come** (`noteMinors`), with no birthday where only the site's own record of them has
//   one (`source.ts`): ThePornDB's shared record of them may get one later. Nobody is for a Scene left out by a Tag alone: ThePornDB says that it changed once the Tag is taken off.
// - **A birthday their Scenes were asked for again by** (`noteAskedAgain`) is noted too, so that they never are twice
//   for the same one.

import { leftOutByAge, leftOutByTagAlone, minorsIn } from "../catalogue/adults-only.ts";
import { sourceOfId, thePornDBUuidOf } from "../catalogue/scene-id.ts";
import type { Host } from "../host.ts";
import { isKeyed, kvRecords } from "../kv-records.ts";
import type { StashScene } from "../stashdb/client.ts";

/** By Performer id: the birthday they were noted by ("": none), and the one their Scenes were last asked for again by. */
type Minors = Record<string, [birthday: string, askedBy?: string]>;
const PREFIX = "theporndb/minors/";
const keyOf = (id: string) => `${PREFIX}${thePornDBUuidOf(id).slice(0, 1).toLowerCase()}`;
const kept = kvRecords<Minors>(isKeyed, () => ({}));

/** Notes whom these ThePornDB Scenes are left out for, as ThePornDB names them. */
export async function noteMinors(host: Host, scenes: StashScene[]): Promise<void> {
  const found = new Map<string, string>();
  for (const scene of scenes) {
    if (sourceOfId(scene.id) !== "theporndb" || !leftOutByAge(scene) || leftOutByTagAlone(scene)) continue;
    const minors = minorsIn(scene);
    const whom = minors.length > 0 ? minors : scene.performers.map((p) => p.performer).filter((p) => !p.birth_date);
    for (const { id, birth_date } of whom) if (sourceOfId(id) === "theporndb") found.set(id.toLowerCase(), birth_date ?? "");
  }
  for (const key of new Set([...found.keys()].map(keyOf))) {
    await kept.change(host.kv, key, (had) => {
      const fresh = [...found].filter(([id]) => keyOf(id) === key && !had[id]);
      return fresh.length === 0 ? null : { ...had, ...Object.fromEntries(fresh.map(([id, birthday]) => [id, [birthday]])) };
    });
  }
}

/** The birthdays noted of these Performers, by id; one not noted is absent. */
export async function minorsNoted(host: Host, ids: string[]): Promise<Map<string, { birthday: string; askedBy?: string }>> {
  const out = new Map<string, { birthday: string; askedBy?: string }>();
  const read = new Map<string, Minors>();
  for (const id of ids) {
    const key = keyOf(id);
    if (!read.has(key)) read.set(key, await kept.read(host.kv, key));
    const noted = read.get(key)![id.toLowerCase()];
    if (noted) out.set(id, { birthday: noted[0], ...(noted[1] === undefined ? {} : { askedBy: noted[1] }) });
  }
  return out;
}

/** This Performer's Scenes are being asked for again, by this birthday. */
export const noteAskedAgain = (host: Host, id: string, birthday: string): Promise<void> => kept.change(host.kv, keyOf(id), (had) => ({ ...had, [id.toLowerCase()]: [birthday, birthday] }));

export const anyMinors = async (host: Host): Promise<boolean> => (await host.kv.list(PREFIX)).length > 0;
