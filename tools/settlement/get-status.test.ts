import assert from "node:assert/strict";
import test from "node:test";

import {
  openStateSlot,
  resetState,
  runWithStateSlot,
} from "../../engine/core/state/state-store.ts";
import { commitTurnTool } from "./commit-turn.ts";
import { getStatusTool } from "./get-status.ts";

void test("getStatusTool rejects repeated reads of an unchanged state slot", () => {
  resetState();

  const first = getStatusTool();
  assert.match(first.content[0]?.text ?? "", /当前 GM 简报/);

  assert.throws(() => getStatusTool(), /状态未变化/);

  commitTurnTool({
    summary: "推进一个最小时间单位。",
    time: { kind: "elapsed", elapsedMinutes: 1, reason: "测试状态变化。" },
    events: [],
  });

  const afterChange = getStatusTool();
  assert.match(afterChange.content[0]?.text ?? "", /当前 GM 简报/);
});

void test("getStatusTool tracks repeated reads per state slot", () => {
  const first = openStateSlot();
  const second = openStateSlot(first.state);
  runWithStateSlot(first, () => getStatusTool());
  assert.doesNotThrow(() => runWithStateSlot(second, () => getStatusTool()));
  assert.throws(() => runWithStateSlot(first, () => getStatusTool()), /状态未变化/);
});
