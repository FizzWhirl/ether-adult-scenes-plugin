// JAVStash's own covers, fetched as an app asks for them (docs/javstash/spec.md, "Pictures"): the request for a picture
// asks JAVStash for it, waits, keeps the copy and answers with it. Only Scenes without a shop's picture come here (`cover.ts`).
//
// - **Ether answers an app's requests on at most three instances,** and gives each 30 s, its wait for one included: image calls that waited too
//   long once made it disable the plugin (`stash/images.ts`). So one waits `PICTURE_MS` at most, one that itself waited long asks nothing, and
//   after a picture that did not come in time nobody asks for `RESTS_MS`.
// - **Two requests for one picture are one of JAVStash:** the second finds the first (`minute.ts`) and waits for its copy.
// - **One that did not come is an error, never a picture:** StashFlow keeps any picture it is given for a week by its address
//   (`stash_image.dart`, 1.48.0), and an error it asks again when it next draws the card.

import { heldSceneItem } from "../catalogue/held-item.ts";
import { upsertScenes } from "../catalogue/scene-writes.ts";
import { keyWhileAsked } from "../catalogue/source-asked.ts";
import { notTaken } from "../catalogue/write-scenes.ts";
import type { Host, KindItemInput } from "../host.ts";
import { notFound, type Response } from "../http.ts";
import { boundedBy } from "../lookups/answer-time.ts";
import { LEAST_FETCH_MS, pause } from "../lookups/wait.ts";
import { blobRef, blobReply, LIBRARY_KEY, notNow } from "../stash/images.ts";
import { StashDBError } from "../stashdb/client.ts";
import { type FetchedCover, coverOf, isCached, keptCover, saidOf, withCover } from "./cover.ts";
import { javStashPictures } from "./key.ts";
import { AlreadyAsked } from "./minute.ts";

/** Until when no app's request asks for a picture, as one did not come in time (ms). */
const RESTS_KEY = "javstash/covers/rests";
const RESTS_MS = 60_000;
/** How long an app's request waits for its picture. */
const PICTURE_MS = 8_000;
/** What Ether gives a request, from when it took it (`X-Ether-Deadline`). */
const CALL_MS = 30_000;
/** One that waited this long for an instance asks for nothing: those behind it have waited as long. */
const QUEUED_MS = 15_000;
const LOOK_EVERY_MS = 250;

/** When a request for a picture must be answered; now, when it waited too long already. `deadline`: its `X-Ether-Deadline`. */
export function pictureBy(deadline: string | undefined, now = Date.now()): number {
  const taken = Math.min(now, (Date.parse(deadline ?? "") || now + CALL_MS) - CALL_MS);
  return now - taken > QUEUED_MS ? now : now + PICTURE_MS;
}

/** Writes what was fetched on the Scenes' items, each read again just before. Answers those Ether did not take. */
export async function keepCovers(host: Host, fetched: FetchedCover[]): Promise<string[]> {
  const items: KindItemInput[] = [];
  for (const one of fetched) {
    const held = await heldSceneItem(host, one.id);
    // Another picture by now, or the Scene has left.
    if (!held || saidOf(held)?.id !== one.cover) continue;
    const { unavailable: _, ...item } = held as KindItemInput & { unavailable?: unknown };
    items.push(withCover(item, one));
  }
  if (items.length === 0) return [];
  try {
    await upsertScenes(host, items);
    return [];
  } catch {
    const refused: string[] = [];
    for (const item of items) if ((await notTaken(host, item)) !== null) refused.push(item.id);
    return refused;
  }
}

/** What came of a picture: where its copy is, with its size when this request fetched it; null when JAVStash has none there that can be shown. */
type Came = { ref: string; bytes?: number } | null;

/** Asks for these pictures together and puts each in Ether's cache; what came of each, without those that do not come by `until`. `copyOf`: where the copy is that another request fetches, once that one has kept it. */
export async function fetchPictures(host: Host, pictures: string[], until: number, copyOf: (picture: string) => Promise<string | null | undefined>, forList = false): Promise<Map<string, Came>> {
  const came = new Map<string, Came>();
  const wanted = [...new Set(pictures)];
  if (wanted.length === 0 || until - Date.now() < LEAST_FETCH_MS || (Number(await host.kv.get(RESTS_KEY)) || 0) > Date.now()) return came;
  const key = await keyWhileAsked(host, "javstash");
  if (key === null) return came;
  const answers = await javStashPictures(boundedBy(host, until), key, { waitedOn: true })(wanted, forList);
  for (const [i, answer] of answers.entries()) {
    const picture = wanted[i]!;
    if (answer instanceof AlreadyAsked) {
      const ref = await copyOfAnother(host, () => copyOf(picture), Math.min(until, answer.at + PICTURE_MS));
      if (ref) came.set(picture, { ref });
    } else if (answer instanceof StashDBError) {
      // No answer at all: a refusal has a status, and rests what it has to by itself (`client.ts`).
      if (answer.failure === "unreachable" && answer.status === undefined) await host.kv.put(RESTS_KEY, String(Date.now() + RESTS_MS));
    } else came.set(picture, answer && { ref: await keepPicture(host, picture, answer.bodyBase64), bytes: answer.bytes });
  }
  return came;
}

/** Asks for the covers of these Scenes together, and keeps them; where each copy is, by Scene. Without those that do not come by `until`. */
export async function fetchCovers(host: Host, items: Pick<KindItemInput, "id" | "hints">[], until: number): Promise<Map<string, string>> {
  const copies = new Map<string, string>();
  const wanted = items.flatMap((item) => coverOf(item) ? [{ id: item.id, cover: coverOf(item)!.id }] : []);
  const came = await fetchPictures(host, wanted.map((w) => w.cover), until, async (cover) => {
    const held = await heldSceneItem(host, wanted.find((w) => w.cover === cover)!.id);
    return held && keptCover(held);
  });
  const fetched: FetchedCover[] = [];
  for (const one of wanted) {
    const copy = came.get(one.cover);
    if (copy) copies.set(one.id, copy.ref);
    if (copy === null) fetched.push(one);
    else if (copy?.bytes !== undefined) fetched.push({ ...one, ref: copy.ref, bytes: copy.bytes });
  }
  // The copy is there to answer with, though Ether writes nothing now.
  await keepCovers(host, fetched).catch(() => undefined);
  return copies;
}

/** Puts a picture of JAVStash's in Ether's cache; where it is there. */
export async function keepPicture(host: Host, cover: string, bodyBase64: string): Promise<string> {
  const ref = blobRef(await host.cache!.put(LIBRARY_KEY, `javstash-${cover}`, { bodyBase64 }));
  if (!ref) throw new Error("Ether's cache took no picture");
  return ref;
}

/** The copy another request is fetching, once it is kept. */
async function copyOfAnother(host: Host, copyOf: () => Promise<string | null | undefined>, until: number): Promise<string | null> {
  for (;;) {
    const ref = await copyOf();
    if (ref && isCached(host, ref)) return ref;
    if (Date.now() >= until) return null;
    await pause.idle(LOOK_EVERY_MS);
  }
}

/** The answer to an app that asks for the picture of this Scene, which Ether has just listed for its Viewer. */
export async function coverReply(host: Host, item: Pick<KindItemInput, "id" | "hints" | "art">, until: number): Promise<Response> {
  if (!coverOf(item)) return notFound("picture");
  const kept = keptCover(item);
  const ref = kept && isCached(host, kept) ? kept : (await fetchCovers(host, [item], until).catch(() => null))?.get(item.id);
  return ref ? blobReply([ref, "image/jpeg"]) : notNow();
}
