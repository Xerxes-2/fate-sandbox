import assert from "node:assert/strict";
import test from "node:test";

import { getState, resetState } from "../../engine/core/state/state-store.ts";
import { commitTurnTool } from "./commit-turn.ts";
import { recordOffscreenEventTool } from "./record-offscreen-event.ts";
import { resolveBackstageLineTool } from "./resolve-backstage-line.ts";

const BIG_TIME = { kind: "elapsed", elapsedMinutes: 45, reason: "守夜数小时。" };
const MIN_TIME = { kind: "elapsed", elapsedMinutes: 1, reason: "推进一个最小时间单位。" };

function landOffscreen(): void {
  recordOffscreenEventTool({
    lineId: "lancer-church",
    actorIds: ["lancer"],
    visibility: "secret",
    summary: "Lancer 侦察东门。",
    facts: [{ text: "东门被监视。", knownBy: ["offscreen-actor"], markers: ["东门被监视。"] }],
    hiddenNames: [],
    futureHooks: ["可能的陷阱。"],
    createdFrom: "parallel-line-subagent",
    pressureType: "servant-autonomy",
  });
}

void test("a >=30min commit_turn raises a backstage obligation and blocks the next canonical turn", () => {
  resetState();
  commitTurnTool({ summary: "守夜。", time: BIG_TIME, events: [] });
  assert.equal(getState().secrets.backstageObligations.length, 1);
  assert.equal(getState().secrets.backstageObligations[0]?.trigger, "time-advance");
  assert.throws(
    () => commitTurnTool({ summary: "继续。", time: MIN_TIME, events: [] }),
    /未完成的后台世界推进义务/,
  );
});

void test("record_offscreen_event discharges the obligation and unblocks the next turn", () => {
  resetState();
  commitTurnTool({ summary: "守夜。", time: BIG_TIME, events: [] });
  landOffscreen();
  assert.equal(getState().secrets.backstageObligations.length, 0);
  assert.equal(getState().secrets.backstageReviewLog.length, 1);
  assert.equal(getState().secrets.backstageReviewLog[0]?.outcome, "landed");
  const result = commitTurnTool({ summary: "继续。", time: MIN_TIME, events: [] });
  assert.match(result.content[0]?.text ?? "", /回合已提交/);
});

void test("resolve_backstage_line discharges with a reviewed no-change", () => {
  resetState();
  commitTurnTool({ summary: "守夜。", time: BIG_TIME, events: [] });
  resolveBackstageLineTool({
    outcome: "no-change",
    reasonCode: "advanced-recently",
    note: "刚推进过，无新进展。",
  });
  assert.equal(getState().secrets.backstageObligations.length, 0);
  assert.equal(getState().secrets.backstageReviewLog[0]?.outcome, "no-change");
  assert.doesNotThrow(() => commitTurnTool({ summary: "继续。", time: MIN_TIME, events: [] }));
});

void test("resolve_backstage_line throws when there is no open obligation", () => {
  resetState();
  assert.throws(
    () =>
      resolveBackstageLineTool({
        outcome: "no-change",
        reasonCode: "advanced-recently",
        note: "x。",
      }),
    /无需 resolve_backstage_line/,
  );
});

void test("two consecutive no-cost commits raise a no-cost-streak obligation", () => {
  resetState();
  commitTurnTool({ summary: "无代价一。", time: MIN_TIME, events: [] });
  commitTurnTool({ summary: "无代价二。", time: MIN_TIME, events: [] });
  assert.equal(getState().secrets.backstageObligations.length, 1);
  assert.equal(getState().secrets.backstageObligations[0]?.trigger, "no-cost-streak");
});
