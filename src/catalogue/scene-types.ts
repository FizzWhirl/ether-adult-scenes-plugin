// Of what types a Scene is, as its Tags say it (`type-tags.ts`).

import type { KindItemInput } from "../host.ts";
import { ownTags } from "../javstash/names.ts";
import { isJav } from "../matching/facts.ts";
import { MAX_LIST_VALUES, SCENE_TYPE_FIELD } from "./item.ts";
import { JAV_TAG, MOVIE_TAG, SOURCES_JAV_TAG, VR_TAG, withoutTypeTags } from "./type-tags.ts";
import { hasVrTag } from "./vr.ts";

type Typed = Pick<KindItemInput, "id" | "fields" | "hints">;

/** The Tags of a Scene's types. The Scene index has the same rule for its rows: `atomsOf`, `index/match.ts`. */
export function typeTagsOf(item: Typed): string[] {
  const type = item.fields?.[SCENE_TYPE_FIELD];
  return [
    ...(isJav(item.id, type) || ownTags(item).includes(SOURCES_JAV_TAG) ? [JAV_TAG] : []),
    ...(type === "Movie" ? [MOVIE_TAG] : []),
    ...(hasVrTag(item) ? [VR_TAG] : []),
  ];
}

/** An item without them, as a search's words and the number of its Tags go by it. */
export function withoutTypes<I extends KindItemInput>(item: I): I {
  const tags = item.fields?.tags;
  return Array.isArray(tags) ? { ...item, fields: { ...item.fields, tags: withoutTypeTags(tags.map(String)) } } : item;
}

/** An item as Ether is given it: with them, before its other Tags. */
export function withTypeTags<I extends KindItemInput>(item: I): I {
  const { tags } = item.fields ?? {};
  const shown = Array.isArray(tags) ? withoutTypeTags(tags.map(String)) : [];
  const types = typeTagsOf(item);
  if (types.length === 0 && shown.length === (Array.isArray(tags) ? tags.length : 0)) return item;
  return { ...item, fields: { ...item.fields, tags: [...types, ...shown].slice(0, MAX_LIST_VALUES) } };
}
