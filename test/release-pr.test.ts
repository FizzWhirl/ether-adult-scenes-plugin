// When the release pull request is asked for, and what it says (scripts/release-pr.ts, docs/adr/0014).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { askBody, isDue, nextVersion } from "../scripts/release-pr.ts";

describe("asking for a release", () => {
  it("raises the minor version for something new, else the patch, and never the major", () => {
    assert.equal(nextVersion("2.0.0", "- A fix."), "2.0.1");
    assert.equal(nextVersion("2.0.9", "### Fixed\n\n- A fix."), "2.0.10");
    assert.equal(nextVersion("2.0.3", "### Fixed\n\n- A fix.\n\n### New\n\n- A thing."), "2.1.0");
    assert.equal(nextVersion("2.9.3", "### Added\n\n- A thing."), "2.10.0");
    assert.equal(nextVersion("2.0.0", "- Newly fixed.\n#### New\n### Newer"), "2.0.1");
    assert.throws(() => nextVersion("2.1.0-rc.1", "- A fix."), /release\.sh/);
  });

  it("happens a week after the last release or refusal, or at once for an urgent fix", () => {
    const day = 86_400_000;
    const state = { now: 100 * day, releasedAt: 95 * day, closedAt: 0, open: false, urgentAt: 0 };
    assert.equal(isDue(state), false);
    assert.equal(isDue({ ...state, releasedAt: 93 * day }), true);
    assert.equal(isDue({ ...state, releasedAt: 93.1 * day }), true, "a daily run does not make a week eight days");
    assert.equal(isDue({ ...state, releasedAt: 94 * day }), false);
    assert.equal(isDue({ ...state, releasedAt: 80 * day, closedAt: 95 * day }), false);
    assert.equal(isDue({ ...state, urgentAt: 96 * day }), true);
    assert.equal(isDue({ ...state, urgentAt: 94 * day }), false, "the release since held it");
    assert.equal(isDue({ ...state, open: true }), true);
  });

  it("says the notes as they will be read, and which merges were automatic", () => {
    const body = askBody("2.0.1", "- A line that\n  goes on.", [
      { number: 7, title: "Adopt StashFlow v1.49.0", author: { login: "app/github-actions" } },
      { number: 8, title: "Fix a list", author: { login: "someone" } },
    ]);
    assert.match(body, /^\*\*Merge this to publish Adult Scenes 2\.0\.1\.\*\*/);
    assert.match(body, /^- A line that goes on\.$/m);
    assert.match(body, /^- #7 Adopt StashFlow v1\.49\.0 \(automatic\)$/m);
    assert.match(body, /^- #8 Fix a list$/m);
    assert.match(askBody("2.0.1", "- A.", []), /Nothing by pull request/);
  });
});
