// A saved filter's criteria as a request has them. StashFlow keeps them as Stash's own web app does (its
// `saved_filter_config.dart`, v1.48.0): a switch and what is missing as `{value, modifier}`, a list as `{items, excluded, depth}` under
// `value`, two numbers or dates as `{value, value2}` under it. It turns them round itself before it asks for the Scenes.

const SWITCHES = new Set(["organized", "interactive", "has_markers", "performer_favorite"]);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What `sceneQuery` reads, of a saved filter's `object_filter`; one already as a request has it stays so. */
export const savedCriteria = (saved: unknown): Record<string, unknown> =>
  Object.fromEntries(Object.entries(isObject(saved) ? saved : {}).map(([key, criterion]) => [key, asAsked(key, criterion)]));

function asAsked(key: string, criterion: unknown): unknown {
  if (!isObject(criterion)) return criterion;
  const { value, modifier } = criterion;
  if (SWITCHES.has(key)) return value === "true" ? true : value === "false" ? false : value;
  if (key === "is_missing") return value;
  if (!isObject(value)) return criterion;
  if ("items" in value || "excluded" in value) return { modifier, value: value.items ?? [], excludes: value.excluded ?? [], depth: value.depth };
  if ("stashID" in value) return { modifier, endpoint: value.endpoint, stash_id: value.stashID };
  return { ...value, modifier };
}
