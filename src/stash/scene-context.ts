// What a Scene query needs to know of a name's other ids and names: a Performer's or Studio's twins
// on the other source, and a Tag's other spellings. The same for a list and for the counts beside names.

import type { Host, KvService } from "../host.ts";
import { performerTwins } from "../theporndb/performer-pair-store.ts";
import { studioTwins } from "../theporndb/stashdb-lists.ts";
import type { SceneContext } from "./scenes.ts";
import { otherNamesOf } from "./tag-ids.ts";

export const twinContext = (host: Host, kv: Pick<KvService, "get"> = host.kv): Required<Pick<SceneContext, "performerTwins" | "studioTwins" | "otherTagNames">> => ({
  performerTwins: (ids) => performerTwins(kv, ids),
  studioTwins: (ids) => studioTwins(kv, ids),
  otherTagNames: (tag) => otherNamesOf(host, tag),
});
