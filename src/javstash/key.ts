// The JAVStash API key: a secret settings field that JAVStash's card on Ether's Integrations page holds (as
// StashDB's card holds its key; `catalogue/integration.ts` explains the card), and its check, for the
// card's Test connection, set-up's Check the keys and the Test button.

import { hearsAges } from "../catalogue/leave-by-age.ts";
import { readSettings } from "../catalogue/settings.ts";
import type { Host } from "../host.ts";
import { plainCaught } from "../plain-failure.ts";
import { readSecret } from "../secret.ts";
import { noteKeyAnswer } from "../status/setup.ts";
import { type SistersAsked, StashDBError, type StashDB } from "../stashdb/client.ts";
import { noteJavStashAnswered } from "./at-rest.ts";
import { createJavStash, type JavStash } from "./client.ts";
import { isRejected, JAVSTASH_KEY_REJECTED } from "./rejected-key.ts";
import { withJavStashIds, withPluginIds } from "./source.ts";

/** The secret's name is the settings field's key (Ether derives it), and is declared. */
export const JAVSTASH_KEY_SECRET = "javstashApiKey";
const JAVSTASH_INTEGRATION_KEY = "javstash";

/** Whether JAVStash's card is on. Ether always sends the setting; a host without it (a test's) is on. */
export async function javStashOn(host: Host): Promise<boolean> {
  return (await readSettings(host))[`integration.${JAVSTASH_INTEGRATION_KEY}.enabled`] !== false;
}
/** The card's Test connection (`ContentIntegration.testRoute`: one segment after `setup/`). */
export const JAVSTASH_TEST_ROUTE = `/ether/v1/setup/${JAVSTASH_INTEGRATION_KEY}`;

/** The saved key, or null when none is saved. Throws when Ether cannot tell. */
export const readJavStashKey = (host: Host): Promise<string | null> => readSecret(host, JAVSTASH_KEY_SECRET);

/** Whether JAVStash rejects the saved key: its last answer to it. */
export async function javStashKeyRejected(host: Host): Promise<boolean> {
  const key = await readJavStashKey(host);
  return key !== null && isRejected(host.kv, key);
}

/** A client with the saved key and the plugin's ids, for Background work: paced with the rest of the pool through the install's storage. */
export const javStashFor = (host: Host, apiKey: string): StashDB => withJavStashIds(clientFor(host, apiKey));
/** The same for somebody who waits on it. `sisters`: shared by the clients of one page (`StashDBOptions.sisters`). */
export const javStashNow = (host: Host, apiKey: string, sisters?: SistersAsked): StashDB => withJavStashIds(clientFor(host, apiKey, { waitedOn: true, ...(sisters ? { sisters } : {}) }));
/** The same for the Scene index's task, a request a call. */
export const javStashForRows = (host: Host, apiKey: string): StashDB => withJavStashIds(clientFor(host, apiKey, { rowsAlone: true }));
/** The same for its sync (`catalogue/stash-box.ts`): a request a page, and one more waits for its turn. */
export const javStashForSync = (host: Host, apiKey: string): StashDB => withJavStashIds(clientFor(host, apiKey, { rowsAlone: true, waits: true }));
/** The same client's pictures. */
export const javStashPictures = (host: Host, apiKey: string, options: { waitedOn?: true } = {}): JavStash["pictures"] => clientFor(host, apiKey, options).pictures;

/** Every client of JAVStash's is made here. Whoever asks, JAVStash's answer about the key is noted, by the client itself (`rejected-key.ts`) and in set-up's record. */
const clientFor = (host: Host, apiKey: string, options: { waitedOn?: true; rowsAlone?: true; waits?: true; sisters?: SistersAsked } = {}): JavStash =>
  createJavStash({ http: host.http, kv: host.kv, apiKey, keyHeard: (accepted) => noteKeyAnswer(host, accepted, Date.now(), "javstash"), agesHeard: (scenes) => hearsAges(host)(withPluginIds(scenes)), ...options });

/** JAVStash asked whether it accepts the saved key, in a sentence; null when none is saved. */
export async function checkJavStashKey(host: Host): Promise<{ answer: "accepted" | "rejected" | "not checked"; text: string } | null> {
  const key = await readJavStashKey(host);
  if (!key) return null;
  try {
    await javStashNow(host, key).check();
    await noteJavStashAnswered(host.kv);
    return { answer: "accepted", text: "JAVStash accepted the key." };
  } catch (caught) {
    if (caught instanceof StashDBError && caught.failure === "key_rejected") return { answer: "rejected", text: `${JAVSTASH_KEY_REJECTED}.` };
    return { answer: "not checked", text: `${plainCaught(host, "JAVStash's Test connection", caught).words}, so its key was not checked. Try again in a few minutes.` };
  }
}

/** JAVStash's card's Test connection. */
export async function javStashCardTest(host: Host): Promise<{ ok: boolean; message: string }> {
  const checked = await checkJavStashKey(host);
  return checked ? { ok: checked.answer === "accepted", message: checked.text } : { ok: false, message: "No JAVStash API key is saved." };
}
