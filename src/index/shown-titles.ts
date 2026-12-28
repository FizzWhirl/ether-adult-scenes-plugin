// The title and Tags a JAVStash Scene is shown with are those of another source's record of its title, where that one has them in
// English (docs/javstash/spec.md, "The language"). The index says whose: the title settled as one (`titles.ts`) marks JAVStash's row and the row whose title is
// shown (`TWIN_ENGLISH`, `GIVES_ENGLISH`), so a list by title puts the first where the second's title stands (`order.ts`), with no key of its own to keep in step.
//
// The index keeps a title as the key it is sorted by, so the words themselves are the other record's to give (`javstash/english.ts`): `mark`
// names that record as it is, and is another once anything of it changes.

import type { Place } from "./carried.ts";
import { has } from "./rows.ts";
import type { EnglishRecords } from "./scene-index.ts";
import type { IndexState } from "./state.ts";
import { anyOf, GIVES_ENGLISH, TWIN_CODED } from "./terms.ts";
import { titlesAt, type Changed, type OfTitle } from "./titles.ts";
import { isEnglish } from "./twins.ts";

const isJavStashs = ({ rank }: OfTitle): boolean => rank === 0;
const givesTitle = (state: IndexState, title: OfTitle[]): OfTitle | undefined => title.find(({ at: [i, row] }) => has(state.withMark(i, GIVES_ENGLISH), row));

/** Of the titles these rows are of, each JAVStash row shown by another's title, and that other. */
export function shownBy(state: IndexState, rows: Iterable<Place>): [own: Place, by: Place][] {
  return titlesAt(state, rows, []).flatMap((title) => {
    const by = givesTitle(state, title);
    return by ? title.filter(isJavStashs).map((own): [Place, Place] => [own.at, by.at]) : [];
  });
}

/**
 * Of these ids, and of the Scenes a change brings (`asPut`), JAVStash's that another record of their title gives an English title or Tags: StashDB's first, then ThePornDB's, each by itself.
 * None of a title left out for a Performer's age.
 */
export function englishRecords(state: IndexState, ids: string[], asPut?: Changed): Map<string, EnglishRecords> {
  const rows: Place[] = [];
  state.find(ids, (_, i, row) => void (has(state.withMark(i, TWIN_CODED), row) && rows.push([i, row])));
  const out = new Map<string, EnglishRecords>();
  for (const title of titlesAt(state, rows, [], asPut)) {
    const own = title.filter(isJavStashs);
    if (own.length === 0 || title.some((one) => !one.lists)) continue;
    const others = title.filter((one) => !isJavStashs(one) && one.asPut === undefined);
    const [forTitle, forTags] = [others.find(({ at: [i, row] }) => isEnglish(state.parts[i]!.titleOf(row))), others.find((one) => has(state.term(one.at[0], anyOf("tags")), one.at[1]))];
    if (!forTitle && !forTags) continue;
    const idOf = ({ at: [i, row] }: OfTitle): string => state.parts[i]!.id(row);
    const named = (one: OfTitle | undefined): string => (one ? `${idOf(one)}:${state.parts[one.at[0]]!.sign(one.at[1]).toString(36)}` : "");
    const records: EnglishRecords = {
      mark: `${named(forTitle)}|${forTags === forTitle ? "" : named(forTags)}`,
      ...(forTitle ? { title: { id: idOf(forTitle), key: state.parts[forTitle.at[0]]!.titleOf(forTitle.at[1]) } } : {}),
      ...(forTags ? { tags: { id: idOf(forTags), count: state.parts[forTags.at[0]]!.numbers("tagCount")(forTags.at[1]) } } : {}),
    };
    for (const one of own) out.set(one.asPut ?? idOf(one), records);
  }
  return out;
}
