// The answer to an app that asks for a Local Scene's picture, whichever app it is.

import { notFound, type Response } from "../http.ts";
import type { Host } from "../host.ts";
import { PLUGIN_ID } from "../plugin-id.ts";
import { blobReply } from "../stash/images.ts";
import { findScene } from "../stash/scene-browse.ts";
import { localFrame } from "./frames.ts";
import { localPicture, localResolution, placeholderPicture } from "./pictures.ts";

const CARD_MAX_AGE = 600;

/**
 * A Local Scene's picture (`local/pictures.ts`): an image beside its video, which Ether serves
 * from the folder (`media` naming the picture's source), else a frame from its video the scan took
 * (`local/frames.ts`), else its placeholder card, both from the cache. The card is kept by the app
 * for ten minutes only: the scan may take a frame for the same link.
 *
 * Ether opens a `media` reply's Scene as the Viewer, a 404 when they may not see it. A blob it
 * checks only against the library (`OpenFrontendBlob`, internal/app/frontend_adapter.go, v0.4.1),
 * so the frame and the card are served only once Ether has listed the Scene for this Viewer.
 */
export async function localPictureReply(host: Host, id: string): Promise<Response> {
  const picture = await localPicture(host, id);
  if (picture) return { status: 200, body: "", media: { itemRef: `pk:${PLUGIN_ID}:scene:${id}`, source: picture.id } };
  const item = await findScene(host, id).catch(() => null);
  if (!item) return notFound("scene");
  const frame = await localFrame(host, id);
  if (frame) return blobReply(frame);
  const card = await placeholderPicture(host, id, item.title, await localResolution(host, id));
  return card ? blobReply(card, CARD_MAX_AGE) : notFound("image");
}
