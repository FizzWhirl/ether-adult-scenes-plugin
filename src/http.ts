// Response helpers, in the shapes Ether's adapter and plugin contracts ask.
//
// The adapter contract is {status, headers?, body: string}: Ether has already
// parsed the HTTP request and will write the response itself. A frontend adapter
// never sees a socket, so "headers" here means response headers.

export type Response = {
  status: number;
  headers?: Record<string, string>;
  body: string;
  /**
   * Host-served bytes, for a response that must be a file rather than text.
   *
   * Added in Ether v0.3.13 (`fix(plugins): serve adapter redirects and cached bytes`). The
   * host rechecks the plugin capability, the viewer and the library, then streams the blob —
   * honouring `Range` — so bytes never enter the guest and the 4 MiB result cap does not apply.
   *
   * `libraryKey` must be **this plugin's own** library key (`core.PluginLibraryKey`), and
   * `memberIndex` selects one entry of a cached archive rather than the whole blob.
   *
   * **A blob response carries no body at all.** Ether checks `len(resp.Body) != 0` and answers
   * `502 invalid blob response` when there is one — and the empty string is two bytes of JSON, so
   * `body: ""` failed every single time. `body` stays required here because a hundred test
   * doubles and callers depend on it, so the omission is made once on the way out: see
   * `withoutBodyWhenBlob` in `plugin.ts`, which every response passes through.
   */
  blob?: { libraryKey: string; ref: string; memberIndex?: number };
  /**
   * Host-served media (ether lab after v0.3.20): Ether opens one of this plugin's playable items
   * for the authenticated viewer and serves its bytes at the adapter URL, through the same path
   * as a stream ticket. Every Range request re-authenticates with the app's own credentials, so
   * nothing expires mid-Scene. Like `blob`, it carries no body.
   */
  media?: { itemRef: string; partIndex?: number; source?: string };
  /**
   * A stored item's artwork, served by Ether (v0.3.21): it fetches the item's own `art` URL of
   * this role through its guarded, cached image fetcher, so a plugin cannot proxy any other
   * address (`ServeFrontendArt`, `internal/app/frontend_adapter.go`, v0.4.1). No body, as `media`.
   */
  art?: { itemRef: string; role?: string };
};

const JSON_HEADERS = { "Content-Type": "application/json" };

export function json(
  status: number,
  value: unknown,
  headers: Record<string, string> = {},
): Response {
  return { status, headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(value) };
}

/** A plain text answer, for what an app asks outside GraphQL. */
export const text = (status: number, body: string): Response => ({ status, headers: { "Content-Type": "text/plain" }, body });

export const notFound = (what: string): Response => text(404, `${what} not found`);

/**
 * Ether's plugin error shape: `{"error": {"code", "message"}}`.
 *
 * `/ether/…` is Ether's own plugin API, and a plugin that answers an error there in another shape is
 * rejected at install ("error response must use shape {\"error\":{...}}"). Both fields must be non-empty.
 */
export function pluginError(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message } });
}
