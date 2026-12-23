import assert from "node:assert/strict";
import test from "node:test";

import { buildHooksMarkdown } from "../../engine/core/state/player-widgets.ts";
import { buildGmBrief } from "../../engine/core/state/public-projection.ts";
import { getState, resetState } from "../../engine/core/state/state-store.ts";
import { updateHookTool } from "./update-hook.ts";

void test("scheduled events go through update_hook but never reach public state", () => {
  resetState();
  updateHookTool({ kind: "open", label: "教堂的钟声" });
  updateHookTool({ kind: "schedule", dueInMinutes: 120, summary: "代行者潜入学校" });
  const [event] = getState().secrets.scheduledEvents;
  assert.ok(event);

  const publicState = getState().public;
  assert.doesNotMatch(JSON.stringify(publicState), /代行者/);
  assert.doesNotMatch(buildHooksMarkdown(publicState) + buildGmBrief(publicState), /代行者/);

  updateHookTool({
    kind: "postpone-due",
    eventId: event.id,
    dueInMinutes: 240,
    reason: "校门有人值守",
  });
  assert.notEqual(getState().secrets.scheduledEvents[0]?.dueAt, event.dueAt);
  updateHookTool({ kind: "resolve-due", eventId: event.id, outcome: "代行者进入旧校舍" });
  assert.deepEqual(getState().secrets.scheduledEvents, []);
});

void test("update_hook reports missing fields and unknown kinds", () => {
  resetState();
  assert.throws(() => updateHookTool({ kind: "schedule", summary: "没有时间" }), /dueInMinutes/);
  assert.throws(() => updateHookTool({ kind: "unknown" }), /不支持的 kind/);
});
