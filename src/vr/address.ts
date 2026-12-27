// The address a VR player reaches the plugin by, and the links made of it. A player opens a link exactly as
// it is given, so each is whole.

import type { Host } from "../host.ts";
import { hostOf, isPrivateIp, originHeader } from "../playback/away.ts";
import { PLUGIN_ID } from "../plugin-id.ts";

/** Where the VR players' adapter is mounted (`frontendAdapters[].pathPrefix`): DeoVR looks for exactly this. */
const MOUNT = "/deovr";

/** Tailscale's addresses, which Ether counts as home (`LocalClientNet`, internal/frontend/kit/clientnet/clientnet.go, v0.4.2-beta.10): 100.64.0.0/10. */
const isTailscaleIp = (host: string): boolean => /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host);

/**
 * Whether a request was made to a public IP address. Nobody signs in here (ADR-0011), and an Ether that cannot see
 * where a request comes from takes everyone for someone at home; most scanners come by the bare address. It is no
 * wall: a caller can write any address there.
 */
export function madeToPublicIp(headers: Record<string, string | string[]> | undefined): boolean {
  const host = hostOf(originHeader(headers) ?? "");
  return host !== null && isPrivateIp(host) === false && !isTailscaleIp(host);
}

/** The links a player is given for a Scene. */
export interface VrLinks {
  scene(id: string): string;
  /** Its file, or one version of it by its source id. It holds for good: nothing in it lapses. */
  play(id: string, version?: string): string;
  /** Its picture through Ether; "" where a player would not show it: DeoVR shows none over http from another machine. */
  picture(id: string): string;
}

/**
 * Links from the address the player used, else from the one the Owner published for the adapter, which Ether's console has no field for
 * where there is no sign-in (`canPublishAddresses`, web/src/pages/apps/Apps.tsx, v0.4.2-beta.10); null when Ether knows neither.
 * The published one is told only by a ticket Ether makes for a Scene the Viewer may see (`streamURL`), so one is named.
 */
export async function linksFor(host: Host, headers: Record<string, string | string[]> | undefined, listed: string): Promise<VrLinks | null> {
  const used = originHeader(headers);
  if (used) return linksFrom(used.replace(/\/+$/, "") + MOUNT);
  const { url } = await host.frontend.streamURL(`pk:${PLUGIN_ID}:scene:${listed}`, { absolute: true });
  const end = url.indexOf(`${MOUNT}/.ether-media/`);
  return end > 0 ? linksFrom(url.slice(0, end) + MOUNT) : null;
}

function linksFrom(base: string): VrLinks {
  const of = (id: string) => `${base}/scene/${encodeURIComponent(id)}`;
  const shown = base.startsWith("https://") || ["localhost", "127.0.0.1", "::1"].includes(hostOf(base) ?? "");
  return { scene: of, play: (id, version) => `${of(id)}/play${version ? `/${version}` : ""}`, picture: (id) => (shown ? `${of(id)}/picture` : "") };
}
