// The parts of an absolute URL, read by hand: Ether's hosted guest is QuickJS with `ether` and `console` added and
// nothing else, so `URL` is not there (`ReferenceError`), though Node, which runs the tests, has it.
// `sources/bytes.ts` does the same for `TextDecoder` and `atob`.

/** The parts of an absolute URL the plugin validates. */
interface HttpParts {
  protocol: string;
  hostname: string;
}

/**
 * Split an absolute http(s) URL, or null when it is not one.
 *
 * Used only to validate an operator-supplied base URL and a scraped link: `protocol` must be
 * http(s) and `hostname` must be non-empty. Anything more elaborate belongs behind a real URL
 * parser, and implementing one by hand is how a validator accepts something a fetch cannot.
 */
export function httpParts(value: string): HttpParts | null {
  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]*)/.exec(value.trim());
  if (match === null) return null;
  const protocol = `${(match[1] ?? "").toLowerCase()}:`;
  // Strip userinfo, then a port; `hostname` in the DOM is the host without the port.
  const authority = (match[2] ?? "").replace(/^.*@/, "");
  const colon = authority.lastIndexOf(":");
  const hostname = colon >= 0 && !authority.includes("]") ? authority.slice(0, colon) : authority;
  return { protocol, hostname: hostname.toLowerCase() };
}
