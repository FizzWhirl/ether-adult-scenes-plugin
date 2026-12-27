// The two questions asked of a Catalogue source in many places, each with one answer:
//
// - **Is it asked?** (`sourceAsked`): its key is saved and its card on Ether's Integrations page is on, and JAVStash did not
//   reject the key within the last day (`javstash/rejected-key.ts`). Else it is not walked or synced, and its Scenes are not fetched for a list.
// - **Has the Scene index all of it?** (`indexHasAllOf`): once so it stays so, through an outage, a key removed or a card turned off.
//
// Neither says the other: a source that is not asked may still have Scenes the index lacks. What looks for the
// Scene of a file or a Release asks a source whose card is off all the same (`integration.ts`).
//
// `listsFrom` says whose lists of Performers, Studios and Tags an app is shown.
//
// Both throw when Ether's storage or settings cannot tell (of ThePornDB's and JAVStash's part of the index: not all of it); each
// caller says what it goes by then.

import type { Host } from "../host.ts";
import { javStashWalked } from "../javstash/index-state.ts";
import { javStashOn, readJavStashKey } from "../javstash/key.ts";
import { isLeftAlone } from "../javstash/rejected-key.ts";
import { isSaved } from "../secret.ts";
import { readApiKey } from "../stashdb/key.ts";
import { thePornDBWalked } from "../theporndb/index-state.ts";
import { readThePornDBKey, thePornDBOn } from "../theporndb/key.ts";
import { readIndexFilling } from "./index-filling.ts";
import { stashdbOn } from "./integration.ts";
import type { CatalogueSourceName } from "./source.ts";

/** The source's key, while the source is asked; null when it is not. */
export async function keyWhileAsked(host: Host, source: CatalogueSourceName): Promise<string | null> {
  const [read, on] = { stashdb: [readApiKey, stashdbOn] as const, theporndb: [readThePornDBKey, thePornDBOn] as const, javstash: [readJavStashKey, javStashOn] as const }[source];
  const key = await read(host);
  if (key === null || !(await on(host)) || (source === "javstash" && (await isLeftAlone(host.kv, key, Date.now())))) return null;
  return key;
}

export const sourceAsked = async (host: Host, source: CatalogueSourceName): Promise<boolean> => (await keyWhileAsked(host, source)) !== null;

/** Whether the Scene index has every Scene of the source: of ThePornDB, every studio Scene (`index-walk.ts`). StashDB's and JAVStash's walks are over once what changed meanwhile is brought in (`caughtUp`). */
export const indexHasAllOf = async (host: Host, source: CatalogueSourceName): Promise<boolean> =>
  source === "stashdb" ? (await readIndexFilling(host)).stashdb?.caughtUp === true : (source === "theporndb" ? thePornDBWalked : javStashWalked)(host);

/** StashDB may have Scenes the index lacks, and can be asked for them. */
export const stashDbToAsk = async (host: Host): Promise<boolean> => !(await indexHasAllOf(host, "stashdb")) && (await sourceAsked(host, "stashdb"));

/**
 * The source whose Performers, Studios and Tags an app's lists are: StashDB's while its key is saved, else ThePornDB's, else
 * JAVStash's; null with no key of any. JAVStash's are of what Ether holds while it is asked nothing (`stash/held-lists.ts`). StashDB's too while Ether cannot tell of its key.
 */
export async function listsFrom(host: Host): Promise<CatalogueSourceName | null> {
  if (await isSaved(readApiKey(host))) return "stashdb";
  if ((await readThePornDBKey(host).catch(() => null)) !== null) return "theporndb";
  return (await readJavStashKey(host).catch(() => null)) === null ? null : "javstash";
}
