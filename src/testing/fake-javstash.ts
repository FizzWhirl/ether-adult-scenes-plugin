// JAVStash over the host's HTTP, for tests: a stash-box as `FakeStashDB` is one, holding its own bare UUIDs, that
// also answers whose key it is and refuses the test when a request breaks JAVStash's rules for applications.

import assert from "node:assert/strict";

import type { HostFetchRequest, HostFetchResponse } from "../host.ts";
import { JAVSTASH_URL } from "../javstash/client.ts";
import { base64Encode } from "../sources/bytes.ts";
import type { StashScene } from "../stashdb/client.ts";
import { FakeStashDB, stashdbFetch } from "./fake-stashdb.ts";

/** What a query asks of Performers. */
const PEOPLE = /\b(?:performers?|findPerformer\([^)]*\)) \{((?:[^{}]|\{[^{}]*\})*)\}/g;

export class FakeJavStash {
  static readonly KEY = "a JAVStash key";
  static readonly USER = "someone";
  readonly db = new FakeStashDB();
  /** Every request sent, but the one that asks whose key it is. */
  readonly asked: { query: string; variables: Record<string, unknown> }[] = [];
  /** Every picture asked for, by its address, and when. */
  readonly pictured: { url: string; at: number }[] = [];
  /** What a picture's address answers instead of a JPEG of its own. */
  picture: (url: string) => Partial<HostFetchResponse> = () => ({});
  /** It cannot be reached. */
  down = false;

  constructor(scenes: StashScene[] = []) {
    this.db.scenes = scenes;
  }

  owns(request: HostFetchRequest): boolean {
    return /(^|\.)javstash\.org$/.test(new URL(request.url).hostname);
  }

  /** The bytes of a picture: a JPEG that names its address. */
  static jpeg = (url: string): Uint8Array => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode(url)]);

  readonly fetch = async (request: HostFetchRequest): Promise<HostFetchResponse> => {
    if (request.method !== "POST") return this.sendPicture(request);
    assert.equal(request.url, JAVSTASH_URL, "nothing but its API is asked");
    assert.equal(request.headers?.ApiKey, FakeJavStash.KEY);
    const { query, variables } = JSON.parse(String(request.body)) as { query: string; variables: Record<string, unknown> };
    assert.doesNotMatch(query, /search(Scene|Performer)/, "JAVStash's own search");
    assert.doesNotMatch(JSON.stringify(variables), /javs-|tpdb-|local-/, "an id of the plugin's own spelling");
    assert.ok(Number((variables.input as { per_page?: number } | undefined)?.per_page ?? 0) <= 1000, "the most it gives at once");
    for (const [, asked] of query.matchAll(PEOPLE)) if (/\baliases\b/.test(asked!)) assert.match(asked!, /\burls \{ url \}/, "whose name is chosen of their aliases, their web addresses are asked too");
    if (this.down) throw new Error("connection refused");
    if (/\bme\b/.test(query)) return { status: 200, headers: {}, body: JSON.stringify({ data: { version: { version: "v0.10.3" }, me: { name: FakeJavStash.USER, roles: ["READ"] } } }) };
    assert.match(request.headers?.["User-Agent"] ?? "", new RegExp(`\\(user: ${FakeJavStash.USER}\\)$`));
    this.asked.push({ query, variables });
    return stashdbFetch(this.db)(request);
  };

  private sendPicture({ url, headers }: HostFetchRequest): HostFetchResponse {
    assert.match(url, /^https:\/\/javstash\.org\/images\/[0-9a-f-]{36}\?size=600$/, "only a picture is asked with GET");
    assert.match(headers?.["User-Agent"] ?? "", new RegExp(`^ether-adult-scenes/\\S+ \\(user: ${FakeJavStash.USER}\\)$`));
    assert.equal(headers?.ApiKey, undefined, "a picture needs no key");
    this.pictured.push({ url, at: Date.now() });
    if (this.down) throw new Error("connection refused");
    return { status: 200, headers: { "Content-Type": "image/jpeg" }, body: "", bodyBase64: base64Encode(FakeJavStash.jpeg(url)), ...this.picture(url) };
  }
}
