import type { State } from "../../engine/core/state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { recordDirectorStart } from "../../engine/core/backstage/backstage-run.ts";
import { backstageCandidate } from "../../engine/core/backstage/backstage.test-helper.ts";
import {
  cloneState,
  commitState,
  openStateSlot,
  runWithStateSlot,
} from "../../engine/core/state/state-store.ts";
import { adoptBackstageCandidateTool } from "./adopt-backstage-candidate.ts";
import { commitTurnTool } from "./commit-turn.ts";
import { recordOffscreenEventTool } from "./record-offscreen-event.ts";

const CANDIDATE = backstageCandidate("caster");

/** 已经送达一份候选的状态槽。 */
function withCandidate(run: (state: () => State) => void): void {
  const slot = openStateSlot();
  slot.backstageResults = new Map([["run-1", { kind: "candidate", candidate: CANDIDATE }]]);
  runWithStateSlot(slot, () => {
    const draft = cloneState();
    recordDirectorStart(draft, "run-1");
    commitState(draft);
    run(() => slot.state);
  });
}

function writeOwn(lineId: string): void {
  recordOffscreenEventTool({
    lineId,
    actorIds: ["caster"],
    summary: "Caster 暂时收手。",
    facts: [{ text: "Caster 换了据点", knownBy: ["caster"], markers: ["换了据点"] }],
    hiddenNames: [],
    futureHooks: [],
  });
}

void test("an adopted candidate is written as it stands, once", () => {
  withCandidate((state) => {
    adoptBackstageCandidateTool();
    const [event] = state().secrets.offscreenEventLog;
    assert.equal(event?.lineId, CANDIDATE.lineId);
    assert.equal(event?.summary, CANDIDATE.summary);
    assert.deepEqual(state().secrets.facts[0]?.markers, ["结界外扩"]);
    assert.throws(() => adoptBackstageCandidateTool(), /没有可采用的后台候选/u);
  });
});

void test("the GM's own version settles the candidate; an unrelated event does not", () => {
  withCandidate((state) => {
    writeOwn("lancer-church");
    assert.equal(state().secrets.backstage.run?.status, "open");
    writeOwn(CANDIDATE.lineId);
    assert.equal(state().secrets.backstage.run?.status, "settled");
  });
});

void test("ignoring a candidate never blocks a turn; the note stays out of public state", () => {
  withCandidate((state) => {
    commitTurnTool({
      time: { kind: "elapsed", elapsedMinutes: 45, reason: "守夜。" },
      events: [],
      backstageNote: "让葛木起疑",
    });
    commitTurnTool({
      time: { kind: "elapsed", elapsedMinutes: 1, reason: "继续。" },
      events: [],
    });
    assert.equal(state().secrets.backstage.note, "让葛木起疑");
    assert.ok(!JSON.stringify(state().public).includes("葛木起疑"));
  });
});
