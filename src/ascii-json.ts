import { textOf } from "./index/bytes.ts";
import { toBytes } from "./sources/bytes.ts";

/** JSON in ASCII alone (`\uXXXX` escapes), so a byte is a letter, and a blob of it can be read by ranges. */
export const asciiJson = (value: unknown) => JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** What `cache.open` or `cache.read` gave of a blob of text. Ether opens one as its text (`cache.open`, `internal/plugins/hosted.go`, v0.4.2-beta.10); a range of one, and a test's, is bytes. */
export function blobText(given: unknown): string {
  const { body } = given as { body?: unknown };
  return typeof body === "string" && body !== "" ? body : textOf(toBytes(given));
}
