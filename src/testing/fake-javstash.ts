// JAVStash over the host's HTTP, for tests: a stash-box as `FakeStashDB` is one, holding its own bare UUIDs, that
// also answers whose key it is and refuses the test when a request breaks JAVStash's rules for applications.

import assert from "node:assert/strict";

import type { HostFetchRequest, HostFetchResponse } from "../host.ts";
import { JAVSTASH_URL } from "../javstash/client.ts";
import type { StashScene } from "../stashdb/client.ts";
import { FakeStashDB, stashdbFetch } from "./fake-stashdb.ts";

export class FakeJavStash {
  static readonly KEY = "a JAVStash key";
  static readonly USER = "someone";
  readonly db = new FakeStashDB();
  /** Every request sent, but the one that asks whose key it is. */
  readonly asked: { query: string; variables: Record<string, unknown> }[] = [];
  /** It cannot be reached. */
  down = false;

  constructor(scenes: StashScene[] = []) {
    this.db.scenes = scenes;
    this.db.byAlias = true;
  }

  owns(request: HostFetchRequest): boolean {
    return /(^|\.)javstash\.org$/.test(new URL(request.url).hostname);
  }

  readonly fetch = async (request: HostFetchRequest): Promise<HostFetchResponse> => {
    assert.equal(request.url, JAVSTASH_URL, "nothing but its API is asked");
    assert.equal(request.headers?.ApiKey, FakeJavStash.KEY);
    const { query, variables } = JSON.parse(String(request.body)) as { query: string; variables: Record<string, unknown> };
    assert.doesNotMatch(query, /search(Scene|Performer)/, "JAVStash's own search");
    assert.doesNotMatch(JSON.stringify(variables), /javs-|tpdb-|local-/, "an id of the plugin's own spelling");
    assert.ok(Number((variables.input as { per_page?: number } | undefined)?.per_page ?? 0) <= 1000, "the most it gives at once");
    if (this.down) throw new Error("connection refused");
    if (/\bme\b/.test(query)) return { status: 200, headers: {}, body: JSON.stringify({ data: { version: { version: "v0.10.3" }, me: { name: FakeJavStash.USER, roles: ["READ"] } } }) };
    assert.match(request.headers?.["User-Agent"] ?? "", new RegExp(`\\(user: ${FakeJavStash.USER}\\)$`));
    this.asked.push({ query, variables });
    return stashdbFetch(this.db)(request);
  };
}
