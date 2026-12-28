// A site's pace and its rest (`src/pace.ts`), which ThePornDB's client and JAVStash's share. Requests go side by side, from one instance or several, and
// Ether's storage has no compare-and-set: whatever order their answers come in, a rest is never cut short by what was sent before it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { KvService } from "../src/host.ts";
import { paceClient, untilRested, type PaceOf } from "../src/pace.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

class Refused extends Error {
  readonly ms: number;
  constructor(kind: string, ms: number) {
    super(kind);
    this.ms = ms;
  }
}
const SITE: PaceOf = { name: "A site", key: "site/pace", restKey: "site/rest/", waiterKey: "site/wait", refusedKey: "site/refused", gapMs: 1_000, refusal: (kind, _message, ms) => new Refused(kind, ms) };
const MIN = 60_000;

/** An install's storage whose every call lets the others run, and an instance's client over it. */
function world() {
  const clock = { t: Date.UTC(2026, 11, 28, 10) };
  const { kv } = new MemoryHost();
  const slow = Object.fromEntries((["get", "put", "delete", "list"] as const).map((name) => [name, async (...a: never[]) => {
    await new Promise((resolve) => setImmediate(resolve));
    return (kv[name] as (...a: never[]) => unknown)(...a);
  }])) as unknown as KvService;
  const instance = () => paceClient(SITE, { kv: slow, now: () => clock.t });
  return { clock, kv: slow, instance, left: () => untilRested(SITE, slow).then((until) => Math.max(0, until - clock.t)) };
}
const swallowed = (call: Promise<unknown>) => call.then(() => null, (caught: unknown) => (caught instanceof Refused ? caught.ms : Promise.reject(caught)));
const inEveryOrder = <T>(some: T[]): T[][] => (some.length < 2 ? [some] : some.flatMap((one, i) => inEveryOrder(some.filter((_, k) => k !== i)).map((rest) => [one, ...rest])));

type Answer = "came" | { says: number | null };
const SAYS_LONG: Answer = { says: 10 * MIN };
const SAYS_NOTHING: Answer = { says: null };

describe("a site's rest", () => {
  for (const how of ["one after another", "at once"] as const) {
    it(`is as long as the longest of what was sent side by side says, whatever came besides, the answers heard ${how}`, async () => {
      for (const answers of [...inEveryOrder<Answer>(["came", SAYS_NOTHING, "came", SAYS_LONG]), ...inEveryOrder<Answer>(["came", "came", SAYS_NOTHING])]) {
        const { clock, instance, left } = world();
        // Refused before, with no success since: the next rest is twice as long.
        const [first] = [instance()];
        await swallowed(first.rest(null, await first.awake()));
        clock.t += MIN;
        const sent = await Promise.all(answers.map(async () => {
          const of = instance();
          return { of, gone: await of.awake() };
        }));
        const heard = answers.map((answer, i) => () => (answer === "came" ? sent[i]!.of.answered(sent[i]!.gone) : swallowed(sent[i]!.of.rest(answer.says, sent[i]!.gone))));
        if (how === "at once") await Promise.all(heard.map((hear) => hear()));
        else for (const hear of heard) await hear();
        const says: number = await left();
        // One that came before any was refused ends the row of refusals: the rest is a first one.
        const lengths: number[] = answers.includes(SAYS_LONG) ? [10 * MIN] : how === "at once" ? [MIN, 2 * MIN] : [answers[0] === "came" ? MIN : 2 * MIN];
        assert.ok(lengths.includes(says), `${says} ms: ${JSON.stringify(answers)}`);
        assert.equal(await swallowed(instance().awake()), says);
        assert.equal(await swallowed(instance().takeTurn(MIN)), says);
      }
    });
  }

  it("is not cut short by a request that takes its turn as it begins", async () => {
    const { instance, left } = world();
    const [a, b, c] = [instance(), instance(), instance()];
    const gone = await a.takeTurn();
    await Promise.all([swallowed(b.takeTurn(5 * MIN)), swallowed(a.rest(null, gone)), swallowed(c.takeTurn(5 * MIN))]);
    assert.equal(await left(), MIN);
  });

  it("begins short again after a request that was sent since it ended came, and leaves nothing behind", async () => {
    const { clock, kv, instance, left } = world();
    const site = instance();
    for (const minutes of [1, 2, 4]) {
      await swallowed(site.rest(null, await site.awake()));
      assert.equal(await left(), minutes * MIN);
      clock.t += minutes * MIN;
    }
    await site.answered(await site.awake());
    assert.deepEqual(await kv.list("site/rest/"), []);
    await swallowed(site.rest(null, await site.awake()));
    assert.equal(await left(), MIN);
  });
});
