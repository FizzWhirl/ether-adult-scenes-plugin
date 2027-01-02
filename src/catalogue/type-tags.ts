// The Tags that say of what type a Scene is, which are the plugin's and no source's: JAV, a movie, VR; an ordinary Scene has none of them. So
// whatever shows or asks for Tags tells the types apart: StashFlow's filters, Kodi by a filter saved there, Vela's Tags, and in Ether the library's Rules and
// a library made of a Collection (docs/user-guide.md, "Scenes by type").
//
// - **An item of Ether's has them among its Tags**, first, put there by the one write there is (`scene-writes.ts`); those Ether held before are written again
//   once (`type-tags-task.ts`). Only Ether reads them there: what the plugin reads of an item's Tags are its source's (`ownTags`, `javstash/names.ts`).
// - **The Scene index has none:** what it has of a Scene already says its type (`atomsOf`, `index/match.ts`), by the same rule (`typeTagsOf`).
//
// The names are kept in the Owner's Rules and a Viewer's saved filters, so they stay what they are. None is "JAV" alone: StashDB has a Tag of that name.

export const JAV_TAG = "Type: JAV";
export const MOVIE_TAG = "Type: Movie";
export const VR_TAG = "Type: VR";
const TYPE_TAGS: readonly string[] = [JAV_TAG, MOVIE_TAG, VR_TAG];

/** The Tag of StashDB and ThePornDB for a JAV title, on those ThePornDB does not type as one. */
export const SOURCES_JAV_TAG = "JAV";

export const withoutTypeTags = (tags: readonly string[]): string[] => tags.filter((name) => !TYPE_TAGS.includes(name));
