// The English title and Tags of a JAVStash Scene (docs/javstash/spec.md, "The language"): the words of the records that the Scene index says are of
// its title (`index/shown-titles.ts`), StashDB's or ThePornDB's. The Scene's item keeps them in its hints beside JAVStash's own (`names.ts`), so
// neither an app nor Ether asks for them again.
//
// - **They are had** from the other Scene's item when Ether holds that one, and else from its source by id, with the page that shows the Scene
//   (`lookups/by-id.ts`) or by the task that goes through the items (`names-task.ts`).
// - **They are of those records as they were** (`English.mark`): the index names the records as they are now, so an item whose mark is another's is
//   behind. It shows what it has until the new words are there.
// - **With JAVStash's own chosen** nothing is looked for, and what an item has stays.

import { itemTitle, MAX_HINT_BYTES, plainFields, utf8Length, withoutControls } from "../catalogue/item.ts";
import { heldSceneItem } from "../catalogue/held-item.ts";
import { markedHeld } from "../catalogue/index-held.ts";
import { sourceOfId } from "../catalogue/scene-id.ts";
import type { Host, KindItemInput } from "../host.ts";
import { sceneIndex, type EnglishRecords } from "../index/scene-index.ts";
import { sortTitle } from "../index/sort-title.ts";
import { PageNotFoundYet } from "../stash/list-places.ts";
import type { StashScene } from "../stashdb/client.ts";
import { type English, englishIn, itemWordedIn, namesShown, ownTags } from "./names.ts";

const isJavStashs = (id: string): boolean => sourceOfId(id) === "javstash";

/** The records of these Scenes that have any; null when nothing is to be looked for: no Scene is JAVStash's, its own words are chosen, or the index does not tell. `from`: those of them that are about to be written, which the index may not have yet. */
export async function recordsFor(host: Host, ids: string[], from: ReadonlyMap<string, StashScene> = new Map()): Promise<Map<string, EnglishRecords> | null> {
  const ours = ids.filter(isJavStashs);
  if (ours.length === 0 || (await namesShown(host)) !== "latin") return null;
  try {
    return await (await sceneIndex(host).at()).english(ours.filter((id) => !from.has(id)), ours.flatMap((id) => from.get(id) ?? []));
  } catch (caught) {
    if (caught instanceof PageNotFoundYet) throw caught;
    return null;
  }
}

/** Of these items, those whose words are not of the records there are now, each with those: none when it is to show JAVStash's own again. */
export async function behind(host: Host, items: KindItemInput[], from?: ReadonlyMap<string, StashScene>): Promise<Map<string, EnglishRecords | undefined>> {
  const records = await recordsFor(host, items.map((i) => i.id), from);
  return new Map(records === null ? [] : items.filter((i) => isJavStashs(i.id) && englishIn(i)?.mark !== records.get(i.id)?.mark).map((i) => [i.id, records.get(i.id)]));
}

/** What a record says, by its Scene's id. */
type Words = ReadonlyMap<string, { title: string; tags: string[] }>;

/** The words of these records that Ether holds. The index may have heard of a change its item is yet to have: that one is not taken. */
export async function wordsHeld(host: Host, records: Iterable<EnglishRecords>): Promise<Words> {
  const asked = [...records];
  const out = new Map<string, { title: string; tags: string[] }>();
  for (const id of await markedHeld(host, [...new Set(asked.flatMap(idsOf))])) {
    const item = await heldSceneItem(host, id);
    if (!item) continue;
    const words = { title: item.title, tags: ownTags(item) };
    const isAsNow = ({ title, tags }: EnglishRecords) => (title?.id !== id || sortTitle(words.title) === title.key) && (tags?.id !== id || words.tags.length === tags.count);
    if (asked.every(isAsNow)) out.set(id, words);
  }
  return out;
}

/** The words of a Scene as its source gives it, as its item would have them. */
export function wordsOf(scene: StashScene): { title: string; tags: string[] } {
  const clean = withoutControls(scene);
  return { title: itemTitle(clean), tags: plainFields(clean).tags as string[] };
}

export const idsOf = ({ title, tags }: EnglishRecords): string[] => [...new Set([title, tags].flatMap((r) => (r ? [r.id] : [])))];

/** The English of a Scene by its records; null while the words of either are lacking. */
export function englishFrom(records: EnglishRecords, words: Words): English | null {
  const { mark, title, tags } = records;
  if (idsOf(records).some((id) => !words.has(id))) return null;
  return { mark, ...(title ? { title: words.get(title.id)!.title } : {}), ...(tags ? { tags: words.get(tags.id)!.tags } : {}) };
}

/** The item with this English in place of what it had, JAVStash's own in its fields. Of one whose hints have no room for it only the mark is kept, so that it is not looked for again. */
export function withEnglish<I extends KindItemInput>(given: I, english: English | undefined): I {
  const item = itemWordedIn(given, "javstash");
  const { stash, ...hints } = item.hints as { stash: Record<string, unknown> };
  const { english: _, ...others } = stash;
  const saying = (more: object): I => ({ ...item, hints: { ...hints, stash: { ...others, ...more } } });
  if (!english) return saying({});
  const whole = saying({ english: { ...english, own: { title: item.title, tags: ownTags(item) } } });
  return utf8Length(JSON.stringify(whole.hints)) <= MAX_HINT_BYTES ? whole : saying({ english: { mark: english.mark } });
}

/**
 * These items about to be written, each with the English of its records as far as it is at hand: fetched with the Scene (`from`), of its own item in Ether, as one built from
 * JAVStash's answer knows nothing, or of the other Scene's. One it is not at hand for keeps what Ether's item has.
 */
export async function withEnglishAtHand(host: Host, items: KindItemInput[], from: ReadonlyMap<string, StashScene>): Promise<KindItemInput[]> {
  const late = await behind(host, items, from);
  if (late.size === 0) return items;
  const held = await wordsHeld(host, [...late].flatMap(([id, records]) => (records && from.get(id)?.english?.mark !== records.mark ? [records] : [])));
  const out: KindItemInput[] = [];
  for (const item of items) {
    const records = late.get(item.id);
    if (!late.has(item.id)) out.push(item);
    else if (!records) out.push(withEnglish(item, undefined));
    else {
      const fetched = from.get(item.id)?.english;
      let english = fetched?.mark === records.mark ? fetched : englishFrom(records, held);
      if (!english && !englishIn(item)) english = englishOnly(await heldSceneItem(host, item.id));
      out.push(english ? withEnglish(item, english) : item);
    }
  }
  return out;
}

function englishOnly(item: KindItemInput | null): English | null {
  const { own: _, ...english } = (item && englishIn(item)) ?? {};
  return "mark" in english ? (english as English) : null;
}
