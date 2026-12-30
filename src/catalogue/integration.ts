// StashDB, ThePornDB and JAVStash, each as a card on Ether's Integrations page (`ether.contributes.integrations`,
// Ether v0.3.33, `internal/plugins/content_integrations.go`; the `ether-plugins` skill's
// `integrations.md`). The card holds the source's API key (Ether shows it there, not in this
// plugin's settings), an
// on/off switch, Test connection, and the catalogue's size and last sync. Three things are the
// plugin's, said here of StashDB:
//
// - **On/off** is the setting `integration.stashdb.enabled`, which Ether works out per call and
//   forces off while no key is saved. While it is off the catalogue does not sync (`job.ts`,
//   `work-task.ts`); Play and the folder scan still ask StashDB. Ether deletes nothing.
// - **Test connection** POSTs to `TEST_ROUTE` with no body and shows only `{ok}`: a provider's
//   message can carry credentials, so Ether drops it. The plugin's own Test and Status page keep
//   explaining a failure.
// - **The status** Ether reads from this plugin's KV (`statusKeyOf`): `{count, lastSync, health}`,
//   at most 1 KiB, `lastSync` RFC 3339 and not in the future. Written when a run starts
//   ("loading"), finishes ("ok") and stops on a failure ("error"); a run left under way when the
//   card is turned off reads "ok" again (`settleWhileOff`), since no job of Ether's corrects it.

import type { Host } from "../host.ts";
import { readHeldCounts } from "./held-counts.ts";
import { readSettings } from "./settings.ts";
import type { CatalogueSourceName, StashBoxName } from "./source.ts";

const INTEGRATION_KEY = "stashdb";
export const ENABLED_SETTING = `integration.${INTEGRATION_KEY}.enabled`;
export const statusKeyOf = (source: CatalogueSourceName): string => `integration.${source}.status`;
/** The card's Test connection (`ContentIntegration.testRoute`: one segment after `setup/`). */
export const TEST_ROUTE = `/ether/v1/setup/${INTEGRATION_KEY}`;

/** Where the Owner saves, checks and turns off the StashDB key, as every sentence names it. */
export const KEY_PLACE = "StashDB's card on Ether's Integrations page";
/** Where the Owner saves and checks the ThePornDB token, as every sentence names it. */
export const THEPORNDB_KEY_PLACE = "ThePornDB's card on Ether's Integrations page";
/** Where the Owner saves and checks the JAVStash key, as every sentence names it. */
export const JAVSTASH_KEY_PLACE = "JAVStash's card on Ether's Integrations page";
/** What to do while no Catalogue source has a key. */
export const ADD_A_KEY = "Add the API key of StashDB, ThePornDB or JAVStash on its card on Ether's Integrations page";

type IntegrationHealth = "loading" | "ok" | "error";

/** Whether the card is on. Ether always sends the setting; a host without it (a test's) is on. */
export async function stashdbOn(host: Host): Promise<boolean> {
  return (await readSettings(host))[ENABLED_SETTING] !== false;
}

/**
 * The source's card's status: its Scenes held in Ether as last counted, the last finished
 * sync, and `health`. Never fails its caller: the card is a view of the catalogue, not part of it.
 */
export async function publishStatus(host: Host, source: CatalogueSourceName, health: IntegrationHealth, lastSync: string | null): Promise<void> {
  try {
    const counts = await readHeldCounts(host);
    const count = { stashdb: counts?.stashDb, theporndb: counts?.thePornDB, javstash: counts?.javStash }[source];
    const at = lastSync ? Date.parse(lastSync) : NaN;
    const status = {
      ...(count !== undefined ? { count } : {}),
      ...(Number.isFinite(at) && at <= Date.now() ? { lastSync: new Date(at).toISOString() } : {}),
      health,
    };
    await host.kv.put(statusKeyOf(source), JSON.stringify(status));
  } catch {
    // The next run writes it again.
  }
}

/**
 * The card turned off while a run was under way: its "loading" becomes "ok" (what the Catalogue
 * holds, as last synced). Read where the catalogue's want is, at most once a minute; writes only
 * then.
 */
export async function settleWhileOff(host: Host, source: StashBoxName, lastSync: string | null): Promise<void> {
  try {
    const raw = await host.kv.get(statusKeyOf(source));
    if (raw && (JSON.parse(raw) as { health?: unknown }).health === "loading") await publishStatus(host, source, "ok", lastSync);
  } catch {
    // The next run writes it again.
  }
}
