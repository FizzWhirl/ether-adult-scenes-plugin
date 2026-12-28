// A debrid service that cannot say what it has cached (issue 345). Ether's `debrid_check` answers a
// torrent such a service may well hold as one a service said no to: it drops the `definitive` that
// tells the two apart (`internal/plugins/adapters/kindresolver.go:2728` at v0.4.2; asked for in
// braedonsaunders/ether#2120, whose `unknown: true` would replace the question here). For a Pack the
// difference matters: only adding it to the account tells what is in it, which a service that can
// say never needs.
//
// So the question is put another way, with nothing added: `release_files` of a torrent nobody has,
// in a background call. Where every service can say, Ether knows that it is not cached and answers
// without files. A service that cannot say it could only ask by adding the torrent, which a
// background call never does (`errBackgroundUndecided`, `internal/debrid/service.go:2638`, `:2773`):
// the call fails.

import type { Host } from "../host.ts";
import { readJSON } from "../storage.ts";
import { keptKeyOf, type Candidate } from "./search.ts";

const SAYS_KEY = "debrid/says";
/** The question is asked again after this long, as the Owner may change the service. */
export const ASK_EVERY_MS = 6 * 60 * 60 * 1000;
/** After a failure, asked again after this long: a service that is down fails it too, and is believed again at its first answer. */
export const ASK_AGAIN_MS = 30 * 60 * 1000;
/** This many failures running, and a service cannot say. */
const FAILURES = 2;
/** The info hash of no torrent: made up. */
const NOBODYS = "6497d0e2e9bc84dfd423624a263b5b5cba8adc28";

/** When it was last asked, and how many times running it has failed. */
interface Says {
  at: number;
  failed: number;
}

const readSays = (host: Host) => readJSON<Says>(host.kv, SAYS_KEY, (r) => typeof r.at === "number" && typeof r.failed === "number");

/**
 * Ask whether every debrid service can say what it has cached, when that is due. Only from a call
 * Ether always runs in the background, as it does the schedule's (`runScheduledCall`,
 * `internal/plugins/events.go:480`): in a foreground call the torrent would be added to the account.
 */
export async function askWhetherDebridSays(host: Host, now = Date.now()): Promise<void> {
  if (!host.sources) return;
  const last = await readSays(host);
  const failed = last?.failed ?? 0;
  if (last && now - last.at < (failed > 0 ? ASK_AGAIN_MS : ASK_EVERY_MS)) return;
  const write = (says: Says) => host.kv.put(SAYS_KEY, JSON.stringify(says));
  // Noted before the question: a service that hangs may use up the schedule's call (30 s), which would
  // otherwise ask it again each time and start no Background work.
  await write({ at: now, failed });
  let answered = true;
  try {
    await host.sources.resolve({ kind: "release_files", infoHash: NOBODYS });
  } catch {
    answered = false;
  }
  await write({ at: now, failed: answered ? 0 : Math.min(failed + 1, FAILURES) });
}

/** Whether a debrid service cannot say what it has cached. False until that is known. */
export const debridCannotSay = async (host: Host): Promise<boolean> => ((await readSays(host))?.failed ?? 0) >= FAILURES;

// ---- Packs found not cached ---------------------------------------------------------------------

const NOT_THERE_KEY = "packs/not-there";
/** A Pack added to be read and found not cached is not added again for this long. */
export const NOT_THERE_MS = 7 * 24 * 60 * 60 * 1000;
/** At most this many are remembered, the latest. */
const MAX_NOT_THERE = 1000;

/** The Packs found not cached lately, each with when, by `keptKey`. */
export async function packsNotThere(host: Host, now: number): Promise<Map<string, number>> {
  const kept = (await readJSON<Record<string, number>>(host.kv, NOT_THERE_KEY)) ?? {};
  return new Map(Object.entries(kept).filter(([, at]) => now - at < NOT_THERE_MS));
}

/** Remember that a Pack was added to be read and was not there. */
export async function notePackNotThere(host: Host, pack: Candidate, now: number): Promise<void> {
  const kept = await packsNotThere(host, now);
  kept.set(keptKeyOf(pack), now);
  const latest = [...kept].sort(([, a], [, b]) => b - a).slice(0, MAX_NOT_THERE);
  try {
    await host.kv.put(NOT_THERE_KEY, JSON.stringify(Object.fromEntries(latest)));
  } catch {
    // Storage full: it is added once more at a later Play.
  }
}
