import assert from "node:assert/strict";
import test from "node:test";

import { cloneState, commitState, resetState } from "../../engine/core/state/state-store.ts";
import { advanceClock } from "../../engine/core/turn/turn-time.ts";
import { recordOffscreenEventTool } from "./record-offscreen-event.ts";

void test("record_offscreen_event tool persists a foreshadowed offscreen event", () => {
  resetState();
  const clockDraft = cloneState();
  advanceClock(clockDraft, 60, "测试推进到幕后事件结束后");
  commitState(clockDraft);
  const result = recordOffscreenEventTool({
    lineId: "caster-ryudou",
    actorIds: ["actor-1"],
    visibility: "foreshadowed",
    summary: "柳洞寺结界密度上升。",
    facts: [
      {
        text: "山门外围侦察难度提高。",
        knownBy: ["offscreen-actor"],
        markers: ["山门外围侦察难度提高。"],
      },
    ],
    hiddenNames: [],
    futureHooks: ["夜间靠近柳洞寺时会先遭遇结界痕迹。"],
    createdFrom: "parallel-line-subagent",
    pressureType: "servant-autonomy",
  });

  assert.equal(result.content[0]?.type, "text");
  assert.match(result.content[0]?.text ?? "", /幕后事件已记录/);
});
