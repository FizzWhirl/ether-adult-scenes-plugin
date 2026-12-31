// What a request through a frontend adapter says in its headers, as Ether relays them (`outboundHeaders`, internal/plugins/frontendadapter/headers.go).

/** A header's first value, by its name in lower case; "" when it is not there. */
export function headerOf(headers: Record<string, string | string[]> | undefined, name: string): string {
  const found = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
  return ((Array.isArray(found) ? found[0] : found) ?? "").trim();
}

/** Whether a `Range`, or none, asks for a file from its start: a press, or a player gone back there. */
export const isFromStart = (range: string | undefined): boolean => !range || /^bytes=0+-/.test(range);
