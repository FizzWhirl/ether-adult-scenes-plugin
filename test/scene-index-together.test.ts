// The Scene index changed by several instances at once, as Ether runs the plugin: a change that comes too
// late, one that stopped, and the index after many of them at once, some of whose instances died.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import type { Host } from "../src/host.ts";
import { MARK_KEPT_MS, sceneIndex, TurnTaken, type IndexSource, type SceneIndex } from "../src/index/scene-index.ts";
import { leftOutByAge } from "../src/catalogue/adults-only.ts";
import { rowOf } from "../src/index/row.ts";
import { twinsNotListed } from "../src/testing/twins.ts";
import { pause } from "../src/lookups/wait.ts";
import type { StashScene } from "../src/stashdb/client.ts";
import { chance, someMarks, sceneMaker } from "../src/testing/index-cases.ts";
import { anotherInstance } from "../src/testing/instances.ts";
import { MemoryHost } from "../src/testing/memory-host.ts";

const MINUTE = 60_000;
const idle = pause.idle;
beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 1) });
  pause.idle = async (ms) => mock.timers.tick(ms);
});
afterEach(() => {
  mock.timers.reset();
  pause.idle = idle;
});

const STATE = "scene-index/state";
const WRITING = "scene-index/writing";
const UPKEEP = "scene-index/upkeep";
const ALL = { query: { sort: "released:desc" }, offset: 0, limit: 100_000 };
const listed = async (host: MemoryHost) => (await (await sceneIndex(anotherInstance(host)).at()).page(ALL)).ids.sort();
const files = (host: MemoryHost) => host.cache.usage({ durable: true }) as { files: number; bytes: number };
async function tidied(index: SceneIndex): Promise<void> {
  for (let steps = 0; await index.upkeep(); steps++) assert.ok(steps < 300, "upkeep comes to an end");
}
/** Every part that left is deleted. */
async function emptied(host: MemoryHost): Promise<void> {
  for (let i = 0; i < 3; i++) {
    mock.timers.tick(MARK_KEPT_MS + 10 * MINUTE);
    await tidied(sceneIndex(anotherInstance(host)));
  }
}
/** An index of `parts` parts of a few Scenes. */
async function indexOf(parts: number, rows = 5) {
  const host = new MemoryHost();
  const every = sceneMaker(3);
  // None is left out for a Performer's age.
  const make = (): StashScene => ({ ...every(), performers: [] });
  for (let i = 0; i < parts; i++) await sceneIndex(host).put("stashdb", Array.from({ length: rows }, () => make()));
  return { host, make };
}
/** Something waited for until it is told to have come. */
function awaited() {
  let come = () => {};
  const it = new Promise<void>((done) => (come = done));
  return { it, come };
}
/** Writes made in the order they were asked, as Ether makes a plugin's: one at which something is waited for holds up those after it. */
function oneByOne() {
  let last = Promise.resolve();
  return (until?: Promise<void>) => (last = last.then(() => until));
}
const keep = (host: MemoryHost, key: string, value: unknown) => host.kv.put(key, JSON.stringify(value));

describe("the Scene index with several instances at it", () => {
  it("keeps the names others count on a part for, once that part has no row left", async () => {
    const { host, make } = await indexOf(0);
    const index = sceneIndex(host);
    const of = (n: number, name: string) => Array.from({ length: n }, (): StashScene => ({ ...make(), studio: { id: "s", name, parent: null } }) as unknown as StashScene);
    const [first, second] = [of(4200, "Red Door"), of(5700, "Red Door")];
    await index.put("stashdb", first);
    await index.put("theporndb", second);
    // Written anew without a quarter of its rows, the second leaves the name to the first.
    await index.remove(second.slice(0, 1500).map((s) => s.id));
    await tidied(index);
    await index.remove(first.map((s) => s.id));
    await tidied(index);
    for (let i = 0; i < 33; i++) await index.put("stashdb", of(1, "Blue Lamp"));
    await tidied(index);
    assert.deepEqual((await (await index.at()).values("studio", { query: {} })).values.sort(), ["Blue Lamp", "Red Door"]);
  });

  for (const [what, stops] of [["was merged by another meanwhile", 1], ["was taken for one that stopped, just before its end", 2]] as const) {
    it(`changes nothing by a merge whose work ${what}`, async () => {
      const { host } = await indexOf(33);
      const before = await listed(host);
      let blobs = 0;
      let ends = 0;
      const slow = anotherInstance(host, async (call, key) => {
        // At the first blob it stores, or as it takes the turn to end.
        const now = stops === 1 ? call === "blob" && ++blobs === 1 : call === "put" && key === WRITING && ++ends === 1;
        if (!now) return;
        mock.timers.tick(4 * MINUTE);
        await sceneIndex(anotherInstance(host)).upkeep();
      });
      await sceneIndex(slow).upkeep();
      assert.deepEqual(await listed(host), before);
      await emptied(host);
      assert.deepEqual(await listed(host), before);
      assert.equal(files(host).files, 1, "one part, and no file of the other's");
    });
  }

  for (const [what, key, nth, free] of [["at the state", STATE, 3, 1], ["at whose turn it was", WRITING, 3, 0]] as const) {
    it(`keeps the changes of both when one stood still at its last look ${what}, and another took its turn`, async () => {
      const { host, make } = await indexOf(1);
      const had = await listed(host);
      const [mine, theirs] = [make(), make()];
      const [wentOn, asksAgain] = [awaited(), awaited()];
      const inOrder = oneByOne();
      let writes = 0;
      const second = anotherInstance(host, (call) => {
        if (call !== "put") return;
        if (++writes === 2) asksAgain.come();
        return inOrder(writes <= free ? undefined : wentOn.it);
      });
      let looks = 0;
      let other: Promise<void> | undefined;
      const first = anotherInstance(host, async (call, asked) => {
        if (other) wentOn.come();
        if (call === "put") return inOrder(asked === STATE ? asksAgain.it : undefined);
        if (call !== "get" || asked !== key || ++looks !== nth) return;
        mock.timers.tick(11_000);
        other = sceneIndex(second).put("stashdb", [theirs]);
        // The other comes as far as it can meanwhile: to its second write, or with its first asked.
        if (free > 0) await asksAgain.it;
        else while (writes === 0) await new Promise((r) => setImmediate(r));
      });
      await sceneIndex(first).put("stashdb", [mine]);
      await other;
      assert.deepEqual(await listed(host), [...had, mine.id, theirs.id].sort());
    });
  }

  it("changes nothing by a merge whose files another deletes just after it last looked whether it still goes on", async () => {
    const { host } = await indexOf(33);
    const before = await listed(host);
    let [waited, looked, done] = [false, false, false];
    const slow = anotherInstance(host, async (call, key) => {
      if (looked && !done) {
        done = true;
        await sceneIndex(anotherInstance(host), Date.now()).upkeep();
      }
      // It waited for the turn to write for longer than its own lasts.
      if (!waited && key === WRITING) mock.timers.tick(4 * MINUTE);
      waited ||= key === WRITING;
      looked ||= waited && call === "get" && key === UPKEEP;
    });
    await sceneIndex(slow).upkeep();
    assert.ok(done);
    assert.deepEqual(await listed(host), before);
  });

  it("leaves the list of parts of another that took its turn as it deleted old ones", async () => {
    const { host } = await indexOf(33);
    const before = await listed(host);
    await sceneIndex(host).upkeep();
    mock.timers.tick(MARK_KEPT_MS + 10 * MINUTE);
    const [ready, wentOn] = [awaited(), awaited()];
    let other: Promise<boolean> | undefined;
    const second = anotherInstance(host, (call, key) => {
      if (call !== "put" || key !== STATE) return;
      ready.come();
      return wentOn.it;
    });
    const first = anotherInstance(host, async (call) => {
      if (other && call === "put") wentOn.come();
      if (other || call !== "list") return;
      mock.timers.tick(4 * MINUTE);
      other = sceneIndex(second).upkeep();
      await ready.it;
    });
    await sceneIndex(first).upkeep();
    await other;
    assert.deepEqual(await listed(host), before);
  });

  it("leaves no file of a change that failed or came to nothing", async () => {
    const { host, make } = await indexOf(1);
    const inTurn = async () => Boolean(await host.kv.get(WRITING));
    const many = Array.from({ length: 400 }, () => make());
    const stored = files(host).files;
    let last = false;
    const failing = anotherInstance(host, async (call, key) => {
      if (last && call === "get" && key === "scene-index/state") throw new Error("storage is out");
      last ||= call === "blob" && (await inTurn());
    });
    await assert.rejects(sceneIndex(failing).put("stashdb", many), /storage is out/);
    assert.equal(files(host).files, stored);
    mock.timers.tick(MINUTE);
    // Another puts the same first, as this one's turn is over.
    let late = false;
    const slow = anotherInstance(host, async (call) => {
      if (late || call !== "blob" || !(await inTurn())) return;
      late = true;
      mock.timers.tick(MINUTE);
      await sceneIndex(anotherInstance(host)).put("stashdb", many);
    });
    await sceneIndex(slow).put("stashdb", many);
    assert.ok(late);
    await emptied(host);
    const { bytes } = await sceneIndex(anotherInstance(host)).status();
    assert.equal(files(host).bytes, bytes + 8 * files(host).files, "every file is a listed part's");
  });

  it("does not take waiting for losing its turn", async () => {
    const { host, make } = await indexOf(1);
    const had = await listed(host);
    await keep(host, WRITING, { token: "another", until: Date.now() + 5_000 });
    const mine = make();
    let lost = false;
    const late = anotherInstance(host, async (call) => {
      if (call !== "blob" || lost || !JSON.stringify(await host.kv.get(WRITING))?.includes("token") || JSON.parse(String(await host.kv.get(WRITING))).token === "another") return;
      lost = true;
      mock.timers.tick(20_000);
      await sceneIndex(anotherInstance(host)).mark(new Map([[had[0]!, { availability: "yes" }]]));
    });
    await sceneIndex(late).put("stashdb", [mine]);
    assert.ok(lost);
    assert.deepEqual(await listed(host), [...had, mine.id].sort());
  });

  it("goes on after a writer that stopped within some 10 seconds, and gives up after what it is told to wait", async () => {
    const { host, make } = await indexOf(1);
    let dead = false;
    void sceneIndex(anotherInstance(host, (call, key) => (dead ||= call === "put" && key === "scene-index/state") ? new Promise(() => {}) : undefined)).put("stashdb", [make()]);
    while (!dead) await new Promise((r) => setImmediate(r));
    const from = Date.now();
    await assert.rejects(sceneIndex(anotherInstance(host), from + 2_000).put("stashdb", [make()]), TurnTaken);
    assert.ok(Date.now() - from <= 2_100);
    await sceneIndex(anotherInstance(host)).put("stashdb", [make()]);
    assert.ok(Date.now() - from <= 11_000, `${Date.now() - from} ms`);
  });

  it("lets a merge go that does not get the turn in the time it is given", async () => {
    const { host } = await indexOf(33);
    const [before, stored] = [await listed(host), files(host).files];
    await keep(host, WRITING, { token: "another", until: Date.now() + 9_000 });
    const from = Date.now();
    await sceneIndex(anotherInstance(host), from + 2_000).upkeep();
    assert.ok(Date.now() - from <= 2_100, `${Date.now() - from} ms`);
    assert.equal(files(host).files, stored);
    mock.timers.tick(8_000);
    await tidied(sceneIndex(anotherInstance(host)));
    await emptied(host);
    assert.deepEqual([await listed(host), files(host).files], [before, 1]);
  });

  it("works out before its turn what does not need it, and stores one small file in it", async () => {
    const { host, make } = await indexOf(2);
    const inTurn: number[] = [];
    let before = 0;
    const put = host.cache.put.bind(host.cache);
    host.cache.put = async (...args) => {
      const bytes = Math.round((String((args[0] as { body?: unknown }).body ?? args[0]).length * 3) / 4);
      if (await host.kv.get(WRITING)) inTurn.push(bytes);
      else before++;
      return put(...args);
    };
    await sceneIndex(host).put("stashdb", Array.from({ length: 1500 }, () => make()));
    assert.deepEqual([before > 0, inTurn.length], [true, 1]);
    assert.ok(inTurn[0]! < 20_000, `${inTurn[0]} bytes`);
  });

  it("begins again when its list of parts is gone", async () => {
    const { host, make } = await indexOf(33);
    await sceneIndex(host).upkeep();
    for (const key of (await host.kv.list("scene-index/parts/")) as string[]) await host.kv.delete(key);
    assert.deepEqual(await listed(host), []);
    assert.notEqual(await sceneIndex(anotherInstance(host)).begun(), "");
    const scene = make();
    await sceneIndex(anotherInstance(host)).put("stashdb", [scene]);
    assert.deepEqual(await listed(host), [scene.id]);
  });

  it("begins again, empty, when a file of it is gone, and says so", async () => {
    const { host, make } = await indexOf(3);
    const index = () => sceneIndex(anotherInstance(host));
    const open = await index().at();
    for (const ref of [...(host as unknown as { durable: Map<string, unknown> }).durable.keys()].slice(1, 2)) await host.cache.delete(ref);
    assert.equal(await index().begun(), "");
    assert.deepEqual((await (await index().at()).page(ALL)).ids, []);
    const begun = await index().begun();
    assert.notEqual(begun, "");
    assert.deepEqual((await open.page(ALL)).count, 0);
    const scene = make();
    await index().put("stashdb", [scene]);
    assert.deepEqual([await listed(host), await index().begun()], [[scene.id], begun]);
    await emptied(host);
    assert.equal(files(host).files, 1, "the old parts are deleted");
  });
});

/**
 * Four instances put, mark, remove and tidy at once, each Scenes of its own; an instance may die in a call, and another does the
 * same change again. Their calls of storage end in any order, however long each takes, but for the writes of KV: Ether makes those of
 * a plugin in the order they were asked (`kvPut`, `internal/plugins/store.go`; `writeGate`, `internal/store/write_gate.go`; v0.4.2).
 */
async function together(seed: number): Promise<void> {
  const c = chance(seed);
  const host = new MemoryHost();
  const make = sceneMaker(seed * 7 + 1);
  const waiting: { go: () => void; isPut: boolean }[] = [];
  const turn = (isPut = false) => new Promise<void>((go) => waiting.push({ go, isPut }));
  pause.idle = async (ms) => {
    mock.timers.tick(ms);
    await turn();
  };
  type Row = { source: IndexSource; scene: StashScene; marks: Record<string, unknown> };
  const taken = new Set<string>();
  const marks = () => ({ ...someMarks(c), ...(c.odds(0.5) ? { held: "yes" } : {}) });
  let running = 4;
  const actor = async (own: Map<string, Row>): Promise<void> => {
    let life = { over: false };
    const born = (): SceneIndex => {
      const mine = (life = { over: false });
      const own: Host = anotherInstance(host, async (call) => {
        await turn(call === "put");
        if (mine.over) await new Promise(() => {});
      });
      return sceneIndex(own);
    };
    let index = born();
    for (let i = 0; i < 14; i++) {
      const [what, ids] = [c.under(10), [...own.keys()]];
      let change: () => Promise<unknown>;
      if (what < 5 || ids.length === 0) {
        const source = c.one<IndexSource>(["stashdb", "theporndb", "held"]);
        const scenes = Array.from({ length: 1 + c.under(20) }, () => make(ids.length > 0 && c.odds(0.3) ? c.one(ids) : undefined)).filter((s) => own.has(s.id) || !taken.has(s.id));
        const rows = scenes.map((scene): Row => ({ source, scene, marks: c.odds(0.4) ? marks() : {} }));
        for (const { scene } of rows) taken.add(scene.id);
        change = () => index.put(source, rows.map(({ scene, marks: fields }) => ({ scene, fields })));
        for (const row of rows) {
          const had = own.get(row.scene.id)?.source;
          own.set(row.scene.id, { ...row, source: source === "held" ? (had ?? source) : source });
        }
      } else if (what < 7) {
        const to = new Map(c.some(ids, 8).map((id) => [id, marks()]));
        change = () => index.mark(to);
        for (const [id, m] of to) own.set(id, { ...own.get(id)!, marks: m });
      } else if (what < 8) {
        const gone = c.some(ids, 6);
        change = () => index.remove(gone);
        for (const id of gone) own.delete(id);
      } else change = () => index.upkeep();
      if (c.odds(0.15)) {
        const mine = life;
        void change().catch(() => undefined);
        for (let calls = c.under(9); calls > 0; calls--) await turn();
        mine.over = true;
        index = born();
      }
      await change();
    }
    running--;
  };
  const owns = Array.from({ length: 4 }, () => new Map<string, Row>());
  let failed: unknown;
  const all = Promise.all(owns.map(actor)).catch((caught) => (failed = caught));
  while (running > 0 && !failed) {
    await new Promise((r) => setImmediate(r));
    if (waiting.length === 0) continue;
    if (c.odds(0.02)) mock.timers.tick(20_000);
    // The computer slept.
    if (c.odds(0.002)) mock.timers.tick(c.one([4, 4, 40]) * MINUTE);
    const any = c.under(waiting.length);
    const next = waiting[any]!.isPut ? waiting.findIndex((w) => w.isPut) : any;
    waiting.splice(next, 1)[0]!.go();
  }
  if (failed) throw failed;
  await all;
  pause.idle = async (ms) => mock.timers.tick(ms);

  const world = owns.flatMap((own) => [...own.values()]);
  const rows = world.map(({ scene, marks: fields }) => ({ ...rowOf({ scene, fields }), underAge: leftOutByAge(scene) }));
  const off = new Set([...twinsNotListed(rows), ...rows.filter((r) => r.underAge).map((r) => r.id)]);
  const want = (shown: (id: string) => boolean) => rows.map((r) => r.id).filter((id) => !off.has(id) && shown(id)).sort();
  const available = new Set(world.filter((r) => r.marks.availability === "yes").map((r) => r.scene.id));
  const check = async (when: string) => {
    const index = sceneIndex(anotherInstance(host));
    assert.deepEqual(await listed(host), want(() => true), `seed ${seed}, ${when}`);
    const marked = await (await index.at()).page({ ...ALL, query: { facets: { availability: ["yes"] } } });
    assert.deepEqual(marked.ids.sort(), want((id) => available.has(id)), `seed ${seed}, ${when}`);
    const studios = new Set(world.flatMap((r) => (off.has(r.scene.id) || !r.scene.studio ? [] : [r.scene.studio.name])));
    assert.deepEqual((await (await index.at()).values("studio", { query: {} })).values.sort(), [...studios].sort(), `seed ${seed}, ${when}`);
  };
  await check("at the end");
  await emptied(host);
  await check("tidied");
}

describe("the Scene index after many changes at once", () => {
  it("has what every instance put, marked and removed, though some died", async () => {
    for (let seed = 1; seed <= 40; seed++) await together(seed);
  });
});
