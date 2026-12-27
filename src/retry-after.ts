// A source that refuses for a while may say for how long (`Retry-After`, RFC 9110: seconds, or a date).
// It is waited out, within bounds: a value of days would stop the plugin on one bad answer.

/** The longest a source's word is taken for. */
export const LONGEST_RETRY_AFTER_MS = 60 * 60_000;
/** The least: "0" is no reason to ask again at once. */
const LEAST_RETRY_AFTER_MS = 3_000;

/** How long an answer says to wait (ms), within bounds; null when it does not say. */
export function retryAfterMs(headers: Record<string, string> | undefined, now: number): number | null {
  const said = Object.entries(headers ?? {}).find(([name]) => name.toLowerCase() === "retry-after")?.[1]?.trim();
  if (!said) return null;
  const ms = /^\d+$/.test(said) ? Number(said) * 1_000 : Date.parse(said) - now;
  return Number.isNaN(ms) ? null : Math.min(LONGEST_RETRY_AFTER_MS, Math.max(LEAST_RETRY_AFTER_MS, ms));
}
